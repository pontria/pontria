import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  internalCredentialTarget,
  postgresClusterDesired,
} from "@ha-manager/contracts";
import {
  type database,
  type Prisma,
  resolveSecret,
  secretRecord,
} from "@ha-manager/db";
import { z } from "zod";
import { quoteLiteral, scramVerifier } from "../web/lib/pg-databases";
import {
  backupRepoPathForContext,
  buildClusterFiles,
  type ClusterContext,
  effectiveBackupCipherPass,
  fileMetadata,
  loadClusterContext,
} from "./cluster-exec";
import { stageAndApply } from "./consensus-replace";
import { type ClusterSshRequest, executeClusterSshRequest } from "./executor";
import {
  type ClusterCredentials,
  type ClusterObservation,
  observeCluster,
} from "./patroni";

type Db = Awaited<ReturnType<typeof database>>;

const allTargets = internalCredentialTarget.options;

const pendingCredentialsSchema = z.object({
  schemaVersion: z.literal(1),
  targets: z.array(internalCredentialTarget).min(1),
  superuserPassword: z.string().min(16).optional(),
  replicationPassword: z.string().min(16).optional(),
  restApiPassword: z.string().min(16).optional(),
  healthPassword: z.string().min(16).optional(),
  backupCipherPass: z.string().min(16).optional(),
  backupKeyId: z
    .string()
    .regex(/^key-[a-z0-9_-]{1,48}$/)
    .optional(),
});

const credentialsViewSchema = z.object({
  backupKeyId: z.string().optional(),
  backupKeyHistory: z
    .array(
      z.object({
        keyId: z.string(),
        retiredAt: z.string().optional(),
      }),
    )
    .optional(),
});

