import {
  backupStorageSaveResult,
  backupStorageUpdate,
} from "@ha-manager/contracts";
import {
  database,
  resolveBackupStorage,
  resolveSecret,
  secretRecord,
  type WorkspaceBackupStorage,
} from "@ha-manager/db";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { type Environment, fail, requirePermission } from "./api";

function storageDto(storage: WorkspaceBackupStorage) {
  const { row, config } = storage;
  if (!row)
    return {
      configured: false,
      endpoint: null,
      bucket: null,
      region: "us-east-1",
      port: 443,
      accessKey: null,
      hasSecretKey: false,
      caCert: null,
      updatedAt: null,
    };
  return {
    configured: Boolean(config),
    endpoint: row.endpoint,
    bucket: row.bucket,
    region: row.region,
    port: row.port,
    accessKey: row.accessKey,
    hasSecretKey: Boolean(row.secretId),
    caCert: row.caCert,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function registerBackupStorage(api: OpenAPIHono<Environment>) {
  for (const [method, path, status] of [
    ["get", "/backup-storage", 200],
    ["put", "/backup-storage", 200],
  ] as const) {
    api.openAPIRegistry.registerPath({
      method,
      path,
      responses: {
        [status]: { description: "Backup storage configuration" },
        401: { description: "Authentication required" },
        403: { description: "Permission denied" },
        422: { description: "Invalid configuration" },
      },
    });
  }

  api.get("/backup-storage", requirePermission("workspace:read"), async (c) => {
    const db = await database();
    const storage = await resolveBackupStorage(db, c.get("actor").workspaceId);
    return c.json(storageDto(storage), 200);
  });

  api.put("/backup-storage", requirePermission("workspace:edit"), async (c) => {
    const input = backupStorageUpdate.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!input.success)
      return fail(
        c,
        422,
        "E_PREFLIGHT_INVALID",
        input.error.issues[0]?.message ?? "Invalid S3 configuration.",
      );
    const db = await database();
    const actor = c.get("actor");
    const data = input.data;
    const existing = await db.backupStorage.findUnique({
      where: { workspaceId: actor.workspaceId },
    });
    const endpoint = data.endpoint?.trim() || null;
    const bucket = data.bucket?.trim() || null;
    const accessKey = data.accessKey?.trim() || null;
    const caCert = data.caCert?.trim() || null;
    const region = data.region.trim() || "us-east-1";
    const newSecretKey = data.secretKey ?? null;
    let secretId = existing?.secretId ?? null;
    if (!newSecretKey && !secretId)
      return fail(
        c,
        422,
        "E_PREFLIGHT_INVALID",
        "An S3 secret key is required to save this configuration.",
      );
    if (!newSecretKey && secretId) {
      const raw = await resolveSecret(actor.workspaceId, secretId);
      if (!raw)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "The saved S3 secret key was not found. Enter it again.",
        );
      raw.fill(0);
    }
    let secret: ReturnType<typeof secretRecord> | null = null;
    if (newSecretKey) {
      const raw = Buffer.from(newSecretKey, "utf8");
      try {
        secret = secretRecord(actor.workspaceId, "backup_s3", raw);
      } finally {
        raw.fill(0);
      }
    }
    const now = new Date();
    const saved = await db.$transaction(async (tx) => {
      if (secret) await tx.secret.create({ data: secret });
      if (secret && existing?.secretId)
        await tx.secret.deleteMany({
          where: { id: existing.secretId, workspaceId: actor.workspaceId },
        });
      const nextSecretId = secret?.id ?? secretId;
      secretId = nextSecretId;
      const row = await tx.backupStorage.upsert({
        where: { workspaceId: actor.workspaceId },
        create: {
          workspaceId: actor.workspaceId,
          endpoint,
          bucket,
          region,
          port: data.port,
          accessKey,
          secretId: nextSecretId,
          caCert,
        },
        update: {
          endpoint,
          bucket,
          region,
          port: data.port,
          accessKey,
          secretId: nextSecretId,
          caCert,
          updatedAt: now,
        },
      });
      const clusters = await tx.cluster.findMany({
        where: {
          workspaceId: actor.workspaceId,
          engine: "pg",
          status: { in: ["ready", "degraded"] },
        },
        select: { id: true },
      });
      let syncTasksQueued = 0;
      for (const cluster of clusters) {
        const pending = await tx.dataTask.findFirst({
          where: {
            clusterId: cluster.id,
            kind: "cluster_sync_backup_config",
            status: { in: ["queued", "running"] },
          },
          select: { id: true },
        });
        if (pending) continue;
        await tx.dataTask.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: cluster.id,
            kind: "cluster_sync_backup_config",
            payload: {
              backupStorageUpdatedAt: now.toISOString(),
            },
            createdBy: actor.userId,
          },
        });
        syncTasksQueued += 1;
      }
      await tx.audit.create({
        data: {
          workspaceId: actor.workspaceId,
          actorId: actor.userId,
          action: "backup_storage.updated",
          outcome: "success",
          requestId: c.get("requestId"),
          targetId: actor.workspaceId,
        },
      });
      return { row, syncTasksQueued };
    });
    const storage = await resolveBackupStorage(db, actor.workspaceId);
    return c.json(
      backupStorageSaveResult.parse({
        storage: storageDto(storage),
        syncTasksQueued: saved.syncTasksQueued,
      }),
      200,
    );
  });
}
