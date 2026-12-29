import {
  exposurePatch,
  exposureVerifyRequest,
  type exposureView,
  manualLbDraft,
} from "@ha-manager/contracts";
import { database, Prisma } from "@ha-manager/db";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";
import { type Environment, fail, requirePermission } from "./api";
import {
  buildExposureGuide,
  exposureWarnings,
  probeTcp,
} from "./exposures-shared";

const uuid = z.uuid();
type Db = Awaited<ReturnType<typeof database>>;
type ExposureRecord = NonNullable<Awaited<ReturnType<typeof loadExposure>>>;
type ExposureView = z.infer<typeof exposureView>;

export function loadExposure(db: Db, workspaceId: string, id: string) {
  return db.exposure.findFirst({
    where: {
      id,
      accessPoint: { workspaceId },
    },
    include: {
      accessPoint: {
        include: {
          cluster: { select: { id: true, name: true, engine: true } },
          replicas: {
            include: {
              server: { select: { name: true, failureDomain: true } },
            },
          },
        },
      },
      loadBalancer: true,
    },
  });
}

function boolHealth(
  checkedAt: Date | null,
  health: string,
): "unknown" | "healthy" | "unhealthy" | "stale" {
  if (!checkedAt) return "unknown";
  if (Date.now() - checkedAt.getTime() > 30_000) return "stale";
  return health === "healthy" ? "healthy" : "unhealthy";
}

export function exposureBackends(exposure: ExposureRecord) {
  return exposure.accessPoint.replicas
    .filter((replica) => replica.status === "ready")
    .map((replica) => ({
      serverId: replica.serverId,
      serverName: replica.server.name,
      failureDomain: replica.server.failureDomain,
      host: replica.address,
      port: replica.port,
      healthPort: replica.healthPort,
      health: boolHealth(replica.checkedAt, replica.health),
    }));
}

export function exposureDto(exposure: ExposureRecord): ExposureView {
  const backends = exposureBackends(exposure);
  const view: ExposureView = {
    id: exposure.id,
    accessPointId: exposure.accessPointId,
    accessPointName: exposure.accessPoint.name,
    clusterId: exposure.accessPoint.cluster.id,
    clusterName: exposure.accessPoint.cluster.name,
    clusterEngine: exposure.accessPoint.cluster.engine,
    kind: z
      .enum(["private", "direct", "tcp_lb", "dns_lb", "vip"])
      .parse(exposure.kind),
    hostname: exposure.hostname,
    port: exposure.port,
    tlsMode: z
      .enum(["passthrough", "terminate"])
      .nullable()
      .parse(exposure.tlsMode),
    endpoint: exposure.endpoint,
    generation: exposure.generation,
    status: exposure.status,
    verifiedAt: exposure.verifiedAt?.toISOString() ?? null,
    createdAt: exposure.createdAt.toISOString(),
    updatedAt: exposure.updatedAt.toISOString(),
    warnings: [],
    backends,
    loadBalancer: exposure.loadBalancer
      ? {
          mode: exposure.loadBalancer.mode,
          modeType: exposure.loadBalancer.modeType,
          providerStatus: exposure.loadBalancer.providerStatus,
          manualConfirmedOperationId:
            exposure.loadBalancer.manualConfirmedOperationId,
          manualConfirmedAt:
            exposure.loadBalancer.manualConfirmedAt?.toISOString() ?? null,
        }
      : null,
  };
  view.warnings =
    exposure.kind === "private" || exposure.kind === "direct"
      ? []
      : exposureWarnings(view);
  return view;
}

async function exposureRecord(
  db: Db,
  workspaceId: string,
  id: string,
): Promise<ExposureRecord | null> {
  return loadExposure(db, workspaceId, id);
}

