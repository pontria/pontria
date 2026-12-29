import { createHash, randomBytes, randomUUID } from "node:crypto";
import { clusterDesired, postgresClusterDesired } from "@ha-manager/contracts";
import {
  type database,
  type Prisma,
  resolveSecret,
  secretRecord,
} from "@ha-manager/db";
import { z } from "zod";
import { clusterProjectName } from "../../packages/orchestration/src/plan";
import { type ClusterPki, generateClusterPki } from "../web/lib/cluster-crypto";
import { clusterNodeIdentities } from "../web/lib/cluster-shared";
import {
  quoteIdentifier,
  quoteLiteral,
  scramVerifier,
  validateMigrationSql,
} from "../web/lib/pg-databases";
import {
  buildClusterFiles,
  fileMetadata,
  loadClusterContext,
} from "./cluster-exec";
import { processClusterReplaceConsensus } from "./consensus-replace";
import { processClusterRotateCredentials } from "./credential-rotation";
import { type ClusterSshRequest, executeClusterSshRequest } from "./executor";
import { observeCluster } from "./patroni";
import { redisAdminCommand, redisUserCommand } from "./redis";
import {
  aclPolicyDescription,
  aclSetUserArgs,
  redisAclKeyPattern,
  redisAclUsername,
} from "./redis-acl";
import { processRedisClusterRotateCredentials } from "./redis-credential-rotation";
import { loadRedisContext } from "./redis-exec";
import {
  processClusterPurgeVolumes,
  purgeClusterScopedVolumes,
} from "./volume-purge";

type Db = Awaited<ReturnType<typeof database>>;

