import tls from "node:tls";
import type { ClusterPki } from "./patroni";

export type RedisClusterCredentials = {
  adminPassword: string;
  replicaPassword: string;
  sentinelPassword: string;
  sentinelNodePassword: string;
  clientUser: string;
  clientPassword: string;
};

export type RedisNode = {
  serverId: string;
  address: string;
  ip: string;
  memberName: string | null;
  dataPort: number | null;
  sentinelName: string | null;
  sentinelPort: number | null;
};

type Resp = string | number | null | Resp[] | RespError;

class RespError {
  constructor(readonly message: string) {}
}

function parseResp(
  buffer: Buffer,
  offset = 0,
): { value: Resp; next: number } | null {
  if (offset >= buffer.length) return null;
  const type = String.fromCharCode(buffer[offset] ?? 0);
  const lineEnd = buffer.indexOf("\r\n", offset + 1);
  if (lineEnd < 0) return null;
  const line = buffer.subarray(offset + 1, lineEnd).toString("utf8");
  if (type === "+") return { value: line, next: lineEnd + 2 };
  if (type === "-") return { value: new RespError(line), next: lineEnd + 2 };
  if (type === ":") return { value: Number(line), next: lineEnd + 2 };
  if (type === "$") {
    const length = Number(line);
    if (!Number.isInteger(length)) throw new Error("Invalid Redis bulk length");
    if (length < 0) return { value: null, next: lineEnd + 2 };
    const start = lineEnd + 2;
    const end = start + length;
    if (buffer.length < end + 2) return null;
    return {
      value: buffer.subarray(start, end).toString("utf8"),
      next: end + 2,
    };
  }
  if (type === "*") {
    const count = Number(line);
    if (!Number.isInteger(count) || count < 0)
      return { value: null, next: lineEnd + 2 };
    let cursor = lineEnd + 2;
    const values: Resp[] = [];
    for (let index = 0; index < count; index += 1) {
      const parsed = parseResp(buffer, cursor);
      if (!parsed) return null;
      values.push(parsed.value);
      cursor = parsed.next;
    }
    return { value: values, next: cursor };
  }
  throw new Error("Unsupported Redis response type");
}

function encodeCommand(args: (string | number)[]): Buffer {
  const parts: Buffer[] = [Buffer.from(`*${args.length}\r\n`)];
  for (const arg of args) {
    const payload = Buffer.from(String(arg), "utf8");
    parts.push(
      Buffer.from(`$${payload.length}\r\n`),
      payload,
      Buffer.from("\r\n"),
    );
  }
  return Buffer.concat(parts);
}

class RespConnection {
  private buffer = Buffer.alloc(0);
  private pending:
    | {
        resolve: (value: Resp) => void;
        reject: (error: Error) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    | undefined;

  constructor(private readonly socket: tls.TLSSocket) {
    socket.on("data", (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.tryResolve();
    });
    socket.on("error", (error) => this.fail(error));
    socket.on("close", () => this.fail(new Error("Redis connection closed")));
  }

  private tryResolve() {
    if (!this.pending) return;
    try {
      const parsed = parseResp(this.buffer);
      if (!parsed) return;
      this.buffer = this.buffer.subarray(parsed.next);
      const pending = this.pending;
      this.pending = undefined;
      clearTimeout(pending.timer);
      pending.resolve(parsed.value);
    } catch (error) {
      this.fail(
        error instanceof Error ? error : new Error("Redis parse error"),
      );
    }
  }

  private fail(error: Error) {
    if (!this.pending) return;
    const pending = this.pending;
    this.pending = undefined;
    clearTimeout(pending.timer);
    pending.reject(error);
  }

  command(args: (string | number)[], timeoutMs = 5000): Promise<Resp> {
    if (this.pending)
      return Promise.reject(new Error("Redis command already pending"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.fail(new Error("Redis command timed out"));
      }, timeoutMs);
      this.pending = { resolve, reject, timer };
      this.socket.write(encodeCommand(args));
    });
  }

  close() {
    this.socket.end();
    this.socket.destroy();
  }
}

