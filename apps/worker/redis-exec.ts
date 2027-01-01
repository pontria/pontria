import { createHash, randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import {
  formatRedisTunableValue,
  redisClusterDesired,
  redisDataTunables,
  redisSentinelTunables,
  redisTuningSchema,
} from "@ha-manager/contracts";
import { type database, Prisma, resolveSecret } from "@ha-manager/db";
import { redisImage } from "@ha-manager/ssh-executor";
import type { z } from "zod";
import { type ClusterSshRequest, executeClusterSshRequest } from "./executor";
import type { ClusterPki } from "./patroni";
import {
  observeRedisCluster,
  type RedisClusterCredentials,
  type RedisNode,
  type RedisObservation,
  redisAdminCommand,
  redisSentinelCommand,
  sentinelFailover,
} from "./redis";
import { aclFileLine } from "./redis-acl";

type Db = Awaited<ReturnType<typeof database>>;
type Operation = Awaited<ReturnType<typeof loadOperation>>;
type Step = Operation["steps"][number];
type Outcome = "continue" | "stop";

function loadOperation(db: Db, id: string) {
  return db.operation.findUniqueOrThrow({
    where: { id },
    include: { steps: { orderBy: { sequence: "asc" } } },
  });
}

function json<T>(value: T) {
  return JSON.parse(JSON.stringify(value));
}

export type RedisRunnerHooks = {
  renewLease: () => Promise<boolean>;
  failStep: (
    step: Step,
    code: string,
    message: string,
    state?: "failed" | "blocked" | "waiting_connection",
  ) => Promise<Outcome>;
};

function project(clusterId: string) {
  return `ha-rd-${clusterId.replaceAll("-", "").slice(0, 12)}`;
}

function eventRow(
  operation: { workspaceId: string; id: string },
  type: string,
  payload: Record<string, unknown>,
) {
  return {
    workspaceId: operation.workspaceId,
    operationId: operation.id,
    type,
    payload: json(payload),
  };
}

function quote(value: string) {
  return JSON.stringify(value);
}

function aclHash(password: string) {
  return createHash("sha256").update(password).digest("hex");
}

export type RedisContext = {
  id: string;
  workspaceId: string;
  desired: z.infer<typeof redisClusterDesired>;
  pki: ClusterPki;
  credentials: RedisClusterCredentials;
  nodes: RedisNode[];
  servers: Map<string, { address: string; ip: string }>;
  aclUsers: {
    username: string;
    policy: "read_only" | "read_write" | "write_only";
    keyPattern: string;
    password: string;
  }[];
};

export async function isRedisCluster(db: Db, clusterId: string) {
  const cluster = await db.cluster.findUnique({
    where: { id: clusterId },
    select: { engine: true },
  });
  return cluster?.engine === "redis";
}

export async function loadRedisContext(
  db: Db,
  clusterId: string,
  options?: { desired?: z.infer<typeof redisClusterDesired> },
): Promise<RedisContext | null> {
  const cluster = await db.cluster.findUnique({
    where: { id: clusterId },
    include: { members: true, consensus: true },
  });
  if (!cluster?.pkiSecretId || !cluster.credentialsSecretId) return null;
  const desired = options?.desired
    ? { success: true as const, data: options.desired }
    : redisClusterDesired.safeParse(cluster.desiredSpec);
  if (!desired.success) return null;
  const pkiBuffer = await resolveSecret(
    cluster.workspaceId,
    cluster.pkiSecretId,
  );
  const credentialsBuffer = await resolveSecret(
    cluster.workspaceId,
    cluster.credentialsSecretId,
  );
  if (!pkiBuffer || !credentialsBuffer) return null;
  try {
    const pki = JSON.parse(pkiBuffer.toString("utf8")) as ClusterPki;
    const credentials = JSON.parse(
      credentialsBuffer.toString("utf8"),
    ) as RedisClusterCredentials;
    const serverIds = new Set([
      ...desired.data.placement.map((member) => member.serverId),
      ...desired.data.consensus.map((member) => member.serverId),
    ]);
    const servers = await db.server.findMany({
      where: { workspaceId: cluster.workspaceId, id: { in: [...serverIds] } },
      include: { sshConnection: true },
    });
    const identifiers = new Map<string, { address: string; ip: string }>();
    for (const server of servers) {
      const address = server.sshConnection?.address ?? server.id;
      let ip = address;
      try {
        const resolved = await lookup(address, { family: 4 });
        ip = resolved.address;
      } catch {
        /* address is already an IP */
      }
      identifiers.set(server.id, { address, ip });
    }
    const nodes: RedisNode[] = [];
    for (const serverId of serverIds) {
      const placement = desired.data.placement.find(
        (member) => member.serverId === serverId,
      );
      const consensus = desired.data.consensus.find(
        (member) => member.serverId === serverId,
      );
      nodes.push({
        serverId,
        address: identifiers.get(serverId)?.address ?? serverId,
        ip:
          identifiers.get(serverId)?.ip ??
          identifiers.get(serverId)?.address ??
          serverId,
        memberName: placement?.memberName ?? null,
        dataPort: placement?.dataPort ?? null,
        sentinelName: consensus?.name ?? null,
        sentinelPort: consensus?.sentinelPort ?? null,
      });
    }
    const aclRows = await db.redisAcl.findMany({
      where: { clusterId: cluster.id, status: "active" },
    });
    const aclUsers: RedisContext["aclUsers"] = [];
    for (const row of aclRows) {
      if (!row.secretId) continue;
      if (!["read_only", "read_write", "write_only"].includes(row.policy))
        continue;
      const secret = await resolveSecret(cluster.workspaceId, row.secretId);
      if (!secret) continue;
      aclUsers.push({
        username: row.username,
        policy: row.policy as RedisContext["aclUsers"][number]["policy"],
        keyPattern: row.keyPattern,
        password: secret.toString("utf8"),
      });
      secret.fill(0);
    }
    return {
      id: cluster.id,
      workspaceId: cluster.workspaceId,
      desired: desired.data,
      pki,
      credentials,
      nodes,
      servers: identifiers,
      aclUsers,
    };
  } finally {
    pkiBuffer.fill(0);
    credentialsBuffer.fill(0);
  }
}

function customRedisParameters(context: RedisContext) {
  const parsed = redisTuningSchema.safeParse(context.desired.tuning);
  const tuning = parsed.success ? parsed.data.redis : undefined;
  if (!tuning) return {} as Record<string, string>;
  return Object.fromEntries(
    Object.entries(tuning)
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => [
        name,
        formatRedisTunableValue(value as string | number | boolean),
      ]),
  );
}

