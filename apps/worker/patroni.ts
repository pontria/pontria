import https from "node:https";

export type ClusterPki = {
  caCert: string;
  caKey?: string;
  nodes: Record<string, { cert: string; key: string }>;
};

export type BackupKeyHistoryEntry = {
  keyId: string;
  cipherPass: string;
  repoPath: string;
  retiredAt: string;
};

export type ClusterCredentials = {
  superuserPassword: string;
  replicationPassword: string;
  restApiPassword: string;
  restApiPasswordPrevious?: string;
  backupCipherPass: string;
  backupKeyId?: string;
  backupKeyHistory?: BackupKeyHistoryEntry[];
  databases: {
    name: string;
    ownerRole: string;
    password: string;
    scram?: string;
  }[];
  health: {
    database: string;
    role: string;
    password: string;
    scram?: string;
  };
};

type RequestOptions = {
  host: string;
  port: number;
  method: "GET" | "POST" | "PATCH";
  path: string;
  ca: string;
  cert?: string;
  key?: string;
  username?: string;
  password?: string;
  body?: object;
  timeoutMs?: number;
};

export function httpsJson(
  options: RequestOptions,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const payload = options.body ? JSON.stringify(options.body) : undefined;
    const headers: Record<string, string> = {};
    if (options.username && options.password) {
      headers.Authorization = `Basic ${Buffer.from(`${options.username}:${options.password}`, "utf8").toString("base64")}`;
    }
    if (payload !== undefined) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = String(Buffer.byteLength(payload));
    }
    const request = https.request(
      {
        host: options.host,
        port: options.port,
        method: options.method,
        path: options.path,
        ca: options.ca,
        ...(options.cert ? { cert: options.cert } : {}),
        ...(options.key ? { key: options.key } : {}),
        rejectUnauthorized: true,
        servername: /^\d+\.\d+\.\d+\.\d+$/.test(options.host)
          ? undefined
          : options.host,
        headers,
        timeout: options.timeoutMs ?? 8000,
      },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          if (body.length < 262_144) body += chunk;
        });
        response.on("end", () =>
          resolve({ status: response.statusCode ?? 0, body }),
        );
      },
    );
    request.on("timeout", () => request.destroy(new Error("ETIMEDOUT")));
    request.on("error", (error) => reject(error));
    if (payload !== undefined) request.write(payload);
    request.end();
  });
}

export type PatroniMember = {
  name: string;
  role: "primary" | "replica" | "unknown";
  patroniRole: string;
  state: string;
  timeline: number | null;
  lagBytes: number | null;
};

export type ClusterObservation = {
  checkedAt: string;
  patroniReachable: number;
  leaders: string[];
  members: PatroniMember[];
  etcdHealthy: string[];
  etcdQuorum: boolean;
};

export type ClusterNode = {
  serverId: string;
  address: string;
  memberName: string | null;
  patroniPort: number | null;
  etcdName: string | null;
  etcdClientPort: number | null;
};

