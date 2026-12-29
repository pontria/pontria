import {
  alertSnoozeRequest,
  alertView,
  backupNowRequest,
  backupPolicyDraft,
  backupPolicyPatch,
  metricView,
  restorePlanRequest,
  restorePlanView,
  type restoreRunView,
} from "@ha-manager/contracts";
import { database, Prisma } from "@ha-manager/db";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";
import { type Environment, fail, requirePermission } from "./api";

const uuid = z.uuid();
type Db = Awaited<ReturnType<typeof database>>;
type PolicyRecord = NonNullable<
  Awaited<ReturnType<Db["backupPolicy"]["findFirst"]>>
>;
type RunRecord = NonNullable<Awaited<ReturnType<Db["backupRun"]["findFirst"]>>>;

function restoreTargetProblem(
  run: { kind: string; manifest: unknown },
  targetTime: string | undefined,
): string | null {
  const manifest = z
    .record(z.string(), z.unknown())
    .safeParse(run.manifest ?? null);
  if (manifest.success && manifest.data.pruned === true)
    return "This backup was pruned by retention; choose a more recent verified backup.";
  if (targetTime && run.kind !== "pg_full")
    return "Timestamped PITR applies to PostgreSQL only; Redis does not promise PITR.";
  if (!targetTime || !manifest.success) return null;
  const stop = manifest.data.backupStopTime;
  if (typeof stop === "string") {
    const stopMs = Date.parse(stop);
    if (Number.isFinite(stopMs) && Date.parse(targetTime) < stopMs)
      return "PITR target precedes the end of the selected backup.";
  }
  if (Date.parse(targetTime) > Date.now() + 5000)
    return "PITR target cannot be in the future.";
  return null;
}

function policyDto(
  policy: PolicyRecord & { cluster: { name: string } | null },
) {
  return {
    id: policy.id,
    name: policy.name,
    clusterId: policy.clusterId,
    clusterName: policy.cluster?.name ?? null,
    kind: z.enum(["pg_full", "redis_rdb", "cp_sqlite"]).parse(policy.kind),
    schedule: z.enum(["manual", "hourly", "daily"]).parse(policy.schedule),
    timeOfDay: policy.timeOfDay,
    timezone: policy.timezone,
    retentionCount: policy.retentionCount,
    destination: z.enum(["local", "s3", "both"]).parse(policy.destination),
    enabled: policy.enabled,
    lastRunAt: policy.lastRunAt?.toISOString() ?? null,
    createdAt: policy.createdAt.toISOString(),
    updatedAt: policy.updatedAt.toISOString(),
  };
}

function runDto(run: RunRecord & { cluster: { name: string } | null }) {
  const manifest = z
    .record(z.string(), z.unknown())
    .safeParse(run.manifest ?? null);
  return {
    id: run.id,
    policyId: run.policyId,
    clusterId: run.clusterId,
    clusterName: run.cluster?.name ?? null,
    kind: z.enum(["pg_full", "redis_rdb", "cp_sqlite"]).parse(run.kind),
    destination: z.enum(["local", "s3", "both"]).parse(run.destination),
    status:
      run.status === "verified"
        ? ("verified" as const)
        : z
            .enum(["queued", "running", "succeeded", "failed"])
            .parse(run.status),
    startedAt: run.startedAt?.toISOString() ?? null,
    finishedAt: run.finishedAt?.toISOString() ?? null,
    artifactRef: run.artifactRef,
    checksum: run.checksum,
    sizeBytes: run.sizeBytes,
    manifest: manifest.success ? manifest.data : null,
    error: run.error,
    createdAt: run.createdAt.toISOString(),
  };
}

function restoreDto(restore: {
  id: string;
  backupRunId: string;
  status: string;
  targetTime: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  result: unknown;
  error: string | null;
  createdAt: Date;
}): z.infer<typeof restoreRunView> {
  const result = z
    .record(z.string(), z.unknown())
    .safeParse(restore.result ?? null);
  return {
    id: restore.id,
    backupRunId: restore.backupRunId,
    status: z
      .enum(["queued", "running", "succeeded", "failed"])
      .parse(restore.status),
    targetTime: restore.targetTime?.toISOString() ?? null,
    startedAt: restore.startedAt?.toISOString() ?? null,
    finishedAt: restore.finishedAt?.toISOString() ?? null,
    result: result.success ? result.data : null,
    error: restore.error,
    createdAt: restore.createdAt.toISOString(),
  };
}