function sentinelTuning(context: RedisContext) {
  const parsed = redisTuningSchema.safeParse(context.desired.tuning);
  const tuning = parsed.success ? parsed.data.sentinel : undefined;
  return Object.fromEntries(
    Object.entries(redisSentinelTunables).map(([name, meta]) => [
      name,
      (tuning as Record<string, unknown> | undefined)?.[name] ?? meta.default,
    ]),
  );
}

function buildRedisConf(
  context: RedisContext,
  member: z.infer<typeof redisClusterDesired>["placement"][number],
  address: string,
) {
  const desired = context.desired;
  const credentials = context.credentials;
  const primaryMember = desired.placement.find(
    (entry) => entry.memberName === desired.initialPrimaryHint,
  );
  const primaryIp =
    context.servers.get(primaryMember?.serverId ?? "")?.ip ?? "";
  const persistence = desired.persistence;
  const lines = [
    "port 0",
    `tls-port ${member.dataPort}`,
    "tls-cert-file /pki/node.crt",
    "tls-key-file /pki/node.key",
    "tls-ca-cert-file /pki/ca.crt",
    "tls-auth-clients yes",
    "tls-replication yes",
    "bind 0.0.0.0",
    "protected-mode yes",
    "daemonize no",
    "dir /data",
    "aclfile /data/users.acl",
    "dbfilename dump.rdb",
    `appendonly ${persistence.aof ? "yes" : "no"}`,
    ...(persistence.aof
      ? [`appendfsync ${persistence.appendfsync}`, "aof-use-rdb-preamble yes"]
      : []),
    ...(persistence.rdb ? ['save "3600 1 300 100 60 10000"'] : ['save ""']),
    `maxmemory ${desired.resources.maxmemoryMiB * 1024 * 1024}`,
    `maxmemory-policy ${desired.evictionPolicy}`,
    `min-replicas-to-write ${desired.writeSafety.minReplicasToWrite}`,
    `min-replicas-max-lag ${desired.writeSafety.minReplicasMaxLagSeconds}`,
    "replica-read-only yes",
    "masteruser replica",
    `masterauth ${quote(credentials.replicaPassword)}`,
    `replica-announce-ip ${address}`,
    `replica-announce-port ${member.dataPort}`,
    "loglevel notice",
    ...Object.entries(customRedisParameters(context)).map(
      ([name, value]) => `${name} ${value}`,
    ),
    ...(member.memberName === desired.initialPrimaryHint
      ? []
      : [
          `replicaof ${primaryIp} ${primaryMember?.dataPort ?? member.dataPort}`,
        ]),
    "",
  ];
  return lines.join("\n");
}

function buildAcl(context: RedisContext) {
  const desired = context.desired;
  const credentials = context.credentials;
  return [
    "user default off",
    `user admin on #${aclHash(credentials.adminPassword)} ~* &* +@all`,
    `user replica on #${aclHash(credentials.replicaPassword)} ~* &* +@connection +@read +psync +replconf +ping +info +role`,
    `user sentinel on #${aclHash(credentials.sentinelPassword)} ~* &* +@connection +@read +@pubsub +ping +info +role +publish +subscribe +replicaof +slaveof`,
    `user ${desired.clientUser} on #${aclHash(credentials.clientPassword)} ~* &* +@all -@dangerous -flushall -flushdb -swapdb -config -shutdown -acl -debug -monitor -module -failover -replicaof -slaveof`,
    ...context.aclUsers.map((entry) =>
      aclFileLine({
        username: entry.username,
        policy: entry.policy,
        keyPattern: entry.keyPattern,
        password: entry.password,
      }),
    ),
    "",
  ].join("\n");
}

function buildSentinelConf(context: RedisContext, port: number) {
  const desired = context.desired;
  const credentials = context.credentials;
  const primaryMember = desired.placement.find(
    (entry) => entry.memberName === desired.initialPrimaryHint,
  );
  const primaryIp =
    context.servers.get(primaryMember?.serverId ?? "")?.ip ?? "";
  const sentinelValues = sentinelTuning(context);
  return [
    "port 0",
    `tls-port ${port}`,
    "tls-cert-file /pki/node.crt",
    "tls-key-file /pki/node.key",
    "tls-ca-cert-file /pki/ca.crt",
    "tls-auth-clients yes",
    "tls-replication yes",
    "bind 0.0.0.0",
    "protected-mode yes",
    "daemonize no",
    "dir /data",
    `sentinel monitor ${desired.masterSet} ${primaryIp} ${primaryMember?.dataPort ?? 6379} ${desired.failover.quorum}`,
    `sentinel auth-user ${desired.masterSet} sentinel`,
    `sentinel auth-pass ${desired.masterSet} ${credentials.sentinelPassword}`,
    `sentinel down-after-milliseconds ${desired.masterSet} ${sentinelValues["down-after-milliseconds"]}`,
    `sentinel parallel-syncs ${desired.masterSet} ${sentinelValues["parallel-syncs"]}`,
    `sentinel failover-timeout ${desired.masterSet} ${sentinelValues["failover-timeout"]}`,
    "sentinel deny-scripts-reconfig yes",
    `requirepass ${credentials.sentinelNodePassword}`,
    `sentinel sentinel-pass ${credentials.sentinelNodePassword}`,
    "loglevel notice",
    "",
  ].join("\n");
}

function redisHasSharedHosts(context: RedisContext) {
  const addresses = context.nodes.map(
    (node) => context.servers.get(node.serverId)?.ip ?? node.ip,
  );
  return new Set(addresses).size < addresses.length;
}