export async function observeCluster(
  nodes: ClusterNode[],
  pki: ClusterPki,
  credentials: ClusterCredentials,
): Promise<ClusterObservation> {
  const checkedAt = new Date().toISOString();
  const patroniNodes = nodes.filter(
    (node) => node.memberName && node.patroniPort,
  );
  let rawMembers: Record<string, unknown>[] = [];
  let patroniReachable = 0;
  for (const node of patroniNodes) {
    try {
      const passwords = [
        credentials.restApiPassword,
        ...(credentials.restApiPasswordPrevious
          ? [credentials.restApiPasswordPrevious]
          : []),
      ];
      let response: { status: number; body: string } | null = null;
      for (const password of [...new Set(passwords)]) {
        response = await httpsJson({
          host: node.address,
          port: node.patroniPort ?? 8008,
          method: "GET",
          path: "/cluster",
          ca: pki.caCert,
          username: "patroni",
          password,
          timeoutMs: 4000,
        });
        if (response.status === 200 || response.status !== 401) break;
      }
      if (!response || response.status !== 200) continue;
      patroniReachable += 1;
      const parsed = JSON.parse(response.body) as {
        members?: Record<string, unknown>[];
      };
      if (
        Array.isArray(parsed.members) &&
        parsed.members.length > rawMembers.length
      )
        rawMembers = parsed.members;
    } catch {
      /* node unreachable or DCS unavailable */
    }
  }
  const members: PatroniMember[] = [];
  for (const node of patroniNodes) {
    const raw = rawMembers.find((member) => member.name === node.memberName);
    if (!raw) {
      if (node.memberName)
        members.push({
          name: node.memberName,
          role: "unknown",
          patroniRole: "missing",
          state: "unknown",
          timeline: null,
          lagBytes: null,
        });
      continue;
    }
    const patroniRole = typeof raw.role === "string" ? raw.role : "unknown";
    const role: PatroniMember["role"] =
      patroniRole === "leader"
        ? "primary"
        : ["replica", "sync_standby", "quorum_standby"].includes(patroniRole)
          ? "replica"
          : "unknown";
    const lag =
      typeof raw.lag === "number"
        ? raw.lag
        : typeof raw.lag === "string" && /^\d+$/.test(raw.lag)
          ? Number(raw.lag)
          : null;
    members.push({
      name: String(raw.name ?? node.memberName),
      role,
      patroniRole,
      state: typeof raw.state === "string" ? raw.state : "unknown",
      timeline:
        typeof raw.timeline === "number" && Number.isInteger(raw.timeline)
          ? raw.timeline
          : null,
      lagBytes: lag,
    });
  }
  const leaders = members
    .filter((member) => member.role === "primary")
    .map((member) => member.name);
  const etcdHealthy: string[] = [];
  for (const node of nodes.filter(
    (entry) => entry.etcdName && entry.etcdClientPort,
  )) {
    const nodePki = pki.nodes[node.serverId];
    if (!nodePki) continue;
    try {
      const response = await httpsJson({
        host: node.address,
        port: node.etcdClientPort ?? 2379,
        method: "GET",
        path: "/health",
        ca: pki.caCert,
        cert: nodePki.cert,
        key: nodePki.key,
        timeoutMs: 4000,
      });
      if (response.status === 200) {
        const parsed = JSON.parse(response.body) as {
          health?: string | boolean;
        };
        if (parsed.health === true || parsed.health === "true")
          etcdHealthy.push(node.etcdName ?? node.serverId);
      }
    } catch {
      /* unavailable member */
    }
  }
  const etcdExpected = nodes.filter((node) => node.etcdName).length;
  const etcdQuorum =
    etcdExpected > 0 && etcdHealthy.length >= Math.floor(etcdExpected / 2) + 1;
  return {
    checkedAt,
    patroniReachable,
    leaders,
    members,
    etcdHealthy,
    etcdQuorum,
  };
}

export async function patroniSwitchover(
  node: ClusterNode,
  pki: ClusterPki,
  credentials: ClusterCredentials,
  leader: string,
  candidate: string,
) {
  return httpsJson({
    host: node.address,
    port: node.patroniPort ?? 8008,
    method: "POST",
    path: "/switchover",
    ca: pki.caCert,
    username: "patroni",
    password: credentials.restApiPassword,
    body: { leader, candidate },
    timeoutMs: 45_000,
  });
}

export async function patroniRestart(
  node: ClusterNode,
  pki: ClusterPki,
  credentials: ClusterCredentials,
) {
  return httpsJson({
    host: node.address,
    port: node.patroniPort ?? 8008,
    method: "POST",
    path: "/restart",
    ca: pki.caCert,
    username: "patroni",
    password: credentials.restApiPassword,
    body: {},
    timeoutMs: 45_000,
  });
}

export async function patroniGetConfig(
  node: ClusterNode,
  pki: ClusterPki,
  credentials: ClusterCredentials,
) {
  return httpsJson({
    host: node.address,
    port: node.patroniPort ?? 8008,
    method: "GET",
    path: "/config",
    ca: pki.caCert,
    username: "patroni",
    password: credentials.restApiPassword,
    timeoutMs: 10_000,
  });
}

export async function patroniPatchConfig(
  node: ClusterNode,
  pki: ClusterPki,
  credentials: ClusterCredentials,
  body: Record<string, unknown>,
) {
  return httpsJson({
    host: node.address,
    port: node.patroniPort ?? 8008,
    method: "PATCH",
    path: "/config",
    ca: pki.caCert,
    username: "patroni",
    password: credentials.restApiPassword,
    body,
    timeoutMs: 20_000,
  });
}

export async function patroniReload(
  node: ClusterNode,
  pki: ClusterPki,
  credentials: ClusterCredentials,
) {
  return httpsJson({
    host: node.address,
    port: node.patroniPort ?? 8008,
    method: "POST",
    path: "/reload",
    ca: pki.caCert,
    username: "patroni",
    password: credentials.restApiPassword,
    body: {},
    timeoutMs: 20_000,
  });
}