export function registerExposures(api: OpenAPIHono<Environment>) {
  for (const [method, path, status] of [
    ["get", "/exposures", 200],
    ["post", "/exposures", 201],
    ["get", "/exposures/{id}", 200],
    ["patch", "/exposures/{id}", 200],
    ["get", "/exposures/{id}/export-guide", 200],
    ["post", "/exposures/{id}/verify", 200],
    ["get", "/access-points/{id}/exposures", 200],
  ] as const) {
    api.openAPIRegistry.registerPath({
      method,
      path,
      request: {
        ...(path.includes("{id}") ? { params: z.object({ id: uuid }) } : {}),
        ...(method === "post" && path === "/exposures"
          ? {
              body: {
                required: true,
                content: { "application/json": { schema: manualLbDraft } },
              },
            }
          : {}),
        ...(method === "patch"
          ? {
              body: {
                required: true,
                content: { "application/json": { schema: exposurePatch } },
              },
            }
          : {}),
        ...(method === "post" && path === "/exposures/{id}/verify"
          ? {
              body: {
                required: true,
                content: {
                  "application/json": { schema: exposureVerifyRequest },
                },
              },
            }
          : {}),
      },
      responses: {
        [status]: { description: "Exposure response" },
        401: { description: "Authentication required" },
        403: { description: "Permission denied" },
        404: { description: "Exposure not found" },
      },
    });
  }

  api.get("/exposures", requirePermission("workspace:read"), async (c) => {
    const db = await database();
    const workspaceId = c.get("actor").workspaceId;
    const accessPointId = uuid
      .optional()
      .safeParse(c.req.query("accessPointId"));
    if (!accessPointId.success)
      return fail(c, 400, "E_INVALID_REQUEST", "Invalid accessPointId filter.");
    const rows = await db.exposure.findMany({
      where: {
        accessPoint: { workspaceId },
        ...(accessPointId.data ? { accessPointId: accessPointId.data } : {}),
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    const items: ExposureView[] = [];
    for (const row of rows) {
      const record = await loadExposure(db, workspaceId, row.id);
      if (record) items.push(exposureDto(record));
    }
    return c.json({ items, nextCursor: null });
  });

  api.post("/exposures", requirePermission("deployments:write"), async (c) => {
    const input = manualLbDraft.safeParse(await c.req.json().catch(() => null));
    if (!input.success)
      return fail(
        c,
        422,
        "E_PREFLIGHT_INVALID",
        "Check the host, port, TLS, and health check of the load balancer.",
      );
    const draft = input.data;
    const db = await database();
    const actor = c.get("actor");
    const point = await db.accessPoint.findFirst({
      where: { id: draft.accessPointId, workspaceId: actor.workspaceId },
      include: { replicas: true },
    });
    if (!point) return fail(c, 404, "E_NOT_FOUND", "Access point not found.");
    if (
      point.lifecycle === "retired" ||
      !["haproxy", "pgbouncer"].includes(point.kind)
    )
      return fail(
        c,
        422,
        "E_UNSUPPORTED",
        "An external LB targets an active proxy access point (HAProxy or PgBouncer).",
      );
    if (!point.replicas.some((replica) => replica.status === "ready"))
      return fail(
        c,
        422,
        "E_PREFLIGHT_INVALID",
        "Deploy at least one proxy before creating its LB exposure.",
      );
    const duplicate = await db.exposure.findFirst({
      where: {
        accessPointId: point.id,
        hostname: draft.hostname,
        port: draft.port,
        status: { not: "retired" },
      },
    });
    if (duplicate)
      return fail(
        c,
        409,
        "E_CONFLICT",
        "This host/port exposure already exists on this access point.",
      );
    const config = {
      health: draft.health,
      ...(draft.kind === "vip" ? { notes: draft.notes } : {}),
    };
    try {
      const record = await db.$transaction(async (tx) => {
        const created = await tx.exposure.create({
          data: {
            accessPointId: point.id,
            kind: draft.kind,
            hostname: draft.hostname,
            port: draft.port,
            tlsMode: draft.tlsMode,
            endpoint:
              draft.hostname === null
                ? `vip:${draft.port}`
                : `${draft.hostname}:${draft.port}`,
            config,
            status: "configured",
            loadBalancer: {
              create: {
                mode: "manual",
                modeType:
                  draft.kind === "tcp_lb"
                    ? "tcp"
                    : draft.kind === "dns_lb"
                      ? "dns"
                      : "vip",
                healthPolicy: draft.health,
                deleteProtected: true,
              },
            },
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "exposure.created",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: created.id,
          },
        });
        return created;
      });
      const full = await exposureRecord(db, actor.workspaceId, record.id);
      if (!full) throw new Error("Exposure disappeared");
      return c.json(exposureDto(full), 201);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        return fail(c, 409, "E_CONFLICT", "This exposure already exists.");
      throw error;
    }
  });

  api.get("/exposures/:id", requirePermission("workspace:read"), async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Exposure not found.");
    const db = await database();
    const record = await exposureRecord(
      db,
      c.get("actor").workspaceId,
      id.data,
    );
    return record
      ? c.json(exposureDto(record))
      : fail(c, 404, "E_NOT_FOUND", "Exposure not found.");
  });

  api.get(
    "/access-points/:id/exposures",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success)
        return fail(c, 404, "E_NOT_FOUND", "Access point not found.");
      const db = await database();
      const workspaceId = c.get("actor").workspaceId;
      const point = await db.accessPoint.findFirst({
        where: { id: id.data, workspaceId },
        select: { id: true },
      });
      if (!point) return fail(c, 404, "E_NOT_FOUND", "Access point not found.");
      const rows = await db.exposure.findMany({
        where: { accessPointId: point.id },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      const items: ExposureView[] = [];
      for (const row of rows) {
        const record = await loadExposure(db, workspaceId, row.id);
        if (record) items.push(exposureDto(record));
      }
      return c.json({ items, nextCursor: null });
    },
  );

  api.patch(
    "/exposures/:id",
    requirePermission("deployments:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success)
        return fail(c, 404, "E_NOT_FOUND", "Exposure not found.");
      const input = exposurePatch.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "Check the exposure generation and fields.",
        );
      const patch = input.data;
      const db = await database();
      const actor = c.get("actor");
      const record = await exposureRecord(db, actor.workspaceId, id.data);
      if (!record) return fail(c, 404, "E_NOT_FOUND", "Exposure not found.");
      if (record.generation !== patch.baseGeneration)
        return fail(
          c,
          412,
          "E_STALE_PLAN",
          "The exposure generation has changed.",
        );
      if (record.kind === "private" || record.kind === "direct")
        return fail(
          c,
          422,
          "E_UNSUPPORTED",
          "This exposure cannot be modified through this endpoint.",
        );
      if (patch.retired && record.loadBalancer?.deleteProtected) {
        // Local logical retirement only; no external provider resource is deleted.
      }
      const currentConfig = z
        .record(z.string(), z.unknown())
        .parse(record.config ?? {});
      const hostname = patch.hostname ?? record.hostname;
      const port = patch.port ?? record.port;
      const tlsMode = patch.tlsMode ?? record.tlsMode;
      const config = {
        ...currentConfig,
        ...(patch.health ? { health: patch.health } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      };
      try {
        await db.$transaction(async (tx) => {
          const changed = await tx.exposure.updateMany({
            where: { id: record.id, generation: patch.baseGeneration },
            data: {
              generation: { increment: 1 },
              hostname,
              port,
              tlsMode,
              endpoint:
                hostname === null ? `vip:${port}` : `${hostname}:${port}`,
              config,
              ...(patch.retired
                ? { status: "retired", verifiedAt: null }
                : { status: "configured", verifiedAt: null }),
            },
          });
          if (changed.count !== 1)
            throw new Error("Exposure generation changed");
          if (record.loadBalancer)
            await tx.loadBalancer.update({
              where: { exposureId: record.id },
              data: {
                ...(patch.health
                  ? {
                      healthPolicy: JSON.parse(
                        JSON.stringify(patch.health),
                      ) as Prisma.InputJsonValue,
                    }
                  : {}),
                manualConfirmedOperationId: patch.retired
                  ? null
                  : record.loadBalancer.manualConfirmedOperationId,
                ...(patch.retired
                  ? { manualConfirmedAt: null, providerStatus: "retired" }
                  : {}),
              },
            });
          await tx.audit.create({
            data: {
              workspaceId: actor.workspaceId,
              actorId: actor.userId,
              action: patch.retired ? "exposure.retired" : "exposure.updated",
              outcome: "success",
              requestId: c.get("requestId"),
              targetId: record.id,
            },
          });
        });
      } catch {
        return fail(
          c,
          412,
          "E_STALE_PLAN",
          "The exposure changed during the update.",
        );
      }
      const updated = await exposureRecord(db, actor.workspaceId, id.data);
      return updated
        ? c.json(exposureDto(updated))
        : fail(c, 404, "E_NOT_FOUND", "Exposure not found.");
    },
  );

  api.get(
    "/exposures/:id/export-guide",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success)
        return fail(c, 404, "E_NOT_FOUND", "Exposure not found.");
      const db = await database();
      const record = await exposureRecord(
        db,
        c.get("actor").workspaceId,
        id.data,
      );
      if (!record) return fail(c, 404, "E_NOT_FOUND", "Exposure not found.");
      if (["private", "direct"].includes(record.kind))
        return fail(
          c,
          422,
          "E_UNSUPPORTED",
          "This exposure has no external access guide.",
        );
      const view = exposureDto(record);
      const config = z
        .record(z.string(), z.unknown())
        .safeParse(record.config ?? {});
      const data = config.success ? config.data : {};
      const notes = z.string().safeParse(data.notes);
      return c.json(
        buildExposureGuide({
          exposure: view,
          backends: view.backends,
          hostname: view.hostname,
          port: view.port,
          notes: notes.success ? notes.data : null,
        }),
      );
    },
  );

  api.post(
    "/exposures/:id/verify",
    requirePermission("deployments:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success)
        return fail(c, 404, "E_NOT_FOUND", "Exposure not found.");
      const body = (await c.req.json().catch(() => null)) ?? {};
      const parsed = exposureVerifyRequest.safeParse(body);
      if (!parsed.success)
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "Check the probe or operation to confirm.",
        );
      const input = parsed.data;
      const db = await database();
      const actor = c.get("actor");
      const record = await exposureRecord(db, actor.workspaceId, id.data);
      if (!record) return fail(c, 404, "E_NOT_FOUND", "Exposure not found.");
      if (record.status === "retired")
        return fail(c, 409, "E_CONFLICT", "This exposure is removed.");
      const now = new Date();
      if (input.confirmBackendRemoval) {
        if (!record.loadBalancer || !input.operationId)
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "Only a pending exposure for an existing TCP load balancer can be confirmed.",
          );
        const operation = await db.operation.findFirst({
          where: {
            id: input.operationId,
            workspaceId: actor.workspaceId,
            resourceKind: "accessPoint",
            resourceId: record.accessPointId,
            state: "waiting_operator",
          },
        });
        if (!operation)
          return fail(
            c,
            409,
            "E_CONFLICT",
            "No pending operation matches this access point.",
          );
        await db.$transaction(async (tx) => {
          await tx.loadBalancer.update({
            where: { exposureId: record.id },
            data: {
              manualConfirmedOperationId: operation.id,
              manualConfirmedAt: now,
            },
          });
          await tx.exposure.update({
            where: { id: record.id },
            data: {
              status: "configured",
              generation: { increment: 1 },
            },
          });
          await tx.event.create({
            data: {
              workspaceId: actor.workspaceId,
              operationId: operation.id,
              type: "exposure.backend_removal_confirmed",
              payload: { exposureId: record.id },
            },
          });
          await tx.audit.create({
            data: {
              workspaceId: actor.workspaceId,
              actorId: actor.userId,
              action: "exposure.backend_removal_confirmed",
              outcome: "success",
              requestId: c.get("requestId"),
              targetId: record.id,
            },
          });
        });
        const updated = await exposureRecord(db, actor.workspaceId, id.data);
        if (!updated) throw new Error("Exposure disappeared");
        return c.json({ exposure: exposureDto(updated), probe: null });
      }
      const host = input.probeHost ?? record.hostname;
      const port = input.probePort ?? record.port;
      if (!host || !port)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Provide a probe host and port for this exposure.",
        );
      const reachable = await probeTcp({ host, port });
      if (!reachable)
        return fail(
          c,
          422,
          "E_UNAVAILABLE",
          `TCP probe to ${host}:${port} failed. Check DNS, firewall, and LB.`,
        );
      await db.$transaction(async (tx) => {
        await tx.exposure.update({
          where: { id: record.id },
          data: {
            status: "verified",
            verifiedAt: now,
            generation: { increment: 1 },
          },
        });
        if (record.loadBalancer)
          await tx.loadBalancer.update({
            where: { exposureId: record.id },
            data: { providerStatus: "manual_verified" },
          });
        await tx.event.create({
          data: {
            workspaceId: actor.workspaceId,
            type: "observation",
            payload: {
              resourceId: record.id,
              source: "proxy",
              reachable: true,
              host,
              port,
            },
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "exposure.verified",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: record.id,
          },
        });
      });
      const updated = await exposureRecord(db, actor.workspaceId, id.data);
      if (!updated) throw new Error("Exposure disappeared");
      return c.json({
        exposure: exposureDto(updated),
        probe: {
          checkedAt: now.toISOString(),
          targetHost: host,
          targetPort: port,
          reachable: true,
        },
      });
    },
  );
}