export function buildRedisClusterFiles(
  context: RedisContext,
  serverId: string,
): Record<string, string> {
  const address = context.servers.get(serverId)?.ip ?? serverId;
  const placement = context.desired.placement.find(
    (member) => member.serverId === serverId,
  );
  const consensus = context.desired.consensus.find(
    (member) => member.serverId === serverId,
  );
  const nodePki = context.pki.nodes[serverId];
  if (!nodePki) throw new Error("Missing node certificate");
  const projectName = project(context.id);
  const nodeName = placement?.memberName ?? consensus?.name ?? serverId;
  const composeProject = redisHasSharedHosts(context)
    ? `${projectName}-${nodeName}`
    : projectName;
  const services: string[] = [];
  const volumeLines: string[] = [];
  if (placement) {
    const dataVolume = `${projectName}-${placement.memberName}-data`;
    services.push(`  redis:
    image: ${quote(redisImage)}
    container_name: ${quote(`${composeProject}-redis`)}
    restart: unless-stopped
    network_mode: host
    command: ["/bin/sh", "-lc", "set -e; if [ ! -f /data/redis.conf ]; then cp /configs/redis.conf /data/redis.conf; chmod 600 /data/redis.conf; fi; if [ ! -f /data/users.acl ]; then cp /configs/users.acl /data/users.acl; chmod 600 /data/users.acl; fi; exec redis-server /data/redis.conf"]
    volumes:
      - "./configs:/configs:ro"
      - "./pki:/pki:ro"
      - "data:/data"
`);
    volumeLines.push(`  data:
    name: ${quote(dataVolume)}`);
  }
  if (consensus) {
    const sentinelVolume = `${projectName}-${consensus.name}-sentinel`;
    services.push(`  sentinel:
    image: ${quote(redisImage)}
    container_name: ${quote(`${composeProject}-sentinel`)}
    restart: unless-stopped
    network_mode: host
    command: ${JSON.stringify([
      "/bin/sh",
      "-lc",
      `set -e
if [ ! -f /data/sentinel.conf ]; then
  cp /configs/sentinel.conf /data/sentinel.conf
else
  if grep -q '^requirepass ' /configs/sentinel.conf && grep -q '^sentinel sentinel-pass ' /configs/sentinel.conf; then
    awk '
      FILENAME == "/configs/sentinel.conf" {
        if ($$1 == "requirepass") req = $$2
        else if ($$1 == "sentinel" && $$2 == "sentinel-pass") spass = $$3
        next
      }
      $$1 == "requirepass" { print "requirepass " req; r = 1; next }
      $$1 == "sentinel" && $$2 == "sentinel-pass" { print "sentinel sentinel-pass " spass; s = 1; next }
      { print }
      END { if (!r) print "requirepass " req; if (!s) print "sentinel sentinel-pass " spass }
    ' /configs/sentinel.conf /data/sentinel.conf > /data/sentinel.conf.tmp
    mv /data/sentinel.conf.tmp /data/sentinel.conf
  fi
fi
chmod 600 /data/sentinel.conf
exec redis-server /data/sentinel.conf --sentinel`,
    ])}
    volumes:
      - "./configs:/configs:ro"
      - "./pki:/pki:ro"
      - "sentinel-data:/data"
`);
    volumeLines.push(`  sentinel-data:
    name: ${quote(sentinelVolume)}`);
  }
  const files: Record<string, string> = {
    "compose.yml": `services:
${services.join("")}volumes:
${volumeLines.join("\n")}
`,
    "pki/ca.crt": context.pki.caCert,
    "pki/node.crt": nodePki.cert,
    "pki/node.key": nodePki.key,
  };
  if (placement) {
    files["configs/redis.conf"] = buildRedisConf(context, placement, address);
    files["configs/users.acl"] = buildAcl(context);
  }
  if (consensus) {
    files["configs/sentinel.conf"] = buildSentinelConf(
      context,
      consensus.sentinelPort,
    );
  }
  return files;
}

export function redisFileMetadata(files: Record<string, string>) {
  const modes: Record<string, "0600" | "0644"> = {
    "compose.yml": "0644",
    "configs/patroni.yml": "0600",
    "configs/redis.conf": "0600",
    "configs/users.acl": "0600",
    "configs/sentinel.conf": "0600",
    "pki/ca.crt": "0644",
    "pki/node.crt": "0644",
    "pki/node.key": "0600",
  };
  return Object.entries(files)
    .filter(([path]) => path in modes)
    .map(([path, content]) => ({
      path,
      mode: modes[path] ?? "0600",
      sha256: createHash("sha256").update(content).digest("hex"),
    }));
}

function healthyRedisObservation(
  desired: z.infer<typeof redisClusterDesired>,
  observation: RedisObservation,
) {
  const replicas = desired.placement.filter(
    (member) => member.memberName !== observation.leaderName,
  );
  return (
    observation.leaders.length === 1 &&
    observation.sentinelQuorum &&
    observation.sentinelHealthy.length === desired.consensus.length &&
    observation.sentinelAgreement >= desired.failover.quorum &&
    observation.members.length === desired.placement.length &&
    observation.members.every(
      (member) =>
        member.role === "primary" ||
        (member.role === "replica" && member.state === "streaming"),
    ) &&
    replicas.length === desired.placement.length - 1 &&
    observation.members.filter((member) => member.role === "primary").length ===
      1
  );
}

