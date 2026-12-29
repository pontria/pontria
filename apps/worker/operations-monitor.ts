import { randomUUID } from "node:crypto";
import type { database, Prisma } from "@ha-manager/db";

type Db = Awaited<ReturnType<typeof database>>;

const managedRules = [
  "ssh_stale",
  "disk_low",
  "no_primary",
  "ambiguous_primary",
  "no_quorum",
  "replication_lag",
  "proxy_unhealthy",
  "backup_stale",
  "backup_failed",
  "health_stale",
  "restore_failed",
  "worker_stale",
];

function json(value: unknown) {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

const severityOrder: Record<string, number> = {
  info: 0,
  warning: 1,
  critical: 2,
};

function hashId(...parts: string[]) {
  return parts.join(":");
}

async function metric(
  db: Db,
  workspaceId: string,
  resourceKind: string,
  resourceId: string,
  name: string,
  value: number,
  unit: string,
  now: Date,
) {
  await db.metricSample.create({
    data: {
      workspaceId,
      resourceKind,
      resourceId,
      metric: name,
      value,
      unit,
      capturedAt: now,
    },
  });
}

async function alert(
  db: Db,
  seen: Set<string>,
  input: {
    workspaceId: string;
    resourceKind: string;
    resourceId: string;
    rule: string;
    severity: "info" | "warning" | "critical";
    message: string;
    evidence?: Record<string, unknown>;
  },
  now: Date,
) {
  const dedupKey = hashId(input.rule, input.resourceId);
  seen.add(`${input.workspaceId}:${dedupKey}`);
  const existing = await db.alert.findUnique({
    where: {
      workspaceId_dedupKey: {
        workspaceId: input.workspaceId,
        dedupKey,
      },
    },
  });
  if (existing) {
    const reopened =
      existing.status === "resolved" ||
      Boolean(
        existing.snoozedUntil &&
          existing.snoozedUntil <= now &&
          existing.status !== "resolved",
      );
    const escalated =
      !reopened &&
      (severityOrder[input.severity] ?? 0) <
        (severityOrder[existing.severity] ?? 0);
    await db.alert.update({
      where: { id: existing.id },
      data: {
        severity: input.severity,
        message: input.message,
        evidence: json(input.evidence ?? {}),
        lastSeenAt: now,
        ...(reopened
          ? {
              status: "open",
              resolvedAt: null,
              acknowledgedAt: null,
              acknowledgedBy: null,
              snoozedUntil: null,
              notifiedAt: null,
              notificationKey: randomUUID(),
            }
          : escalated
            ? { notifiedAt: null, notificationKey: randomUUID() }
            : {}),
      },
    });
  } else {
    await db.alert.create({
      data: {
        workspaceId: input.workspaceId,
        dedupKey,
        resourceKind: input.resourceKind,
        resourceId: input.resourceId,
        rule: input.rule,
        severity: input.severity,
        status: "open",
        message: input.message,
        evidence: json(input.evidence ?? {}),
        firstSeenAt: now,
        lastSeenAt: now,
        notificationKey: randomUUID(),
      },
    });
  }
}

export async function observeOperations(db: Db) {
  const now = new Date();
  const workspaces = await db.workspace.findMany({ select: { id: true } });
  for (const workspace of workspaces) {
    const workspaceId = workspace.id;
    const seen = new Set<string>();
    const [
      servers,
      clusters,
      accessPoints,
      policies,
      heartbeat,
      operationsQueued,
      backupsQueued,
      tasksQueued,
      failedRestore,
    ] = await Promise.all([
      db.server.findMany({
        where: { workspaceId, status: { notIn: ["draft", "deleted"] } },
        include: {
          observations: { orderBy: { checkedAt: "desc" }, take: 1 },
        },
      }),
      db.cluster.findMany({
        where: {
          workspaceId,
          status: { notIn: ["draft", "deleted", "retired"] },
        },
        include: { members: true },
      }),
      db.accessPoint.findMany({
        where: {
          workspaceId,
          lifecycle: { notIn: ["draft", "retired", "deleted"] },
        },
        include: { replicas: true },
      }),
      db.backupPolicy.findMany({
        where: { workspaceId },
        include: { cluster: { select: { status: true } } },
      }),
      db.workerHeartbeat.findUnique({ where: { id: 1 } }),
      db.operation.count({
        where: {
          workspaceId,
          state: { in: ["queued", "running", "waiting_operator"] },
        },
      }),
      db.backupRun.count({ where: { workspaceId, status: "queued" } }),
      db.dataTask.count({ where: { workspaceId, status: "queued" } }),
      db.restoreRun.findFirst({
        where: { workspaceId, status: "failed" },
        orderBy: { finishedAt: "desc" },
      }),
    ]);

    const [deletedServers, deletedClusters, deletedAccessPoints] =
      await Promise.all([
        db.server.findMany({
          where: { workspaceId, status: "deleted" },
          select: { id: true },
        }),
        db.cluster.findMany({
          where: {
            workspaceId,
            status: { in: ["deleted", "retired"] },
          },
          select: { id: true },
        }),
        db.accessPoint.findMany({
          where: {
            workspaceId,
            lifecycle: { in: ["retired", "deleted"] },
          },
          select: { id: true },
        }),
      ]);
    for (const [resourceKind, rows] of [
      ["server", deletedServers],
      ["cluster", deletedClusters],
      ["accessPoint", deletedAccessPoints],
    ] as const) {
      if (rows.length === 0) continue;
      await db.metricSample.deleteMany({
        where: {
          workspaceId,
          resourceKind,
          resourceId: { in: rows.map((row) => row.id) },
        },
      });
    }
    const inactivePolicyIds = policies
      .filter(
        (entry) =>
          entry.clusterId &&
          ["draft", "deleted", "retired"].includes(entry.cluster?.status ?? ""),
      )
      .map((entry) => entry.id);
    if (inactivePolicyIds.length > 0)
      await db.metricSample.deleteMany({
        where: {
          workspaceId,
          resourceKind: "backupPolicy",
          resourceId: { in: inactivePolicyIds },
        },
      });
    await db.metricSample.deleteMany({
      where: { workspaceId, metric: "last_success" },
    });

    const heartbeatAge = heartbeat
      ? (now.getTime() - Date.parse(heartbeat.seenAt)) / 1000
      : Number.NaN;
    await metric(
      db,
      workspaceId,
      "controlPlane",
      workspaceId,
      "worker_heartbeat_age_seconds",
      Number.isFinite(heartbeatAge) ? Math.max(0, heartbeatAge) : -1,
      "seconds",
      now,
    );
    await metric(
      db,
      workspaceId,
      "controlPlane",
      workspaceId,
      "operations_queued",
      operationsQueued,
      "count",
      now,
    );
    await metric(
      db,
      workspaceId,
      "controlPlane",
      workspaceId,
      "backups_queued",
      backupsQueued,
      "count",
      now,
    );
    await metric(
      db,
      workspaceId,
      "controlPlane",
      workspaceId,
      "data_tasks_queued",
      tasksQueued,
      "count",
      now,
    );
    if (!Number.isFinite(heartbeatAge) || heartbeatAge > 20)
      await alert(
        db,
        seen,
        {
          workspaceId,
          resourceKind: "controlPlane",
          resourceId: workspaceId,
          rule: "worker_stale",
          severity: "critical",
          message: "Worker heartbeat missing or stale.",
          evidence: {
            ageSeconds: Number.isFinite(heartbeatAge) ? heartbeatAge : null,
            thresholdSeconds: 20,
          },
        },
        now,
      );
    if (failedRestore)
      await alert(
        db,
        seen,
        {
          workspaceId,
          resourceKind: "restoreRun",
          resourceId: failedRestore.id,
          rule: "restore_failed",
          severity: "critical",
          message:
            "An isolated restore failed; check the details and start a new plan.",
          evidence: {
            backupRunId: failedRestore.backupRunId,
            finishedAt: failedRestore.finishedAt?.toISOString() ?? null,
          },
        },
        now,
      );

    for (const server of servers) {
      const observation = server.observations[0];
      const stale =
        !observation || observation.expiresAt.getTime() <= now.getTime();
      await metric(
        db,
        workspaceId,
        "server",
        server.id,
        "ssh_stale",
        stale ? 1 : 0,
        "bool",
        now,
      );
      if (stale)
        await alert(
          db,
          seen,
          {
            workspaceId,
            resourceKind: "server",
            resourceId: server.id,
            rule: "ssh_stale",
            severity: "warning",
            message: `Stale SSH observation for ${server.name}.`,
            evidence: {
              observedAt: observation?.checkedAt?.toISOString() ?? null,
              expiresAt: observation?.expiresAt?.toISOString() ?? null,
            },
          },
          now,
        );
      const facts = observation?.outcome as {
        facts?: { availableDiskMiB?: number | null };
      } | null;
      const available = facts?.facts?.availableDiskMiB;
      if (typeof available === "number") {
        await metric(
          db,
          workspaceId,
          "server",
          server.id,
          "disk_available",
          available,
          "MiB",
          now,
        );
        if (available < 1024)
          await alert(
            db,
            seen,
            {
              workspaceId,
              resourceKind: "server",
              resourceId: server.id,
              rule: "disk_low",
              severity: "warning",
              message: `Low disk space on ${server.name} (${available} MiB).`,
              evidence: { availableDiskMiB: available, thresholdMiB: 1024 },
            },
            now,
          );
      }
    }

    for (const cluster of clusters) {
      if (["draft", "deleted", "retired"].includes(cluster.status)) continue;
      const observed = cluster.observed as Record<string, unknown> | null;
      const checkedAt =
        typeof observed?.checkedAt === "string"
          ? Date.parse(observed.checkedAt)
          : Number.NaN;
      const stale =
        !Number.isFinite(checkedAt) || now.getTime() - checkedAt > 60_000;
      const primaries = cluster.members.filter(
        (member) => member.actualRole === "primary",
      );
      await metric(
        db,
        workspaceId,
        "cluster",
        cluster.id,
        "health",
        !stale && cluster.health === "healthy" ? 1 : 0,
        "bool",
        now,
      );
      if (stale)
        await alert(
          db,
          seen,
          {
            workspaceId,
            resourceKind: "cluster",
            resourceId: cluster.id,
            rule: "health_stale",
            severity: "warning",
            message: `Stale health observation for ${cluster.name} ; state is not reported healthy.`,
            evidence: {
              checkedAt:
                typeof observed?.checkedAt === "string"
                  ? observed.checkedAt
                  : null,
              thresholdSeconds: 60,
            },
          },
          now,
        );
      if (primaries.length !== 1)
        await alert(
          db,
          seen,
          {
            workspaceId,
            resourceKind: "cluster",
            resourceId: cluster.id,
            rule: primaries.length > 1 ? "ambiguous_primary" : "no_primary",
            severity: "critical",
            message: `Primary role not unique or missing on ${cluster.name} (${primaries.length}).`,
            evidence: {
              primaries: primaries.map((member) => member.stableMemberName),
              primaryCount: primaries.length,
              expectedPrimaryCount: 1,
            },
          },
          now,
        );
      if (cluster.engine === "pg") {
        if (observed?.etcdQuorum === false)
          await alert(
            db,
            seen,
            {
              workspaceId,
              resourceKind: "cluster",
              resourceId: cluster.id,
              rule: "no_quorum",
              severity: "critical",
              message: `etcd quorum lost on ${cluster.name}.`,
              evidence: { etcdHealthy: observed.etcdHealthy ?? [] },
            },
            now,
          );
        const desired = cluster.desiredSpec as {
          replication?: { maximumLagOnFailoverBytes?: number };
        } | null;
        const threshold = desired?.replication?.maximumLagOnFailoverBytes ?? 0;
        const maxLag = Math.max(
          0,
          ...cluster.members.map((member) => member.lagBytes ?? 0),
        );
        await metric(
          db,
          workspaceId,
          "cluster",
          cluster.id,
          "replication_lag_bytes",
          maxLag,
          "bytes",
          now,
        );
        if (threshold > 0 && maxLag > threshold)
          await alert(
            db,
            seen,
            {
              workspaceId,
              resourceKind: "cluster",
              resourceId: cluster.id,
              rule: "replication_lag",
              severity: "warning",
              message: `Replication lag ${maxLag} bytes > threshold ${threshold} on ${cluster.name}.`,
              evidence: { maxLagBytes: maxLag, thresholdBytes: threshold },
            },
            now,
          );
      } else {
        await metric(
          db,
          workspaceId,
          "cluster",
          cluster.id,
          "sentinel_quorum",
          observed?.sentinelQuorum === false ? 0 : 1,
          "bool",
          now,
        );
        if (observed?.sentinelQuorum === false)
          await alert(
            db,
            seen,
            {
              workspaceId,
              resourceKind: "cluster",
              resourceId: cluster.id,
              rule: "no_quorum",
              severity: "critical",
              message: `Sentinel quorum lost on ${cluster.name}.`,
              evidence: { sentinelHealthy: observed.sentinelHealthy ?? [] },
            },
            now,
          );
      }
    }

    for (const point of accessPoints) {
      const ready = point.replicas.filter((entry) => entry.status === "ready");
      let healthyCount = 0;
      const unhealthy: Record<string, unknown>[] = [];
      for (const replica of ready) {
        const stale =
          !replica.checkedAt ||
          now.getTime() - replica.checkedAt.getTime() > 30_000;
        const healthy = replica.health === "healthy" && !stale;
        if (healthy) healthyCount += 1;
        else
          unhealthy.push({
            serverId: replica.serverId,
            address: replica.address,
            health: replica.health,
            stale,
            checkedAt: replica.checkedAt?.toISOString() ?? null,
          });
      }
      await metric(
        db,
        workspaceId,
        "accessPoint",
        point.id,
        "replica_healthy_count",
        healthyCount,
        "count",
        now,
      );
      await metric(
        db,
        workspaceId,
        "accessPoint",
        point.id,
        "replica_expected_count",
        ready.length,
        "count",
        now,
      );
      if (ready.length === 0 || unhealthy.length > 0)
        await alert(
          db,
          seen,
          {
            workspaceId,
            resourceKind: "accessPoint",
            resourceId: point.id,
            rule: "proxy_unhealthy",
            severity:
              healthyCount === 0 ? ("critical" as const) : ("warning" as const),
            message:
              ready.length === 0
                ? `No replica ready for access point ${point.name}.`
                : `${unhealthy.length} ${unhealthy.length > 1 ? "replicas" : "replica"} for access point ${point.name} ${unhealthy.length > 1 ? "unavailable or stale" : "unavailable or stale"}.`,
            evidence: {
              expected: ready.length,
              healthy: healthyCount,
              unhealthy,
            },
          },
          now,
        );
    }
    for (const policy of policies.filter(
      (entry) =>
        entry.enabled &&
        (!entry.clusterId ||
          !["draft", "deleted", "retired"].includes(
            entry.cluster?.status ?? "",
          )),
    )) {
      const intervalMs =
        policy.schedule === "hourly"
          ? 3_600_000
          : policy.schedule === "daily"
            ? 86_400_000
            : null;
      const latest = await db.backupRun.findFirst({
        where: { policyId: policy.id },
        orderBy: { createdAt: "desc" },
      });
      const latestSuccess = await db.backupRun.findFirst({
        where: { policyId: policy.id, status: "verified" },
        orderBy: { finishedAt: "desc" },
      });
      const lastSuccessMs = latestSuccess?.finishedAt?.getTime() ?? Number.NaN;
      const successAgeSeconds = Number.isFinite(lastSuccessMs)
        ? Math.max(0, (now.getTime() - lastSuccessMs) / 1000)
        : -1;
      const baselineMs = Number.isFinite(lastSuccessMs)
        ? lastSuccessMs
        : policy.createdAt.getTime();
      const backupStale =
        intervalMs !== null && now.getTime() - baselineMs > intervalMs * 2;
      await metric(
        db,
        workspaceId,
        "backupPolicy",
        policy.id,
        "last_success_age_seconds",
        successAgeSeconds,
        "seconds",
        now,
      );
      await metric(
        db,
        workspaceId,
        "backupPolicy",
        policy.id,
        "last_success_state",
        !Number.isFinite(lastSuccessMs) ? 0 : backupStale ? 1 : 2,
        "state",
        now,
      );
      if (latest?.status === "failed")
        await alert(
          db,
          seen,
          {
            workspaceId,
            resourceKind: "backupPolicy",
            resourceId: policy.id,
            rule: "backup_failed",
            severity: "critical",
            message: `Last backup failed for ${policy.name}.`,
            evidence: {
              runId: latest.id,
              policyId: policy.id,
              clusterId: policy.clusterId,
              status: latest.status,
            },
          },
          now,
        );
      if (backupStale)
        await alert(
          db,
          seen,
          {
            workspaceId,
            resourceKind: "backupPolicy",
            resourceId: policy.id,
            rule: "backup_stale",
            severity: "warning",
            message: `No recent verified backup for ${policy.name}.`,
            evidence: {
              lastSuccessAt: latestSuccess?.finishedAt?.toISOString() ?? null,
              baselineAt: new Date(baselineMs).toISOString(),
              schedule: policy.schedule,
              thresholdHours:
                intervalMs !== null
                  ? Math.round((intervalMs * 2) / 3_600_000)
                  : null,
            },
          },
          now,
        );
    }
    const existingOpen = await db.alert.findMany({
      where: {
        workspaceId,
        status: { not: "resolved" },
        rule: { in: managedRules },
      },
      select: { id: true, dedupKey: true },
    });
    for (const alertRow of existingOpen) {
      if (!seen.has(`${workspaceId}:${alertRow.dedupKey}`))
        await db.alert.update({
          where: { id: alertRow.id },
          data: {
            status: "resolved",
            resolvedAt: now,
            snoozedUntil: null,
          },
        });
    }

    const total = await db.metricSample.count({ where: { workspaceId } });
    if (total > 5_000) {
      const cutoffId =
        (
          await db.metricSample.findFirst({
            where: { workspaceId },
            orderBy: { id: "desc" },
            skip: 4_000,
            select: { id: true },
          })
        )?.id ?? 0;
      if (cutoffId)
        await db.metricSample.deleteMany({
          where: { workspaceId, id: { lte: cutoffId } },
        });
    }
  }
}