function json(value: unknown) {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function fakeHash(value: string) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function password() {
  return randomBytes(32).toString("base64url");
}

async function recentPgBackup(db: Db, workspaceId: string, clusterId: string) {
  const maxAgeHours = Number(
    process.env.HA_DESTRUCTIVE_BACKUP_MAX_AGE_HOURS ?? "24",
  );
  return db.backupRun.findFirst({
    where: {
      workspaceId,
      clusterId,
      kind: "pg_full",
      status: "verified",
      finishedAt: { gte: new Date(Date.now() - maxAgeHours * 3_600_000) },
    },
    orderBy: { finishedAt: "desc" },
    select: { id: true },
  });
}

async function activePgBouncerCount(db: Db, clusterId: string) {
  return db.accessPoint.count({
    where: {
      clusterId,
      kind: "pgbouncer",
      lifecycle: { not: "retired" },
    },
  });
}

function healthy(
  desired: z.infer<typeof postgresClusterDesired>,
  observed: ClusterObservation,
) {
  return (
    observed.leaders.length === 1 &&
    observed.etcdQuorum &&
    observed.etcdHealthy.length === desired.consensus.length &&
    observed.members.length === desired.placement.length &&
    observed.members.every(
      (member) =>
        member.role === "primary" ||
        (member.role === "replica" && member.state === "streaming"),
    )
  );
}

async function waitHealthy(
  context: ClusterContext,
  predicate: (observed: ClusterObservation) => boolean,
  timeoutMs: number,
  label: string,
) {
  const deadline = Date.now() + timeoutMs;
  let last: ClusterObservation | null = null;
  while (Date.now() < deadline) {
    last = await observeCluster(
      context.nodes,
      context.pki,
      context.credentials,
    );
    if (predicate(last)) return last;
    await delay(1200);
  }
  throw new Error(
    `${label}: expected state not observed (${JSON.stringify({
      leaders: last?.leaders,
      etcdHealthy: last?.etcdHealthy,
      etcdQuorum: last?.etcdQuorum,
      members: last?.members.map((entry) => ({
        name: entry.name,
        role: entry.role,
        state: entry.state,
      })),
    }).slice(0, 220)}).`,
  );
}

async function runRoleSql(
  db: Db,
  task: { id: string },
  cluster: { id: string; generation: number },
  serverId: string,
  memberName: string,
  pgPort: number,
  sql: string,
) {
  const request: ClusterSshRequest = {
    serverId,
    requestId: randomUUID(),
    deadline: new Date(Date.now() + 35_000).toISOString(),
    kind: "clusterSql",
    engine: "pg",
    operationId: task.id,
    actionId: randomUUID(),
    expectedRevision: Math.max(1, cluster.generation),
    configurationHash: fakeHash(`${task.id}:roles`),
    clusterId: cluster.id,
    memberName,
    database: "postgres",
  };
  const result = await executeClusterSshRequest(db, serverId, request, {
    sql,
    sqlPort: pgPort,
  });
  if (result.state !== "confirmed")
    throw new Error(
      `SQL role rotation failed (${result.state === "failed" ? result.code : "uncertain"}).`,
    );
}

export async function processClusterRotateCredentials(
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
      targets: z.array(internalCredentialTarget).min(1).max(5).optional(),
    })
    .parse(task.payload ?? {});
  const cluster = await db.cluster.findUnique({
    where: { id: task.clusterId },
    include: { members: true },
  });
  if (!cluster || cluster.workspaceId !== task.workspaceId)
    throw new Error("Cluster not found.");
  if (cluster.engine !== "pg")
    throw new Error("Internal PostgreSQL credential rotation only.");
  if (cluster.status === "retired") throw new Error("Cluster removed.");
  if (cluster.status !== "ready" || cluster.health !== "healthy")
    throw new Error("A healthy PostgreSQL cluster is required.");
  if (payload.confirmation !== cluster.name)
    throw new Error("Incorrect cluster typed confirmation.");
  if (!(await recentPgBackup(db, task.workspaceId, cluster.id)))
    throw new Error(
      "A recent verified pg_full backup is required before rotating internal credentials.",
    );
  const context = await loadClusterContext(db, cluster.id);
  if (!context) throw new Error("Cluster PostgreSQL context unavailable.");

  if (payload.mode === "stage") {
    if (cluster.pendingCredentialsSecretId)
      throw new Error("An internal credential rotation is already pending.");
    const targets = payload.targets ?? [...allTargets];
    if (
      targets.includes("health") &&
      (await activePgBouncerCount(db, cluster.id))
    )
      throw new Error(
        "Health rotation blocked: active PgBouncer access points use this password; remove/reapply them first.",
      );
    const pending: z.infer<typeof pendingCredentialsSchema> = {
      schemaVersion: 1,
      targets,
    };
    if (targets.includes("superuser")) pending.superuserPassword = password();
    if (targets.includes("replication"))
      pending.replicationPassword = password();
    if (targets.includes("restapi")) pending.restApiPassword = password();
    if (targets.includes("health")) pending.healthPassword = password();
    if (targets.includes("backup")) {
      pending.backupCipherPass = password();
      pending.backupKeyId = `key-${randomUUID().replaceAll("-", "").slice(0, 10)}`;
    }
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
      targets,
      backupKeyId: pending.backupKeyId ?? null,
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
  let pending: z.infer<typeof pendingCredentialsSchema>;
  try {
    pending = pendingCredentialsSchema.parse(
      JSON.parse(pendingRaw.toString("utf8")),
    );
  } finally {
    pendingRaw.fill(0);
  }
  if (
    pending.targets.includes("health") &&
    (await activePgBouncerCount(db, cluster.id))
  )
    throw new Error(
      "Health rotation blocked: active PgBouncer access points use this password.",
    );
  const current = context.credentials;
  const next: ClusterCredentials = {
    ...current,
    databases: current.databases.map((entry) => ({ ...entry })),
    health: { ...current.health },
    ...(current.backupKeyHistory
      ? {
          backupKeyHistory: current.backupKeyHistory.map((entry) => ({
            ...entry,
          })),
        }
      : {}),
  };
  if (pending.targets.includes("superuser")) {
    if (!pending.superuserPassword)
      throw new Error("Missing new superuser secret.");
    next.superuserPassword = pending.superuserPassword;
  }
  if (pending.targets.includes("replication")) {
    if (!pending.replicationPassword)
      throw new Error("Missing new replication secret.");
    next.replicationPassword = pending.replicationPassword;
  }
  if (pending.targets.includes("restapi")) {
    if (!pending.restApiPassword)
      throw new Error("Missing new REST API secret.");
    next.restApiPassword = pending.restApiPassword;
  }
  if (pending.targets.includes("health")) {
    if (!pending.healthPassword) throw new Error("Missing new health secret.");
    next.health = {
      ...current.health,
      password: pending.healthPassword,
      scram: scramVerifier(pending.healthPassword),
    };
  }
  if (pending.targets.includes("backup")) {
    if (!pending.backupCipherPass || !pending.backupKeyId)
      throw new Error("Missing new backup key.");
    const oldKeyId = current.backupKeyId ?? "legacy";
    const history = [...(next.backupKeyHistory ?? [])];
    if (!history.some((entry) => entry.keyId === oldKeyId))
      history.push({
        keyId: oldKeyId,
        cipherPass: effectiveBackupCipherPass({
          id: cluster.id,
          credentials: current,
        }),
        repoPath: backupRepoPathForContext(
          {
            id: cluster.id,
            credentials: current,
            backupStorage: context.backupStorage,
          },
          oldKeyId,
        ),
        retiredAt: new Date().toISOString(),
      });
    next.backupCipherPass = pending.backupCipherPass;
    next.backupKeyId = pending.backupKeyId;
    next.backupKeyHistory = history;
  }
  delete next.restApiPasswordPrevious;

  const desired = postgresClusterDesired.parse(cluster.desiredSpec);
  const observeCredentials: ClusterCredentials = {
    ...next,
    restApiPasswordPrevious: current.restApiPassword,
  };
  const nextContext: ClusterContext = {
    ...context,
    credentials: observeCredentials,
  };
  const before = await observeCluster(context.nodes, context.pki, current);
  if (!healthy(desired, before))
    throw new Error("PostgreSQL cluster unhealthy before internal rotation.");
  const primaryName = before.leaders[0];
  if (!primaryName) throw new Error("PostgreSQL primary not found.");
  const primaryPlacement = desired.placement.find(
    (entry) => entry.memberName === primaryName,
  );
  const primaryNode = context.nodes.find(
    (node) => node.memberName === primaryName,
  );
  if (!primaryPlacement || !primaryNode)
    throw new Error("Primary placement not found.");

  const roleStatements: string[] = [];
  if (pending.targets.includes("superuser") && pending.superuserPassword)
    roleStatements.push(
      `ALTER ROLE postgres LOGIN PASSWORD ${quoteLiteral(scramVerifier(pending.superuserPassword))};`,
    );
  if (pending.targets.includes("replication") && pending.replicationPassword)
    roleStatements.push(
      `ALTER ROLE replicator LOGIN PASSWORD ${quoteLiteral(scramVerifier(pending.replicationPassword))};`,
    );
  if (pending.targets.includes("health") && pending.healthPassword)
    roleStatements.push(
      `ALTER ROLE ha_health LOGIN PASSWORD ${quoteLiteral(scramVerifier(pending.healthPassword))};`,
    );
  if (roleStatements.length > 0)
    await runRoleSql(
      db,
      task,
      cluster,
      primaryNode.serverId,
      primaryPlacement.memberName,
      primaryPlacement.pgPort,
      roleStatements.join("\n"),
    );

  const filesChanged =
    pending.targets.includes("superuser") ||
    pending.targets.includes("replication") ||
    pending.targets.includes("restapi") ||
    pending.targets.includes("backup");
  if (filesChanged) {
    const order = [...desired.placement].sort((left, right) => {
      const leftPrimary = left.memberName === primaryName ? 1 : 0;
      const rightPrimary = right.memberName === primaryName ? 1 : 0;
      return leftPrimary - rightPrimary;
    });
    for (const placement of order) {
      const files = buildClusterFiles(nextContext, placement.serverId);
      await stageAndApply(
        db,
        task,
        "pg",
        cluster.id,
        cluster.generation,
        placement.serverId,
        placement.memberName,
        files,
        fileMetadata(files),
        true,
      );
      await waitHealthy(
        nextContext,
        (observed) => healthy(desired, observed),
        120_000,
        `rolling credential rotation ${placement.memberName}`,
      );
    }
  }
  if (pending.targets.includes("backup")) {
    const fresh = await observeCluster(
      nextContext.nodes,
      nextContext.pki,
      nextContext.credentials,
    );
    const currentPrimaryName = fresh.leaders[0];
    const currentPlacement = desired.placement.find(
      (entry) => entry.memberName === currentPrimaryName,
    );
    const currentPrimaryNode = context.nodes.find(
      (node) => node.memberName === currentPrimaryName,
    );
    if (!currentPlacement || !currentPrimaryNode)
      throw new Error("Primary not found to initialize the new key.");
    const init = await executeClusterSshRequest(
      db,
      currentPrimaryNode.serverId,
      {
        serverId: currentPrimaryNode.serverId,
        requestId: randomUUID(),
        deadline: new Date(Date.now() + 60_000).toISOString(),
        kind: "clusterBackup",
        engine: "pg",
        operationId: task.id,
        actionId: randomUUID(),
        expectedRevision: Math.max(1, cluster.generation),
        configurationHash: fakeHash(`${task.id}:stanza`),
        clusterId: cluster.id,
        memberName: currentPlacement.memberName,
        backupId: randomUUID(),
        effect: "initStanza",
      },
    );
    if (init.state !== "confirmed")
      throw new Error(
        `Unable to initialize the new backup key (${init.state === "failed" ? init.code : "uncertain"}).`,
      );
  }
  if (filesChanged || roleStatements.length > 0) {
    const observed = await observeCluster(
      nextContext.nodes,
      nextContext.pki,
      nextContext.credentials,
    );
    if (!healthy(desired, observed))
      throw new Error("PostgreSQL cluster unhealthy after internal rotation.");
  }
  const cleanCredentials: ClusterCredentials = { ...next };
  delete cleanCredentials.restApiPasswordPrevious;
  const raw = Buffer.from(JSON.stringify(cleanCredentials), "utf8");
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
    targets: pending.targets,
    backupKeyId: cleanCredentials.backupKeyId ?? "legacy",
    backupKeyHistoryCount: cleanCredentials.backupKeyHistory?.length ?? 0,
    restartedNodes: filesChanged ? desired.placement.length : 0,
    roleStatements: roleStatements.length,
    credentialSecretRef: {
      id: credentialSecret.id,
      kind: credentialSecret.kind,
      version: credentialSecret.version,
    },
  };
}

