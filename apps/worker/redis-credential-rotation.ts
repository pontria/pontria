import { createHash, randomBytes } from "node:crypto";
import {
  redisClusterDesired,
  redisInternalCredentialTarget,
} from "@ha-manager/contracts";
import { type database, resolveSecret, secretRecord } from "@ha-manager/db";
import { z } from "zod";
import { stageAndApply } from "./consensus-replace";
import {
  observeRedisCluster,
  type RedisClusterCredentials,
  type RedisObservation,
  redisAdminCommand,
  redisSentinelCommand,
  redisUserCommand,
} from "./redis";
import {
  buildRedisClusterFiles,
  loadRedisContext,
  type RedisContext,
  redisFileMetadata,
} from "./redis-exec";

type Db = Awaited<ReturnType<typeof database>>;

const allTargets = redisInternalCredentialTarget.options;

const pendingRedisCredentialsSchema = z.object({
  schemaVersion: z.literal(1),
  engine: z.literal("redis"),
  targets: z.array(redisInternalCredentialTarget).min(1).max(5),
  adminPassword: z.string().min(16).optional(),
  replicaPassword: z.string().min(16).optional(),
  sentinelPassword: z.string().min(16).optional(),
  sentinelNodePassword: z.string().min(16).optional(),
  clientPassword: z.string().min(16).optional(),
});

function password() {
  return randomBytes(32).toString("base64url");
}

function passwordHash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function recentRedisBackup(
  db: Db,
  workspaceId: string,
  clusterId: string,
) {
  const maxAgeHours = Number(
    process.env.HA_DESTRUCTIVE_BACKUP_MAX_AGE_HOURS ?? "24",
  );
  return db.backupRun.findFirst({
    where: {
      workspaceId,
      clusterId,
      kind: "redis_rdb",
      status: "verified",
      finishedAt: { gte: new Date(Date.now() - maxAgeHours * 3_600_000) },
    },
    orderBy: { finishedAt: "desc" },
    select: { id: true },
  });
}

function healthy(
  desired: z.infer<typeof redisClusterDesired>,
  observed: RedisObservation,
) {
  return (
    observed.leaders.length === 1 &&
    observed.sentinelQuorum &&
    observed.sentinelHealthy.length === desired.consensus.length &&
    observed.sentinelAgreement >= desired.failover.quorum &&
    observed.members.length === desired.placement.length &&
    observed.members.every(
      (member) =>
        member.role === "primary" ||
        (member.role === "replica" && member.state === "streaming"),
    ) &&
    observed.members.filter((member) => member.role === "primary").length === 1
  );
}

async function waitHealthy(
  context: RedisContext,
  credentials: RedisClusterCredentials,
  desired: z.infer<typeof redisClusterDesired>,
  timeoutMs: number,
  label: string,
) {
  const deadline = Date.now() + timeoutMs;
  let last: RedisObservation | null = null;
  while (Date.now() < deadline) {
    try {
      last = await observeRedisCluster(
        context.nodes,
        context.pki,
        credentials,
        desired.masterSet,
        desired.failover.quorum,
      );
      if (healthy(desired, last)) return last;
    } catch {
      /* transient during rolling Sentinel restart */
    }
    await delay(1200);
  }
  throw new Error(
    `${label}: expected Redis state not observed (${JSON.stringify({
      leaders: last?.leaders,
      sentinelHealthy: last?.sentinelHealthy,
      sentinelAgreement: last?.sentinelAgreement,
      sentinelQuorum: last?.sentinelQuorum,
      members: last?.members.map((entry) => ({
        name: entry.name,
        role: entry.role,
        state: entry.state,
      })),
    }).slice(0, 220)}).`,
  );
}

async function expectRejected(action: () => Promise<unknown>) {
  try {
    await action();
  } catch {
    return;
  }
  throw new Error("An old Redis secret is still accepted after rotation.");
}

type AclRotation = {
  username: string;
  oldPassword: string;
  newPassword: string;
};