function connect(
  host: string,
  port: number,
  pki: ClusterPki,
  serverId: string,
): Promise<RespConnection> {
  const nodePki = pki.nodes[serverId];
  if (!nodePki) return Promise.reject(new Error("Missing node certificate"));
  const isIp = /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(":");
  return new Promise((resolve, reject) => {
    const socket = tls.connect(
      {
        host,
        port,
        ca: pki.caCert,
        cert: nodePki.cert,
        key: nodePki.key,
        rejectUnauthorized: true,
        ...(isIp ? {} : { servername: host }),
        timeout: 4000,
      },
      () => resolve(new RespConnection(socket)),
    );
    socket.on("timeout", () => socket.destroy(new Error("Redis TLS timeout")));
    socket.on("error", (error) => reject(error));
  });
}

async function authenticate(
  connection: RespConnection,
  username: string | undefined,
  password: string,
) {
  const response = await connection.command(
    username ? ["AUTH", username, password] : ["AUTH", password],
  );
  if (response instanceof RespError)
    throw new Error(`Redis AUTH: ${response.message}`);
}

async function redisInfo(
  node: RedisNode,
  pki: ClusterPki,
  credentials: RedisClusterCredentials,
) {
  const connection = await connect(
    node.address,
    node.dataPort ?? 6379,
    pki,
    node.serverId,
  );
  try {
    await authenticate(connection, "admin", credentials.adminPassword);
    const role = await connection.command(["ROLE"]);
    if (role instanceof RespError) throw new Error(role.message);
    const roleArray = Array.isArray(role) ? role : [];
    const roleName =
      typeof roleArray[0] === "string" ? roleArray[0] : "unknown";
    const infoRaw = await connection.command(["INFO", "replication"]);
    if (infoRaw instanceof RespError) throw new Error(infoRaw.message);
    const info = new Map<string, string>();
    for (const line of String(infoRaw).split("\n")) {
      const separator = line.indexOf(":");
      if (separator > 0)
        info.set(
          line.slice(0, separator).trim(),
          line.slice(separator + 1).trim(),
        );
    }
    return {
      roleName,
      masterLinkStatus: info.get("master_link_status") ?? null,
      masterOffset: Number(info.get("master_repl_offset") ?? "0") || 0,
      replicaOffset: Number(info.get("slave_repl_offset") ?? "0") || 0,
      connectedSlaves: Number(info.get("connected_slaves") ?? "0") || 0,
      info,
    };
  } finally {
    connection.close();
  }
}

export type RedisMemberObservation = {
  name: string;
  role: "primary" | "replica" | "unknown";
  roleRaw: string;
  state: string;
  stateRaw: string;
  lagBytes: number | null;
};

export type RedisObservation = {
  checkedAt: string;
  leaderName: string | null;
  leaders: string[];
  masterAddress: string | null;
  sentinelHealthy: string[];
  sentinelReachable: number;
  sentinelAgreement: number;
  sentinelNamesByMaster: Record<string, string[]>;
  sentinelQuorum: boolean;
  members: RedisMemberObservation[];
};

async function sentinelProbe(
  sentinel: RedisNode,
  pki: ClusterPki,
  credentials: RedisClusterCredentials,
  masterSet: string,
) {
  const connection = await connect(
    sentinel.address,
    sentinel.sentinelPort ?? 26379,
    pki,
    sentinel.serverId,
  );
  try {
    await authenticate(connection, undefined, credentials.sentinelNodePassword);
    const master = await connection.command([
      "SENTINEL",
      "get-master-addr-by-name",
      masterSet,
    ]);
    if (master instanceof RespError) throw new Error(master.message);
    let address: string | null = null;
    if (
      Array.isArray(master) &&
      master.length >= 2 &&
      typeof master[0] === "string"
    ) {
      const port = master[1];
      if (typeof port === "string" || typeof port === "number")
        address = `${master[0]}:${String(port)}`;
    }
    let ckOk = false;
    try {
      const ck = await connection.command(["SENTINEL", "ckquorum", masterSet]);
      ckOk = typeof ck === "string" && ck.startsWith("OK");
    } catch {
      ckOk = false;
    }
    let epoch = 0;
    try {
      const details = await connection.command([
        "SENTINEL",
        "master",
        masterSet,
      ]);
      if (Array.isArray(details)) {
        for (let index = 0; index + 1 < details.length; index += 2) {
          if (details[index] === "config-epoch") {
            const value = Number(details[index + 1]);
            if (Number.isInteger(value)) epoch = value;
          }
        }
      }
    } catch {
      /* details optional */
    }
    return { reachable: true, address, ckOk, epoch };
  } finally {
    connection.close();
  }
}