async function persistRedisObservation(
  db: Db,
  clusterId: string,
  context: RedisContext,
  observation: RedisObservation,
) {
  const now = new Date(observation.checkedAt);
  const cluster = await db.cluster.findUnique({
    where: { id: clusterId },
    include: { members: true, consensus: true },
  });
  if (!cluster) return;
  const desired = context.desired;
  const primaryHealthy = observation.leaders.length === 1;
  const allMembersKnown = desired.placement.every((member) =>
    observation.members.some(
      (observed) =>
        observed.name === member.memberName && observed.role !== "unknown",
    ),
  );
  const allReplicasStreaming = desired.placement.every((member) => {
    if (member.memberName === observation.leaderName) return true;
    const observed = observation.members.find(
      (entry) => entry.name === member.memberName,
    );
    return observed?.role === "replica" && observed.state === "streaming";
  });
  const allSentinelsHealthy =
    observation.sentinelHealthy.length === desired.consensus.length &&
    observation.sentinelAgreement === desired.consensus.length;
  const anyDataReachable = observation.members.some(
    (member) => member.role !== "unknown",
  );
  let health: "healthy" | "degraded" | "unhealthy" | "unknown";
  if (!anyDataReachable && observation.sentinelReachable === 0)
    health = "unknown";
  else if (!primaryHealthy || !observation.sentinelQuorum) health = "unhealthy";
  else if (allMembersKnown && allReplicasStreaming && allSentinelsHealthy)
    health = "healthy";
  else health = "degraded";
  const status =
    primaryHealthy && observation.sentinelQuorum
      ? "ready"
      : anyDataReachable || observation.sentinelReachable > 0
        ? "degraded"
        : cluster.status;
  const observed = {
    checkedAt: observation.checkedAt,
    engine: "redis",
    masterSet: desired.masterSet,
    leaderName: observation.leaderName,
    leaders: observation.leaders,
    masterAddress: observation.masterAddress,
    sentinelHealthy: observation.sentinelHealthy,
    sentinelExpected: desired.consensus.length,
    sentinelReachable: observation.sentinelReachable,
    sentinelAgreement: observation.sentinelAgreement,
    sentinelQuorum: observation.sentinelQuorum,
    replication: "asynchronous",
    evictionPolicy: desired.evictionPolicy,
    maxmemoryMiB: desired.resources.maxmemoryMiB,
    minReplicasToWrite: desired.writeSafety.minReplicasToWrite,
    minReplicasMaxLagSeconds: desired.writeSafety.minReplicasMaxLagSeconds,
    health,
    members: observation.members,
  };
  await db.$transaction(async (tx) => {
    await tx.cluster.update({
      where: { id: clusterId },
      data: {
        status,
        health,
        observed: json(observed),
        ...(primaryHealthy && observation.sentinelQuorum
          ? { observedGeneration: cluster.generation }
          : {}),
        updatedAt: now,
      },
    });
    for (const member of desired.placement) {
      const observedMember = observation.members.find(
        (entry) => entry.name === member.memberName,
      );
      await tx.clusterMember.updateMany({
        where: { clusterId, stableMemberName: member.memberName },
        data: {
          actualRole: observedMember?.role ?? "unknown",
          state: observedMember?.state ?? "unknown",
          timeline: null,
          lagBytes: observedMember?.lagBytes ?? null,
          observed: json(observedMember ?? { role: "unknown" }),
          lastObservedAt: now,
        },
      });
    }
    for (const member of desired.consensus) {
      const healthy = observation.sentinelHealthy.includes(member.name);
      await tx.consensusMember.updateMany({
        where: { clusterId, configuredName: member.name },
        data: {
          state: healthy ? "healthy" : "unhealthy",
          observed: json({
            healthy,
            sentinelQuorum: observation.sentinelQuorum,
            sentinelAgreement: observation.sentinelAgreement,
          }),
          lastObservedAt: now,
        },
      });
    }
  });
}

async function reconcileRedisState(
  db: Db,
  clusterId: string,
  context: RedisContext,
  observation: RedisObservation,
) {
  let reconciled = 0;
  const current = await db.cluster.findUnique({
    where: { id: clusterId },
    include: { members: true },
  });
  const priorRoles = new Map(
    (current?.members ?? []).map((member) => [
      member.stableMemberName,
      member.actualRole,
    ]),
  );
  // A returning former primary must not remain a second master when Sentinels
  // have a quorum and a single agreed master. Reconfigure only the orphan master
  // through the native REPLICAOF command, then persist the role.
  if (
    observation.leaders.length > 1 &&
    observation.sentinelQuorum &&
    observation.sentinelAgreement >= context.desired.failover.quorum &&
    observation.masterAddress
  ) {
    const [masterIp, masterPort] =
      context.desired.placement.length > 0
        ? observation.masterAddress.split(":")
        : ["", ""];
    const designated = context.nodes.find(
      (node) =>
        node.memberName &&
        node.ip === masterIp &&
        String(node.dataPort) === masterPort,
    );
    const designatedObservation = designated?.memberName
      ? observation.members.find(
          (member) => member.name === designated.memberName,
        )
      : null;
    if (designated && designatedObservation?.role === "primary") {
      for (const node of context.nodes) {
        if (!node.memberName || node.memberName === designated.memberName)
          continue;
        const member = observation.members.find(
          (entry) => entry.name === node.memberName,
        );
        if (member?.role !== "primary") continue;
        try {
          await redisAdminCommand(node, context.pki, context.credentials, [
            "REPLICAOF",
            masterIp ?? "",
            masterPort ?? "",
          ]);
          await redisAdminCommand(node, context.pki, context.credentials, [
            "CONFIG",
            "REWRITE",
          ]);
          reconciled += 1;
        } catch {
          /* leave observation explicit; next poll inspects again */
        }
      }
    }
  }
  // Persist any role change made by Sentinel so a container restart follows it.
  for (const node of context.nodes) {
    if (!node.memberName) continue;
    const member = observation.members.find(
      (entry) => entry.name === node.memberName,
    );
    if (!member || member.role === "unknown") continue;
    const previous = priorRoles.get(node.memberName);
    if (previous && previous !== member.role) {
      try {
        await redisAdminCommand(node, context.pki, context.credentials, [
          "CONFIG",
          "REWRITE",
        ]);
      } catch {
        /* persistence retried on next role comparison */
      }
    }
  }
  return reconciled;
}

export async function observeRedisById(db: Db, clusterId: string) {
  const context = await loadRedisContext(db, clusterId);
  if (!context) return null;
  let observation = await observeRedisCluster(
    context.nodes,
    context.pki,
    context.credentials,
    context.desired.masterSet,
    context.desired.failover.quorum,
  );
  const reconciled = await reconcileRedisState(
    db,
    clusterId,
    context,
    observation,
  );
  if (reconciled > 0) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    observation = await observeRedisCluster(
      context.nodes,
      context.pki,
      context.credentials,
      context.desired.masterSet,
      context.desired.failover.quorum,
    );
  }
  await persistRedisObservation(db, clusterId, context, observation);
  return observation;
}

export async function observeRedisClusters(db: Db) {
  const clusters = await db.cluster.findMany({
    where: {
      engine: "redis",
      status: { in: ["provisioning", "ready", "degraded"] },
    },
    select: { id: true },
    take: 20,
  });
  for (const cluster of clusters) {
    await observeRedisById(db, cluster.id).catch(() => null);
  }
}