export async function readInternalCredentialsView(
  db: Db,
  cluster: {
    id: string;
    workspaceId: string;
    pendingCredentialsSecretId: string | null;
    pendingCredentialsAt: Date | null;
    credentialsSecretId: string | null;
  },
) {
  let pendingTargets: z.infer<typeof internalCredentialTarget>[] | null = null;
  if (cluster.pendingCredentialsSecretId) {
    const raw = await resolveSecret(
      cluster.workspaceId,
      cluster.pendingCredentialsSecretId,
    );
    if (raw) {
      try {
        const parsed = pendingCredentialsSchema.safeParse(
          JSON.parse(raw.toString("utf8")),
        );
        if (parsed.success) pendingTargets = parsed.data.targets;
      } finally {
        raw.fill(0);
      }
    }
  }
  let backupKeyId = "legacy";
  let backupKeyHistory: { keyId: string; retiredAt: string }[] = [];
  if (cluster.credentialsSecretId) {
    const raw = await resolveSecret(
      cluster.workspaceId,
      cluster.credentialsSecretId,
    );
    if (raw) {
      try {
        const parsed = credentialsViewSchema.safeParse(
          JSON.parse(raw.toString("utf8")),
        );
        if (parsed.success) {
          if (parsed.data.backupKeyId) backupKeyId = parsed.data.backupKeyId;
          backupKeyHistory = (parsed.data.backupKeyHistory ?? []).map(
            (entry) => ({
              keyId: entry.keyId,
              retiredAt:
                entry.retiredAt && !Number.isNaN(Date.parse(entry.retiredAt))
                  ? new Date(entry.retiredAt).toISOString()
                  : new Date(0).toISOString(),
            }),
          );
        }
      } finally {
        raw.fill(0);
      }
    }
  }
  return {
    pending: Boolean(cluster.pendingCredentialsSecretId),
    pendingTargets,
    pendingSince: cluster.pendingCredentialsAt?.toISOString() ?? null,
    backupKeyId,
    backupKeyHistory,
  };
}
