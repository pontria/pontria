import { createHash, randomUUID } from "node:crypto";
import type { database, Prisma } from "@ha-manager/db";
import { z } from "zod";
import { clusterProjectName } from "../../packages/orchestration/src/plan";
import { executeClusterSshRequest, executeServiceRequest } from "./executor";

type Db = Awaited<ReturnType<typeof database>>;

function json(value: unknown) {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function fakeHash(value: string) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

const purgeVolumesSchema = z
  .array(
    z.strictObject({
      serverId: z.uuid(),
      name: z
        .string()
        .min(1)
        .max(120)
        .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/),
    }),
  )
  .min(1)
  .max(120);

export type ScopedPurgeVolume = { serverId: string; name: string };

export async function purgeClusterScopedVolumes(
  db: Db,
  task: { id: string },
  cluster: { id: string; engine: string; generation: number },
  volumes: ScopedPurgeVolume[],
) {
  const parsed = purgeVolumesSchema.parse(volumes);
  const project = clusterProjectName(
    cluster.id,
    cluster.engine === "redis" ? "redis" : "pg",
  );
  const prefix = `${project}-`;
  if (parsed.some((entry) => !entry.name.startsWith(prefix)))
    throw new Error("Volume outside cluster scope.");
  const byServer = new Map<string, string[]>();
  for (const entry of parsed) {
    const current = byServer.get(entry.serverId) ?? [];
    current.push(entry.name);
    byServer.set(entry.serverId, current);
  }
  let removed = 0;
  let missing = 0;
  for (const [serverId, names] of byServer) {
    const result = await executeClusterSshRequest(db, serverId, {
      serverId,
      requestId: randomUUID(),
      deadline: new Date(Date.now() + 35_000).toISOString(),
      kind: "clusterPurgeVolumes",
      engine: cluster.engine === "redis" ? "redis" : "pg",
      operationId: task.id,
      actionId: randomUUID(),
      expectedRevision: Math.max(1, cluster.generation),
      configurationHash: fakeHash(`${task.id}:${serverId}`),
      clusterId: cluster.id,
      memberName: "purge",
      volumes: names,
    });
    if (result.state !== "confirmed")
      throw new Error(
        `Remote purge failed on a server (${result.state === "failed" ? `${result.code}${result.details?.reason ? `:${result.details.reason}` : ""}` : "uncertain"}), inspection required.`,
      );
    removed += Number(result.proof.details?.removed ?? 0);
    missing += Number(result.proof.details?.missing ?? 0);
  }
  return { servers: byServer.size, removed, missing };
}

export async function purgeServiceVolumes(
  db: Db,
  purge: { id: string },
  service: { id: string; generation: number },
  volumes: ScopedPurgeVolume[],
) {
  const parsed = purgeVolumesSchema.parse(volumes);
  const prefix = `ha-${service.id.replaceAll("-", "").slice(0, 12)}-`;
  if (parsed.some((entry) => !entry.name.startsWith(prefix)))
    throw new Error("Volume outside deployment scope.");
  const byServer = new Map<string, string[]>();
  for (const entry of parsed) {
    const current = byServer.get(entry.serverId) ?? [];
    current.push(entry.name);
    byServer.set(entry.serverId, current);
  }
  let removed = 0;
  let missing = 0;
  for (const [serverId, names] of byServer) {
    const result = await executeServiceRequest(db, serverId, {
      serverId,
      requestId: randomUUID(),
      deadline: new Date(Date.now() + 35_000).toISOString(),
      kind: "servicePurgeVolumes",
      operationId: purge.id,
      actionId: randomUUID(),
      expectedRevision: Math.max(1, service.generation),
      configurationHash: fakeHash(`${purge.id}:${serverId}`),
      serviceId: service.id,
      volumes: names,
    });
    if (result.state !== "confirmed")
      throw new Error(
        `Remote purge failed on a server (${result.state === "failed" ? `${result.code}${result.details?.reason ? `:${result.details.reason}` : ""}` : "uncertain"}), inspection required.`,
      );
    removed += Number(result.proof.details?.removed ?? 0);
    missing += Number(result.proof.details?.missing ?? 0);
  }
  return { servers: byServer.size, removed, missing };
}