export async function observeRedisCluster(
  nodes: RedisNode[],
  pki: ClusterPki,
  credentials: RedisClusterCredentials,
  masterSet: string,
  quorum: number,
): Promise<RedisObservation> {
  const checkedAt = new Date().toISOString();
  const dataNodes = nodes.filter((node) => node.memberName && node.dataPort);
  const sentinelNodes = nodes.filter(
    (node) => node.sentinelName && node.sentinelPort,
  );
  const rawMembers: {
    name: string;
    role: "primary" | "replica" | "unknown";
    roleRaw: string;
    state: string;
    stateRaw: string;
    lagBytes: number | null;
  }[] = [];
  for (const node of dataNodes) {
    try {
      const info = await redisInfo(node, pki, credentials);
      const role: RedisMemberObservation["role"] =
        info.roleName === "master"
          ? "primary"
          : info.roleName === "slave"
            ? "replica"
            : "unknown";
      const state =
        role === "primary"
          ? "running"
          : info.masterLinkStatus === "up"
            ? "streaming"
            : "disconnected";
      const lag =
        role === "replica"
          ? Math.max(0, info.masterOffset - info.replicaOffset)
          : null;
      rawMembers.push({
        name: node.memberName ?? node.serverId,
        role,
        roleRaw: info.roleName,
        state,
        stateRaw:
          info.masterLinkStatus ?? (role === "primary" ? "master" : "unknown"),
        lagBytes: lag,
      });
    } catch {
      rawMembers.push({
        name: node.memberName ?? node.serverId,
        role: "unknown",
        roleRaw: "unreachable",
        state: "unknown",
        stateRaw: "unreachable",
        lagBytes: null,
      });
    }
  }
  const sentinelHealthy: string[] = [];
  const sentinelNamesByMaster: Record<string, string[]> = {};
  let sentinelReachable = 0;
  let ckOkCount = 0;
  for (const sentinel of sentinelNodes) {
    try {
      const result = await sentinelProbe(sentinel, pki, credentials, masterSet);
      sentinelReachable += 1;
      if (result.ckOk) ckOkCount += 1;
      if (result.address) {
        sentinelNamesByMaster[result.address] = [
          ...(sentinelNamesByMaster[result.address] ?? []),
          sentinel.sentinelName ?? sentinel.serverId,
        ];
        if (result.ckOk)
          sentinelHealthy.push(sentinel.sentinelName ?? sentinel.serverId);
      }
    } catch {
      /* sentinel unreachable */
    }
  }
  const leaderNames = rawMembers
    .filter((member) => member.role === "primary")
    .map((member) => member.name);
  const agreements = Object.values(sentinelNamesByMaster).map(
    (names) => names.length,
  );
  const sentinelAgreement = agreements.length > 0 ? Math.max(...agreements) : 0;
  const masterAddresses = Object.keys(sentinelNamesByMaster);
  const masterAddress =
    masterAddresses.length === 1 ? (masterAddresses[0] ?? null) : null;
  const sentinelQuorum = ckOkCount >= quorum && sentinelAgreement >= quorum;
  return {
    checkedAt,
    leaderName: leaderNames.length === 1 ? (leaderNames[0] ?? null) : null,
    leaders: leaderNames,
    masterAddress,
    sentinelHealthy,
    sentinelReachable,
    sentinelAgreement,
    sentinelNamesByMaster,
    sentinelQuorum,
    members: rawMembers,
  };
}