async function markStepRunning(db: Db, operation: Operation, step: Step) {
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.operationStep.update({
      where: { id: step.id },
      data: {
        state: "running",
        attempt: { increment: 1 },
        startedAt: step.startedAt ?? now,
        lastError: Prisma.DbNull,
      },
    });
    await tx.event.create({
      data: eventRow(operation, "step.started", {
        step: step.stableKey,
        action: step.action,
        attempt: step.attempt + 1,
      }),
    });
  });
}

async function finishStep(db: Db, operation: Operation, step: Step) {
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.operationStep.update({
      where: { id: step.id },
      data: { state: "succeeded", finishedAt: now, lastError: Prisma.DbNull },
    });
    await tx.event.create({
      data: eventRow(operation, "step.succeeded", {
        step: step.stableKey,
        action: step.action,
      }),
    });
  });
}

async function recheckRedisHosts(
  db: Db,
  clusterId: string,
  context: RedisContext,
) {
  const servers = await db.server.findMany({
    where: { id: { in: context.nodes.map((node) => node.serverId) } },
    include: {
      sshConnection: true,
      observations: { orderBy: { checkedAt: "desc" }, take: 1 },
    },
  });
  const byId = new Map(servers.map((server) => [server.id, server]));
  const observationSchema = {
    safeParse: (value: unknown) => {
      if (!value || typeof value !== "object")
        return { success: false as const };
      const candidate = value as {
        ssh?: unknown;
        sftp?: unknown;
        code?: unknown;
        facts?: { docker?: unknown; composeVersion?: unknown };
      };
      const success =
        candidate.ssh === "connected" &&
        candidate.sftp === "verified" &&
        candidate.code === null &&
        candidate.facts?.docker === "available" &&
        typeof candidate.facts.composeVersion === "string" &&
        candidate.facts.composeVersion.length > 0;
      return { success };
    },
  };
  for (const node of context.nodes) {
    const server = byId.get(node.serverId);
    if (!server?.sshConnection?.verifiedAt || server.sshConnection.disabledAt)
      return {
        ok: false as const,
        code: "E_SSH_AUTH",
        message:
          "A Redis cluster server no longer has a verified SSH connection.",
      };
    const observation = server.observations[0];
    if (!observation || observation.expiresAt.getTime() <= Date.now())
      return {
        ok: false as const,
        code: "E_STALE_PLAN",
        message: "Stale SSH observation on a Redis cluster server.",
      };
    if (!observationSchema.safeParse(observation.outcome).success)
      return {
        ok: false as const,
        code: "E_PREFLIGHT_INVALID",
        message: "Docker Engine and Compose must be available.",
      };
  }
  const reservations = await db.portReservation.findMany({
    where: { instanceId: clusterId, state: "reserved" },
    select: { serverId: true, port: true },
  });
  const required = [
    ...context.desired.placement.map((member) => ({
      serverId: member.serverId,
      port: member.dataPort,
    })),
    ...context.desired.consensus.map((member) => ({
      serverId: member.serverId,
      port: member.sentinelPort,
    })),
  ];
  for (const entry of required) {
    if (
      !reservations.some(
        (reservation) =>
          reservation.serverId === entry.serverId &&
          reservation.port === entry.port,
      )
    )
      return {
        ok: false as const,
        code: "E_PORT_CONFLICT",
        message: "Redis cluster port reservation missing.",
      };
  }
  return { ok: true as const };
}

async function runRedisRemoteStep(
  db: Db,
  operation: Operation,
  step: Step,
  hooks: RedisRunnerHooks,
  serverId: string,
  build: (actionId: string) => {
    request: ClusterSshRequest;
    options?: { files?: Record<string, string | Buffer> };
  },
  mutation: boolean,
): Promise<Outcome> {
  const now = new Date();
  const actionId = step.remoteActionId ?? randomUUID();
  const prepared = await db.$transaction(async (tx) => {
    if (step.remoteActionId) {
      const existing = await tx.remoteAction.findUnique({
        where: { id: step.remoteActionId },
      });
      if (existing)
        return tx.remoteAction.update({
          where: { id: existing.id },
          data: {
            state: "running",
            startedAt: now,
            finishedAt: null,
            fencingToken: operation.fencingToken,
            generation: operation.resourceGeneration,
            specHash: step.specHash,
          },
        });
    }
    const created = await tx.remoteAction.create({
      data: {
        id: actionId,
        workspaceId: operation.workspaceId,
        serverId,
        operationId: operation.id,
        stepId: step.id,
        actionKind: step.action,
        generation: operation.resourceGeneration,
        fencingToken: operation.fencingToken,
        specHash: step.specHash,
        requestId: randomUUID(),
        state: "running",
        startedAt: now,
      },
    });
    await tx.operationStep.update({
      where: { id: step.id },
      data: {
        remoteActionId: actionId,
        state: "running",
        attempt: { increment: 1 },
        startedAt: step.startedAt ?? now,
        lastError: Prisma.DbNull,
      },
    });
    await tx.event.create({
      data: eventRow(operation, "step.started", {
        step: step.stableKey,
        action: step.action,
        attempt: step.attempt + 1,
        actionId,
      }),
    });
    return created;
  });
  if (!(await hooks.renewLease())) return "stop";
  const built = build(prepared.id);
  const result = await executeClusterSshRequest(
    db,
    serverId,
    built.request,
    built.options,
  );
  const finishedAt = new Date();
  if (result.state === "confirmed") {
    if (!(await hooks.renewLease())) return "stop";
    await db.$transaction(async (tx) => {
      await tx.remoteAction.update({
        where: { id: prepared.id },
        data: {
          state: "confirmed",
          finishedAt,
          evidenceRef: result.proof.evidenceId,
          result: json(result),
        },
      });
      await tx.operationStep.update({
        where: { id: step.id },
        data: { state: "succeeded", finishedAt, lastError: Prisma.DbNull },
      });
      await tx.event.create({
        data: eventRow(operation, "step.succeeded", {
          step: step.stableKey,
          action: step.action,
          details: result.proof.details ?? {},
        }),
      });
    });
    return "continue";
  }
  if (result.state === "failed") {
    await db.remoteAction.update({
      where: { id: prepared.id },
      data: {
        state: "failed",
        finishedAt,
        exitStatus: result.code,
        result: json(result),
      },
    });
    const definitive =
      !mutation ||
      [
        "E_DRIFT",
        "E_CONFLICT",
        "E_NOT_FOUND",
        "E_STALE_PLAN",
        "E_PORT_CONFLICT",
        "E_PREFLIGHT_INVALID",
        "E_SSH_AUTH",
        "E_SSH_HOST_KEY_CHANGED",
        "E_SSH_HOST_KEY_UNKNOWN",
        "E_UNSUPPORTED",
      ].includes(result.code);
    if (definitive)
      return hooks.failStep(
        step,
        result.code,
        result.code === "E_UNSUPPORTED"
          ? "Docker Compose could not start the Redis services on the server. Check images, ports, and configuration, then retry installation."
          : "The remote Redis cluster action failed.",
      );
    await db.$transaction(async (tx) => {
      await tx.remoteAction.update({
        where: { id: prepared.id },
        data: {
          state: "unknown",
          result: json({
            state: "unknown",
            durationMs: result.durationMs,
            code: "E_REMOTE_UNKNOWN",
            details: { reason: "cluster_mutation_requires_inspection" },
          }),
        },
      });
      await tx.operationStep.update({
        where: { id: step.id },
        data: {
          state: "unknown",
          lastError: json({
            code: result.code,
            message: "Inspection required.",
          }),
        },
      });
      await tx.operation.update({
        where: { id: operation.id },
        data: {
          state: "blocked",
          errorCode: "E_REMOTE_UNKNOWN",
          errorMessage:
            "Uncertain Redis result. Read-only inspection required.",
          ownerLease: null,
          leaseUntil: new Date(Date.now() + 2500),
          updatedAt: finishedAt,
        },
      });
      await tx.event.create({
        data: eventRow(operation, "step.unknown", {
          step: step.stableKey,
          action: step.action,
          code: result.code,
        }),
      });
    });
    return "stop";
  }
  await db.$transaction(async (tx) => {
    await tx.remoteAction.update({
      where: { id: prepared.id },
      data: {
        state: "unknown",
        finishedAt,
        exitStatus: result.code,
        result: json(result),
      },
    });
    await tx.operationStep.update({
      where: { id: step.id },
      data: {
        state: "unknown",
        lastError: json({
          code: result.code,
          message: "Uncertain Redis result.",
        }),
      },
    });
    await tx.operation.update({
      where: { id: operation.id },
      data: {
        state: "blocked",
        errorCode: "E_REMOTE_UNKNOWN",
        errorMessage: "Uncertain Redis result. Read-only inspection required.",
        ownerLease: null,
        leaseUntil: new Date(Date.now() + 2500),
        updatedAt: finishedAt,
      },
    });
    await tx.event.create({
      data: eventRow(operation, "step.unknown", {
        step: step.stableKey,
        action: step.action,
        code: result.code,
      }),
    });
  });
  return "stop";
}