function json(value: unknown) {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function fakeHash(id: string) {
  return createHash("sha256").update(id).digest("hex");
}

function identifier(value: unknown) {
  if (typeof value !== "string" || !/^[a-z_][a-z0-9_]{0,62}$/.test(value))
    throw new Error("Invalid identifier.");
  return value;
}

function resourceUuid(value: unknown) {
  return z.uuid().parse(value);
}

const grantsSchema = z
  .array(z.enum(["connect", "read", "write"]))
  .min(1)
  .max(3)
  .refine((items) => new Set(items).size === items.length)
  .refine((items) => items.includes("connect"));

const grantSetSchema = z
  .array(z.enum(["connect", "read", "write"]))
  .max(3)
  .refine((items) => new Set(items).size === items.length);

function ownerFlag(permissions: unknown) {
  const parsed = z.record(z.string(), z.unknown()).safeParse(permissions ?? {});
  return parsed.success && parsed.data.owner === true;
}

function desiredOwnerDatabase(
  desiredSpec: unknown,
  username: string,
  databaseName: string | null | undefined,
) {
  if (!databaseName) return null;
  const desired = postgresClusterDesired.safeParse(desiredSpec);
  if (!desired.success) return null;
  return (
    desired.data.databases.find(
      (entry) => entry.name === databaseName && entry.ownerRole === username,
    ) ?? null
  );
}

async function rolePassword(
  db: Db,
  workspaceId: string,
  role: { username: string; secretId: string | null },
) {
  if (!role.secretId) throw new Error("Role secret not found.");
  const secret = await db.secret.findUnique({
    where: { id: role.secretId },
    select: { kind: true },
  });
  const raw = await resolveSecret(workspaceId, role.secretId);
  if (!secret || !raw) throw new Error("Role secret unavailable.");
  try {
    const parsed = JSON.parse(raw.toString("utf8")) as Record<string, unknown>;
    if (secret.kind === "pg_credential") {
      const payload = z
        .object({ username: z.string(), password: z.string() })
        .parse(parsed);
      if (payload.username !== role.username)
        throw new Error("Inconsistent role secret.");
      return payload.password;
    }
    const credentials = z
      .object({
        databases: z
          .array(
            z.object({
              name: z.string(),
              ownerRole: z.string(),
              password: z.string(),
            }),
          )
          .optional(),
      })
      .parse(parsed);
    const entry = credentials.databases?.find(
      (item) => item.ownerRole === role.username,
    );
    if (!entry) throw new Error("Role password not found.");
    return entry.password;
  } finally {
    raw.fill(0);
  }
}

async function desiredOwnerCredentials(
  desiredSpec: unknown,
  username: string,
  ownedDatabases: string[],
) {
  const desired = postgresClusterDesired.safeParse(desiredSpec);
  if (!desired.success) return null;
  return (
    desired.data.databases.find(
      (entry) =>
        entry.ownerRole === username && ownedDatabases.includes(entry.name),
    ) ?? null
  );
}

async function pgPrimary(db: Db, clusterId: string) {
  const cluster = await db.cluster.findUnique({
    where: { id: clusterId },
    include: { members: true },
  });
  if (!cluster || cluster.engine !== "pg")
    throw new Error("PostgreSQL cluster not found.");
  const desired = z
    .object({
      placement: z.array(
        z.object({
          memberName: z.string(),
          pgPort: z.int(),
        }),
      ),
    })
    .parse(cluster.desiredSpec);
  const primary = cluster.members.find(
    (member) => member.actualRole === "primary",
  );
  if (!primary) throw new Error("PostgreSQL primary not found.");
  const placement = desired.placement.find(
    (entry) => entry.memberName === primary.stableMemberName,
  );
  if (!placement) throw new Error("PostgreSQL placement not found.");
  return {
    cluster,
    serverId: primary.serverId,
    memberName: primary.stableMemberName,
    pgPort: placement.pgPort,
  };
}

async function runPgSql(
  db: Db,
  task: {
    id: string;
    workspaceId: string;
    clusterId: string;
  },
  target: Awaited<ReturnType<typeof pgPrimary>>,
  sql: string,
  database: string,
) {
  const request: ClusterSshRequest = {
    serverId: target.serverId,
    requestId: randomUUID(),
    deadline: new Date(Date.now() + 35_000).toISOString(),
    kind: "clusterSql",
    engine: "pg",
    operationId: task.id,
    actionId: randomUUID(),
    expectedRevision: Math.max(1, target.cluster.generation),
    configurationHash: fakeHash(task.id),
    clusterId: target.cluster.id,
    memberName: target.memberName,
    database,
  };
  const result = await executeClusterSshRequest(db, target.serverId, request, {
    sql,
    sqlPort: target.pgPort,
  });
  if (result.state !== "confirmed")
    throw new Error("PostgreSQL SQL execution refused or uncertain.");
  return result;
}

function createRoleSql(role: string, scram: string) {
  const quotedRole = quoteIdentifier(role);
  const verifier = quoteLiteral(scram);
  return [
    `SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', ${quoteLiteral(role)}, ${verifier}) WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${quoteLiteral(role)})\n\\gexec`,
    `ALTER ROLE ${quotedRole} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD ${verifier};`,
  ].join("\n");
}

async function processPgTask(
  db: Db,
  task: {
    id: string;
    workspaceId: string;
    clusterId: string;
    kind: string;
    payload: unknown;
    createdBy: string | null;
  },
) {
  const payload = z.record(z.string(), z.unknown()).parse(task.payload ?? {});
  const target = await pgPrimary(db, task.clusterId);
  if (task.kind === "pg_drop_role") {
    const roleId = resourceUuid(payload.roleId);
    const confirmation = z.string().parse(payload.confirmation);
    const role = await db.clusterRole.findFirst({
      where: {
        id: roleId,
        clusterId: task.clusterId,
        status: { not: "retired" },
      },
    });
    if (!role) throw new Error("Role not found.");
    if (confirmation !== role.username)
      throw new Error("Incorrect typed confirmation.");
    if (role.pendingSecretId)
      throw new Error("Rotation pending for this role.");
    const owned = await db.database.findFirst({
      where: {
        clusterId: task.clusterId,
        ownerRole: role.username,
        status: { not: "retired" },
      },
      select: { name: true },
    });
    if (owned) throw new Error(`This role still owns database ${owned.name}.`);
    const grants = await db.databaseGrant.count({
      where: { roleId: role.id },
    });
    if (grants > 0)
      throw new Error("Remove grants on this role before deleting it.");
    await runPgSql(
      db,
      task,
      target,
      `DROP ROLE ${quoteIdentifier(role.username)};`,
      "postgres",
    );
    await db.clusterRole.update({
      where: { id: role.id },
      data: { status: "retired", updatedAt: new Date() },
    });
    return { username: role.username, dropped: true };
  }
  if (task.kind === "pg_create_role") {
    const roleId = resourceUuid(payload.roleId);
    const role = await db.clusterRole.findFirst({
      where: {
        id: roleId,
        clusterId: task.clusterId,
        status: { not: "retired" },
      },
    });
    if (!role) throw new Error("Role not found.");
    if (["postgres", "replicator", "ha_health"].includes(role.username))
      throw new Error("Reserved identifier.");
    const password = await rolePassword(db, task.workspaceId, role);
    const scram = scramVerifier(password);
    await runPgSql(
      db,
      task,
      target,
      createRoleSql(role.username, scram),
      "postgres",
    );
    await db.clusterRole.update({
      where: { id: role.id },
      data: { status: "ready" },
    });
    return { role: role.username, ready: true };
  }
  if (task.kind === "pg_create_database") {
    let database: {
      id: string;
      clusterId: string;
      name: string;
      ownerRole: string;
      status: string;
      createdAt: Date;
    } | null = null;
    if (payload.databaseId) {
      const databaseId = resourceUuid(payload.databaseId);
      database = await db.database.findFirst({
        where: {
          id: databaseId,
          clusterId: task.clusterId,
          status: { not: "retired" },
        },
      });
    } else {
      const name = identifier(payload.name);
      const ownerRole = identifier(payload.ownerRole ?? "postgres");
      database =
        (await db.database.findFirst({
          where: { clusterId: task.clusterId, name },
        })) ??
        (await db.database.create({
          data: {
            clusterId: task.clusterId,
            name,
            ownerRole,
            status: "provisioning",
          },
        }));
    }
    if (!database) throw new Error("Database not found.");
    const name = identifier(database.name);
    const ownerRole = identifier(database.ownerRole);
    if (
      ["postgres", "template0", "template1", "pgbouncer", "ha_health"].includes(
        name,
      )
    )
      throw new Error("Reserved identifier.");
    if (["replicator", "ha_health"].includes(ownerRole))
      throw new Error("Reserved owner role.");
    let ownerScram: string | null = null;
    let ownerRoleRow: {
      id: string;
      username: string;
      status: string;
      secretId: string | null;
    } | null = null;
    if (ownerRole !== "postgres") {
      ownerRoleRow = await db.clusterRole.findUnique({
        where: {
          clusterId_username: {
            clusterId: task.clusterId,
            username: ownerRole,
          },
        },
      });
      if (!ownerRoleRow) {
        if (!database || database.ownerRole !== ownerRole)
          throw new Error("Owner role not found.");
        const password = randomBytes(32).toString("base64url");
        const ownerSecret = secretRecord(
          task.workspaceId,
          "pg_credential",
          Buffer.from(
            JSON.stringify({ username: ownerRole, password }),
            "utf8",
          ),
        );
        ownerRoleRow = await db.$transaction(async (tx) => {
          await tx.secret.create({ data: ownerSecret });
          return tx.clusterRole.create({
            data: {
              clusterId: task.clusterId,
              username: ownerRole,
              status: "provisioning",
              secretId: ownerSecret.id,
            },
          });
        });
      }
      if (ownerRoleRow.status !== "ready") {
        const password = await rolePassword(db, task.workspaceId, ownerRoleRow);
        ownerScram = scramVerifier(password);
      }
    }
    if (ownerScram && ownerRole !== "postgres") {
      await runPgSql(
        db,
        task,
        target,
        createRoleSql(ownerRole, ownerScram),
        "postgres",
      );
      if (ownerRoleRow)
        await db.clusterRole.update({
          where: { id: ownerRoleRow.id },
          data: { status: "ready" },
        });
    }
    const roleSql =
      ownerRole === "postgres" || !ownerScram
        ? ""
        : createRoleSql(ownerRole, ownerScram);
    const dbSql = [
      `SELECT format('CREATE DATABASE %I OWNER %I', ${quoteLiteral(name)}, ${quoteLiteral(ownerRole)}) WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = ${quoteLiteral(name)})\n\\gexec`,
      `REVOKE ALL ON DATABASE ${quoteIdentifier(name)} FROM PUBLIC;`,
      `GRANT CONNECT, TEMP ON DATABASE ${quoteIdentifier(name)} TO ${quoteIdentifier(ownerRole)};`,
    ].join("\n");
    await runPgSql(
      db,
      task,
      target,
      `${roleSql}${roleSql ? "\n" : ""}${dbSql}`,
      "postgres",
    );
    await runPgSql(
      db,
      task,
      target,
      [
        `ALTER SCHEMA public OWNER TO ${quoteIdentifier(ownerRole)};`,
        "REVOKE ALL ON SCHEMA public FROM PUBLIC;",
        `GRANT USAGE, CREATE ON SCHEMA public TO ${quoteIdentifier(ownerRole)};`,
      ].join("\n"),
      name,
    );
    await db.database.update({
      where: { id: database.id },
      data: { status: "ready" },
    });
    return {
      database: name,
      ownerRole,
    };
  }
  if (task.kind === "pg_apply_grant") {
    const databaseId = resourceUuid(payload.databaseId);
    const roleId = resourceUuid(payload.roleId);
    const grants = grantSetSchema.parse(payload.grants ?? []);
    if (grants.length > 0 && !grants.includes("connect"))
      throw new Error("The connect privilege is required.");
    const database = await db.database.findFirst({
      where: {
        id: databaseId,
        clusterId: task.clusterId,
        status: { not: "retired" },
      },
    });
    if (!database) throw new Error("Database not found.");
    const role = await db.clusterRole.findFirst({
      where: {
        id: roleId,
        clusterId: task.clusterId,
        status: { not: "retired" },
      },
    });
    if (!role) throw new Error("Role not found.");
    if (role.status !== "ready") throw new Error("Role still being created.");
    if (role.username === database.ownerRole)
      throw new Error("The owner role cannot receive a separate grant.");
    const roleSql = quoteIdentifier(role.username);
    const ownerSql = quoteIdentifier(database.ownerRole);
    const dbSql = quoteIdentifier(database.name);
    if (grants.length === 0) {
      await runPgSql(
        db,
        task,
        target,
        `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${roleSql};
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${roleSql};
REVOKE ALL ON SCHEMA public FROM ${roleSql};
ALTER DEFAULT PRIVILEGES FOR ROLE ${ownerSql} IN SCHEMA public REVOKE ALL ON TABLES FROM ${roleSql};
ALTER DEFAULT PRIVILEGES FOR ROLE ${ownerSql} IN SCHEMA public REVOKE ALL ON SEQUENCES FROM ${roleSql};`,
        database.name,
      );
      await runPgSql(
        db,
        task,
        target,
        `REVOKE ALL ON DATABASE ${dbSql} FROM ${roleSql};`,
        "postgres",
      );
      await db.databaseGrant.deleteMany({
        where: { databaseId: database.id, roleId: role.id },
      });
      return {
        database: database.name,
        username: role.username,
        revoked: true,
      };
    }
    await runPgSql(
      db,
      task,
      target,
      `REVOKE ALL ON DATABASE ${dbSql} FROM ${roleSql};
GRANT CONNECT ON DATABASE ${dbSql} TO ${roleSql};`,
      "postgres",
    );
    const lines = [
      `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${roleSql};`,
      `REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${roleSql};`,
      `REVOKE ALL ON SCHEMA public FROM ${roleSql};`,
      `GRANT USAGE ON SCHEMA public TO ${roleSql};`,
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${ownerSql} IN SCHEMA public REVOKE ALL ON TABLES FROM ${roleSql};`,
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${ownerSql} IN SCHEMA public REVOKE ALL ON SEQUENCES FROM ${roleSql};`,
    ];
    if (grants.includes("read")) {
      lines.push(
        `GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${roleSql};`,
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${ownerSql} IN SCHEMA public GRANT SELECT ON TABLES TO ${roleSql};`,
      );
    }
    if (grants.includes("write")) {
      lines.push(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${roleSql};`,
        `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${roleSql};`,
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${ownerSql} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${roleSql};`,
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${ownerSql} IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${roleSql};`,
      );
    }
    await runPgSql(db, task, target, lines.join("\n"), database.name);
    await db.databaseGrant.upsert({
      where: {
        databaseId_roleId: { databaseId: database.id, roleId: role.id },
      },
      create: {
        databaseId: database.id,
        roleId: role.id,
        grants: json(grants),
      },
      update: { grants: json(grants), updatedAt: new Date() },
    });
    return { database: database.name, username: role.username, grants };
  }
  if (task.kind === "pg_change_database_owner") {
    const databaseId = resourceUuid(payload.databaseId);
    const newOwner = identifier(payload.ownerRole);
    const transferObjects = z.boolean().parse(payload.transferObjects ?? false);
    const database = await db.database.findFirst({
      where: {
        id: databaseId,
        clusterId: task.clusterId,
        status: { not: "retired" },
      },
    });
    if (!database) throw new Error("Database not found.");
    if (database.ownerRole === newOwner)
      throw new Error("The database already belongs to this role.");
    if (transferObjects && database.ownerRole === "postgres")
      throw new Error("Transfer of objects owned by postgres is denied.");
    if (newOwner !== "postgres") {
      const role = await db.clusterRole.findUnique({
        where: {
          clusterId_username: { clusterId: task.clusterId, username: newOwner },
        },
        select: { status: true },
      });
      if (!role || role.status !== "ready")
        throw new Error("The new owner must be a ready role.");
    }
    await runPgSql(
      db,
      task,
      target,
      `ALTER DATABASE ${quoteIdentifier(database.name)} OWNER TO ${quoteIdentifier(newOwner)};`,
      "postgres",
    );
    if (transferObjects) {
      await runPgSql(
        db,
        task,
        target,
        `REASSIGN OWNED BY ${quoteIdentifier(database.ownerRole)} TO ${quoteIdentifier(newOwner)};
ALTER SCHEMA public OWNER TO ${quoteIdentifier(newOwner)};`,
        database.name,
      );
    }
    await db.$transaction(async (tx) => {
      await tx.database.update({
        where: { id: database.id },
        data: { ownerRole: newOwner },
      });
      if (newOwner !== "postgres") {
        const role = await tx.clusterRole.findUnique({
          where: {
            clusterId_username: {
              clusterId: task.clusterId,
              username: newOwner,
            },
          },
          select: { id: true },
        });
        if (role)
          await tx.databaseGrant.deleteMany({
            where: { databaseId: database.id, roleId: role.id },
          });
      }
    });
    return { database: database.name, ownerRole: newOwner, transferObjects };
  }
  if (task.kind === "pg_rotate_stage" || task.kind === "pg_rotate_apply") {
    const roleId = resourceUuid(payload.roleId ?? payload.principalId);
    const role = await db.clusterRole.findFirst({
      where: {
        id: roleId,
        clusterId: task.clusterId,
        status: { not: "retired" },
      },
    });
    if (!role) throw new Error("PostgreSQL role not found.");
    if (task.kind === "pg_rotate_stage") {
      if (role.pendingSecretId)
        throw new Error("A rotation is already pending.");
      const password = randomBytes(32).toString("base64url");
      const next = secretRecord(
        task.workspaceId,
        "pg_credential",
        Buffer.from(
          JSON.stringify({ username: role.username, password }),
          "utf8",
        ),
      );
      await db.$transaction(async (tx) => {
        await tx.secret.create({ data: next });
        await tx.clusterRole.update({
          where: { id: role.id },
          data: {
            pendingSecretId: next.id,
            pendingRotatedAt: new Date(),
            updatedAt: new Date(),
          },
        });
      });
      return {
        username: role.username,
        staged: true,
        pendingSecretRef: {
          id: next.id,
          kind: next.kind,
          version: next.version,
        },
      };
    }
    if (!role.pendingSecretId) throw new Error("No pending rotation to apply.");
    const pending = await resolveSecret(task.workspaceId, role.pendingSecretId);
    if (!pending) throw new Error("Pending secret unavailable.");
    let password = "";
    try {
      const parsed = z
        .object({ username: z.string(), password: z.string() })
        .parse(JSON.parse(pending.toString("utf8")));
      if (parsed.username !== role.username)
        throw new Error("Inconsistent rotation secret.");
      password = parsed.password;
    } finally {
      pending.fill(0);
    }
    const scram = scramVerifier(password);
    await runPgSql(
      db,
      task,
      target,
      `ALTER ROLE ${quoteIdentifier(role.username)} LOGIN PASSWORD ${quoteLiteral(scram)};`,
      "postgres",
    );
    const ownedRows = await db.database.findMany({
      where: {
        clusterId: task.clusterId,
        ownerRole: role.username,
        status: { not: "retired" },
      },
      select: { name: true },
    });
    const sharedOwner = await desiredOwnerCredentials(
      target.cluster.desiredSpec,
      role.username,
      ownedRows.map((entry) => entry.name),
    );
    let nextCredentialsSecret: ReturnType<typeof secretRecord> | null = null;
    if (sharedOwner) {
      if (!target.cluster.credentialsSecretId)
        throw new Error("Cluster initial credentials secret not found.");
      const raw = await resolveSecret(
        task.workspaceId,
        target.cluster.credentialsSecretId,
      );
      if (!raw)
        throw new Error("Cluster initial credentials secret unavailable.");
      try {
        const credentials = JSON.parse(raw.toString("utf8")) as {
          databases?: {
            name: string;
            ownerRole: string;
            password: string;
            scram?: string;
          }[];
        } & Record<string, unknown>;
        const entry = credentials.databases?.find(
          (item) =>
            item.name === sharedOwner.name &&
            item.ownerRole === sharedOwner.ownerRole,
        );
        if (!entry)
          throw new Error(
            "Owner database missing from the cluster's initial credentials.",
          );
        entry.password = password;
        entry.scram = scram;
        const payload = Buffer.from(JSON.stringify(credentials), "utf8");
        nextCredentialsSecret = secretRecord(
          task.workspaceId,
          "cluster-credentials",
          payload,
        );
        payload.fill(0);
      } finally {
        raw.fill(0);
      }
    }
    await db.$transaction(async (tx) => {
      if (nextCredentialsSecret) {
        await tx.secret.create({ data: nextCredentialsSecret });
        await tx.cluster.update({
          where: { id: task.clusterId },
          data: {
            credentialsSecretId: nextCredentialsSecret.id,
            updatedAt: new Date(),
          },
        });
      }
      await tx.clusterRole.update({
        where: { id: role.id },
        data: {
          secretId: role.pendingSecretId,
          pendingSecretId: null,
          pendingRotatedAt: null,
          lastRotatedAt: new Date(),
          updatedAt: new Date(),
        },
      });
    });
    return {
      username: role.username,
      staged: false,
      applied: true,
      credentialsUpdated: Boolean(nextCredentialsSecret),
    };
  }
  if (task.kind === "pg_drop_database") {
    const databaseId = resourceUuid(payload.databaseId);
    const confirmation = z.string().parse(payload.confirmation);
    const database = await db.database.findFirst({
      where: {
        id: databaseId,
        clusterId: task.clusterId,
        status: { not: "retired" },
      },
    });
    if (!database) throw new Error("Database not found.");
    if (
      ["postgres", "template0", "template1", "pgbouncer", "ha_health"].includes(
        database.name,
      )
    )
      throw new Error("Protected database cannot be deleted.");
    if (confirmation !== database.name)
      throw new Error("Incorrect typed confirmation.");
    const recent = await db.backupRun.findFirst({
      where: {
        workspaceId: task.workspaceId,
        clusterId: task.clusterId,
        kind: "pg_full",
        status: "verified",
        finishedAt: {
          gte: new Date(
            Date.now() -
              Number(process.env.HA_DESTRUCTIVE_BACKUP_MAX_AGE_HOURS ?? "24") *
                3_600_000,
          ),
        },
      },
      orderBy: { finishedAt: "desc" },
    });
    if (!recent) throw new Error("Recent verified PostgreSQL backup required.");
    await runPgSql(
      db,
      task,
      target,
      `DROP DATABASE ${quoteIdentifier(database.name)};`,
      "postgres",
    );
    await db.$transaction(async (tx) => {
      await tx.databaseGrant.deleteMany({ where: { databaseId: database.id } });
      await tx.database.update({
        where: { id: database.id },
        data: { status: "retired" },
      });
    });
    return {
      database: database.name,
      dropped: true,
      backupRunId: recent.id,
    };
  }
  if (task.kind === "pg_migration") {
    const databaseName = identifier(payload.database);
    const sql = validateMigrationSql(z.string().parse(payload.sql));
    const database = await db.database.findFirst({
      where: {
        clusterId: task.clusterId,
        name: databaseName,
        status: { not: "retired" },
      },
    });
    if (!database) throw new Error("Database not found.");
    await runPgSql(
      db,
      task,
      target,
      `BEGIN;\nSET LOCAL ROLE ${quoteIdentifier(database.ownerRole)};\n${sql}\nCOMMIT;`,
      database.name,
    );
    return { database: database.name, applied: true, statements: 1 };
  }
  throw new Error("Unsupported PostgreSQL task.");
}

async function processRedisTask(
  db: Db,
  task: {
    id: string;
    workspaceId: string;
    clusterId: string;
    kind: string;
    payload: unknown;
  },
) {
  const payload = z.record(z.string(), z.unknown()).parse(task.payload ?? {});
  const context = await loadRedisContext(db, task.clusterId);
  if (!context) throw new Error("Redis context unavailable.");
  const cluster = await db.cluster.findUnique({
    where: { id: task.clusterId },
    include: { members: true },
  });
  const primaryMember = cluster?.members.find(
    (member) => member.actualRole === "primary",
  );
  const primaryNode =
    context.nodes.find(
      (node) => node.memberName === primaryMember?.stableMemberName,
    ) ?? context.nodes.find((node) => node.dataPort);
  if (!primaryNode) throw new Error("Redis primary not found.");
  if (task.kind === "redis_acl_create") {
    const username = z.string().regex(redisAclUsername).parse(payload.username);
    const policy = z
      .enum(["read_only", "read_write", "write_only"])
      .parse(payload.policy);
    const keyPattern = z
      .string()
      .regex(redisAclKeyPattern)
      .parse(payload.keyPattern);
    const reserved = new Set([
      "default",
      "admin",
      "replica",
      "sentinel",
      context.credentials.clientUser,
    ]);
    if (reserved.has(username)) throw new Error("Reserved Redis username.");
    const existing = await db.redisAcl.findFirst({
      where: { clusterId: task.clusterId, username },
      select: { id: true },
    });
    if (existing) throw new Error("Redis ACL user already declared.");
    let password = "";
    let providedSecretId: string | null = null;
    if (payload.secretId) {
      providedSecretId = resourceUuid(payload.secretId);
      const raw = await resolveSecret(task.workspaceId, providedSecretId);
      if (!raw) throw new Error("Provided ACL secret unavailable.");
      password = raw.toString("utf8");
      raw.fill(0);
    } else {
      password = randomBytes(32).toString("base64url");
    }
    const args = aclSetUserArgs({ username, policy, keyPattern, password });
    const dataNodes = context.nodes.filter((entry) => entry.dataPort);
    for (const node of dataNodes) {
      await redisAdminCommand(node, context.pki, context.credentials, args);
      await redisAdminCommand(node, context.pki, context.credentials, [
        "ACL",
        "SAVE",
      ]);
    }
    for (const node of dataNodes) {
      const pong = await redisUserCommand(
        node,
        context.pki,
        username,
        password,
        ["PING"],
      );
      if (pong !== "PONG") throw new Error("Redis ACL verification failed.");
    }
    const secret = providedSecretId
      ? null
      : secretRecord(task.workspaceId, "redis_acl", Buffer.from(password));
    const secretId = providedSecretId ?? secret!.id;
    await db.$transaction(async (tx) => {
      if (secret) await tx.secret.create({ data: secret });
      await tx.redisAcl.create({
        data: {
          workspaceId: task.workspaceId,
          clusterId: task.clusterId,
          username,
          policy,
          keyPattern,
          secretId,
          status: "active",
        },
      });
    });
    const stored = await db.secret.findUnique({
      where: { id: secretId },
      select: { id: true, kind: true, version: true },
    });
    return {
      username,
      policy,
      description: aclPolicyDescription(policy),
      secretRef: stored
        ? { id: stored.id, kind: stored.kind, version: stored.version }
        : null,
      verified: true,
    };
  }
  if (task.kind === "redis_acl_rotate") {
    const aclId = resourceUuid(payload.aclId);
    const row = await db.redisAcl.findFirst({
      where: { id: aclId, clusterId: task.clusterId, status: "active" },
    });
    if (!row) throw new Error("Redis ACL user not found.");
    const policy = z
      .enum(["read_only", "read_write", "write_only"])
      .parse(row.policy);
    const password = randomBytes(32).toString("base64url");
    const args = aclSetUserArgs({
      username: row.username,
      policy,
      keyPattern: row.keyPattern,
      password,
    });
    const dataNodes = context.nodes.filter((entry) => entry.dataPort);
    for (const node of dataNodes) {
      await redisAdminCommand(node, context.pki, context.credentials, args);
      await redisAdminCommand(node, context.pki, context.credentials, [
        "ACL",
        "SAVE",
      ]);
    }
    for (const node of dataNodes) {
      const pong = await redisUserCommand(
        node,
        context.pki,
        row.username,
        password,
        ["PING"],
      );
      if (pong !== "PONG") throw new Error("Unable to verify ACL rotation.");
    }
    const secret = secretRecord(
      task.workspaceId,
      "redis_acl",
      Buffer.from(password),
    );
    await db.$transaction(async (tx) => {
      await tx.secret.create({ data: secret });
      await tx.redisAcl.update({
        where: { id: row.id },
        data: {
          secretId: secret.id,
          lastRotatedAt: new Date(),
        },
      });
    });
    return {
      username: row.username,
      rotated: true,
      secretRef: { id: secret.id, kind: secret.kind, version: secret.version },
    };
  }
  if (task.kind === "redis_acl_delete") {
    const aclId = resourceUuid(payload.aclId);
    const confirmation = z.string().parse(payload.confirmation);
    const row = await db.redisAcl.findFirst({
      where: { id: aclId, clusterId: task.clusterId, status: "active" },
    });
    if (!row) throw new Error("Redis ACL user not found.");
    if (confirmation !== row.username)
      throw new Error("Incorrect typed confirmation.");
    const dataNodes = context.nodes.filter((entry) => entry.dataPort);
    for (const node of dataNodes) {
      await redisAdminCommand(node, context.pki, context.credentials, [
        "ACL",
        "DELUSER",
        row.username,
      ]);
      await redisAdminCommand(node, context.pki, context.credentials, [
        "ACL",
        "SAVE",
      ]);
    }
    await db.redisAcl.update({
      where: { id: row.id },
      data: { status: "retired", updatedAt: new Date() },
    });
    return { username: row.username, deleted: true };
  }
  throw new Error("Unsupported Redis task.");
}

async function waitRotationHealthy(
  db: Db,
  clusterId: string,
  context: NonNullable<Awaited<ReturnType<typeof loadClusterContext>>>,
  pki: NonNullable<Awaited<ReturnType<typeof loadClusterContext>>>["pki"],
  timeoutMs = 100_000,
) {
  const deadline = Date.now() + timeoutMs;
  let last = "unknown";
  while (Date.now() < deadline) {
    const observed = await observeCluster(
      context.nodes,
      pki,
      context.credentials,
    );
    last = JSON.stringify({
      leaders: observed.leaders,
      etcdHealthy: observed.etcdHealthy,
      etcdQuorum: observed.etcdQuorum,
      members: observed.members.map((member) => ({
        name: member.name,
        role: member.role,
        state: member.state,
      })),
    });
    const healthy =
      observed.leaders.length === 1 &&
      observed.etcdQuorum &&
      observed.etcdHealthy.length === context.desired.consensus.length &&
      observed.members.length === context.desired.placement.length &&
      observed.members.every(
        (member) =>
          member.role === "primary" ||
          (member.role === "replica" && member.state === "streaming"),
      );
    if (healthy) return observed;
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
  throw new Error(
    `Cluster unhealthy after PKI rotation step (${last.slice(0, 160)}).`,
  );
}

async function processClusterSyncBackupStorage(
  db: Db,
  task: {
    id: string;
    workspaceId: string;
    clusterId: string;
  },
) {
  const cluster = await db.cluster.findUnique({
    where: { id: task.clusterId },
    include: { members: true },
  });
  if (!cluster || cluster.workspaceId !== task.workspaceId)
    throw new Error("Cluster not found.");
  if (cluster.engine !== "pg") return { skipped: true, reason: "engine" };
  if (!["ready", "degraded", "provisioning"].includes(cluster.status))
    return { skipped: true, reason: cluster.status };
  const context = await loadClusterContext(db, cluster.id);
  if (!context) throw new Error("Cluster context unavailable.");
  if (context.backupStorageError)
    throw new Error(
      `Invalid backup S3 configuration: ${context.backupStorageError}`,
    );
  let synced = 0;
  let primaryMember: string | null = null;
  for (const member of context.desired.placement) {
    const files = buildClusterFiles(context, member.serverId);
    const metadata = fileMetadata(files);
    const artifactId = randomUUID();
    const configurationHash = `sha256:${fakeHash(`${task.id}:${member.serverId}`)}`;
    const staged = await executeClusterSshRequest(
      db,
      member.serverId,
      {
        serverId: member.serverId,
        requestId: randomUUID(),
        deadline: new Date(Date.now() + 25_000).toISOString(),
        kind: "stageClusterFiles",
        engine: "pg",
        operationId: task.id,
        actionId: randomUUID(),
        expectedRevision: Math.max(1, cluster.generation),
        configurationHash,
        clusterId: cluster.id,
        memberName: member.memberName,
        artifactId,
        files: metadata,
      },
      { files },
    );
    if (staged.state !== "confirmed")
      throw new Error(
        `S3 synchronization: unable to upload files on ${member.memberName} (${staged.state === "failed" ? `${staged.code}${staged.details?.reason ? `:${staged.details.reason}` : ""}` : staged.state}).`,
      );
    const applied = await executeClusterSshRequest(db, member.serverId, {
      serverId: member.serverId,
      requestId: randomUUID(),
      deadline: new Date(Date.now() + 60_000).toISOString(),
      kind: "applyClusterNode",
      engine: "pg",
      operationId: task.id,
      actionId: randomUUID(),
      expectedRevision: Math.max(1, cluster.generation),
      configurationHash,
      clusterId: cluster.id,
      memberName: member.memberName,
      artifactId,
      configOnly: true,
    });
    if (applied.state !== "confirmed")
      throw new Error(
        `S3 synchronization: unable to enable on ${member.memberName} (${applied.state === "failed" ? `${applied.code}${applied.details?.reason ? `:${applied.details.reason}` : ""}` : applied.state}).`,
      );
    synced += 1;
    if (
      member.memberName ===
      cluster.members.find((entry) => entry.actualRole === "primary")
        ?.stableMemberName
    )
      primaryMember = member.memberName;
  }
  if (primaryMember && context.backupStorage) {
    const primary = context.desired.placement.find(
      (member) => member.memberName === primaryMember,
    );
    if (primary) {
      const init = await executeClusterSshRequest(db, primary.serverId, {
        serverId: primary.serverId,
        requestId: randomUUID(),
        deadline: new Date(Date.now() + 60_000).toISOString(),
        kind: "clusterBackup",
        engine: "pg",
        operationId: task.id,
        actionId: randomUUID(),
        expectedRevision: Math.max(1, cluster.generation),
        configurationHash: `sha256:${fakeHash(`${task.id}:stanza`)}`,
        clusterId: cluster.id,
        memberName: primaryMember,
        backupId: randomUUID(),
        effect: "initStanza",
      });
      if (init.state !== "confirmed")
        throw new Error(
          `S3 synchronization: unable to initialize stanzas (${init.state === "failed" ? init.code : init.state}).`,
        );
    }
  }
  return {
    syncedNodes: synced,
    totalNodes: context.desired.placement.length,
    stanzasInitialized: Boolean(primaryMember && context.backupStorage),
  };
}

async function processClusterRotatePki(
  db: Db,
  task: {
    id: string;
    workspaceId: string;
    clusterId: string;
  },
) {
  const cluster = await db.cluster.findUnique({
    where: { id: task.clusterId },
    include: { members: true },
  });
  if (!cluster || cluster.workspaceId !== task.workspaceId)
    throw new Error("Cluster not found.");
  if (cluster.engine !== "pg") throw new Error("PostgreSQL PKI rotation only.");
  const context = await loadClusterContext(db, cluster.id);
  if (!context) throw new Error("Cluster PKI context unavailable.");
  const desired = clusterDesired.safeParse(cluster.desiredSpec);
  if (!desired.success) throw new Error("Unreadable cluster specification.");
  const identities = await clusterNodeIdentities(
    db,
    task.workspaceId,
    desired.data,
  );
  for (const serverId of context.nodes.map((node) => node.serverId)) {
    if (!context.pki.nodes[serverId])
      throw new Error(
        "Missing existing certificate: full PKI rotation required outside standard rotation.",
      );
  }
  const previous = context.pki;
  const generated = generateClusterPki(
    task.workspaceId,
    cluster.name,
    identities,
  );
  const bundleCa = `${previous.caCert.trim()}\n${generated.pki.caCert.trim()}\n`;
  const steps: { name: string; pki: ClusterPki }[] = [
    {
      name: "trust-bundle",
      pki: {
        caCert: bundleCa,
        caKey: generated.pki.caKey ?? "",
        nodes: previous.nodes,
      },
    },
    {
      name: "new-node-certs-with-overlap",
      pki: {
        caCert: bundleCa,
        caKey: generated.pki.caKey ?? "",
        nodes: generated.pki.nodes,
      },
    },
    {
      name: "new-ca-only",
      pki: generated.pki,
    },
  ];
  const memberByServer = new Map(
    context.desired.placement.map((member) => [
      member.serverId,
      member.memberName,
    ]),
  );
  for (const step of steps) {
    const stepContext = { ...context, pki: step.pki };
    const observed = await observeCluster(
      context.nodes,
      step.pki,
      context.credentials,
    );
    if (observed.leaders.length !== 1)
      throw new Error(
        `PKI rotation interrupted before ${step.name}: ambiguous primary.`,
      );
    const primaryMember = observed.leaders[0];
    const serverIds = context.nodes
      .map((node) => node.serverId)
      .sort((left, right) => {
        const leftPrimary = memberByServer.get(left) === primaryMember ? 1 : 0;
        const rightPrimary =
          memberByServer.get(right) === primaryMember ? 1 : 0;
        return leftPrimary - rightPrimary;
      });
    for (const serverId of serverIds) {
      const files = buildClusterFiles(stepContext, serverId);
      const metadata = fileMetadata(files);
      const artifactId = randomUUID();
      const memberName = memberByServer.get(serverId) ?? serverId;
      const staged = await executeClusterSshRequest(
        db,
        serverId,
        {
          serverId,
          requestId: randomUUID(),
          deadline: new Date(Date.now() + 25_000).toISOString(),
          kind: "stageClusterFiles",
          engine: "pg",
          operationId: task.id,
          actionId: randomUUID(),
          expectedRevision: Math.max(1, cluster.generation),
          configurationHash: `sha256:${fakeHash(task.id)}`,
          clusterId: cluster.id,
          memberName,
          artifactId,
          files: metadata,
        },
        { files },
      );
      if (staged.state !== "confirmed")
        throw new Error(
          `PKI step ${step.name}: staging failed on a server (${staged.state === "failed" ? `${staged.code}${staged.details?.reason ? `:${staged.details.reason}` : ""}` : staged.state}).`,
        );
      const applied = await executeClusterSshRequest(db, serverId, {
        serverId,
        requestId: randomUUID(),
        deadline: new Date(Date.now() + 75_000).toISOString(),
        kind: "applyClusterNode",
        engine: "pg",
        operationId: task.id,
        actionId: randomUUID(),
        expectedRevision: Math.max(1, cluster.generation),
        configurationHash: `sha256:${fakeHash(task.id)}`,
        clusterId: cluster.id,
        memberName,
        artifactId,
        recreate: true,
      });
      if (applied.state !== "confirmed")
        throw new Error(
          `PKI step ${step.name}: restart failed on a server (${applied.state === "failed" ? `${applied.code}${applied.details?.reason ? `:${applied.details.reason}` : ""}` : applied.state}).`,
        );
    }
    await waitRotationHealthy(db, cluster.id, context, step.pki);
  }
  await db.$transaction(async (tx) => {
    await tx.secret.create({ data: generated.secret });
    await tx.cluster.update({
      where: { id: cluster.id },
      data: { pkiSecretId: generated.secret.id, updatedAt: new Date() },
    });
  });
  return {
    rotated: true,
    phases: steps.length,
    servers: context.nodes.length,
    caRotated: true,
    previousCaKeyPresent: Boolean(previous.caKey),
    newCaFingerprint: createHash("sha256")
      .update(generated.pki.caCert)
      .digest("hex")
      .slice(0, 16),
  };
}

async function processClusterRetire(
  db: Db,
  task: {
    id: string;
    workspaceId: string;
    clusterId: string;
    payload: unknown;
  },
) {
  const payload = z.record(z.string(), z.unknown()).parse(task.payload ?? {});
  const confirmation = z.string().parse(payload.confirmation);
  const deleteVolumes = payload.deleteVolumes === true;
  const cluster = await db.cluster.findUnique({
    where: { id: task.clusterId },
    include: { members: true, consensus: true },
  });
  if (!cluster || cluster.workspaceId !== task.workspaceId)
    throw new Error("Cluster not found.");
  if (cluster.status === "deleted")
    return { deleted: true, alreadyDeleted: true };
  if (cluster.status === "retired" && !deleteVolumes)
    return { retired: true, alreadyRetired: true, volumesRetained: true };
  if (confirmation !== cluster.name)
    throw new Error("Incorrect cluster typed confirmation.");
  const activePoints = await db.accessPoint.count({
    where: { clusterId: cluster.id, lifecycle: { not: "retired" } },
  });
  if (activePoints > 0)
    throw new Error(
      "Remove dependent access points first before removing the cluster.",
    );
  const activeOperation = await db.operation.findFirst({
    where: {
      workspaceId: task.workspaceId,
      resourceKind: "cluster",
      resourceId: cluster.id,
      state: {
        in: [
          "queued",
          "running",
          "waiting_connection",
          "waiting_operator",
          "blocked",
        ],
      },
    },
    select: { id: true },
  });
  if (activeOperation)
    throw new Error(
      "An operation is running or blocked on this cluster. Finish or resume it before deleting it.",
    );
  const neverProvisioned =
    cluster.observedGeneration === null &&
    ["draft", "provisioning"].includes(cluster.status);
  let backupRunId: string | null = null;
  if (!neverProvisioned && !deleteVolumes) {
    const maxAgeHours = Number(
      process.env.HA_DESTRUCTIVE_BACKUP_MAX_AGE_HOURS ?? "24",
    );
    const recent = await db.backupRun.findFirst({
      where: {
        workspaceId: task.workspaceId,
        clusterId: cluster.id,
        status: "verified",
        kind: cluster.engine === "redis" ? "redis_rdb" : "pg_full",
        finishedAt: { gte: new Date(Date.now() - maxAgeHours * 3_600_000) },
      },
      select: { id: true },
    });
    if (!recent)
      throw new Error(
        "A recent verified backup is required before removing the cluster.",
      );
    backupRunId = recent.id;
  }
  const serverIds = [
    ...new Set([
      ...cluster.members.map((entry) => entry.serverId),
      ...cluster.consensus.map((entry) => entry.serverId),
    ]),
  ];
  const stopped: string[] = [];
  if (cluster.status !== "retired") {
    for (const serverId of serverIds) {
      const result = await executeClusterSshRequest(db, serverId, {
        serverId,
        requestId: randomUUID(),
        deadline: new Date(Date.now() + 65_000).toISOString(),
        kind: "clusterBackup",
        engine: cluster.engine === "redis" ? "redis" : "pg",
        operationId: task.id,
        actionId: randomUUID(),
        expectedRevision: Math.max(1, cluster.generation),
        configurationHash: fakeHash(task.id),
        clusterId: cluster.id,
        memberName: "retire",
        backupId: randomUUID(),
        effect: "retire",
      });
      if (result.state !== "confirmed")
        throw new Error(
          `Incomplete removal on a server (${result.state === "failed" ? result.code : "uncertain"}).`,
        );
      stopped.push(serverId);
    }
  }
  if (deleteVolumes) {
    const project = clusterProjectName(
      cluster.id,
      cluster.engine === "redis" ? "redis" : "pg",
    );
    const volumeRows = await db.volume.findMany({
      where: {
        workspaceId: task.workspaceId,
        name: { startsWith: `${project}-` },
        lifecycle: { not: "deleted" },
      },
      orderBy: { name: "asc" },
      select: { serverId: true, name: true },
    });
    const desired =
      cluster.engine === "pg"
        ? postgresClusterDesired.safeParse(cluster.desiredSpec)
        : null;
    const expectedBackupVolumes = desired?.success
      ? desired.data.placement.map((member) => ({
          serverId: member.serverId,
          name: `${project}-${member.memberName}-pgbackrest`,
        }))
      : [];
    const volumesByName = new Map(
      [...volumeRows, ...expectedBackupVolumes].map((entry) => [
        `${entry.serverId}:${entry.name}`,
        entry,
      ]),
    );
    const volumes = [...volumesByName.values()].sort((left, right) =>
      left.name.localeCompare(right.name),
    );
    if (volumes.length > 120)
      throw new Error("Volume inventory too large for deletion.");
    const purged =
      volumes.length === 0
        ? { servers: 0, removed: 0, missing: 0 }
        : await purgeClusterScopedVolumes(db, task, cluster, volumes);
    await db.$transaction(async (tx) => {
      if (volumes.length > 0) {
        await tx.volume.updateMany({
          where: {
            workspaceId: task.workspaceId,
            OR: volumes.map((entry) => ({
              serverId: entry.serverId,
              name: entry.name,
            })),
          },
          data: { lifecycle: "deleted" },
        });
      }
      await tx.portReservation.deleteMany({
        where: { instanceId: cluster.id },
      });
      await tx.cluster.update({
        where: { id: cluster.id },
        data: { status: "deleted", health: "unknown", updatedAt: new Date() },
      });
      await tx.audit.create({
        data: {
          workspaceId: task.workspaceId,
          actorId: "worker",
          action: "cluster_delete.completed",
          outcome: "success",
          requestId: task.id,
          targetId: cluster.id,
        },
      });
    });
    return {
      deleted: true,
      retired: true,
      servers: stopped.length,
      volumes: volumes.length,
      removed: purged.removed,
      missing: purged.missing,
      volumesRetained: false,
      backupRunId: null,
      neverProvisioned,
    };
  }
  await db.cluster.update({
    where: { id: cluster.id },
    data: { status: "retired", health: "unknown" },
  });
  return {
    retired: true,
    servers: stopped.length,
    volumesRetained: true,
    backupRunId,
    neverProvisioned,
  };
}

export async function processNextDataTask(db: Db) {
  const task = await db.dataTask.findFirst({
    where: { status: "queued" },
    orderBy: { createdAt: "asc" },
  });
  if (!task) return false;
  const claimed = await db.dataTask.updateMany({
    where: { id: task.id, status: "queued" },
    data: { status: "running", startedAt: new Date() },
  });
  if (!claimed.count) return true;
  try {
    const cluster = await db.cluster.findUnique({
      where: { id: task.clusterId },
      select: { engine: true, workspaceId: true },
    });
    if (!cluster || cluster.workspaceId !== task.workspaceId)
      throw new Error("Cluster not found for this task.");
    const result =
      task.kind === "cluster_retire"
        ? await processClusterRetire(db, task)
        : task.kind === "cluster_rotate_pki"
          ? await processClusterRotatePki(db, task)
          : task.kind === "cluster_replace_consensus"
            ? await processClusterReplaceConsensus(db, task)
            : task.kind === "cluster_sync_backup_config"
              ? await processClusterSyncBackupStorage(db, task)
              : task.kind === "cluster_rotate_credentials"
                ? cluster.engine === "redis"
                  ? await processRedisClusterRotateCredentials(db, task)
                  : await processClusterRotateCredentials(db, task)
                : task.kind === "cluster_purge_volumes"
                  ? await processClusterPurgeVolumes(db, task)
                  : cluster.engine === "redis"
                    ? await processRedisTask(db, task)
                    : await processPgTask(db, task);
    await db.$transaction(async (tx) => {
      await tx.dataTask.update({
        where: { id: task.id },
        data: {
          status: "succeeded",
          result: json(result),
          finishedAt: new Date(),
        },
      });
      await tx.audit.create({
        data: {
          workspaceId: task.workspaceId,
          actorId: task.createdBy ?? "worker",
          action: `data_task.${task.kind}.succeeded`,
          outcome: "success",
          requestId: task.id,
          targetId: task.id,
        },
      });
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message.slice(0, 240) : "Task failed.";
    await db.$transaction(async (tx) => {
      await tx.dataTask.update({
        where: { id: task.id },
        data: {
          status: "failed",
          error: message,
          finishedAt: new Date(),
        },
      });
      if (task.kind === "cluster_purge_volumes") {
        const purge = z
          .object({ purgeRequestId: z.uuid() })
          .safeParse(task.payload ?? null);
        if (purge.success)
          await tx.volumePurgeRequest.updateMany({
            where: {
              id: purge.data.purgeRequestId,
              workspaceId: task.workspaceId,
              status: { in: ["queued", "running"] },
            },
            data: {
              status: "failed",
              result: json({ error: message }),
              updatedAt: new Date(),
            },
          });
      }
      await tx.audit.create({
        data: {
          workspaceId: task.workspaceId,
          actorId: task.createdBy ?? "worker",
          action: `data_task.${task.kind}.failed`,
          outcome: "failure",
          requestId: task.id,
          targetId: task.id,
        },
      });
    });
  }
  return true;
}