export async function sentinelPeers(
  sentinel: RedisNode,
  pki: ClusterPki,
  credentials: RedisClusterCredentials,
  masterSet: string,
): Promise<{ ip: string; port: number; name: string | null }[]> {
  const connection = await connect(
    sentinel.address,
    sentinel.sentinelPort ?? 26379,
    pki,
    sentinel.serverId,
  );
  try {
    await authenticate(connection, undefined, credentials.sentinelNodePassword);
    const response = await connection.command([
      "SENTINEL",
      "sentinels",
      masterSet,
    ]);
    if (response instanceof RespError) throw new Error(response.message);
    const peers: { ip: string; port: number; name: string | null }[] = [];
    if (Array.isArray(response)) {
      for (const entry of response) {
        if (!Array.isArray(entry)) continue;
        const fields = new Map<string, string>();
        for (let index = 0; index + 1 < entry.length; index += 2) {
          const key = entry[index];
          const value = entry[index + 1];
          if (typeof key === "string" && typeof value === "string")
            fields.set(key.toLowerCase(), value);
        }
        const ip = fields.get("ip");
        const port = Number(fields.get("port"));
        if (ip && Number.isInteger(port) && port > 0 && port <= 65535)
          peers.push({ ip, port, name: fields.get("name") ?? null });
      }
    }
    return peers;
  } finally {
    connection.close();
  }
}

export async function sentinelFailover(
  nodes: RedisNode[],
  pki: ClusterPki,
  credentials: RedisClusterCredentials,
  masterSet: string,
) {
  const sentinels = nodes.filter(
    (node) => node.sentinelName && node.sentinelPort,
  );
  let lastError: Error | null = null;
  for (const sentinel of sentinels) {
    let connection: RespConnection | null = null;
    try {
      connection = await connect(
        sentinel.address,
        sentinel.sentinelPort ?? 26379,
        pki,
        sentinel.serverId,
      );
      await authenticate(
        connection,
        undefined,
        credentials.sentinelNodePassword,
      );
      const response = await connection.command(
        ["SENTINEL", "FAILOVER", masterSet],
        45_000,
      );
      if (response instanceof RespError) throw new Error(response.message);
      return { sentinel: sentinel.sentinelName ?? sentinel.serverId, response };
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("Sentinel error");
    } finally {
      connection?.close();
    }
  }
  throw lastError ?? new Error("No reachable Sentinel");
}

export async function redisAdminCommand(
  node: RedisNode,
  pki: ClusterPki,
  credentials: RedisClusterCredentials,
  args: (string | number)[],
) {
  const connection = await connect(
    node.address,
    node.dataPort ?? 6379,
    pki,
    node.serverId,
  );
  try {
    await authenticate(connection, "admin", credentials.adminPassword);
    const response = await connection.command(args);
    if (response instanceof RespError) throw new Error(response.message);
    return response;
  } finally {
    connection.close();
  }
}

export async function redisUserCommand(
  node: RedisNode,
  pki: ClusterPki,
  username: string,
  password: string,
  args: (string | number)[],
) {
  const connection = await connect(
    node.address,
    node.dataPort ?? 6379,
    pki,
    node.serverId,
  );
  try {
    await authenticate(connection, username, password);
    const response = await connection.command(args);
    if (response instanceof RespError) throw new Error(response.message);
    return response;
  } finally {
    connection.close();
  }
}
export async function redisSentinelCommand(
  node: RedisNode,
  pki: ClusterPki,
  password: string,
  args: (string | number)[],
  timeoutMs = 5000,
) {
  const connection = await connect(
    node.address,
    node.sentinelPort ?? 26379,
    pki,
    node.serverId,
  );
  try {
    await authenticate(connection, undefined, password);
    const response = await connection.command(args, timeoutMs);
    if (response instanceof RespError) throw new Error(response.message);
    return response;
  } finally {
    connection.close();
  }
}