async function waitForRedisObservation(
  db: Db,
  clusterId: string,
  context: RedisContext,
  hooks: RedisRunnerHooks,
  predicate: (observation: RedisObservation) => boolean,
  timeoutMs: number,
) {
  const deadline = Date.now() + timeoutMs;
  let last: RedisObservation | null = null;
  while (Date.now() < deadline) {
    if (!(await hooks.renewLease())) return null;
    last = await observeRedisCluster(
      context.nodes,
      context.pki,
      context.credentials,
      context.desired.masterSet,
      context.desired.failover.quorum,
    );
    await persistRedisObservation(db, clusterId, context, last);
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return last;
}

export async function executeRedisClusterStep(
  db: Db,
  operation: Operation,
  step: Step,
  hooks: RedisRunnerHooks,
): Promise<Outcome> {
  if (!operation.resourceId)
    return hooks.failStep(step, "E_INVALID_REQUEST", "Cluster missing.");
  const clusterId = operation.resourceId;
  const context = await loadRedisContext(db, clusterId);
  if (!context)
    return hooks.failStep(
      step,
      "E_NOT_FOUND",
      "Redis cluster specification or secrets not found.",
    );
  if (step.action === "clusterConfig") {
    await markStepRunning(db, operation, step);
    if (!(await hooks.renewLease())) return "stop";
    const tuning = context.desired.tuning ?? {};
    const dataNodes = context.nodes.filter(
      (node) => node.memberName && node.dataPort,
    );
    const sentinelNodes = context.nodes.filter(
      (node) => node.sentinelName && node.sentinelPort,
    );
    try {
      for (const node of dataNodes) {
        for (const [name, meta] of Object.entries(redisDataTunables)) {
          const value =
            (tuning.redis as Record<string, unknown> | undefined)?.[name] ??
            meta.default;
          await redisAdminCommand(node, context.pki, context.credentials, [
            "CONFIG",
            "SET",
            name,
            formatRedisTunableValue(value as string | number | boolean),
          ]);
        }
        await redisAdminCommand(node, context.pki, context.credentials, [
          "CONFIG",
          "REWRITE",
        ]);
      }
      for (const node of sentinelNodes) {
        for (const [name, meta] of Object.entries(redisSentinelTunables)) {
          const value =
            (tuning.sentinel as Record<string, unknown> | undefined)?.[name] ??
            meta.default;
          await redisSentinelCommand(
            node,
            context.pki,
            context.credentials.sentinelNodePassword,
            ["SENTINEL", "SET", context.desired.masterSet, name, String(value)],
          );
        }
        await redisSentinelCommand(
          node,
          context.pki,
          context.credentials.sentinelNodePassword,
          ["SENTINEL", "FLUSHCONFIG"],
        );
      }
    } catch {
      return hooks.failStep(
        step,
        "E_UNSUPPORTED",
        "Applying the Redis configuration failed on a node. Check cluster status and retry plan preparation.",
      );
    }
    await finishStep(db, operation, step);
    return "continue";
  }
  if (step.action === "clusterReload")
    return hooks.failStep(
      step,
      "E_UNSUPPORTED",
      "Configuration reload is PostgreSQL-specific; Redis settings are applied live.",
    );
  if (
    ["clusterStage", "clusterValidate", "clusterApply"].includes(step.action)
  ) {
    if (["clusterStage", "clusterApply"].includes(step.action)) {
      const check = await recheckRedisHosts(db, clusterId, context);
      if (!check.ok) return hooks.failStep(step, check.code, check.message);
    }
    const serverId = step.stableKey.split(":")[1] ?? "";
    const node = context.nodes.find((entry) => entry.serverId === serverId);
    if (!node)
      return hooks.failStep(
        step,
        "E_INVALID_REQUEST",
        "Invalid Redis cluster target server.",
      );
    const artifact = await db.configArtifact.findFirst({
      where: { operationId: operation.id, serviceId: clusterId },
      orderBy: { createdAt: "desc" },
    });
    if (!artifact)
      return hooks.failStep(
        step,
        "E_NOT_FOUND",
        "Redis configuration artifact missing.",
      );
    const artifactId = artifact.id;
    const label = node.memberName ?? node.sentinelName ?? serverId;
    return runRedisRemoteStep(
      db,
      operation,
      step,
      hooks,
      serverId,
      (actionId) => {
        const deadline = new Date(
          Date.now() + (step.action === "clusterApply" ? 300_000 : 25_000),
        ).toISOString();
        if (step.action === "clusterStage") {
          const files = buildRedisClusterFiles(context, serverId);
          return {
            request: {
              serverId,
              requestId: randomUUID(),
              deadline,
              kind: "stageClusterFiles",
              engine: "redis",
              operationId: operation.id,
              actionId,
              expectedRevision: operation.resourceGeneration,
              configurationHash: step.specHash,
              clusterId,
              memberName: label,
              artifactId,
              files: redisFileMetadata(files),
            },
            options: { files },
          };
        }
        if (step.action === "clusterValidate")
          return {
            request: {
              serverId,
              requestId: randomUUID(),
              deadline,
              kind: "validateClusterNode",
              engine: "redis",
              operationId: operation.id,
              actionId,
              expectedRevision: operation.resourceGeneration,
              configurationHash: step.specHash,
              clusterId,
              memberName: label,
              artifactId,
            },
          };
        return {
          request: {
            serverId,
            requestId: randomUUID(),
            deadline,
            kind: "applyClusterNode",
            engine: "redis",
            operationId: operation.id,
            actionId,
            expectedRevision: operation.resourceGeneration,
            configurationHash: step.specHash,
            clusterId,
            memberName: label,
            artifactId,
          },
        };
      },
      step.action === "clusterApply",
    );
  }
  if (step.action === "clusterObserve") {
    await markStepRunning(db, operation, step);
    const result = await waitForRedisObservation(
      db,
      clusterId,
      context,
      hooks,
      (observation) => healthyRedisObservation(context.desired, observation),
      operation.kind === "cluster.switchover" ? 90_000 : 150_000,
    );
    if (!result)
      return hooks.failStep(
        step,
        "E_REMOTE_UNKNOWN",
        "Redis observation interrupted.",
      );
    if (!healthyRedisObservation(context.desired, result))
      return hooks.failStep(
        step,
        "E_REMOTE_UNKNOWN",
        "The Redis cluster did not reach the expected state.",
      );
    await finishStep(db, operation, step);
    return "continue";
  }
  if (step.action === "clusterProvision") {
    await finishStep(db, operation, step);
    return "continue";
  }
  if (step.action === "clusterSwitchover") {
    await markStepRunning(db, operation, step);
    if (!(await hooks.renewLease())) return "stop";
    const before = await observeRedisCluster(
      context.nodes,
      context.pki,
      context.credentials,
      context.desired.masterSet,
      context.desired.failover.quorum,
    );
    await persistRedisObservation(db, clusterId, context, before);
    const previousLeader =
      before.leaders.length === 1 ? before.leaders[0] : null;
    const healthyReplicas = before.members.filter(
      (member) => member.role === "replica" && member.state === "streaming",
    ).length;
    if (
      !previousLeader ||
      !before.sentinelQuorum ||
      healthyReplicas < 1 ||
      before.sentinelAgreement < context.desired.failover.quorum
    )
      return hooks.failStep(
        step,
        "E_QUORUM_UNSAFE",
        "Sentinel failover refused: insufficient quorum or eligible replica.",
      );
    try {
      await sentinelFailover(
        context.nodes,
        context.pki,
        context.credentials,
        context.desired.masterSet,
      );
    } catch {
      return hooks.failStep(
        step,
        "E_PREFLIGHT_INVALID",
        "Failover refused by Sentinel.",
      );
    }
    const switched = await waitForRedisObservation(
      db,
      clusterId,
      context,
      hooks,
      (observation) =>
        observation.leaders.length === 1 &&
        observation.leaders[0] !== previousLeader &&
        observation.sentinelQuorum,
      75_000,
    );
    if (
      switched?.leaders.length !== 1 ||
      switched.leaders[0] === previousLeader
    )
      return hooks.failStep(
        step,
        "E_REMOTE_UNKNOWN",
        "The new Redis primary was not observed.",
      );
    await finishStep(db, operation, step);
    return "continue";
  }
  if (step.action === "clusterRestart")
    return hooks.failStep(
      step,
      "E_UNSUPPORTED",
      "Manual Redis restart belongs to the inspected Sentinel recovery.",
    );
  return hooks.failStep(
    step,
    "E_UNSUPPORTED",
    "Redis cluster action not supported.",
  );
}

export async function recoverRedisClusterStep(
  db: Db,
  operation: Operation,
  step: Step,
  hooks: RedisRunnerHooks,
): Promise<Outcome> {
  if (!operation.resourceId)
    return hooks.failStep(step, "E_INVALID_REQUEST", "Cluster missing.");
  const clusterId = operation.resourceId;
  const context = await loadRedisContext(db, clusterId);
  if (!context)
    return hooks.failStep(
      step,
      "E_NOT_FOUND",
      "Redis specifications not found.",
    );
  if (step.action === "clusterApply") {
    const serverId = step.stableKey.split(":")[1] ?? "";
    const original = step.remoteActionId
      ? await db.remoteAction.findUnique({ where: { id: step.remoteActionId } })
      : null;
    if (!original)
      return hooks.failStep(
        step,
        "E_REMOTE_UNKNOWN",
        "Redis action not found for inspection.",
        "blocked",
      );
    if (step.attempt > 3) {
      await db.$transaction(async (tx) => {
        await tx.operation.update({
          where: { id: operation.id },
          data: {
            state: "waiting_operator",
            errorCode: "E_REMOTE_UNKNOWN",
            errorMessage:
              "Remote inspection did not succeed after several attempts. Check the server's SSH access and retry inspection.",
            ownerLease: null,
            leaseUntil: null,
            updatedAt: new Date(),
          },
        });
        await tx.event.create({
          data: eventRow(operation, "operation.inspection_pending", {
            step: step.stableKey,
            parked: true,
          }),
        });
      });
      return "stop";
    }
    await db.operationStep.update({
      where: { id: step.id },
      data: { attempt: { increment: 1 } },
    });
    const inspectionId = randomUUID();
    const now = new Date();
    await db.remoteAction.create({
      data: {
        id: inspectionId,
        workspaceId: operation.workspaceId,
        serverId,
        operationId: operation.id,
        stepId: step.id,
        actionKind: "inspectClusterOutcome",
        generation: operation.resourceGeneration,
        fencingToken: operation.fencingToken,
        specHash: step.specHash,
        requestId: randomUUID(),
        state: "running",
        startedAt: now,
      },
    });
    const request: ClusterSshRequest = {
      serverId,
      requestId: randomUUID(),
      deadline: new Date(Date.now() + 20_000).toISOString(),
      kind: "inspectClusterOutcome",
      engine: "redis",
      operationId: operation.id,
      actionId: original.id,
      expectedRevision: operation.resourceGeneration,
      configurationHash: step.specHash,
      clusterId,
    };
    const result = await executeClusterSshRequest(db, serverId, request);
    const finishedAt = new Date();
    if (result.state === "confirmed") {
      if (!(await hooks.renewLease())) return "stop";
      await db.$transaction(async (tx) => {
        await tx.remoteAction.update({
          where: { id: inspectionId },
          data: {
            state: "confirmed",
            finishedAt,
            evidenceRef: result.proof.evidenceId,
            result: json(result),
          },
        });
        await tx.remoteAction.update({
          where: { id: original.id },
          data: {
            state: "confirmed",
            finishedAt,
            evidenceRef: result.proof.evidenceId,
            result: json(result),
          },
        });
        await tx.operationStep.update({
          where: { id: step.id },
          data: { state: "succeeded", finishedAt, lastError: Prisma.DbNull },
        });
        await tx.operation.update({
          where: { id: operation.id },
          data: {
            state: "running",
            errorCode: null,
            errorMessage: null,
            updatedAt: finishedAt,
          },
        });
        await tx.event.create({
          data: eventRow(operation, "step.recovered", {
            step: step.stableKey,
            action: step.action,
            outcome: "confirmed",
          }),
        });
      });
      return "continue";
    }
    if (result.state === "failed" && result.code === "E_DRIFT") {
      await db.remoteAction.update({
        where: { id: inspectionId },
        data: {
          state: "failed",
          finishedAt,
          exitStatus: result.code,
          result: json(result),
        },
      });
      if (step.attempt >= 3)
        return hooks.failStep(
          step,
          "E_DRIFT",
          "Redis effect missing but attempts exhausted.",
          "blocked",
        );
      await db.$transaction(async (tx) => {
        await tx.remoteAction.update({
          where: { id: original.id },
          data: {
            state: "pending",
            result: Prisma.DbNull,
            evidenceRef: null,
            exitStatus: null,
          },
        });
        await tx.operationStep.update({
          where: { id: step.id },
          data: { state: "pending", lastError: Prisma.DbNull },
        });
        await tx.operation.update({
          where: { id: operation.id },
          data: {
            state: "running",
            errorCode: null,
            errorMessage: null,
            updatedAt: finishedAt,
          },
        });
        await tx.event.create({
          data: eventRow(operation, "step.retry_after_inspection", {
            step: step.stableKey,
            action: step.action,
            outcome: "absent",
          }),
        });
      });
      return "continue";
    }
    await db.remoteAction.update({
      where: { id: inspectionId },
      data: {
        state: result.state === "unknown" ? "unknown" : "failed",
        finishedAt,
        exitStatus:
          result.state === "failed" ? result.code : "E_REMOTE_UNKNOWN",
        result: json(result),
      },
    });
    await db.$transaction(async (tx) => {
      await tx.operation.update({
        where: { id: operation.id },
        data: {
          state: "blocked",
          errorCode: "E_REMOTE_UNKNOWN",
          errorMessage: "Redis inspection failed.",
          ownerLease: null,
          leaseUntil: new Date(Date.now() + 3000),
          updatedAt: finishedAt,
        },
      });
      await tx.event.create({
        data: eventRow(operation, "operation.inspection_pending", {
          step: step.stableKey,
        }),
      });
    });
    return "stop";
  }
  const observed = await observeRedisCluster(
    context.nodes,
    context.pki,
    context.credentials,
    context.desired.masterSet,
    context.desired.failover.quorum,
  );
  await persistRedisObservation(db, clusterId, context, observed);
  if (healthyRedisObservation(context.desired, observed)) {
    await db.$transaction(async (tx) => {
      await tx.operationStep.update({
        where: { id: step.id },
        data: {
          state: "succeeded",
          finishedAt: new Date(),
          lastError: Prisma.DbNull,
        },
      });
      await tx.operation.update({
        where: { id: operation.id },
        data: {
          state: "running",
          errorCode: null,
          errorMessage: null,
          updatedAt: new Date(),
        },
      });
      await tx.event.create({
        data: eventRow(operation, "step.recovered", {
          step: step.stableKey,
          action: step.action,
          outcome: "observed",
        }),
      });
    });
    return "continue";
  }
  if (step.attempt >= 3)
    return hooks.failStep(
      step,
      "E_REMOTE_UNKNOWN",
      "Uncertain Redis recovery after inspection.",
      "blocked",
    );
  await db.$transaction(async (tx) => {
    await tx.operationStep.update({
      where: { id: step.id },
      data: { state: "pending", lastError: Prisma.DbNull },
    });
    await tx.operation.update({
      where: { id: operation.id },
      data: {
        state: "running",
        errorCode: null,
        errorMessage: null,
        updatedAt: new Date(),
      },
    });
    await tx.event.create({
      data: eventRow(operation, "step.retry_after_inspection", {
        step: step.stableKey,
        action: step.action,
        outcome: "retry",
      }),
    });
  });
  return "continue";
}

export { loadOperation };
