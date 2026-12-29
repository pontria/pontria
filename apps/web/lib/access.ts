import { randomUUID } from "node:crypto";
import {
  accessChainDraft,
  accessDraft,
  type accessView,
  clusterDesired,
} from "@ha-manager/contracts";
import { database, Prisma, resolveSecret } from "@ha-manager/db";
import { configurationHash } from "@ha-manager/orchestration";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";
import {
  clusterNodeAddresses,
  loadAccess,
  poolBudgetFor,
} from "./access-shared";
import { type Environment, fail, requirePermission } from "./api";

const uuid = z.uuid();
type Db = Awaited<ReturnType<typeof database>>;
type Point = NonNullable<Awaited<ReturnType<typeof loadAccess>>>;
type View = z.infer<typeof accessView>;

function budgetMessage(budget: {
  pooledMax: number;
  directReserve: number;
  adminReserve: number;
  maxConnections: number;
}) {
  return `Insufficient connection budget: ${budget.pooledMax} pool connections, ${budget.directReserve} direct and ${budget.adminReserve} reserved connections exceed max_connections=${budget.maxConnections}. Reduce defaultPoolSize/reservePoolSize or the number of replicas.`;
}

async function accessDto(db: Db, point: Point): Promise<View> {
  const spec = accessDraft.parse(point.spec);
  const desired = clusterDesired.safeParse(point.cluster.desiredSpec).data;
  const endpoints: View["endpoints"] = [];
  if (spec.kind === "haproxy" || spec.kind === "pgbouncer") {
    for (const replica of point.replicas.filter(
      (entry) => entry.status === "ready",
    )) {
      endpoints.push({
        host: replica.address,
        port: replica.port,
        healthPort: replica.healthPort,
        name: replica.server.name,
        failureDomain: replica.server.failureDomain,
        checkedAt: replica.checkedAt?.toISOString() ?? null,
        revision: replica.configRevision,
        health: !replica.checkedAt
          ? "unknown"
          : Date.now() - replica.checkedAt.getTime() > 30_000
            ? "stale"
            : replica.health === "healthy"
              ? "healthy"
              : "unhealthy",
      });
    }
  } else if (desired && point.lifecycle === "ready") {
    const entries =
      spec.kind === "sentinel_native" && desired.engine === "redis"
        ? desired.consensus.map((member) => ({
            serverId: member.serverId,
            port: member.sentinelPort,
          }))
        : spec.kind === "direct_admin"
          ? desired.placement.map((member) => ({
              serverId: member.serverId,
              port: "pgPort" in member ? member.pgPort : member.dataPort,
            }))
          : [];
    const hosts = await db.server.findMany({
      where: {
        workspaceId: point.workspaceId,
        id: { in: entries.map((entry) => entry.serverId) },
      },
      include: { sshConnection: { select: { address: true } } },
    });
    for (const entry of entries) {
      const host = hosts.find((item) => item.id === entry.serverId);
      if (!host?.sshConnection) continue;
      endpoints.push({
        host: host.sshConnection.address,
        port: entry.port,
        name: host.name,
        failureDomain: host.failureDomain,
        checkedAt: null,
        revision: null,
        health: "unknown",
      });
    }
  }
  const warnings: string[] = [];
  if (
    (spec.kind === "haproxy" || spec.kind === "pgbouncer") &&
    endpoints.length === 1
  )
    warnings.push("The entry point depends on a single proxy.");
  if (
    (spec.kind === "haproxy" || spec.kind === "pgbouncer") &&
    endpoints.length > 1 &&
    new Set(endpoints.map((entry) => entry.failureDomain)).size <
      endpoints.length
  )
    warnings.push("Proxies share a failure domain.");
  if (spec.kind === "direct_admin")
    warnings.push(
      "Private access restricted to administration. The node role may change.",
    );
  let upstream: View["upstream"] = null;
  if (spec.kind === "pgbouncer") {
    if (spec.upstream.kind === "external") {
      upstream = {
        kind: "external",
        id: null,
        name: `${spec.upstream.host}:${spec.upstream.port}`,
        host: spec.upstream.host,
        port: spec.upstream.port,
        status: "external",
      };
      warnings.push(
        "External upstream: primary discovery and failover rely on the declared endpoint.",
      );
    } else {
      const target =
        point.upstream ??
        (await db.accessPoint.findFirst({
          where: {
            id: spec.upstream.accessPointId,
            workspaceId: point.workspaceId,
          },
          select: {
            id: true,
            name: true,
            lifecycle: true,
          },
        }));
      if (target) {
        upstream = {
          kind: "access",
          id: target.id,
          name: target.name,
          host: null,
          port: null,
          status: target.lifecycle,
        };
        if (target.lifecycle !== "ready")
          warnings.push("The upstream HAProxy is not active yet.");
      }
    }
  }
  const budget =
    spec.kind === "pgbouncer"
      ? await poolBudgetFor(db, {
          workspaceId: point.workspaceId,
          id: point.id,
          clusterId: point.clusterId,
          spec,
        })
      : null;
  if (budget && !budget.sufficient) warnings.push(budgetMessage(budget));
  const operation = await db.operation.findFirst({
    where: {
      workspaceId: point.workspaceId,
      resourceKind: "accessPoint",
      resourceId: point.id,
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  return {
    id: point.id,
    generation: point.generation,
    clusterName: point.cluster.name,
    lifecycle: point.lifecycle,
    operationId: operation?.id ?? null,
    spec,
    endpoints,
    warnings,
    placement: point.replicas.map((entry) => entry.serverId),
    masterSet: desired?.engine === "redis" ? desired.masterSet : null,
    exposures: point.exposures.map((item) => ({
      id: item.id,
      kind: item.kind,
      endpoint: item.endpoint,
      status: item.status,
      generation: item.generation,
      verifiedAt: item.verifiedAt?.toISOString() ?? null,
    })),
    upstream,
    budget,
  };
}

export function registerAccess(api: OpenAPIHono<Environment>) {
  for (const [method, path, status] of [
    ["get", "/access-points", 200],
    ["post", "/access-points", 201],
    ["post", "/access-points/chains", 201],
    ["get", "/access-points/{id}", 200],
    ["get", "/access-points/{id}/ca", 200],
  ] as const) {
    api.openAPIRegistry.registerPath({
      method,
      path,
      request: {
        ...(path.includes("{id}") ? { params: z.object({ id: uuid }) } : {}),
        ...(method === "post"
          ? {
              body: {
                required: true,
                content: {
                  "application/json": {
                    schema:
                      path === "/access-points/chains"
                        ? accessChainDraft
                        : accessDraft,
                  },
                },
              },
            }
          : {}),
      },
      responses: {
        [status]: { description: "Access point response" },
        403: { description: "Permission denied" },
        404: { description: "Access point not found" },
      },
    });
  }

  api.get("/access-points", requirePermission("workspace:read"), async (c) => {
    const db = await database();
    const actor = c.get("actor");
    const points = await db.accessPoint.findMany({
      where: {
        workspaceId: actor.workspaceId,
        lifecycle: { not: "retired" },
        ...(actor.role === "admin" ? {} : { kind: { not: "direct_admin" } }),
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    const items = await Promise.all(
      points.map(async ({ id }) => {
        const point = await loadAccess(db, actor.workspaceId, id);
        return point ? accessDto(db, point) : null;
      }),
    );
    return c.json({
      items: items.filter((item) => item !== null),
      nextCursor: null,
    });
  });

  api.post(
    "/access-points",
    requirePermission("deployments:write"),
    async (c) => {
      const input = accessDraft.safeParse(await c.req.json().catch(() => null));
      if (!input.success)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Check the engine, target, and ports. The Redis proxy is disabled. Use native Sentinel.",
        );
      const spec = input.data;
      const db = await database();
      const { workspaceId, userId } = c.get("actor");
      const cluster = await db.cluster.findFirst({
        where: { id: spec.clusterId, workspaceId },
      });
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      if (
        cluster.status !== "ready" ||
        (spec.kind === "haproxy" && cluster.engine !== "pg") ||
        (spec.kind === "pgbouncer" && cluster.engine !== "pg") ||
        (spec.kind === "sentinel_native" && cluster.engine !== "redis")
      )
        return fail(
          c,
          422,
          "E_UNSUPPORTED",
          "This access type is unavailable for this cluster.",
        );
      if (
        spec.kind === "haproxy" &&
        spec.target === "write" &&
        spec.settings.fallbackPrimary
      )
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Primary fallback applies to reads only.",
        );
      let upstreamId: string | null = null;
      let upstreamExternalRef: string | null = null;
      if (spec.kind === "pgbouncer") {
        if (spec.upstream.kind === "external") {
          const nodeAddresses = await clusterNodeAddresses(
            db,
            workspaceId,
            cluster,
          );
          if (nodeAddresses.includes(spec.upstream.host))
            return fail(
              c,
              422,
              "E_PREFLIGHT_INVALID",
              "A static cluster member cannot serve as an HA upstream. Declare an endpoint that discovers the primary.",
            );
          upstreamExternalRef = `${spec.upstream.host}:${spec.upstream.port}`;
        } else {
          const upstream = await db.accessPoint.findFirst({
            where: {
              id: spec.upstream.accessPointId,
              workspaceId,
              clusterId: spec.clusterId,
            },
          });
          if (!upstream)
            return fail(
              c,
              422,
              "E_PREFLIGHT_INVALID",
              "The upstream HAProxy access point was not found in this cluster.",
            );
          if (upstream.kind !== "haproxy" || upstream.target !== "write")
            return fail(
              c,
              422,
              "E_UNSUPPORTED",
              "The PgBouncer upstream must be a write PostgreSQL HAProxy.",
            );
          upstreamId = upstream.id;
        }
      }
      try {
        const point = await db.$transaction(async (tx) => {
          const created = await tx.accessPoint.create({
            data: {
              workspaceId,
              clusterId: spec.clusterId,
              name: spec.name,
              kind: spec.kind,
              target: spec.target,
              spec,
              upstreamId,
              upstreamExternalRef,
              exposures: { create: { kind: "private" } },
            },
          });
          await tx.audit.create({
            data: {
              workspaceId,
              actorId: userId,
              action: "access.created",
              outcome: "success",
              requestId: c.get("requestId"),
              targetId: created.id,
            },
          });
          return created;
        });
        const result = await loadAccess(db, workspaceId, point.id);
        if (!result) throw new Error("Access point disappeared");
        return c.json(await accessDto(db, result), 201);
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== "P2002"
        )
          throw error;
        const existing = await db.accessPoint.findUnique({
          where: { workspaceId_name: { workspaceId, name: spec.name } },
          select: { id: true, lifecycle: true, spec: true },
        });
        if (
          existing?.lifecycle !== "retired" &&
          configurationHash(existing?.spec) === configurationHash(spec)
        ) {
          const point =
            existing && (await loadAccess(db, workspaceId, existing.id));
          if (point) return c.json(await accessDto(db, point), 201);
        }
        return fail(
          c,
          409,
          "E_CONFLICT",
          "This access point name is already in use.",
        );
      }
    },
  );

  api.post(
    "/access-points/chains",
    requirePermission("deployments:write"),
    async (c) => {
      const input = accessChainDraft.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Check the placements, ports, and settings of the HAProxy + PgBouncer chain.",
        );
      const chain = input.data;
      if (!chain.haproxySettings.poolPort)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "The chain HAProxy requires a distinct TLS passthrough port for PgBouncer.",
        );
      if (!chain.haproxyPlacement.length || !chain.poolPlacement.length)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Select at least one server for HAProxy and one for PgBouncer.",
        );
      const db = await database();
      const { workspaceId, userId } = c.get("actor");
      const cluster = await db.cluster.findFirst({
        where: { id: chain.clusterId, workspaceId },
      });
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      if (cluster.status !== "ready" || cluster.engine !== "pg")
        return fail(
          c,
          422,
          "E_UNSUPPORTED",
          "The chain requires an active PostgreSQL cluster.",
        );
      const upstreamName = `${chain.name}-write`;
      const poolName = `${chain.name}-pool`;
      const existing = await db.accessPoint.findFirst({
        where: {
          workspaceId,
          name: { in: [upstreamName, poolName] },
        },
        select: { name: true },
      });
      if (existing)
        return fail(
          c,
          409,
          "E_CONFLICT",
          `The name ${existing.name} is already in use.`,
        );
      const upstreamSpec = accessDraft.parse({
        clusterId: chain.clusterId,
        name: upstreamName,
        kind: "haproxy",
        target: "write",
        settings: chain.haproxySettings,
      });
      if (upstreamSpec.kind !== "haproxy")
        throw new Error("Invalid chain upstream specification");
      const hostIds = [
        ...new Set([...chain.haproxyPlacement, ...chain.poolPlacement]),
      ];
      const hosts = await db.server.findMany({
        where: { workspaceId, id: { in: hostIds } },
        include: { sshConnection: true },
      });
      const hostById = new Map(hosts.map((host) => [host.id, host]));
      for (const hostId of hostIds) {
        const host = hostById.get(hostId);
        if (!host?.sshConnection?.verifiedAt || host.sshConnection.disabledAt)
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            "Every server in the chain must have a verified SSH connection.",
          );
      }
      const portPlan: {
        serverId: string;
        label: "haproxy" | "pool";
        ports: number[];
      }[] = [
        ...chain.haproxyPlacement.map((serverId) => ({
          serverId,
          label: "haproxy" as const,
          ports: [
            chain.haproxySettings.port,
            chain.haproxySettings.healthPort,
            chain.haproxySettings.poolPort as number,
          ],
        })),
        ...chain.poolPlacement.map((serverId) => ({
          serverId,
          label: "pool" as const,
          ports: [chain.poolSettings.port, chain.poolSettings.healthPort],
        })),
      ];
      for (const entry of portPlan) {
        for (const port of entry.ports) {
          const conflict = await db.portReservation.findFirst({
            where: {
              serverId: entry.serverId,
              protocol: "tcp",
              port,
              state: "reserved",
            },
          });
          if (conflict)
            return fail(
              c,
              409,
              "E_PORT_CONFLICT",
              `Port ${port} is already reserved on one of the chain servers.`,
            );
        }
      }
      try {
        const created = await db.$transaction(async (tx) => {
          const upstream = await tx.accessPoint.create({
            data: {
              workspaceId,
              clusterId: chain.clusterId,
              name: upstreamName,
              kind: "haproxy",
              target: "write",
              spec: upstreamSpec,
              exposures: { create: { kind: "private" } },
            },
          });
          const linkedSpec = accessDraft.parse({
            clusterId: chain.clusterId,
            name: poolName,
            kind: "pgbouncer",
            target: "write",
            upstream: { kind: "access", accessPointId: upstream.id },
            settings: chain.poolSettings,
          });
          if (linkedSpec.kind !== "pgbouncer")
            throw new Error("Invalid chain pool specification");
          const pool = await tx.accessPoint.create({
            data: {
              workspaceId,
              clusterId: chain.clusterId,
              name: poolName,
              kind: "pgbouncer",
              target: "write",
              spec: linkedSpec,
              upstreamId: upstream.id,
              exposures: { create: { kind: "private" } },
            },
          });
          for (const entry of portPlan) {
            const host = hostById.get(entry.serverId);
            if (!host?.sshConnection) throw new Error("Chain host disappeared");
            const point = entry.label === "haproxy" ? upstream : pool;
            const settings =
              entry.label === "haproxy"
                ? chain.haproxySettings
                : chain.poolSettings;
            await tx.accessReplica.create({
              data: {
                accessPointId: point.id,
                serverId: entry.serverId,
                address: host.sshConnection.address,
                port: settings.port,
                poolPort:
                  entry.label === "haproxy"
                    ? (chain.haproxySettings.poolPort ?? null)
                    : null,
                healthPort: settings.healthPort,
              },
            });
            for (const port of entry.ports) {
              await tx.portReservation.create({
                data: {
                  id: randomUUID(),
                  serverId: entry.serverId,
                  protocol: "tcp",
                  address: "0.0.0.0",
                  port,
                  instanceId: point.id,
                  state: "reserved",
                },
              });
            }
          }
          await tx.audit.create({
            data: {
              workspaceId,
              actorId: userId,
              action: "access.chain_created",
              outcome: "success",
              requestId: c.get("requestId"),
              targetId: pool.id,
            },
          });
          return { upstream, pool };
        });
        const [upstreamPoint, poolPoint] = await Promise.all([
          loadAccess(db, workspaceId, created.upstream.id),
          loadAccess(db, workspaceId, created.pool.id),
        ]);
        if (!upstreamPoint || !poolPoint)
          throw new Error("Access chain disappeared");
        return c.json(
          {
            upstream: await accessDto(db, upstreamPoint),
            pool: await accessDto(db, poolPoint),
          },
          201,
        );
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        )
          return fail(
            c,
            409,
            "E_PORT_CONFLICT",
            "A port or name in the chain was reserved concurrently.",
          );
        throw error;
      }
    },
  );

  api.get(
    "/access-points/:id",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      const actor = c.get("actor");
      const db = await database();
      const point =
        id.success && (await loadAccess(db, actor.workspaceId, id.data));
      if (!point || (point.kind === "direct_admin" && actor.role !== "admin"))
        return fail(c, 404, "E_NOT_FOUND", "Access point not found.");
      return c.json(await accessDto(db, point));
    },
  );

  api.get(
    "/access-points/:id/ca",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      const actor = c.get("actor");
      const db = await database();
      const point =
        id.success && (await loadAccess(db, actor.workspaceId, id.data));
      if (
        !point ||
        point.lifecycle === "retired" ||
        (point.kind === "direct_admin" && actor.role !== "admin")
      )
        return fail(c, 404, "E_NOT_FOUND", "Access point not found.");
      const secretIds =
        point.kind === "haproxy" || point.kind === "pgbouncer"
          ? point.replicas
              .filter((entry) => entry.status === "ready")
              .map((entry) => entry.tlsSecretId)
          : [point.cluster.pkiSecretId];
      const certificates: string[] = [];
      for (const secretId of secretIds) {
        if (!secretId) continue;
        const secret = await resolveSecret(actor.workspaceId, secretId);
        if (!secret) continue;
        try {
          const material = z
            .object({ caCert: z.string() })
            .parse(JSON.parse(secret.toString("utf8")));
          certificates.push(material.caCert);
        } finally {
          secret.fill(0);
        }
      }
      if (!certificates.length)
        return fail(c, 404, "E_NOT_FOUND", "No certificate available.");
      c.header("Content-Type", "application/x-pem-file");
      c.header(
        "Content-Disposition",
        `attachment; filename="${point.name}-ca.pem"`,
      );
      return c.body(certificates.join("\n"));
    },
  );
}
