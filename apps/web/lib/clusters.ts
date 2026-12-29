import { database } from "@ha-manager/db";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";
import { type Environment, fail, requirePermission } from "./api";
import { clusterDto, loadCluster } from "./cluster-shared";

const uuid = z.uuid();

export function registerClusters(api: OpenAPIHono<Environment>) {
  for (const [method, path, status] of [
    ["get", "/clusters", 200],
    ["get", "/clusters/{id}", 200],
    ["get", "/clusters/{id}/topology", 200],
    ["get", "/clusters/{id}/members", 200],
    ["get", "/clusters/{id}/health", 200],
    ["get", "/clusters/{id}/events", 200],
    ["get", "/clusters/{id}/databases", 200],
    ["get", "/clusters/{id}/redis-acls", 200],
  ] as const) {
    api.openAPIRegistry.registerPath({
      method,
      path,
      ...(path.includes("{id}")
        ? { request: { params: z.object({ id: z.uuid() }) } }
        : {}),
      responses: {
        [status]: { description: `${method.toUpperCase()} ${path}` },
        401: { description: "Authentication required" },
        403: { description: "Permission denied" },
        404: { description: "Cluster not found" },
      },
    });
  }

  api.get("/clusters", requirePermission("workspace:read"), async (c) => {
    const db = await database();
    const clusters = await db.cluster.findMany({
      where: { workspaceId: c.get("actor").workspaceId },
      include: {
        members: {
          include: { server: { select: { name: true, failureDomain: true } } },
        },
        consensus: { include: { server: { select: { name: true } } } },
      },
      orderBy: { createdAt: "asc" },
    });
    return c.json({ items: clusters.map(clusterDto), nextCursor: null });
  });

  async function single(c: Parameters<typeof fail>[0], id: string) {
    const db = await database();
    const cluster = await loadCluster(db, c.get("actor").workspaceId, id);
    return { db, cluster };
  }

  api.get("/clusters/:id", requirePermission("workspace:read"), async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
    const { cluster } = await single(c, id.data);
    return cluster
      ? c.json(clusterDto(cluster))
      : fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
  });

  api.get(
    "/clusters/:id/topology",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const { cluster } = await single(c, id.data);
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const view = clusterDto(cluster);
      return c.json({
        cluster: view,
        members: view.members,
        consensus: view.consensus,
      });
    },
  );

  api.get(
    "/clusters/:id/members",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const { cluster } = await single(c, id.data);
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const view = clusterDto(cluster);
      return c.json({ members: view.members, consensus: view.consensus });
    },
  );

  api.get(
    "/clusters/:id/health",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const { cluster } = await single(c, id.data);
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const view = clusterDto(cluster);
      return c.json({
        status: view.status,
        health: view.health,
        observedGeneration: view.observedGeneration,
        observed: view.observed,
        checkedAt: view.updatedAt,
      });
    },
  );

  api.get(
    "/clusters/:id/redis-acls",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const db = await database();
      const workspaceId = c.get("actor").workspaceId;
      const cluster = await db.cluster.findFirst({
        where: { id: id.data, workspaceId, engine: "redis" },
      });
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "Redis cluster not found.");
      const desired = cluster.desiredSpec as { clientUser?: string } | null;
      const secret = cluster.credentialsSecretId
        ? await db.secret.findUnique({
            where: { id: cluster.credentialsSecretId },
            select: { id: true, kind: true, version: true },
          })
        : null;
      const rows = await db.redisAcl.findMany({
        where: { clusterId: cluster.id, status: "active" },
        orderBy: { username: "asc" },
      });
      const secrets = await db.secret.findMany({
        where: {
          workspaceId,
          id: {
            in: rows
              .map((row) => row.secretId)
              .filter((value): value is string => Boolean(value)),
          },
        },
        select: { id: true, kind: true, version: true },
      });
      const descriptions: Record<string, string> = {
        read_only: "read-only, limited key pattern, dangerous commands refused",
        read_write:
          "read/write, limited key pattern, dangerous commands refused",
        write_only:
          "write-only, limited key pattern, dangerous commands refused",
      };
      return c.json({
        items: [
          ...(desired?.clientUser && secret
            ? [
                {
                  id: null,
                  username: desired.clientUser,
                  role: "client",
                  policy:
                    "allkeys read/write, dangerous commands refused (flush/config/acl/shutdown/failover/replicaof)",
                  secretRef: {
                    id: secret.id,
                    kind: secret.kind,
                    version: secret.version,
                  },
                  lastRotatedAt: null,
                },
              ]
            : []),
          ...rows.map((row) => {
            const aclSecret = row.secretId
              ? secrets.find((entry) => entry.id === row.secretId)
              : null;
            return {
              id: row.id,
              username: row.username,
              role: "application",
              policy: `${row.policy} · ~${row.keyPattern} · ${descriptions[row.policy] ?? row.policy}`,
              secretRef: aclSecret
                ? {
                    id: aclSecret.id,
                    kind: aclSecret.kind,
                    version: aclSecret.version,
                  }
                : null,
              lastRotatedAt: row.lastRotatedAt?.toISOString() ?? null,
            };
          }),
        ],
        nextCursor: null,
      });
    },
  );
  api.get(
    "/clusters/:id/databases",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const db = await database();
      const workspaceId = c.get("actor").workspaceId;
      const cluster = await db.cluster.findFirst({
        where: { id: id.data, workspaceId, engine: "pg" },
        select: { id: true, credentialsSecretId: true, desiredSpec: true },
      });
      if (!cluster)
        return fail(c, 404, "E_NOT_FOUND", "PostgreSQL cluster not found.");
      const rows = await db.database.findMany({
        where: { clusterId: cluster.id, status: { not: "retired" } },
        include: {
          grants: {
            include: { role: { select: { id: true, username: true } } },
          },
        },
        orderBy: { name: "asc" },
      });
      const ownerNames = [...new Set(rows.map((row) => row.ownerRole))];
      const ownerRoles = await db.clusterRole.findMany({
        where: {
          clusterId: cluster.id,
          username: { in: ownerNames },
          status: { not: "retired" },
        },
        select: { username: true, secretId: true },
      });
      const clusterSecret = cluster.credentialsSecretId
        ? await db.secret.findUnique({
            where: { id: cluster.credentialsSecretId },
            select: { id: true, kind: true, version: true },
          })
        : null;
      const secretIds = ownerRoles
        .map((role) => role.secretId)
        .filter((value): value is string => Boolean(value));
      const secrets = await db.secret.findMany({
        where: { workspaceId, id: { in: secretIds } },
        select: { id: true, kind: true, version: true },
      });
      return c.json({
        items: rows.map((row) => {
          const ownerRole = ownerRoles.find(
            (role) => role.username === row.ownerRole,
          );
          const ownerSecret = ownerRole?.secretId
            ? (secrets.find((entry) => entry.id === ownerRole.secretId) ?? null)
            : null;
          const selected = ownerSecret ?? clusterSecret;
          return {
            id: row.id,
            name: row.name,
            ownerRole: row.ownerRole,
            status: row.status,
            secretRef: selected
              ? {
                  id: selected.id,
                  kind: selected.kind,
                  version: selected.version,
                }
              : null,
            grants: row.grants.map((grant) => {
              const parsed = z
                .array(z.enum(["connect", "read", "write"]))
                .safeParse(grant.grants);
              return {
                roleId: grant.role.id,
                username: grant.role.username,
                grants: parsed.success ? parsed.data : ["connect"],
              };
            }),
            createdAt: row.createdAt.toISOString(),
          };
        }),
      });
    },
  );
  api.get(
    "/clusters/:id/events",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const db = await database();
      const workspaceId = c.get("actor").workspaceId;
      const cluster = await db.cluster.findFirst({
        where: { id: id.data, workspaceId },
        select: { id: true },
      });
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const operations = await db.operation.findMany({
        where: { workspaceId, resourceKind: "cluster", resourceId: cluster.id },
        select: { id: true },
      });
      const events = await db.event.findMany({
        where: {
          workspaceId,
          operationId: { in: operations.map((operation) => operation.id) },
        },
        orderBy: { id: "desc" },
        take: 100,
      });
      return c.json({
        items: events.reverse().map((event) => ({
          id: event.id,
          type: event.type,
          operationId: event.operationId,
          payload: event.payload,
          createdAt: event.createdAt.toISOString(),
        })),
        nextCursor: null,
      });
    },
  );
}