export async function processRedisClusterRotateCredentials(
  db: Db,
  task: {
    id: string;
    workspaceId: string;
    clusterId: string;
    createdBy: string | null;
    payload: unknown;
  },
) {
  const payload = z
    .object({
      mode: z.enum(["stage", "apply"]),
      confirmation: z.string().min(1).max(100),
      reason: z.string().max(200).nullable().optional(),
      targets: z.array(redisInternalCredentialTarget).min(1).max(5).optional(),
    })
    .parse(task.payload ?? {});
  const cluster = await db.cluster.findUnique({
    where: { id: task.clusterId },
    include: { members: true },
  });
  if (!cluster || cluster.workspaceId !== task.workspaceId)
    throw new Error("Cluster not found.");
  if (cluster.engine !== "redis")
    throw new Error("Internal Redis credential rotation only.");
  if (cluster.status === "retired") throw new Error("Cluster removed.");
  if (cluster.status !== "ready" || cluster.health !== "healthy")
    throw new Error("A healthy Redis cluster is required.");
  if (payload.confirmation !== cluster.name)
    throw new Error("Incorrect cluster typed confirmation.");
  if (!(await recentRedisBackup(db, task.workspaceId, cluster.id)))
    throw new Error(
      "A recent verified redis_rdb backup is required before rotating internal Redis credentials.",
    );
  const context = await loadRedisContext(db, cluster.id);
  if (!context) throw new Error("Cluster Redis context unavailable.");

  if (payload.mode === "stage") {
    if (cluster.pendingCredentialsSecretId)
      throw new Error("An internal credential rotation is already pending.");
    const targets = payload.targets ?? [...allTargets];
    if (new Set(targets).size !== targets.length)
      throw new Error("Duplicate Redis rotation targets.");
    const pending: z.infer<typeof pendingRedisCredentialsSchema> = {
      schemaVersion: 1,
      engine: "redis",
      targets,
    };
    if (targets.includes("admin")) pending.adminPassword = password();
    if (targets.includes("replica")) pending.replicaPassword = password();
    if (targets.includes("sentinel")) pending.sentinelPassword = password();
    if (targets.includes("sentinel-node"))
      pending.sentinelNodePassword = password();
    if (targets.includes("client")) pending.clientPassword = password();
    const raw = Buffer.from(JSON.stringify(pending), "utf8");
    const secret = secretRecord(
      cluster.workspaceId,
      "cluster-credentials-pending",
      raw,
    );
    raw.fill(0);
    await db.$transaction(async (tx) => {
      await tx.secret.create({ data: secret });
      await tx.cluster.update({
        where: { id: cluster.id },
        data: {
          pendingCredentialsSecretId: secret.id,
          pendingCredentialsAt: new Date(),
          updatedAt: new Date(),
        },
      });
      await tx.audit.create({
        data: {
          workspaceId: cluster.workspaceId,
          actorId: task.createdBy ?? "worker",
          action: "cluster.credentials_rotation_staged",
          outcome: "success",
          requestId: task.id,
          targetId: cluster.id,
        },
      });
    });
    return {
      staged: true,
      engine: "redis",
      targets,
      pendingSecretRef: {
        id: secret.id,
        kind: secret.kind,
        version: secret.version,
      },
    };
  }

  if (!cluster.pendingCredentialsSecretId)
    throw new Error("No pending internal credential rotation.");
  const pendingRaw = await resolveSecret(
    cluster.workspaceId,
    cluster.pendingCredentialsSecretId,
  );
  if (!pendingRaw)
    throw new Error("Pending internal rotation secret unavailable.");
  let pending: z.infer<typeof pendingRedisCredentialsSchema>;
  try {
    pending = pendingRedisCredentialsSchema.parse(
      JSON.parse(pendingRaw.toString("utf8")),
    );
  } finally {
    pendingRaw.fill(0);
  }
  if (new Set(pending.targets).size !== pending.targets.length)
    throw new Error("Duplicate Redis rotation targets.");

  const desired = redisClusterDesired.parse(cluster.desiredSpec);
  const current = context.credentials;
  const next: RedisClusterCredentials = { ...current };
  if (pending.targets.includes("admin")) {
    if (!pending.adminPassword) throw new Error("Missing new admin secret.");
    next.adminPassword = pending.adminPassword;
  }
  if (pending.targets.includes("replica")) {
    if (!pending.replicaPassword)
      throw new Error("Missing new replica secret.");
    next.replicaPassword = pending.replicaPassword;
  }
  if (pending.targets.includes("sentinel")) {
    if (!pending.sentinelPassword)
      throw new Error("Missing new sentinel secret.");
    next.sentinelPassword = pending.sentinelPassword;
  }
  if (pending.targets.includes("sentinel-node")) {
    if (!pending.sentinelNodePassword)
      throw new Error("Missing new Sentinel node secret.");
    next.sentinelNodePassword = pending.sentinelNodePassword;
  }
  if (pending.targets.includes("client")) {
    if (!pending.clientPassword) throw new Error("Missing new client secret.");
    next.clientPassword = pending.clientPassword;
  }

  const before = await observeRedisCluster(
    context.nodes,
    context.pki,
    current,
    desired.masterSet,
    desired.failover.quorum,
  );
  if (!healthy(desired, before))
    throw new Error("Redis cluster unhealthy before internal rotation.");
  const dataNodes = context.nodes.filter(
    (node) => node.memberName && node.dataPort,
  );
  const sentinelNodes = context.nodes.filter(
    (node) => node.sentinelName && node.sentinelPort,
  );
  if (dataNodes.length !== desired.placement.length)
    throw new Error("Redis data nodes not found.");
  if (sentinelNodes.length !== desired.consensus.length)
    throw new Error("Redis Sentinel nodes not found.");

  const aclRotations: AclRotation[] = [];
  if (pending.targets.includes("admin"))
    aclRotations.push({
      username: "admin",
      oldPassword: current.adminPassword,
      newPassword: next.adminPassword,
    });
  if (pending.targets.includes("replica"))
    aclRotations.push({
      username: "replica",
      oldPassword: current.replicaPassword,
      newPassword: next.replicaPassword,
    });
  if (pending.targets.includes("sentinel"))
    aclRotations.push({
      username: "sentinel",
      oldPassword: current.sentinelPassword,
      newPassword: next.sentinelPassword,
    });
  if (pending.targets.includes("client"))
    aclRotations.push({
      username: desired.clientUser,
      oldPassword: current.clientPassword,
      newPassword: next.clientPassword,
    });

  // Step 1: accept both old and new ACL passwords on every data node.
  for (const node of dataNodes) {
    for (const rotation of aclRotations)
      await redisAdminCommand(node, context.pki, current, [
        "ACL",
        "SETUSER",
        rotation.username,
        `#${passwordHash(rotation.newPassword)}`,
      ]);
    await redisAdminCommand(node, context.pki, current, ["ACL", "SAVE"]);
  }
  for (const node of dataNodes) {
    for (const rotation of aclRotations) {
      const pong = await redisUserCommand(
        node,
        context.pki,
        rotation.username,
        rotation.newPassword,
        ["PING"],
      );
      if (pong !== "PONG")
        throw new Error("Unable to verify the new Redis secret.");
    }
  }

  // Sentinel node authentication is ACL/default-based in Redis 8.4: add the
  // new hash first so peers and clients can authenticate during the rolling
  // Sentinel restart, then persist with FLUSHCONFIG.
  if (pending.targets.includes("sentinel-node")) {
    for (const node of sentinelNodes) {
      await redisSentinelCommand(
        node,
        context.pki,
        current.sentinelNodePassword,
        [
          "ACL",
          "SETUSER",
          "default",
          `#${passwordHash(next.sentinelNodePassword)}`,
        ],
      );
      const pong = await redisSentinelCommand(
        node,
        context.pki,
        next.sentinelNodePassword,
        ["PING"],
      );
      if (pong !== "PONG")
        throw new Error("Unable to verify the new Sentinel node secret.");
      await redisSentinelCommand(
        node,
        context.pki,
        current.sentinelNodePassword,
        ["SENTINEL", "FLUSHCONFIG"],
      );
    }
  }

  // Step 2: update runtime authentication used between components.
  if (pending.targets.includes("replica")) {
    for (const node of dataNodes) {
      await redisAdminCommand(node, context.pki, current, [
        "CONFIG",
        "SET",
        "masterauth",
        next.replicaPassword,
      ]);
      await redisAdminCommand(node, context.pki, current, [
        "CONFIG",
        "REWRITE",
      ]);
    }
  }
  if (pending.targets.includes("sentinel")) {
    for (const node of sentinelNodes) {
      await redisSentinelCommand(
        node,
        context.pki,
        current.sentinelNodePassword,
        [
          "SENTINEL",
          "SET",
          desired.masterSet,
          "auth-pass",
          next.sentinelPassword,
        ],
      );
      await redisSentinelCommand(
        node,
        context.pki,
        current.sentinelNodePassword,
        ["SENTINEL", "FLUSHCONFIG"],
      );
    }
  }

  // Step 3: rolling Sentinel-only recreation so each Sentinel starts with
  // the new sentinel-pass while all peers still accept both passwords.
  if (pending.targets.includes("sentinel-node")) {
    const nextContext: RedisContext = { ...context, credentials: next };
    for (const node of sentinelNodes) {
      const files = buildRedisClusterFiles(nextContext, node.serverId);
      await stageAndApply(
        db,
        task,
        "redis",
        cluster.id,
        cluster.generation,
        node.serverId,
        node.sentinelName ?? node.serverId,
        files,
        redisFileMetadata(files),
        true,
        { service: "sentinel" },
      );
      await waitHealthy(
        context,
        current,
        desired,
        90_000,
        `rotation Sentinel ${node.sentinelName ?? node.serverId}`,
      );
    }
    for (const node of sentinelNodes) {
      await redisSentinelCommand(node, context.pki, next.sentinelNodePassword, [
        "ACL",
        "SETUSER",
        "default",
        `!${passwordHash(current.sentinelNodePassword)}`,
      ]);
      await redisSentinelCommand(node, context.pki, next.sentinelNodePassword, [
        "SENTINEL",
        "FLUSHCONFIG",
      ]);
    }
  }

  // Step 4: revoke old data-node ACL passwords and persist the ACL file.
  const commandCredentials: RedisClusterCredentials = {
    ...current,
    adminPassword: pending.targets.includes("admin")
      ? next.adminPassword
      : current.adminPassword,
  };
  for (const node of dataNodes) {
    for (const rotation of aclRotations)
      await redisAdminCommand(node, context.pki, commandCredentials, [
        "ACL",
        "SETUSER",
        rotation.username,
        `!${passwordHash(rotation.oldPassword)}`,
      ]);
    await redisAdminCommand(node, context.pki, commandCredentials, [
      "ACL",
      "SAVE",
    ]);
  }
  for (const node of dataNodes) {
    for (const rotation of aclRotations) {
      await expectRejected(() =>
        redisUserCommand(
          node,
          context.pki,
          rotation.username,
          rotation.oldPassword,
          ["PING"],
        ),
      );
      const pong = await redisUserCommand(
        node,
        context.pki,
        rotation.username,
        rotation.newPassword,
        ["PING"],
      );
      if (pong !== "PONG")
        throw new Error("Unable to verify the Redis secret.");
    }
  }
  if (pending.targets.includes("sentinel-node")) {
    for (const node of sentinelNodes) {
      await expectRejected(() =>
        redisSentinelCommand(node, context.pki, current.sentinelNodePassword, [
          "PING",
        ]),
      );
      const pong = await redisSentinelCommand(
        node,
        context.pki,
        next.sentinelNodePassword,
        ["PING"],
      );
      if (pong !== "PONG")
        throw new Error("Unable to verify the Sentinel node.");
    }
  }
  await waitHealthy(
    context,
    next,
    desired,
    90_000,
    "Redis cluster after internal rotation",
  );

  const raw = Buffer.from(JSON.stringify(next), "utf8");
  const credentialSecret = secretRecord(
    cluster.workspaceId,
    "cluster-credentials",
    raw,
  );
  raw.fill(0);
  await db.$transaction(async (tx) => {
    await tx.secret.create({ data: credentialSecret });
    await tx.cluster.update({
      where: { id: cluster.id },
      data: {
        credentialsSecretId: credentialSecret.id,
        pendingCredentialsSecretId: null,
        pendingCredentialsAt: null,
        updatedAt: new Date(),
      },
    });
    await tx.audit.create({
      data: {
        workspaceId: cluster.workspaceId,
        actorId: task.createdBy ?? "worker",
        action: "cluster.credentials_rotated",
        outcome: "success",
        requestId: task.id,
        targetId: cluster.id,
      },
    });
  });
  return {
    rotated: true,
    engine: "redis",
    targets: pending.targets,
    aclUsersRotated: aclRotations.length,
    restartedSentinelNodes: pending.targets.includes("sentinel-node")
      ? sentinelNodes.length
      : 0,
    verified: true,
    credentialSecretRef: {
      id: credentialSecret.id,
      kind: credentialSecret.kind,
      version: credentialSecret.version,
    },
  };
}