export function registerOperationsCenter(api: OpenAPIHono<Environment>) {
  for (const [method, path, status] of [
    ["get", "/backup-policies", 200],
    ["post", "/backup-policies", 201],
    ["patch", "/backup-policies/{id}", 200],
    ["get", "/backups", 200],
    ["post", "/backups/backup-now", 202],
    ["get", "/backups/{id}", 200],
    ["post", "/backups/{id}/restore-plan", 200],
    ["post", "/backups/{id}/restore", 202],
    ["get", "/restores", 200],
    ["get", "/restores/{id}", 200],
    ["get", "/metrics", 200],
    ["get", "/metrics/latest", 200],
    ["get", "/alerts", 200],
    ["post", "/alerts/{id}/ack", 200],
    ["post", "/alerts/{id}/resolve", 200],
    ["post", "/alerts/{id}/snooze", 200],
  ] as const) {
    api.openAPIRegistry.registerPath({
      method,
      path,
      request: {
        ...(path.includes("{id}") ? { params: z.object({ id: uuid }) } : {}),
      },
      responses: {
        [status]: { description: "Operations center response" },
        401: { description: "Authentication required" },
        403: { description: "Permission denied" },
        404: { description: "Resource not found" },
      },
    });
  }

  api.get(
    "/backup-policies",
    requirePermission("workspace:read"),
    async (c) => {
      const db = await database();
      const rows = await db.backupPolicy.findMany({
        where: { workspaceId: c.get("actor").workspaceId },
        include: { cluster: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
      });
      return c.json({ items: rows.map(policyDto), nextCursor: null });
    },
  );

  api.post(
    "/backup-policies",
    requirePermission("deployments:write"),
    async (c) => {
      const input = backupPolicyDraft.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Check the type, time zone, schedule, and backup retention.",
        );
      const data = input.data;
      const db = await database();
      const actor = c.get("actor");
      if (data.clusterId) {
        const cluster = await db.cluster.findFirst({
          where: { id: data.clusterId, workspaceId: actor.workspaceId },
          select: { id: true, engine: true },
        });
        if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
        if (
          (data.kind === "pg_full" && cluster.engine !== "pg") ||
          (data.kind === "redis_rdb" && cluster.engine !== "redis")
        )
          return fail(
            c,
            422,
            "E_UNSUPPORTED",
            "This policy does not match the cluster engine.",
          );
      }
      try {
        const policy = await db.$transaction(async (tx) => {
          const created = await tx.backupPolicy.create({
            data: {
              workspaceId: actor.workspaceId,
              clusterId: data.clusterId,
              name: data.name,
              kind: data.kind,
              schedule: data.schedule,
              timeOfDay: data.timeOfDay,
              timezone: data.timezone,
              retentionCount: data.retentionCount,
              destination: data.destination,
              enabled: data.enabled,
            },
            include: { cluster: { select: { name: true } } },
          });
          await tx.audit.create({
            data: {
              workspaceId: actor.workspaceId,
              actorId: actor.userId,
              action: "backup_policy.created",
              outcome: "success",
              requestId: c.get("requestId"),
              targetId: created.id,
            },
          });
          return created;
        });
        return c.json(policyDto(policy), 201);
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        )
          return fail(c, 409, "E_CONFLICT", "This policy name already exists.");
        throw error;
      }
    },
  );

  api.patch(
    "/backup-policies/:id",
    requirePermission("deployments:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Policy not found.");
      const body = backupPolicyPatch.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!body.success)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Check the name, schedule, time, time zone, and backup retention.",
        );
      const db = await database();
      const actor = c.get("actor");
      const policy = await db.backupPolicy.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
      });
      if (!policy) return fail(c, 404, "E_NOT_FOUND", "Policy not found.");
      try {
        const updated = await db.backupPolicy.update({
          where: { id: policy.id },
          data: {
            ...(body.data.name !== undefined ? { name: body.data.name } : {}),
            ...(body.data.schedule !== undefined
              ? { schedule: body.data.schedule }
              : {}),
            ...(body.data.timeOfDay !== undefined
              ? { timeOfDay: body.data.timeOfDay }
              : {}),
            ...(body.data.timezone !== undefined
              ? { timezone: body.data.timezone }
              : {}),
            ...(body.data.retentionCount !== undefined
              ? { retentionCount: body.data.retentionCount }
              : {}),
            ...(body.data.destination !== undefined
              ? { destination: body.data.destination }
              : {}),
            ...(body.data.enabled !== undefined
              ? { enabled: body.data.enabled }
              : {}),
            updatedAt: new Date(),
          },
          include: { cluster: { select: { name: true } } },
        });
        await db.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "backup_policy.updated",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: policy.id,
          },
        });
        return c.json(policyDto(updated));
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        )
          return fail(c, 409, "E_CONFLICT", "This policy name already exists.");
        throw error;
      }
    },
  );

  api.get("/backups", requirePermission("workspace:read"), async (c) => {
    const filters = z
      .object({
        kind: z.enum(["pg_full", "redis_rdb", "cp_sqlite"]).optional(),
        status: z
          .enum(["queued", "running", "succeeded", "failed", "verified"])
          .optional(),
        policyId: uuid.optional(),
        clusterId: uuid.optional(),
      })
      .safeParse({
        ...(c.req.query("kind") ? { kind: c.req.query("kind") } : {}),
        ...(c.req.query("status") ? { status: c.req.query("status") } : {}),
        ...(c.req.query("policyId")
          ? { policyId: c.req.query("policyId") }
          : {}),
        ...(c.req.query("clusterId")
          ? { clusterId: c.req.query("clusterId") }
          : {}),
      });
    if (!filters.success)
      return fail(c, 400, "E_INVALID_REQUEST", "Invalid backup filter.");
    const db = await database();
    const rows = await db.backupRun.findMany({
      where: {
        workspaceId: c.get("actor").workspaceId,
        ...(filters.data.kind ? { kind: filters.data.kind } : {}),
        ...(filters.data.status ? { status: filters.data.status } : {}),
        ...(filters.data.policyId ? { policyId: filters.data.policyId } : {}),
        ...(filters.data.clusterId
          ? { clusterId: filters.data.clusterId }
          : {}),
      },
      include: { cluster: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return c.json({ items: rows.map(runDto), nextCursor: null });
  });

  api.post(
    "/backups/backup-now",
    requirePermission("deployments:write"),
    async (c) => {
      const input = backupNowRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(c, 400, "E_INVALID_REQUEST", "Invalid backup request.");
      const db = await database();
      const actor = c.get("actor");
      let policy: NonNullable<
        Awaited<ReturnType<Db["backupPolicy"]["findFirst"]>>
      > | null = null;
      if (input.data.policyId) {
        policy = await db.backupPolicy.findFirst({
          where: { id: input.data.policyId, workspaceId: actor.workspaceId },
        });
        if (!policy)
          return fail(c, 404, "E_NOT_FOUND", "Backup policy not found.");
        if (input.data.kind && input.data.kind !== policy.kind)
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "The backup type does not match the policy.",
          );
        if (
          input.data.clusterId !== undefined &&
          input.data.clusterId !== policy.clusterId
        )
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "The cluster does not match the policy.",
          );
        if (
          input.data.destination !== undefined &&
          input.data.destination !== policy.destination
        )
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "The destination does not match the policy.",
          );
      }
      const kind = policy ? policy.kind : input.data.kind;
      const clusterId = policy
        ? policy.clusterId
        : (input.data.clusterId ?? null);
      const destination = policy
        ? policy.destination
        : (input.data.destination ?? "local");
      if (!kind)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Specify the backup type or a policy.",
        );
      if (kind === "cp_sqlite") {
        if (clusterId)
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "The Control Plane backup is not linked to any cluster.",
          );
      } else {
        if (!clusterId)
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "This backup requires a target cluster.",
          );
        const cluster = await db.cluster.findFirst({
          where: { id: clusterId, workspaceId: actor.workspaceId },
          select: { engine: true },
        });
        if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
        if (
          (kind === "pg_full" && cluster.engine !== "pg") ||
          (kind === "redis_rdb" && cluster.engine !== "redis")
        )
          return fail(
            c,
            422,
            "E_UNSUPPORTED",
            "Type incompatible with the cluster.",
          );
      }
      const created = await db.$transaction(async (tx) => {
        const run = await tx.backupRun.create({
          data: {
            workspaceId: actor.workspaceId,
            policyId: policy?.id ?? null,
            clusterId: kind === "cp_sqlite" ? null : clusterId,
            kind,
            destination,
            status: "queued",
          },
          include: { cluster: { select: { name: true } } },
        });
        if (policy)
          await tx.backupPolicy.update({
            where: { id: policy.id },
            data: { lastRunAt: new Date() },
          });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "backup.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: run.id,
          },
        });
        return run;
      });
      return c.json(runDto(created), 202);
    },
  );

  api.get("/backups/:id", requirePermission("workspace:read"), async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Backup not found.");
    const db = await database();
    const run = await db.backupRun.findFirst({
      where: { id: id.data, workspaceId: c.get("actor").workspaceId },
      include: { cluster: { select: { name: true } } },
    });
    return run
      ? c.json(runDto(run))
      : fail(c, 404, "E_NOT_FOUND", "Backup not found.");
  });

  api.post(
    "/backups/:id/restore-plan",
    requirePermission("deployments:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Backup not found.");
      const input = restorePlanRequest.safeParse(
        (await c.req.json().catch(() => null)) ?? {},
      );
      if (!input.success)
        return fail(c, 400, "E_INVALID_REQUEST", "Invalid restore target.");
      const db = await database();
      const run = await db.backupRun.findFirst({
        where: { id: id.data, workspaceId: c.get("actor").workspaceId },
      });
      if (!run) return fail(c, 404, "E_NOT_FOUND", "Backup not found.");
      if (run.status !== "verified")
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "The backup must be verified before restore.",
        );
      const targetProblem = restoreTargetProblem(run, input.data.targetTime);
      if (targetProblem)
        return fail(c, 422, "E_PREFLIGHT_INVALID", targetProblem);
      const plan = {
        backupRunId: run.id,
        kind: run.kind,
        isolatedDestination: true as const,
        targetTime: input.data.targetTime ?? null,
        steps: [
          {
            id: "prepare-isolated",
            description:
              "Create an isolated destination with new volumes; never restore onto active primary volumes.",
          },
          {
            id: "download-verify",
            description:
              "Download the artifact or WAL and verify checksum/encryption before opening.",
          },
          {
            id: "restore",
            description:
              run.kind === "pg_full"
                ? "Restore with pgBackRest in a dedicated container and promote to the UTC target."
                : run.kind === "redis_rdb"
                  ? "Restore the RDB into an isolated Redis instance, check keyspace/TTL/ACL before switching clients."
                  : "Restore SQLite into an isolated Control Plane instance with the separate master key.",
          },
          {
            id: "verify",
            description:
              "Check integrity, application data, and access before any attach operation in a separate plan.",
          },
        ],
        warnings: [
          "Isolated restore only: no automatic endpoint failover or source overwrite.",
          ...(run.kind === "redis_rdb"
            ? ["Redis: no PITR; approximate RPO at the last snapshot."]
            : []),
          ...(run.kind === "cp_sqlite"
            ? [
                "The master key and SSH keys are backed up separately; a missing key makes the artifact unreadable.",
              ]
            : []),
        ],
      };
      return c.json(restorePlanView.parse(plan));
    },
  );

  api.post(
    "/backups/:id/restore",
    requirePermission("deployments:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Backup not found.");
      const input = restorePlanRequest.safeParse(
        (await c.req.json().catch(() => null)) ?? {},
      );
      if (!input.success)
        return fail(c, 400, "E_INVALID_REQUEST", "Invalid restore request.");
      const db = await database();
      const actor = c.get("actor");
      const run = await db.backupRun.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
      });
      if (!run) return fail(c, 404, "E_NOT_FOUND", "Backup not found.");
      if (run.status !== "verified")
        return fail(c, 422, "E_PREFLIGHT_INVALID", "Verified backup required.");
      const targetProblem = restoreTargetProblem(run, input.data.targetTime);
      if (targetProblem)
        return fail(c, 422, "E_PREFLIGHT_INVALID", targetProblem);
      const restore = await db.$transaction(async (tx) => {
        const created = await tx.restoreRun.create({
          data: {
            workspaceId: actor.workspaceId,
            backupRunId: run.id,
            clusterId: run.clusterId,
            targetTime: input.data.targetTime
              ? new Date(input.data.targetTime)
              : null,
            status: "queued",
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "restore.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      return c.json(restoreDto(restore), 202);
    },
  );

  api.get("/restores", requirePermission("workspace:read"), async (c) => {
    const filters = z
      .object({
        backupRunId: uuid.optional(),
        clusterId: uuid.optional(),
        status: z.enum(["queued", "running", "succeeded", "failed"]).optional(),
      })
      .safeParse({
        ...(c.req.query("backupRunId")
          ? { backupRunId: c.req.query("backupRunId") }
          : {}),
        ...(c.req.query("clusterId")
          ? { clusterId: c.req.query("clusterId") }
          : {}),
        ...(c.req.query("status") ? { status: c.req.query("status") } : {}),
      });
    if (!filters.success)
      return fail(c, 400, "E_INVALID_REQUEST", "Invalid restore filter.");
    const db = await database();
    const rows = await db.restoreRun.findMany({
      where: {
        workspaceId: c.get("actor").workspaceId,
        ...(filters.data.backupRunId
          ? { backupRunId: filters.data.backupRunId }
          : {}),
        ...(filters.data.clusterId
          ? { clusterId: filters.data.clusterId }
          : {}),
        ...(filters.data.status ? { status: filters.data.status } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return c.json({ items: rows.map(restoreDto), nextCursor: null });
  });

  api.get("/restores/:id", requirePermission("workspace:read"), async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Restore not found.");
    const db = await database();
    const restore = await db.restoreRun.findFirst({
      where: { id: id.data, workspaceId: c.get("actor").workspaceId },
    });
    return restore
      ? c.json(restoreDto(restore))
      : fail(c, 404, "E_NOT_FOUND", "Restore not found.");
  });

  api.get("/metrics", requirePermission("workspace:read"), async (c) => {
    const filters = z
      .object({
        resourceKind: z.string().min(1).max(80).optional(),
        resourceId: uuid.optional(),
        metric: z.string().min(1).max(80).optional(),
        since: z.iso.datetime().optional(),
        limit: z.coerce.number().int().min(1).max(500).optional(),
      })
      .safeParse({
        ...(c.req.query("resourceKind")
          ? { resourceKind: c.req.query("resourceKind") }
          : {}),
        ...(c.req.query("resourceId")
          ? { resourceId: c.req.query("resourceId") }
          : {}),
        ...(c.req.query("metric") ? { metric: c.req.query("metric") } : {}),
        ...(c.req.query("since") ? { since: c.req.query("since") } : {}),
        ...(c.req.query("limit") ? { limit: c.req.query("limit") } : {}),
      });
    if (!filters.success)
      return fail(c, 400, "E_INVALID_REQUEST", "Invalid metrics filter.");
    const db = await database();
    const workspaceId = c.get("actor").workspaceId;
    const rows = await db.metricSample.findMany({
      where: {
        workspaceId,
        ...(filters.data.resourceKind
          ? { resourceKind: filters.data.resourceKind }
          : {}),
        ...(filters.data.resourceId
          ? { resourceId: filters.data.resourceId }
          : {}),
        ...(filters.data.metric ? { metric: filters.data.metric } : {}),
        ...(filters.data.since
          ? { capturedAt: { gte: new Date(filters.data.since) } }
          : {}),
      },
      orderBy: { id: "desc" },
      take: filters.data.limit ?? 200,
    });
    return c.json({
      items: rows.map((row) =>
        metricView.parse({
          id: row.id,
          resourceKind: row.resourceKind,
          resourceId: row.resourceId,
          metric: row.metric,
          value: row.value,
          unit: row.unit,
          capturedAt: row.capturedAt.toISOString(),
        }),
      ),
      nextCursor: null,
    });
  });

  api.get("/metrics/latest", requirePermission("workspace:read"), async (c) => {
    const filters = z
      .object({
        resourceKind: z.string().min(1).max(80).optional(),
        resourceId: uuid.optional(),
        metric: z.string().min(1).max(80).optional(),
        limit: z.coerce.number().int().min(1).max(500).optional(),
      })
      .safeParse({
        ...(c.req.query("resourceKind")
          ? { resourceKind: c.req.query("resourceKind") }
          : {}),
        ...(c.req.query("resourceId")
          ? { resourceId: c.req.query("resourceId") }
          : {}),
        ...(c.req.query("metric") ? { metric: c.req.query("metric") } : {}),
        ...(c.req.query("limit") ? { limit: c.req.query("limit") } : {}),
      });
    if (!filters.success)
      return fail(c, 400, "E_INVALID_REQUEST", "Invalid metrics filter.");
    const db = await database();
    const workspaceId = c.get("actor").workspaceId;
    const limit = filters.data.limit ?? 200;
    const rows = await db.metricSample.findMany({
      where: {
        workspaceId,
        ...(filters.data.resourceKind
          ? { resourceKind: filters.data.resourceKind }
          : {}),
        ...(filters.data.resourceId
          ? { resourceId: filters.data.resourceId }
          : {}),
        ...(filters.data.metric ? { metric: filters.data.metric } : {}),
      },
      orderBy: { id: "desc" },
      take: 5_000,
    });
    const seen = new Set<string>();
    const latest: typeof rows = [];
    for (const row of rows) {
      const key = `${row.resourceKind}:${row.resourceId}:${row.metric}`;
      if (seen.has(key)) continue;
      seen.add(key);
      latest.push(row);
      if (latest.length >= limit) break;
    }
    return c.json({
      items: latest.map((row) =>
        metricView.parse({
          id: row.id,
          resourceKind: row.resourceKind,
          resourceId: row.resourceId,
          metric: row.metric,
          value: row.value,
          unit: row.unit,
          capturedAt: row.capturedAt.toISOString(),
        }),
      ),
      nextCursor: null,
    });
  });

  function alertDto(row: {
    id: string;
    dedupKey: string;
    resourceKind: string;
    resourceId: string;
    rule: string;
    severity: string;
    status: string;
    message: string;
    evidence: unknown;
    firstSeenAt: Date;
    lastSeenAt: Date;
    acknowledgedAt: Date | null;
    snoozedUntil: Date | null;
    resolvedAt: Date | null;
  }) {
    const evidence = z
      .record(z.string(), z.unknown())
      .safeParse(row.evidence ?? null);
    return alertView.parse({
      id: row.id,
      dedupKey: row.dedupKey,
      resourceKind: row.resourceKind,
      resourceId: row.resourceId,
      rule: row.rule,
      severity: row.severity,
      status: row.status,
      message: row.message,
      evidence: evidence.success ? evidence.data : null,
      firstSeenAt: row.firstSeenAt.toISOString(),
      lastSeenAt: row.lastSeenAt.toISOString(),
      acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
      snoozedUntil: row.snoozedUntil?.toISOString() ?? null,
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
    });
  }

  api.get("/alerts", requirePermission("workspace:read"), async (c) => {
    const filters = z
      .object({
        status: z.enum(["open", "acknowledged", "resolved"]).optional(),
        severity: z.enum(["info", "warning", "critical"]).optional(),
        rule: z.string().min(1).max(80).optional(),
        resourceKind: z.string().min(1).max(80).optional(),
        resourceId: uuid.optional(),
        since: z.iso.datetime().optional(),
        limit: z.coerce.number().int().min(1).max(200).optional(),
      })
      .safeParse({
        ...(c.req.query("status") ? { status: c.req.query("status") } : {}),
        ...(c.req.query("severity")
          ? { severity: c.req.query("severity") }
          : {}),
        ...(c.req.query("rule") ? { rule: c.req.query("rule") } : {}),
        ...(c.req.query("resourceKind")
          ? { resourceKind: c.req.query("resourceKind") }
          : {}),
        ...(c.req.query("resourceId")
          ? { resourceId: c.req.query("resourceId") }
          : {}),
        ...(c.req.query("since") ? { since: c.req.query("since") } : {}),
        ...(c.req.query("limit") ? { limit: c.req.query("limit") } : {}),
      });
    if (!filters.success)
      return fail(c, 400, "E_INVALID_REQUEST", "Invalid alerts filter.");
    const db = await database();
    const rows = await db.alert.findMany({
      where: {
        workspaceId: c.get("actor").workspaceId,
        ...(filters.data.status ? { status: filters.data.status } : {}),
        ...(filters.data.severity ? { severity: filters.data.severity } : {}),
        ...(filters.data.rule ? { rule: filters.data.rule } : {}),
        ...(filters.data.resourceKind
          ? { resourceKind: filters.data.resourceKind }
          : {}),
        ...(filters.data.resourceId
          ? { resourceId: filters.data.resourceId }
          : {}),
        ...(filters.data.since
          ? { lastSeenAt: { gte: new Date(filters.data.since) } }
          : {}),
      },
      orderBy: { lastSeenAt: "desc" },
      take: filters.data.limit ?? 100,
    });
    return c.json({
      items: rows.map(alertDto),
      nextCursor: null,
    });
  });

  for (const action of ["ack", "resolve"] as const) {
    api.post(
      `/alerts/:id/${action}`,
      requirePermission("operations:write"),
      async (c) => {
        const id = uuid.safeParse(c.req.param("id"));
        if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Alert not found.");
        const db = await database();
        const actor = c.get("actor");
        const alert = await db.alert.findFirst({
          where: { id: id.data, workspaceId: actor.workspaceId },
        });
        if (!alert) return fail(c, 404, "E_NOT_FOUND", "Alert not found.");
        const now = new Date();
        const updated = await db.alert.update({
          where: { id: alert.id },
          data:
            action === "ack"
              ? {
                  status: "acknowledged",
                  acknowledgedAt: now,
                  acknowledgedBy: actor.userId,
                }
              : {
                  status: "resolved",
                  resolvedAt: now,
                  snoozedUntil: null,
                },
        });
        await db.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: `alert.${action}`,
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: alert.id,
          },
        });
        return c.json(alertDto(updated));
      },
    );
  }

  api.post(
    "/alerts/:id/snooze",
    requirePermission("operations:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Alert not found.");
      const input = alertSnoozeRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(c, 400, "E_INVALID_REQUEST", "Invalid silence duration.");
      const db = await database();
      const actor = c.get("actor");
      const alert = await db.alert.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
      });
      if (!alert) return fail(c, 404, "E_NOT_FOUND", "Alert not found.");
      if (alert.status === "resolved")
        return fail(
          c,
          409,
          "E_INVALID_STATE",
          "This alert is already resolved.",
        );
      const now = new Date();
      const updated = await db.alert.update({
        where: { id: alert.id },
        data: {
          status: "acknowledged",
          acknowledgedAt: alert.acknowledgedAt ?? now,
          acknowledgedBy: alert.acknowledgedBy ?? actor.userId,
          snoozedUntil: new Date(now.getTime() + input.data.minutes * 60_000),
        },
      });
      await db.audit.create({
        data: {
          workspaceId: actor.workspaceId,
          actorId: actor.userId,
          action: "alert.snooze",
          outcome: "success",
          requestId: c.get("requestId"),
          targetId: alert.id,
        },
      });
      return c.json(alertDto(updated));
    },
  );
}
