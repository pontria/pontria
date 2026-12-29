import { randomBytes } from "node:crypto";
import {
  clusterInternalCredentialsView,
  clusterReplaceConsensusRequest,
  clusterRetireRequest,
  clusterRotateCredentialsRequest,
  clusterRotatePkiRequest,
  type DataTaskView,
  dataTaskKind,
  dataTaskView,
  internalCredentialTarget,
  pgChangeOwnerRequest,
  pgCredentialsRevealRequest,
  pgDatabaseCreateRequest,
  pgDatabaseDropRequest,
  pgGrantUpdateRequest,
  pgMigrationRequest,
  pgRoleCreateRequest,
  pgRoleDeleteRequest,
  pgRoleView,
  pgSecretRotateRequest,
  postgresClusterDesired,
  redisAclCreateRequest,
  redisAclDeleteRequest,
  redisClusterDesired,
  redisCredentialsRevealRequest,
  redisCredentialsView,
  redisInternalCredentialsView,
  redisInternalCredentialTarget,
  volumePurgeApproveRequest,
  volumePurgeCreateRequest,
  volumePurgeRequestView,
} from "@ha-manager/contracts";
import {
  database,
  type Prisma,
  resolveSecret,
  secretRecord,
} from "@ha-manager/db";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { verifyPassword } from "better-auth/crypto";
import { z } from "zod";
import { type Environment, fail, requirePermission } from "./api";
import { clusterPreflight } from "./cluster-shared";
import { validateMigrationSql } from "./pg-databases";

const uuid = z.uuid();
type Db = Awaited<ReturnType<typeof database>>;
type TaskRecord = NonNullable<Awaited<ReturnType<Db["dataTask"]["findFirst"]>>>;