export async function processNextServiceVolumePurge(db: Db) {
  const purge = await db.serviceVolumePurge.findFirst({
    where: { status: "queued" },
    orderBy: { createdAt: "asc" },
  });
  if (!purge) return false;
  const claimed = await db.serviceVolumePurge.updateMany({
    where: { id: purge.id, status: "queued" },
    data: { status: "running", startedAt: new Date(), updatedAt: new Date() },
  });
  if (!claimed.count) return true;
  try {
    const service = await db.serviceInstance.findFirst({
      where: { id: purge.serviceInstanceId, workspaceId: purge.workspaceId },
    });
    if (!service) throw new Error("Deployment not found.");
    if (service.status !== "deleted")
      throw new Error("Purge requires an already removed deployment.");
    if (purge.confirmation !== service.name)
      throw new Error("Incorrect deployment typed confirmation.");
    const activeOperation = await db.operation.findFirst({
      where: {
        workspaceId: purge.workspaceId,
        resourceKind: "deployment",
        resourceId: service.id,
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
      throw new Error("An operation is running or stuck on this deployment.");
    const volumes = purgeVolumesSchema.parse(purge.volumes);
    const prefix = `ha-${service.id.replaceAll("-", "").slice(0, 12)}-`;
    if (volumes.some((entry) => !entry.name.startsWith(prefix)))
      throw new Error("Volume outside deployment scope.");
    const rows = await db.volume.findMany({
      where: {
        workspaceId: purge.workspaceId,
        serviceInstanceId: service.id,
        OR: volumes.map((entry) => ({
          serverId: entry.serverId,
          name: entry.name,
        })),
      },
      select: { id: true, serverId: true, name: true, lifecycle: true },
    });
    for (const entry of volumes) {
      if (
        !rows.some(
          (row) => row.serverId === entry.serverId && row.name === entry.name,
        )
      )
        throw new Error("Managed volume not found in inventory.");
    }
    const { servers, removed, missing } = await purgeServiceVolumes(
      db,
      purge,
      service,
      volumes,
    );
    const summary = {
      purged: true,
      purgeId: purge.id,
      servers,
      volumes: volumes.length,
      removed,
      missing,
    };
    await db.$transaction(async (tx) => {
      await tx.volume.updateMany({
        where: {
          workspaceId: purge.workspaceId,
          OR: volumes.map((entry) => ({
            serverId: entry.serverId,
            name: entry.name,
          })),
        },
        data: { lifecycle: "deleted" },
      });
      await tx.serviceVolumePurge.update({
        where: { id: purge.id },
        data: {
          status: "succeeded",
          result: json(summary),
          error: null,
          finishedAt: new Date(),
          updatedAt: new Date(),
        },
      });
      await tx.audit.create({
        data: {
          workspaceId: purge.workspaceId,
          actorId: "worker",
          action: "deployment_volume_purge.completed",
          outcome: "success",
          requestId: purge.id,
          targetId: service.id,
        },
      });
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message.slice(0, 240) : "Purge failed.";
    await db.$transaction(async (tx) => {
      await tx.serviceVolumePurge.update({
        where: { id: purge.id },
        data: {
          status: "failed",
          error: message,
          finishedAt: new Date(),
          updatedAt: new Date(),
        },
      });
      await tx.audit.create({
        data: {
          workspaceId: purge.workspaceId,
          actorId: "worker",
          action: "deployment_volume_purge.failed",
          outcome: "failure",
          requestId: purge.id,
          targetId: purge.serviceInstanceId,
        },
      });
    });
  }
  return true;
}

export async function processClusterPurgeVolumes(
  db: Db,
  task: {
    id: string;
    workspaceId: string;
    clusterId: string;
    payload: unknown;
  },
) {
  const payload = z
    .strictObject({
      purgeRequestId: z.uuid(),
      volumes: purgeVolumesSchema,
    })
    .parse(task.payload ?? {});
  const request = await db.volumePurgeRequest.findFirst({
    where: {
      id: payload.purgeRequestId,
      workspaceId: task.workspaceId,
      clusterId: task.clusterId,
    },
    include: { approvals: true },
  });
  if (!request) throw new Error("Purge request not found.");
  if (request.status === "succeeded")
    return { purged: true, alreadyPurged: true, purgeRequestId: request.id };
  if (request.status !== "queued" && request.status !== "running")
    throw new Error("Purge request not approved or already finalized.");
  if (request.expiresAt.getTime() <= Date.now())
    throw new Error("Purge request expired; create a new request.");
  if (request.approvals.length < 1)
    throw new Error("Missing admin approval for purge.");
  const storedVolumes = purgeVolumesSchema.parse(request.volumes);
  if (
    storedVolumes.length !== payload.volumes.length ||
    storedVolumes.some(
      (entry, index) =>
        entry.serverId !== payload.volumes[index]?.serverId ||
        entry.name !== payload.volumes[index]?.name,
    )
  )
    throw new Error("Inconsistent purge volume snapshot.");
  const cluster = await db.cluster.findUnique({
    where: { id: task.clusterId },
  });
  if (!cluster || cluster.workspaceId !== task.workspaceId)
    throw new Error("Cluster not found.");
  if (cluster.status !== "retired")
    throw new Error("Purge requires an already removed cluster.");
  const activePoints = await db.accessPoint.count({
    where: { clusterId: cluster.id, lifecycle: { not: "retired" } },
  });
  if (activePoints > 0)
    throw new Error("Active access points still depend on this cluster.");
  const backup = await db.backupRun.findFirst({
    where: {
      id: request.backupRunId,
      workspaceId: task.workspaceId,
      clusterId: cluster.id,
      status: "verified",
      kind: cluster.engine === "redis" ? "redis_rdb" : "pg_full",
    },
    select: { id: true },
  });
  if (!backup)
    throw new Error("The verified backup linked to the purge was not found.");
  const project = clusterProjectName(
    cluster.id,
    cluster.engine === "redis" ? "redis" : "pg",
  );
  const prefix = `${project}-`;
  if (payload.volumes.some((entry) => !entry.name.startsWith(prefix)))
    throw new Error("Volume outside cluster scope.");
  const rows = await db.volume.findMany({
    where: {
      workspaceId: task.workspaceId,
      OR: payload.volumes.map((entry) => ({
        serverId: entry.serverId,
        name: entry.name,
      })),
    },
    select: { id: true, serverId: true, name: true, lifecycle: true },
  });
  for (const entry of payload.volumes) {
    if (
      !rows.some(
        (row) => row.serverId === entry.serverId && row.name === entry.name,
      )
    )
      throw new Error("Managed volume not found in inventory.");
  }
  await db.volumePurgeRequest.update({
    where: { id: request.id },
    data: { status: "running", updatedAt: new Date() },
  });
  const { servers, removed, missing } = await purgeClusterScopedVolumes(
    db,
    task,
    cluster,
    payload.volumes,
  );
  const summary = {
    purged: true,
    purgeRequestId: request.id,
    servers,
    volumes: payload.volumes.length,
    removed,
    missing,
    backupRunId: backup.id,
  };
  await db.$transaction(async (tx) => {
    await tx.volume.updateMany({
      where: {
        workspaceId: task.workspaceId,
        OR: payload.volumes.map((entry) => ({
          serverId: entry.serverId,
          name: entry.name,
        })),
      },
      data: { lifecycle: "deleted" },
    });
    await tx.volumePurgeRequest.update({
      where: { id: request.id },
      data: {
        status: "succeeded",
        result: json(summary),
        updatedAt: new Date(),
      },
    });
    await tx.audit.create({
      data: {
        workspaceId: task.workspaceId,
        actorId: "worker",
        action: "volume_purge.completed",
        outcome: "success",
        requestId: task.id,
        targetId: request.id,
      },
    });
  });
  return summary;
}