function json(value: unknown) {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function taskDto(task: TaskRecord): DataTaskView {
  const result = z
    .record(z.string(), z.unknown())
    .safeParse(task.result ?? null);
  return dataTaskView.parse({
    id: task.id,
    clusterId: task.clusterId,
    kind: dataTaskKind.parse(task.kind),
    status: z
      .enum(["queued", "running", "succeeded", "failed"])
      .parse(task.status),
    result: result.success ? result.data : null,
    error: task.error,
    startedAt: task.startedAt?.toISOString() ?? null,
    finishedAt: task.finishedAt?.toISOString() ?? null,
    createdAt: task.createdAt.toISOString(),
  });
}

function requireAdmin(c: Parameters<typeof fail>[0]) {
  return c.get("actor").role === "admin";
}

async function verifyActorPassword(db: Db, userId: string, password: string) {
  const account = await db.account.findFirst({
    where: { userId, providerId: "credential" },
    select: { password: true },
  });
  if (!account?.password) return false;
  return verifyPassword({ hash: account.password, password });
}

async function recentClusterBackup(
  db: Db,
  workspaceId: string,
  clusterId: string,
  engine: string,
) {
  const maxAgeHours = Number(
    process.env.HA_DESTRUCTIVE_BACKUP_MAX_AGE_HOURS ?? "24",
  );
  return db.backupRun.findFirst({
    where: {
      workspaceId,
      clusterId,
      kind: engine === "redis" ? "redis_rdb" : "pg_full",
      status: "verified",
      finishedAt: { gte: new Date(Date.now() - maxAgeHours * 3_600_000) },
    },
    orderBy: { finishedAt: "desc" },
    select: { id: true },
  });
}

type PurgeRequestRecord = NonNullable<
  Awaited<ReturnType<Db["volumePurgeRequest"]["findFirst"]>>
>;

async function purgeDto(
  db: Db,
  request: PurgeRequestRecord,
  approvals: { userId: string; approvedAt: Date }[],
) {
  const volumes = z
    .array(z.strictObject({ serverId: z.uuid(), name: z.string() }))
    .parse(request.volumes);
  const serverIds = [...new Set(volumes.map((entry) => entry.serverId))];
  const [servers, rows, result] = await Promise.all([
    db.server.findMany({
      where: { id: { in: serverIds } },
      select: { id: true, name: true },
    }),
    db.volume.findMany({
      where: {
        workspaceId: request.workspaceId,
        OR: volumes.map((entry) => ({
          serverId: entry.serverId,
          name: entry.name,
        })),
      },
      select: { serverId: true, name: true, lifecycle: true },
    }),
    Promise.resolve(
      z.record(z.string(), z.unknown()).safeParse(request.result ?? null),
    ),
  ]);
  const serverNames = new Map(
    servers.map((server) => [server.id, server.name]),
  );
  const lifecycles = new Map(
    rows.map((row) => [`${row.serverId}:${row.name}`, row.lifecycle]),
  );
  return volumePurgeRequestView.parse({
    id: request.id,
    clusterId: request.clusterId,
    status: z
      .enum(["pending_approval", "queued", "running", "succeeded", "failed"])
      .parse(request.status),
    reason: request.reason,
    backupRunId: request.backupRunId,
    volumes: volumes.map((entry) => ({
      serverId: entry.serverId,
      serverName: serverNames.get(entry.serverId) ?? entry.serverId,
      name: entry.name,
      lifecycle: lifecycles.get(`${entry.serverId}:${entry.name}`) ?? "retain",
    })),
    requestedBy: request.requestedBy,
    approvals: approvals.map((entry) => ({
      userId: entry.userId,
      approvedAt: entry.approvedAt.toISOString(),
    })),
    approvalCount: Math.min(2, approvals.length),
    taskId: request.taskId,
    result: result.success ? result.data : null,
    expiresAt: request.expiresAt.toISOString(),
    createdAt: request.createdAt.toISOString(),
    updatedAt: request.updatedAt.toISOString(),
  });
}

async function loadCluster(
  db: Db,
  workspaceId: string,
  clusterId: string,
  engine: "pg" | "redis",
) {
  const cluster = await db.cluster.findFirst({
    where: { id: clusterId, workspaceId, engine },
    select: { id: true, workspaceId: true, generation: true, status: true },
  });
  return cluster;
}

export function registerDataAdmin(api: OpenAPIHono<Environment>) {
  for (const [method, path, status] of [
    ["get", "/clusters/{id}/roles", 200],
    ["post", "/clusters/{id}/roles", 202],
    ["post", "/clusters/{id}/roles/{roleId}/rotate", 202],
    ["post", "/clusters/{id}/roles/{roleId}/credentials", 200],
    ["delete", "/clusters/{id}/roles/{roleId}", 202],
    ["post", "/clusters/{id}/databases", 202],
    ["delete", "/clusters/{id}/databases/{databaseId}", 202],
    ["post", "/clusters/{id}/databases/{databaseId}/grants", 202],
    ["delete", "/clusters/{id}/databases/{databaseId}/grants/{roleId}", 202],
    ["post", "/clusters/{id}/databases/{databaseId}/owner", 202],
    ["post", "/clusters/{id}/migrations", 202],
    ["post", "/clusters/{id}/redis-acls", 202],
    ["post", "/clusters/{id}/redis-acls/{aclId}/rotate", 202],
    ["delete", "/clusters/{id}/redis-acls/{aclId}", 202],
    ["post", "/clusters/{id}/redis-credentials", 200],
    ["get", "/clusters/{id}/tasks", 200],
    ["get", "/clusters/{id}/tasks/{taskId}", 200],
    ["post", "/clusters/{id}/retire", 202],
    ["post", "/clusters/{id}/rotate-pki", 202],
    ["post", "/clusters/{id}/replace-consensus", 202],
    ["post", "/clusters/{id}/internal-credentials/rotate", 202],
    ["get", "/clusters/{id}/internal-credentials", 200],
    ["post", "/clusters/{id}/purge-requests", 201],
    ["get", "/clusters/{id}/purge-requests", 200],
    ["post", "/clusters/{id}/purge-requests/{requestId}/approve", 202],
  ] as const) {
    const pathParams = {
      ...(path.includes("{id}") ? { id: uuid } : {}),
      ...(path.includes("{roleId}") ? { roleId: uuid } : {}),
      ...(path.includes("{databaseId}") ? { databaseId: uuid } : {}),
      ...(path.includes("{aclId}") ? { aclId: uuid } : {}),
      ...(path.includes("{requestId}") ? { requestId: uuid } : {}),
    };
    api.openAPIRegistry.registerPath({
      method,
      path,
      request: {
        ...(Object.keys(pathParams).length > 0
          ? { params: z.object(pathParams) }
          : {}),
      },
      responses: {
        [status]: { description: "Data administration response" },
        401: { description: "Authentication required" },
        403: { description: "Permission denied" },
        404: { description: "Resource not found" },
      },
    });
  }

  api.get(
    "/clusters/:id/roles",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const db = await database();
      const actor = c.get("actor");
      const cluster = await loadCluster(db, actor.workspaceId, id.data, "pg");
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "PostgreSQL cluster not found.");
      const [roles, databases] = await Promise.all([
        db.clusterRole.findMany({
          where: { clusterId: cluster.id, status: { not: "retired" } },
          include: {
            grants: {
              include: {
                database: { select: { id: true, name: true, status: true } },
              },
            },
          },
          orderBy: { username: "asc" },
        }),
        db.database.findMany({
          where: { clusterId: cluster.id, status: { not: "retired" } },
          select: { id: true, name: true, ownerRole: true },
        }),
      ]);
      const secretIds = roles.flatMap((role) =>
        [role.secretId, role.pendingSecretId].filter((value): value is string =>
          Boolean(value),
        ),
      );
      const secrets = await db.secret.findMany({
        where: { workspaceId: actor.workspaceId, id: { in: secretIds } },
        select: { id: true, kind: true, version: true },
      });
      const ref = (secretId: string | null) => {
        const secret = secretId
          ? secrets.find((entry) => entry.id === secretId)
          : null;
        return secret
          ? { id: secret.id, kind: secret.kind, version: secret.version }
          : null;
      };
      const items = roles.map((role) => {
        const grants = role.grants
          .filter((grant) => grant.database.status !== "retired")
          .map((grant) => {
            const parsed = z
              .array(z.enum(["connect", "read", "write"]))
              .safeParse(grant.grants);
            return {
              databaseId: grant.databaseId,
              databaseName: grant.database.name,
              grants: parsed.success ? parsed.data : ["connect"],
            };
          });
        return pgRoleView.parse({
          id: role.id,
          username: role.username,
          status: role.status,
          secretRef: ref(role.secretId),
          pendingSecretRef: ref(role.pendingSecretId),
          lastRotatedAt: role.lastRotatedAt?.toISOString() ?? null,
          createdAt: role.createdAt.toISOString(),
          ownedDatabases: databases
            .filter((entry) => entry.ownerRole === role.username)
            .map((entry) => ({ id: entry.id, name: entry.name })),
          grants,
        });
      });
      return c.json({ items, nextCursor: null });
    },
  );

  api.post(
    "/clusters/:id/roles",
    requirePermission("deployments:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const input = pgRoleCreateRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Check the role name and password.",
        );
      const db = await database();
      const actor = c.get("actor");
      const cluster = await loadCluster(db, actor.workspaceId, id.data, "pg");
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "PostgreSQL cluster not found.");
      if (cluster.status !== "ready")
        return fail(c, 422, "E_PREFLIGHT_INVALID", "Cluster not ready.");
      const existing = await db.clusterRole.findFirst({
        where: {
          clusterId: cluster.id,
          username: input.data.username,
          status: { not: "retired" },
        },
        select: { id: true },
      });
      if (existing)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "This role already exists on the cluster.",
        );
      const password =
        input.data.password ?? randomBytes(32).toString("base64url");
      const secret = secretRecord(
        actor.workspaceId,
        "pg_credential",
        Buffer.from(
          JSON.stringify({ username: input.data.username, password }),
          "utf8",
        ),
      );
      const task = await db.$transaction(async (tx) => {
        await tx.secret.create({ data: secret });
        const role = await tx.clusterRole.create({
          data: {
            clusterId: cluster.id,
            username: input.data.username,
            status: "provisioning",
            secretId: secret.id,
          },
        });
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "pg_create_role",
            payload: json({ roleId: role.id }),
            createdBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "data_task.pg_create_role.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.post(
    "/clusters/:id/roles/:roleId/rotate",
    requirePermission("deployments:write"),
    async (c) => {
      if (!requireAdmin(c))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Secret rotation is restricted to administrators.",
        );
      const id = uuid.safeParse(c.req.param("id"));
      const roleId = uuid.safeParse(c.req.param("roleId"));
      if (!id.success || !roleId.success)
        return fail(c, 404, "E_NOT_FOUND", "Role not found.");
      const input = pgSecretRotateRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(c, 400, "E_INVALID_REQUEST", "Invalid rotation mode.");
      const db = await database();
      const actor = c.get("actor");
      const cluster = await loadCluster(db, actor.workspaceId, id.data, "pg");
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "PostgreSQL cluster not found.");
      const role = await db.clusterRole.findFirst({
        where: {
          id: roleId.data,
          clusterId: cluster.id,
          status: { not: "retired" },
        },
      });
      if (!role) return fail(c, 404, "E_NOT_FOUND", "Role not found.");
      const secret = role.secretId
        ? await db.secret.findUnique({ where: { id: role.secretId } })
        : null;
      if (
        !secret ||
        (secret.kind !== "pg_credential" &&
          secret.kind !== "cluster-credentials")
      )
        return fail(
          c,
          422,
          "E_UNSUPPORTED",
          "This role has no rotatable secret.",
        );
      if (input.data.mode === "stage" && role.pendingSecretId)
        return fail(c, 409, "E_CONFLICT", "A rotation is already pending.");
      if (input.data.mode === "apply" && !role.pendingSecretId)
        return fail(c, 422, "E_PREFLIGHT_INVALID", "No pending rotation.");
      const task = await db.$transaction(async (tx) => {
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind:
              input.data.mode === "stage"
                ? "pg_rotate_stage"
                : "pg_rotate_apply",
            payload: json({ roleId: role.id }),
            createdBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: `data_task.pg_rotate_${input.data.mode}.queued`,
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.post(
    "/clusters/:id/roles/:roleId/credentials",
    requirePermission("deployments:write"),
    async (c) => {
      if (!requireAdmin(c))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Revealing credentials is restricted to administrators.",
        );
      const id = uuid.safeParse(c.req.param("id"));
      const roleId = uuid.safeParse(c.req.param("roleId"));
      if (!id.success || !roleId.success)
        return fail(c, 404, "E_NOT_FOUND", "Role not found.");
      const input = pgCredentialsRevealRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(c, 400, "E_INVALID_REQUEST", "Password required.");
      const db = await database();
      const actor = c.get("actor");
      if (!(await verifyActorPassword(db, actor.userId, input.data.password)))
        return fail(c, 403, "E_FORBIDDEN", "Incorrect administrator password.");
      const cluster = await loadCluster(db, actor.workspaceId, id.data, "pg");
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "PostgreSQL cluster not found.");
      const role = await db.clusterRole.findFirst({
        where: {
          id: roleId.data,
          clusterId: cluster.id,
          status: { not: "retired" },
        },
        include: {
          grants: {
            include: {
              database: { select: { name: true, status: true } },
            },
          },
        },
      });
      if (!role) return fail(c, 404, "E_NOT_FOUND", "Role not found.");
      if (!role.secretId)
        return fail(c, 422, "E_PREFLIGHT_INVALID", "No secret available.");
      const raw = await resolveSecret(actor.workspaceId, role.secretId);
      if (!raw)
        return fail(c, 422, "E_PREFLIGHT_INVALID", "Secret unavailable.");
      let password = "";
      let kind = "pg_credential";
      try {
        const secret = await db.secret.findUnique({
          where: { id: role.secretId },
          select: { kind: true },
        });
        kind = secret?.kind ?? kind;
        const parsed = JSON.parse(raw.toString("utf8")) as Record<
          string,
          unknown
        >;
        if (kind === "pg_credential") {
          const payload = z
            .object({ username: z.string(), password: z.string() })
            .parse(parsed);
          if (payload.username !== role.username)
            throw new Error("Inconsistent role secret.");
          password = payload.password;
        } else {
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
          if (!entry) throw new Error("Role secret not found.");
          password = entry.password;
        }
      } catch {
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Secret unreadable or inconsistent.",
        );
      } finally {
        raw.fill(0);
      }
      const databases = await db.database.findMany({
        where: { clusterId: cluster.id, status: { not: "retired" } },
        select: {
          name: true,
          ownerRole: true,
          grants: { where: { roleId: role.id }, select: { id: true } },
        },
        orderBy: { name: "asc" },
      });
      const visible = databases
        .filter(
          (entry) =>
            entry.ownerRole === role.username || entry.grants.length > 0,
        )
        .map((entry) => entry.name);
      const clusterInfo = await db.cluster.findUnique({
        where: { id: cluster.id },
        select: {
          desiredSpec: true,
          pkiSecretId: true,
          members: {
            where: { actualRole: "primary" },
            select: { stableMemberName: true, serverId: true },
          },
        },
      });
      const desired = postgresClusterDesired.safeParse(
        clusterInfo?.desiredSpec ?? null,
      );
      const primary = clusterInfo?.members[0] ?? null;
      const placement = primary
        ? desired.success
          ? desired.data.placement.find(
              (entry) => entry.memberName === primary.stableMemberName,
            )
          : null
        : null;
      const server = primary
        ? await db.server.findUnique({
            where: { id: primary.serverId },
            select: { sshConnection: { select: { address: true } } },
          })
        : null;
      const host = server?.sshConnection?.address ?? null;
      const port = placement?.pgPort ?? null;
      const sslMode =
        desired.success && desired.data.tls.enabled ? "verify-full" : "disable";
      const uriHost = host?.includes(":") ? `[${host}]` : host;
      const connections = visible.map((database) => ({
        database,
        host,
        port,
        sslMode,
        primaryMember: primary?.stableMemberName ?? null,
        uri:
          uriHost && port
            ? `postgresql://${encodeURIComponent(role.username)}:${encodeURIComponent(password)}@${uriHost}:${port}/${encodeURIComponent(database)}?sslmode=${sslMode}`
            : null,
      }));
      let caCertificate: string | null = null;
      if (clusterInfo?.pkiSecretId) {
        const pkiRaw = await resolveSecret(
          actor.workspaceId,
          clusterInfo.pkiSecretId,
        );
        if (pkiRaw) {
          try {
            const parsed = z
              .object({ caCert: z.string() })
              .safeParse(JSON.parse(pkiRaw.toString("utf8")));
            if (parsed.success) caCertificate = parsed.data.caCert;
          } catch {
            /* CA absente ou secret legacy */
          } finally {
            pkiRaw.fill(0);
          }
        }
      }
      await db.audit.create({
        data: {
          workspaceId: actor.workspaceId,
          actorId: actor.userId,
          action: "data_task.pg_role_credentials_revealed",
          outcome: "success",
          requestId: c.get("requestId"),
          targetId: role.id,
        },
      });
      return c.json({
        username: role.username,
        password,
        kind,
        databases: visible,
        connections,
        caCertificate,
      });
    },
  );

  api.delete(
    "/clusters/:id/roles/:roleId",
    requirePermission("deployments:write"),
    async (c) => {
      if (!requireAdmin(c))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Deleting a role is restricted to administrators.",
        );
      const id = uuid.safeParse(c.req.param("id"));
      const roleId = uuid.safeParse(c.req.param("roleId"));
      if (!id.success || !roleId.success)
        return fail(c, 404, "E_NOT_FOUND", "Role not found.");
      const input = pgRoleDeleteRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(c, 422, "E_PREFLIGHT_INVALID", "Confirmation required.");
      const db = await database();
      const actor = c.get("actor");
      const cluster = await loadCluster(db, actor.workspaceId, id.data, "pg");
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "PostgreSQL cluster not found.");
      const role = await db.clusterRole.findFirst({
        where: {
          id: roleId.data,
          clusterId: cluster.id,
          status: { not: "retired" },
        },
        include: {
          grants: {
            include: {
              database: { select: { name: true, status: true } },
            },
          },
        },
      });
      if (!role) return fail(c, 404, "E_NOT_FOUND", "Role not found.");
      if (input.data.confirmation !== role.username)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Enter the exact role name to confirm its deletion.",
        );
      if (role.pendingSecretId)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "A rotation is pending for this role; apply it before deletion.",
        );
      const owned = await db.database.findFirst({
        where: {
          clusterId: cluster.id,
          ownerRole: role.username,
          status: { not: "retired" },
        },
        select: { name: true },
      });
      if (owned)
        return fail(
          c,
          409,
          "E_CONFLICT",
          `This role still owns database ${owned.name}. Transfer ownership first.`,
        );
      const activeGrants = role.grants.filter(
        (grant) => grant.database.status !== "retired",
      );
      if (activeGrants.length > 0)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "Revoke access granted to this role before deleting it.",
        );
      const task = await db.$transaction(async (tx) => {
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "pg_drop_role",
            payload: json({
              roleId: role.id,
              confirmation: input.data.confirmation,
            }),
            createdBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "data_task.pg_drop_role.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.post(
    "/clusters/:id/databases",
    requirePermission("deployments:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const input = pgDatabaseCreateRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Check the database and role identifiers.",
        );
      const db = await database();
      const actor = c.get("actor");
      const cluster = await loadCluster(db, actor.workspaceId, id.data, "pg");
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "PostgreSQL cluster not found.");
      if (cluster.status !== "ready")
        return fail(c, 422, "E_PREFLIGHT_INVALID", "Cluster not ready.");
      const ownerRole = input.data.ownerRole;
      if (ownerRole === "postgres" && input.data.newOwner)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "The built-in postgres role cannot be recreated.",
        );
      const existingDatabase = await db.database.findUnique({
        where: {
          clusterId_name: { clusterId: cluster.id, name: input.data.name },
        },
        select: { id: true, status: true },
      });
      if (existingDatabase && existingDatabase.status !== "retired")
        return fail(
          c,
          409,
          "E_CONFLICT",
          "This database already exists on the cluster.",
        );
      let existingOwner: { id: string; status: string } | null = null;
      if (ownerRole !== "postgres") {
        existingOwner = await db.clusterRole.findUnique({
          where: {
            clusterId_username: { clusterId: cluster.id, username: ownerRole },
          },
          select: { id: true, status: true },
        });
        if (input.data.newOwner) {
          if (existingOwner && existingOwner.status !== "retired")
            return fail(
              c,
              409,
              "E_CONFLICT",
              "This role already exists on the cluster.",
            );
        } else if (!existingOwner || existingOwner.status !== "ready") {
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "Owner role not found or still being created.",
          );
        }
      }
      const now = new Date();
      const password =
        input.data.newOwner?.password ?? randomBytes(32).toString("base64url");
      const secret = input.data.newOwner
        ? secretRecord(
            actor.workspaceId,
            "pg_credential",
            Buffer.from(
              JSON.stringify({ username: ownerRole, password }),
              "utf8",
            ),
          )
        : null;
      const task = await db.$transaction(async (tx) => {
        let roleTaskCreatedAt: Date | undefined;
        if (secret && ownerRole !== "postgres") {
          await tx.secret.create({ data: secret });
          const role = await tx.clusterRole.create({
            data: {
              clusterId: cluster.id,
              username: ownerRole,
              status: "provisioning",
              secretId: secret.id,
            },
          });
          const roleTask = await tx.dataTask.create({
            data: {
              workspaceId: actor.workspaceId,
              clusterId: cluster.id,
              kind: "pg_create_role",
              payload: json({ roleId: role.id }),
              createdBy: actor.userId,
              createdAt: now,
            },
          });
          roleTaskCreatedAt = now;
          await tx.audit.create({
            data: {
              workspaceId: actor.workspaceId,
              actorId: actor.userId,
              action: "data_task.pg_create_role.queued",
              outcome: "success",
              requestId: c.get("requestId"),
              targetId: roleTask.id,
            },
          });
        }
        const database = existingDatabase
          ? await tx.database.update({
              where: { id: existingDatabase.id },
              data: { ownerRole, status: "provisioning" },
            })
          : await tx.database.create({
              data: {
                clusterId: cluster.id,
                name: input.data.name,
                ownerRole,
                status: "provisioning",
              },
            });
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "pg_create_database",
            payload: json({ databaseId: database.id }),
            createdBy: actor.userId,
            ...(roleTaskCreatedAt
              ? { createdAt: new Date(roleTaskCreatedAt.getTime() + 1) }
              : {}),
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "data_task.pg_create_database.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.post(
    "/clusters/:id/databases/:databaseId/grants",
    requirePermission("deployments:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      const databaseId = uuid.safeParse(c.req.param("databaseId"));
      if (!id.success || !databaseId.success)
        return fail(c, 404, "E_NOT_FOUND", "Database not found.");
      const input = pgGrantUpdateRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(c, 422, "E_PREFLIGHT_INVALID", "Invalid privileges.");
      const db = await database();
      const actor = c.get("actor");
      const cluster = await loadCluster(db, actor.workspaceId, id.data, "pg");
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "PostgreSQL cluster not found.");
      const [targetDatabase, role] = await Promise.all([
        db.database.findFirst({
          where: {
            id: databaseId.data,
            clusterId: cluster.id,
            status: { not: "retired" },
          },
        }),
        db.clusterRole.findFirst({
          where: {
            id: input.data.roleId,
            clusterId: cluster.id,
            status: { not: "retired" },
          },
        }),
      ]);
      if (!targetDatabase)
        return fail(c, 404, "E_NOT_FOUND", "Database not found.");
      if (!role) return fail(c, 404, "E_NOT_FOUND", "Role not found.");
      if (role.username === targetDatabase.ownerRole)
        return fail(
          c,
          422,
          "E_UNSUPPORTED",
          "The owner role already has all privileges on this database.",
        );
      const task = await db.$transaction(async (tx) => {
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "pg_apply_grant",
            payload: json({
              databaseId: targetDatabase.id,
              roleId: role.id,
              grants: input.data.grants,
            }),
            createdBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "data_task.pg_apply_grant.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.delete(
    "/clusters/:id/databases/:databaseId/grants/:roleId",
    requirePermission("deployments:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      const databaseId = uuid.safeParse(c.req.param("databaseId"));
      const roleId = uuid.safeParse(c.req.param("roleId"));
      if (!id.success || !databaseId.success || !roleId.success)
        return fail(c, 404, "E_NOT_FOUND", "Access not found.");
      const db = await database();
      const actor = c.get("actor");
      const cluster = await loadCluster(db, actor.workspaceId, id.data, "pg");
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "PostgreSQL cluster not found.");
      const [targetDatabase, role] = await Promise.all([
        db.database.findFirst({
          where: {
            id: databaseId.data,
            clusterId: cluster.id,
            status: { not: "retired" },
          },
        }),
        db.clusterRole.findFirst({
          where: {
            id: roleId.data,
            clusterId: cluster.id,
            status: { not: "retired" },
          },
        }),
      ]);
      if (!targetDatabase)
        return fail(c, 404, "E_NOT_FOUND", "Database not found.");
      if (!role) return fail(c, 404, "E_NOT_FOUND", "Role not found.");
      if (role.username === targetDatabase.ownerRole)
        return fail(
          c,
          422,
          "E_UNSUPPORTED",
          "The owner role cannot be revoked from its database.",
        );
      const task = await db.$transaction(async (tx) => {
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "pg_apply_grant",
            payload: json({
              databaseId: targetDatabase.id,
              roleId: role.id,
              grants: [],
            }),
            createdBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "data_task.pg_apply_grant.revoked",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.post(
    "/clusters/:id/databases/:databaseId/owner",
    requirePermission("deployments:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      const databaseId = uuid.safeParse(c.req.param("databaseId"));
      if (!id.success || !databaseId.success)
        return fail(c, 404, "E_NOT_FOUND", "Database not found.");
      const input = pgChangeOwnerRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(c, 422, "E_PREFLIGHT_INVALID", "Invalid new owner.");
      const db = await database();
      const actor = c.get("actor");
      const cluster = await loadCluster(db, actor.workspaceId, id.data, "pg");
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "PostgreSQL cluster not found.");
      const targetDatabase = await db.database.findFirst({
        where: {
          id: databaseId.data,
          clusterId: cluster.id,
          status: { not: "retired" },
        },
      });
      if (!targetDatabase)
        return fail(c, 404, "E_NOT_FOUND", "Database not found.");
      if (targetDatabase.ownerRole === input.data.ownerRole)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "The database already belongs to this role.",
        );
      if (input.data.transferObjects && targetDatabase.ownerRole === "postgres")
        return fail(
          c,
          422,
          "E_UNSUPPORTED",
          "Transfer of objects owned by postgres is denied.",
        );
      if (input.data.ownerRole !== "postgres") {
        const role = await db.clusterRole.findUnique({
          where: {
            clusterId_username: {
              clusterId: cluster.id,
              username: input.data.ownerRole,
            },
          },
          select: { status: true },
        });
        if (!role || role.status !== "ready")
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "The new owner must be a ready role.",
          );
      }
      const task = await db.$transaction(async (tx) => {
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "pg_change_database_owner",
            payload: json({
              databaseId: targetDatabase.id,
              ownerRole: input.data.ownerRole,
              transferObjects: input.data.transferObjects,
            }),
            createdBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "data_task.pg_change_database_owner.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.delete(
    "/clusters/:id/databases/:databaseId",
    requirePermission("deployments:write"),
    async (c) => {
      if (!requireAdmin(c))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Deleting a database is restricted to administrators.",
        );
      const id = uuid.safeParse(c.req.param("id"));
      const databaseId = uuid.safeParse(c.req.param("databaseId"));
      if (!id.success || !databaseId.success)
        return fail(c, 404, "E_NOT_FOUND", "Database not found.");
      const input = pgDatabaseDropRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "Typed confirmation required.",
        );
      const db = await database();
      const actor = c.get("actor");
      const cluster = await loadCluster(db, actor.workspaceId, id.data, "pg");
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "PostgreSQL cluster not found.");
      const target = await db.database.findFirst({
        where: {
          id: databaseId.data,
          clusterId: cluster.id,
          status: { not: "retired" },
        },
      });
      if (!target) return fail(c, 404, "E_NOT_FOUND", "Database not found.");
      if (
        [
          "postgres",
          "template0",
          "template1",
          "pgbouncer",
          "ha_health",
        ].includes(target.name)
      )
        return fail(
          c,
          422,
          "E_UNSUPPORTED",
          "Protected database cannot be deleted.",
        );
      if (input.data.confirmation !== target.name)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Enter the exact database name to confirm deletion.",
        );
      const maxAgeHours = Number(
        process.env.HA_DESTRUCTIVE_BACKUP_MAX_AGE_HOURS ?? "24",
      );
      const recent = await db.backupRun.findFirst({
        where: {
          workspaceId: actor.workspaceId,
          clusterId: cluster.id,
          kind: "pg_full",
          status: "verified",
          finishedAt: { gte: new Date(Date.now() - maxAgeHours * 3_600_000) },
        },
        select: { id: true },
      });
      if (!recent)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "A recent verified PostgreSQL backup is required before deletion.",
        );
      const task = await db.$transaction(async (tx) => {
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "pg_drop_database",
            payload: json({
              databaseId: target.id,
              confirmation: input.data.confirmation,
            }),
            createdBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "data_task.pg_drop_database.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.post(
    "/clusters/:id/migrations",
    requirePermission("deployments:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const input = pgMigrationRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Invalid or oversized SQL migration.",
        );
      try {
        validateMigrationSql(input.data.sql);
      } catch (error) {
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          error instanceof Error
            ? error.message
            : "Unauthorized SQL statement.",
        );
      }
      const db = await database();
      const actor = c.get("actor");
      const cluster = await loadCluster(db, actor.workspaceId, id.data, "pg");
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "PostgreSQL cluster not found.");
      const target = await db.database.findFirst({
        where: {
          clusterId: cluster.id,
          name: input.data.database,
          status: { not: "retired" },
        },
      });
      if (!target) return fail(c, 404, "E_NOT_FOUND", "Database not found.");
      const task = await db.$transaction(async (tx) => {
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "pg_migration",
            payload: json(input.data),
            createdBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "data_task.pg_migration.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.post(
    "/clusters/:id/redis-acls",
    requirePermission("deployments:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const input = redisAclCreateRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Check the user, typed policy, and key pattern.",
        );
      const db = await database();
      const actor = c.get("actor");
      const cluster = await loadCluster(
        db,
        actor.workspaceId,
        id.data,
        "redis",
      );
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "Redis cluster not found.");
      if (cluster.status !== "ready")
        return fail(c, 422, "E_PREFLIGHT_INVALID", "Cluster not ready.");
      const existing = await db.redisAcl.findFirst({
        where: {
          clusterId: cluster.id,
          username: input.data.username,
          status: "active",
        },
        select: { id: true },
      });
      if (existing)
        return fail(c, 409, "E_CONFLICT", "This ACL user already exists.");
      const password =
        input.data.password ?? randomBytes(32).toString("base64url");
      const secret = secretRecord(
        actor.workspaceId,
        "redis_acl",
        Buffer.from(password, "utf8"),
      );
      const task = await db.$transaction(async (tx) => {
        await tx.secret.create({ data: secret });
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "redis_acl_create",
            payload: json({
              username: input.data.username,
              policy: input.data.policy,
              keyPattern: input.data.keyPattern,
              secretId: secret.id,
            }),
            createdBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "data_task.redis_acl_create.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.post(
    "/clusters/:id/redis-acls/:aclId/rotate",
    requirePermission("deployments:write"),
    async (c) => {
      if (!requireAdmin(c))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Redis ACL rotation is restricted to administrators.",
        );
      const id = uuid.safeParse(c.req.param("id"));
      const aclId = uuid.safeParse(c.req.param("aclId"));
      if (!id.success || !aclId.success)
        return fail(c, 404, "E_NOT_FOUND", "Redis ACL not found.");
      const db = await database();
      const actor = c.get("actor");
      const cluster = await loadCluster(
        db,
        actor.workspaceId,
        id.data,
        "redis",
      );
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "Redis cluster not found.");
      const acl = await db.redisAcl.findFirst({
        where: {
          id: aclId.data,
          clusterId: cluster.id,
          status: "active",
        },
      });
      if (!acl) return fail(c, 404, "E_NOT_FOUND", "Redis ACL not found.");
      const task = await db.$transaction(async (tx) => {
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "redis_acl_rotate",
            payload: json({ aclId: acl.id }),
            createdBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "data_task.redis_acl_rotate.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.delete(
    "/clusters/:id/redis-acls/:aclId",
    requirePermission("deployments:write"),
    async (c) => {
      if (!requireAdmin(c))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Deleting a Redis ACL user is restricted to administrators.",
        );
      const id = uuid.safeParse(c.req.param("id"));
      const aclId = uuid.safeParse(c.req.param("aclId"));
      if (!id.success || !aclId.success)
        return fail(c, 404, "E_NOT_FOUND", "Redis ACL not found.");
      const input = redisAclDeleteRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(c, 422, "E_PREFLIGHT_INVALID", "Confirmation required.");
      const db = await database();
      const actor = c.get("actor");
      const cluster = await loadCluster(
        db,
        actor.workspaceId,
        id.data,
        "redis",
      );
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "Redis cluster not found.");
      const acl = await db.redisAcl.findFirst({
        where: {
          id: aclId.data,
          clusterId: cluster.id,
          status: "active",
        },
      });
      if (!acl) return fail(c, 404, "E_NOT_FOUND", "Redis ACL not found.");
      if (input.data.confirmation !== acl.username)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Enter the exact user name to confirm deletion.",
        );
      const task = await db.$transaction(async (tx) => {
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "redis_acl_delete",
            payload: json({
              aclId: acl.id,
              confirmation: input.data.confirmation,
            }),
            createdBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "data_task.redis_acl_delete.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.post(
    "/clusters/:id/redis-credentials",
    requirePermission("deployments:write"),
    async (c) => {
      if (!requireAdmin(c))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Revealing Redis credentials is restricted to administrators.",
        );
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const input = redisCredentialsRevealRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "Username and password required.",
        );
      const db = await database();
      const actor = c.get("actor");
      if (!(await verifyActorPassword(db, actor.userId, input.data.password)))
        return fail(c, 403, "E_FORBIDDEN", "Incorrect administrator password.");
      const cluster = await db.cluster.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId, engine: "redis" },
        select: {
          id: true,
          desiredSpec: true,
          pkiSecretId: true,
          credentialsSecretId: true,
          members: {
            where: { actualRole: "primary" },
            select: { stableMemberName: true, serverId: true },
          },
        },
      });
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "Redis cluster not found.");
      const desired = redisClusterDesired.safeParse(cluster.desiredSpec);
      if (!desired.success)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Missing Redis specification.",
        );
      const acl = await db.redisAcl.findFirst({
        where: {
          clusterId: cluster.id,
          username: input.data.username,
          status: "active",
        },
      });
      let password = "";
      let kind = "redis_acl";
      let policy = "";
      let keyPattern = "*";
      if (acl) {
        if (!acl.secretId)
          return fail(c, 422, "E_PREFLIGHT_INVALID", "ACL secret unavailable.");
        const raw = await resolveSecret(actor.workspaceId, acl.secretId);
        if (!raw)
          return fail(c, 422, "E_PREFLIGHT_INVALID", "ACL secret unavailable.");
        password = raw.toString("utf8");
        raw.fill(0);
        policy = acl.policy;
        keyPattern = acl.keyPattern;
      } else if (input.data.username === desired.data.clientUser) {
        if (!cluster.credentialsSecretId)
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "Initial cluster credentials unavailable.",
          );
        const raw = await resolveSecret(
          actor.workspaceId,
          cluster.credentialsSecretId,
        );
        if (!raw)
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "Initial cluster credentials unavailable.",
          );
        try {
          const parsed = z
            .object({ clientUser: z.string(), clientPassword: z.string() })
            .parse(JSON.parse(raw.toString("utf8")));
          if (parsed.clientUser !== input.data.username)
            throw new Error("Inconsistent user.");
          password = parsed.clientPassword;
          kind = "cluster-credentials";
          policy = "allkeys read/write, dangerous commands refused";
        } catch {
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "Client secret unreadable or inconsistent.",
          );
        } finally {
          raw.fill(0);
        }
      } else {
        return fail(c, 404, "E_NOT_FOUND", "ACL user not found.");
      }
      const primary = cluster.members[0] ?? null;
      const placement = primary
        ? desired.data.placement.find(
            (entry) => entry.memberName === primary.stableMemberName,
          )
        : null;
      const dataServerIds = [
        ...desired.data.placement.map((entry) => entry.serverId),
        ...desired.data.consensus.map((entry) => entry.serverId),
      ];
      const servers = await db.server.findMany({
        where: { id: { in: dataServerIds }, workspaceId: actor.workspaceId },
        select: { id: true, sshConnection: { select: { address: true } } },
      });
      const addresses = new Map(
        servers.map((server) => [
          server.id,
          server.sshConnection?.address ?? null,
        ]),
      );
      const host = primary ? (addresses.get(primary.serverId) ?? null) : null;
      const port = placement?.dataPort ?? null;
      const uriHost = host?.includes(":") ? `[${host}]` : host;
      const sentinels = desired.data.consensus.map((entry) => ({
        name: entry.name,
        host: addresses.get(entry.serverId) ?? null,
        port: entry.sentinelPort,
      }));
      let caCertificate: string | null = null;
      if (cluster.pkiSecretId) {
        const pkiRaw = await resolveSecret(
          actor.workspaceId,
          cluster.pkiSecretId,
        );
        if (pkiRaw) {
          try {
            const parsed = z
              .object({ caCert: z.string() })
              .safeParse(JSON.parse(pkiRaw.toString("utf8")));
            if (parsed.success) caCertificate = parsed.data.caCert;
          } catch {
            /* CA legacy indisponible */
          } finally {
            pkiRaw.fill(0);
          }
        }
      }
      await db.audit.create({
        data: {
          workspaceId: actor.workspaceId,
          actorId: actor.userId,
          action: "data_task.redis_credentials_revealed",
          outcome: "success",
          requestId: c.get("requestId"),
          targetId: acl?.id ?? cluster.id,
        },
      });
      return c.json(
        redisCredentialsView.parse({
          username: input.data.username,
          password,
          kind,
          policy,
          keyPattern,
          masterSet: desired.data.masterSet,
          sentinels,
          uri:
            uriHost && port
              ? `rediss://${encodeURIComponent(input.data.username)}:${encodeURIComponent(password)}@${uriHost}:${port}/0`
              : null,
          caCertificate,
        }),
      );
    },
  );

  api.post(
    "/clusters/:id/rotate-pki",
    requirePermission("deployments:write"),
    async (c) => {
      if (!requireAdmin(c))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "PKI rotation is restricted to administrators.",
        );
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const input = clusterRotatePkiRequest.safeParse(
        (await c.req.json().catch(() => null)) ?? {},
      );
      if (!input.success)
        return fail(c, 400, "E_INVALID_REQUEST", "Invalid rotation request.");
      const db = await database();
      const actor = c.get("actor");
      const cluster = await db.cluster.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
      });
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      if (cluster.engine !== "pg")
        return fail(
          c,
          422,
          "E_UNSUPPORTED",
          "PKI rotation is available for PostgreSQL in this increment.",
        );
      if (cluster.status !== "ready")
        return fail(c, 422, "E_PREFLIGHT_INVALID", "Cluster not ready.");
      const activeTask = await db.dataTask.findFirst({
        where: {
          clusterId: cluster.id,
          status: { in: ["queued", "running"] },
        },
        select: { id: true },
      });
      if (activeTask)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "A lifecycle task is already running for this cluster.",
        );
      const task = await db.$transaction(async (tx) => {
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "cluster_rotate_pki",
            payload: json(input.data),
            createdBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "data_task.cluster_rotate_pki.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.post(
    "/clusters/:id/retire",
    requirePermission("deployments:write"),
    async (c) => {
      if (!requireAdmin(c))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Removing a cluster is restricted to administrators.",
        );
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const input = clusterRetireRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "Typed confirmation required.",
        );
      const db = await database();
      const actor = c.get("actor");
      const cluster = await db.cluster.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
      });
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const deleteVolumes = input.data.deleteVolumes === true;
      if (cluster.status === "deleted")
        return fail(c, 409, "E_CONFLICT", "This cluster is already deleted.");
      if (cluster.status === "retired" && !deleteVolumes)
        return fail(c, 409, "E_CONFLICT", "This cluster is already removed.");
      if (input.data.confirmation !== cluster.name)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          deleteVolumes
            ? "Enter the exact cluster name to confirm deletion."
            : "Enter the exact cluster name to confirm removal.",
        );
      const activeOperation = await db.operation.findFirst({
        where: {
          workspaceId: actor.workspaceId,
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
        select: { id: true, state: true },
      });
      const cancelParkedOperation =
        deleteVolumes &&
        activeOperation !== null &&
        ["queued", "waiting_operator"].includes(activeOperation.state);
      if (activeOperation && !cancelParkedOperation)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "An operation is running or stuck on this cluster. Stop or resume it before deleting.",
        );
      const activePoints = await db.accessPoint.count({
        where: {
          clusterId: cluster.id,
          lifecycle: { not: "retired" },
        },
      });
      if (activePoints > 0)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "Remove dependent access points first.",
        );
      const neverProvisioned =
        cluster.observedGeneration === null &&
        ["draft", "provisioning"].includes(cluster.status);
      if (!neverProvisioned && !deleteVolumes) {
        const recent = await recentClusterBackup(
          db,
          actor.workspaceId,
          cluster.id,
          cluster.engine,
        );
        if (!recent)
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "A recent verified backup is required before removing the cluster.",
          );
      }
      const task = await db.$transaction(async (tx) => {
        if (cancelParkedOperation && activeOperation) {
          const now = new Date();
          await tx.operationStep.updateMany({
            where: { operationId: activeOperation.id, state: "pending" },
            data: { state: "skipped", finishedAt: now },
          });
          await tx.operation.update({
            where: { id: activeOperation.id },
            data: {
              state: "canceled",
              cancelRequested: false,
              errorCode: null,
              errorMessage: null,
              ownerLease: null,
              leaseUntil: null,
              finishedAt: now,
              updatedAt: now,
            },
          });
          await tx.operationLock.deleteMany({
            where: {
              workspaceId: actor.workspaceId,
              operationId: activeOperation.id,
            },
          });
          await tx.event.create({
            data: {
              workspaceId: actor.workspaceId,
              operationId: activeOperation.id,
              type: "operation.state",
              payload: json({ state: "canceled" }),
            },
          });
        }
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "cluster_retire",
            payload: json({
              confirmation: input.data.confirmation,
              ...(deleteVolumes ? { deleteVolumes: true } : {}),
            }),
            createdBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "data_task.cluster_retire.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.get(
    "/clusters/:id/internal-credentials",
    requirePermission("deployments:write"),
    async (c) => {
      if (!requireAdmin(c))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Viewing internal credentials is restricted to administrators.",
        );
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const db = await database();
      const actor = c.get("actor");
      const cluster = await db.cluster.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
        select: {
          id: true,
          workspaceId: true,
          engine: true,
          pendingCredentialsSecretId: true,
          pendingCredentialsAt: true,
          credentialsSecretId: true,
        },
      });
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      if (cluster.engine === "redis") {
        let pendingRedisTargets:
          | z.infer<typeof redisInternalCredentialTarget>[]
          | null = null;
        if (cluster.pendingCredentialsSecretId) {
          const raw = await resolveSecret(
            cluster.workspaceId,
            cluster.pendingCredentialsSecretId,
          );
          if (raw) {
            try {
              const parsed = z
                .object({
                  targets: z.array(redisInternalCredentialTarget).min(1).max(5),
                })
                .safeParse(JSON.parse(raw.toString("utf8")));
              if (parsed.success) pendingRedisTargets = parsed.data.targets;
            } catch {
              pendingRedisTargets = null;
            } finally {
              raw.fill(0);
            }
          }
        }
        return c.json(
          redisInternalCredentialsView.parse({
            pending: Boolean(cluster.pendingCredentialsSecretId),
            pendingTargets: pendingRedisTargets,
            pendingSince: cluster.pendingCredentialsAt?.toISOString() ?? null,
          }),
        );
      }
      if (cluster.engine !== "pg")
        return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      let pendingTargets: z.infer<typeof internalCredentialTarget>[] | null =
        null;
      if (cluster.pendingCredentialsSecretId) {
        const raw = await resolveSecret(
          cluster.workspaceId,
          cluster.pendingCredentialsSecretId,
        );
        if (raw) {
          try {
            const parsed = z
              .object({
                targets: z.array(internalCredentialTarget).min(1).max(5),
              })
              .safeParse(JSON.parse(raw.toString("utf8")));
            if (parsed.success) pendingTargets = parsed.data.targets;
          } catch {
            pendingTargets = null;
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
            const parsed = z
              .object({
                backupKeyId: z.string().optional(),
                backupKeyHistory: z
                  .array(
                    z.object({
                      keyId: z.string(),
                      retiredAt: z.string().optional(),
                    }),
                  )
                  .optional(),
              })
              .safeParse(JSON.parse(raw.toString("utf8")));
            if (parsed.success) {
              if (parsed.data.backupKeyId)
                backupKeyId = parsed.data.backupKeyId;
              backupKeyHistory = (parsed.data.backupKeyHistory ?? []).map(
                (entry) => ({
                  keyId: entry.keyId,
                  retiredAt:
                    entry.retiredAt &&
                    !Number.isNaN(Date.parse(entry.retiredAt))
                      ? new Date(entry.retiredAt).toISOString()
                      : new Date(0).toISOString(),
                }),
              );
            }
          } catch {
            /* preview without secrets: default values */
          } finally {
            raw.fill(0);
          }
        }
      }
      return c.json(
        clusterInternalCredentialsView.parse({
          pending: Boolean(cluster.pendingCredentialsSecretId),
          pendingTargets,
          pendingSince: cluster.pendingCredentialsAt?.toISOString() ?? null,
          backupKeyId,
          backupKeyHistory,
        }),
      );
    },
  );

  api.post(
    "/clusters/:id/internal-credentials/rotate",
    requirePermission("deployments:write"),
    async (c) => {
      if (!requireAdmin(c))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Rotating internal credentials is restricted to administrators.",
        );
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const input = clusterRotateCredentialsRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "Mode, confirmation, and typed targets required.",
        );
      const db = await database();
      const actor = c.get("actor");
      const cluster = await db.cluster.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
      });
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      if (cluster.status === "retired")
        return fail(c, 409, "E_CONFLICT", "This cluster is removed.");
      if (cluster.status !== "ready" || cluster.health !== "healthy")
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "A healthy cluster is required.",
        );
      if (input.data.confirmation !== cluster.name)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Enter the exact cluster name to confirm rotation.",
        );
      const activeTask = await db.dataTask.findFirst({
        where: {
          clusterId: cluster.id,
          status: { in: ["queued", "running"] },
        },
        select: { id: true },
      });
      if (activeTask)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "A lifecycle task is already running for this cluster.",
        );
      if (input.data.mode === "stage" && cluster.pendingCredentialsSecretId)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "An internal credential rotation is already pending.",
        );
      if (input.data.mode === "apply" && !cluster.pendingCredentialsSecretId)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "No pending internal credential rotation.",
        );
      const allowedTargets: string[] =
        cluster.engine === "redis"
          ? [...redisInternalCredentialTarget.options]
          : [...internalCredentialTarget.options];
      const targets = input.data.targets ?? allowedTargets;
      if (targets.some((target) => !allowedTargets.includes(target)))
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Rotation targets are incompatible with the cluster engine.",
        );
      if (
        cluster.engine === "pg" &&
        input.data.mode === "stage" &&
        targets.includes("health")
      ) {
        const pools = await db.accessPoint.count({
          where: {
            clusterId: cluster.id,
            kind: "pgbouncer",
            lifecycle: { not: "retired" },
          },
        });
        if (pools > 0)
          return fail(
            c,
            409,
            "E_CONFLICT",
            "Health rotation blocked: active PgBouncer access points use this password; remove/reapply them first.",
          );
      }
      const recent = await recentClusterBackup(
        db,
        actor.workspaceId,
        cluster.id,
        cluster.engine,
      );
      if (!recent)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          cluster.engine === "redis"
            ? "A recent verified redis_rdb backup is required before rotation."
            : "A recent verified pg_full backup is required before rotation.",
        );
      const task = await db.$transaction(async (tx) => {
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "cluster_rotate_credentials",
            payload: json({
              mode: input.data.mode,
              confirmation: input.data.confirmation,
              reason: input.data.reason ?? null,
              ...(input.data.targets ? { targets: input.data.targets } : {}),
            }),
            createdBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: `data_task.cluster_rotate_credentials.${input.data.mode}.queued`,
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.post(
    "/clusters/:id/replace-consensus",
    requirePermission("deployments:write"),
    async (c) => {
      if (!requireAdmin(c))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Replacing a voter is restricted to administrators.",
        );
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const input = clusterReplaceConsensusRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "Check the target member and replacement server.",
        );
      const db = await database();
      const actor = c.get("actor");
      const cluster = await db.cluster.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
      });
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      if (cluster.status === "retired")
        return fail(c, 409, "E_CONFLICT", "This cluster is already removed.");
      if (!["ready", "degraded"].includes(cluster.status))
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "The cluster is not in a state that allows replacement.",
        );
      if (input.data.confirmation !== cluster.name)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Enter the exact cluster name to confirm replacement.",
        );
      let finalDesired:
        | z.infer<typeof postgresClusterDesired>
        | z.infer<typeof redisClusterDesired>;
      if (cluster.engine === "redis") {
        const parsed = redisClusterDesired.safeParse(cluster.desiredSpec);
        if (!parsed.success)
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "Redis specification unreadable.",
          );
        const target = parsed.data.consensus.find(
          (entry) => entry.name === input.data.memberName,
        );
        if (!target)
          return fail(
            c,
            404,
            "E_NOT_FOUND",
            "Sentinel voter not found in this cluster.",
          );
        if (target.serverId === input.data.replacementServerId)
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "The replacement server must differ from the old one.",
          );
        if (
          parsed.data.consensus.some(
            (entry) => entry.serverId === input.data.replacementServerId,
          )
        )
          return fail(
            c,
            409,
            "E_CONFLICT",
            "This server is already a Sentinel voter of the cluster.",
          );
        finalDesired = redisClusterDesired.parse({
          ...parsed.data,
          consensus: parsed.data.consensus.map((entry) =>
            entry.name === input.data.memberName
              ? { ...entry, serverId: input.data.replacementServerId }
              : entry,
          ),
        });
      } else if (cluster.engine === "pg") {
        const parsed = postgresClusterDesired.safeParse(cluster.desiredSpec);
        if (!parsed.success)
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "PostgreSQL specification unreadable.",
          );
        const target = parsed.data.consensus.find(
          (entry) => entry.name === input.data.memberName,
        );
        if (!target)
          return fail(
            c,
            404,
            "E_NOT_FOUND",
            "etcd voter not found in this cluster.",
          );
        if (target.serverId === input.data.replacementServerId)
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "The replacement server must differ from the old one.",
          );
        if (
          parsed.data.consensus.some(
            (entry) => entry.serverId === input.data.replacementServerId,
          )
        )
          return fail(
            c,
            409,
            "E_CONFLICT",
            "This server is already an etcd voter of the cluster.",
          );
        finalDesired = postgresClusterDesired.parse({
          ...parsed.data,
          consensus: parsed.data.consensus.map((entry) =>
            entry.name === input.data.memberName
              ? { ...entry, serverId: input.data.replacementServerId }
              : entry,
          ),
        });
      } else {
        return fail(c, 422, "E_UNSUPPORTED", "Unsupported cluster engine.");
      }
      const preflight = await clusterPreflight(db, actor.workspaceId, {
        resourceId: cluster.id,
        desired: finalDesired,
        existing: {
          id: cluster.id,
          observedGeneration: cluster.observedGeneration,
        },
      });
      if (!preflight.ready) {
        const issue = preflight.issues[0];
        return fail(
          c,
          422,
          issue?.code === "E_PORT_CONFLICT"
            ? "E_PORT_CONFLICT"
            : "E_PREFLIGHT_INVALID",
          issue?.message ?? "Replacement prerequisites not met.",
        );
      }
      const activeTask = await db.dataTask.findFirst({
        where: {
          clusterId: cluster.id,
          status: { in: ["queued", "running"] },
        },
        select: { id: true },
      });
      if (activeTask)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "A lifecycle task is already running for this cluster.",
        );
      const recent = await recentClusterBackup(
        db,
        actor.workspaceId,
        cluster.id,
        cluster.engine,
      );
      if (!recent)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "A recent verified backup is required before replacing a voter.",
        );
      const task = await db.$transaction(async (tx) => {
        const created = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "cluster_replace_consensus",
            payload: json({
              memberName: input.data.memberName,
              replacementServerId: input.data.replacementServerId,
              confirmation: input.data.confirmation,
              reason: input.data.reason ?? null,
            }),
            createdBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "data_task.cluster_replace_consensus.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(taskDto(task), 202);
    },
  );

  api.post(
    "/clusters/:id/purge-requests",
    requirePermission("deployments:write"),
    async (c) => {
      if (!requireAdmin(c))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Requesting a purge is restricted to administrators.",
        );
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const input = volumePurgeCreateRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "Confirmation, reauthentication, and reason required.",
        );
      const db = await database();
      const actor = c.get("actor");
      const cluster = await db.cluster.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
      });
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      if (cluster.status !== "retired")
        return fail(
          c,
          409,
          "E_CONFLICT",
          "The cluster must be removed before requesting a purge.",
        );
      if (input.data.confirmation !== cluster.name)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Enter the exact cluster name to confirm the purge.",
        );
      if (!(await verifyActorPassword(db, actor.userId, input.data.password)))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Administrator reauthentication denied.",
        );
      const activePoints = await db.accessPoint.count({
        where: {
          clusterId: cluster.id,
          lifecycle: { not: "retired" },
        },
      });
      if (activePoints > 0)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "Remove dependent access points first.",
        );
      const activePurge = await db.volumePurgeRequest.findFirst({
        where: {
          clusterId: cluster.id,
          status: { in: ["pending_approval", "queued", "running"] },
        },
        select: { id: true },
      });
      if (activePurge)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "A purge request is already active for this cluster.",
        );
      const recent = await recentClusterBackup(
        db,
        actor.workspaceId,
        cluster.id,
        cluster.engine,
      );
      if (!recent)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "A recent verified backup is required before purging.",
        );
      const project = `ha-${cluster.engine === "redis" ? "rd" : "pg"}-${cluster.id.replaceAll("-", "").slice(0, 12)}`;
      const volumeRows = await db.volume.findMany({
        where: {
          workspaceId: actor.workspaceId,
          name: { startsWith: `${project}-` },
          lifecycle: { not: "deleted" },
        },
        orderBy: { name: "asc" },
        select: { serverId: true, name: true },
      });
      if (volumeRows.length === 0)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "No retained volume is inventoried for this cluster.",
        );
      if (volumeRows.length > 120)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Volume inventory too large for a purge.",
        );
      const created = await db.$transaction(async (tx) => {
        const request = await tx.volumePurgeRequest.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            status: "queued",
            confirmation: input.data.confirmation,
            reason: input.data.reason ?? null,
            backupRunId: recent.id,
            volumes: json(
              volumeRows.map((row) => ({
                serverId: row.serverId,
                name: row.name,
              })),
            ),
            requestedBy: actor.userId,
            expiresAt: new Date(Date.now() + 3_600_000),
          },
        });
        const approval = await tx.volumePurgeApproval.create({
          data: {
            requestId: request.id,
            userId: actor.userId,
            approvedAt: new Date(),
          },
        });
        const task = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "cluster_purge_volumes",
            payload: json({
              purgeRequestId: request.id,
              volumes: volumeRows.map((row) => ({
                serverId: row.serverId,
                name: row.name,
              })),
            }),
            createdBy: actor.userId,
          },
        });
        await tx.volumePurgeRequest.update({
          where: { id: request.id },
          data: { taskId: task.id, updatedAt: new Date() },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "volume_purge.requested",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: request.id,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "volume_purge.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: request.id,
          },
        });
        return { ...request, taskId: task.id, approvals: [approval] };
      });
      return c.json(await purgeDto(db, created, created.approvals), 201);
    },
  );

  api.get(
    "/clusters/:id/purge-requests",
    requirePermission("deployments:write"),
    async (c) => {
      if (!requireAdmin(c))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Reading purge requests is restricted to administrators.",
        );
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const db = await database();
      const actor = c.get("actor");
      const cluster = await db.cluster.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
        select: { id: true },
      });
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const rows = await db.volumePurgeRequest.findMany({
        where: { clusterId: cluster.id, workspaceId: actor.workspaceId },
        include: { approvals: { orderBy: { approvedAt: "asc" } } },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      const items = await Promise.all(
        rows.map((row) => purgeDto(db, row, row.approvals)),
      );
      return c.json({ items, nextCursor: null });
    },
  );

  api.post(
    "/clusters/:id/purge-requests/:requestId/approve",
    requirePermission("deployments:write"),
    async (c) => {
      if (!requireAdmin(c))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Approving a purge is restricted to administrators.",
        );
      const id = uuid.safeParse(c.req.param("id"));
      const requestId = uuid.safeParse(c.req.param("requestId"));
      if (!id.success || !requestId.success)
        return fail(c, 404, "E_NOT_FOUND", "Purge request not found.");
      const input = volumePurgeApproveRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "Confirmation and reauthentication required.",
        );
      const db = await database();
      const actor = c.get("actor");
      const cluster = await db.cluster.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
      });
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const request = await db.volumePurgeRequest.findFirst({
        where: {
          id: requestId.data,
          clusterId: cluster.id,
          workspaceId: actor.workspaceId,
        },
        include: { approvals: { orderBy: { approvedAt: "asc" } } },
      });
      if (!request)
        return fail(c, 404, "E_NOT_FOUND", "Purge request not found.");
      if (request.status !== "pending_approval")
        return fail(
          c,
          409,
          "E_CONFLICT",
          "This purge request is no longer awaiting approval.",
        );
      if (request.expiresAt.getTime() <= Date.now())
        return fail(
          c,
          412,
          "E_STALE_PLAN",
          "This purge request has expired; create a new one.",
        );
      if (input.data.confirmation !== cluster.name)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Enter the exact cluster name to confirm the purge.",
        );
      if (!(await verifyActorPassword(db, actor.userId, input.data.password)))
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Administrator reauthentication denied.",
        );
      if (request.approvals.some((entry) => entry.userId === actor.userId))
        return fail(
          c,
          409,
          "E_CONFLICT",
          "You have already approved this purge request.",
        );
      const activeTask = await db.dataTask.findFirst({
        where: {
          clusterId: cluster.id,
          status: { in: ["queued", "running"] },
        },
        select: { id: true },
      });
      if (activeTask)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "A task is already running for this cluster.",
        );
      const storedVolumes = z
        .array(z.strictObject({ serverId: uuid, name: z.string() }))
        .parse(request.volumes);
      const outcome = await db.$transaction(async (tx) => {
        const existing = await tx.volumePurgeApproval.findUnique({
          where: {
            requestId_userId: { requestId: request.id, userId: actor.userId },
          },
        });
        if (existing) return { conflict: true as const };
        const approval = await tx.volumePurgeApproval.create({
          data: {
            requestId: request.id,
            userId: actor.userId,
            approvedAt: new Date(),
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "volume_purge.approved",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: request.id,
          },
        });
        const approvals = await tx.volumePurgeApproval.findMany({
          where: { requestId: request.id },
          orderBy: { approvedAt: "asc" },
        });
        if (approvals.length < 1)
          return {
            conflict: false as const,
            approvals,
            queued: false as const,
          };
        const task = await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "cluster_purge_volumes",
            payload: json({
              purgeRequestId: request.id,
              volumes: storedVolumes,
            }),
            createdBy: actor.userId,
          },
        });
        await tx.volumePurgeRequest.update({
          where: { id: request.id },
          data: {
            status: "queued",
            taskId: task.id,
            updatedAt: new Date(),
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "volume_purge.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: request.id,
          },
        });
        return {
          conflict: false as const,
          approvals: [...approvals, approval].sort(
            (left, right) =>
              left.approvedAt.getTime() - right.approvedAt.getTime(),
          ),
          queued: true as const,
          taskId: task.id,
        };
      });
      if (outcome.conflict)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "Approval already recorded for this administrator.",
        );
      const fresh = await db.volumePurgeRequest.findUnique({
        where: { id: request.id },
        include: { approvals: { orderBy: { approvedAt: "asc" } } },
      });
      if (!fresh)
        return fail(c, 404, "E_NOT_FOUND", "Purge request not found.");
      return c.json(
        await purgeDto(db, fresh, fresh.approvals),
        outcome.queued ? 202 : 200,
      );
    },
  );

  api.get(
    "/clusters/:id/tasks",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const db = await database();
      const actor = c.get("actor");
      const cluster = await db.cluster.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
        select: { id: true },
      });
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const rows = await db.dataTask.findMany({
        where: { clusterId: cluster.id, workspaceId: actor.workspaceId },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      return c.json({ items: rows.map(taskDto), nextCursor: null });
    },
  );

  api.get(
    "/clusters/:id/tasks/:taskId",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      const taskId = uuid.safeParse(c.req.param("taskId"));
      if (!id.success || !taskId.success)
        return fail(c, 404, "E_NOT_FOUND", "Task not found.");
      const db = await database();
      const actor = c.get("actor");
      const task = await db.dataTask.findFirst({
        where: {
          id: taskId.data,
          clusterId: id.data,
          workspaceId: actor.workspaceId,
        },
      });
      return task
        ? c.json(taskDto(task))
        : fail(c, 404, "E_NOT_FOUND", "Task not found.");
    },
  );
}
