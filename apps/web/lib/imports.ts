import { importObservationView } from "@ha-manager/contracts";
import { database } from "@ha-manager/db";
import { runImportObservation } from "@ha-manager/ssh-executor";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";
import { type Environment, fail, requirePermission } from "./api";
import { managedImportMatchers } from "./import-conflicts";
import { sshTargetFor } from "./ssh-target";

const uuid = z.uuid();

function kindFor(name: string, image: string) {
  const value = `${name} ${image}`.toLowerCase();
  if (value.includes("etcd")) return "etcd";
  if (value.includes("sentinel")) return "sentinel";
  if (value.includes("patroni") || value.includes("postgres"))
    return "postgresql";
  if (value.includes("redis")) return "redis";
  if (value.includes("haproxy") || value.includes("pgbouncer")) return "proxy";
  return "container";
}

export function registerImports(api: OpenAPIHono<Environment>) {
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/servers/{id}/imports/observe",
    request: { params: z.object({ id: uuid }) },
    responses: {
      200: { description: "Read-only import observation" },
      401: { description: "Authentication required" },
      403: { description: "Permission denied" },
      404: { description: "Server not found" },
    },
  });

  api.post(
    "/servers/:id/imports/observe",
    requirePermission("servers:diagnose"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Server not found.");
      const db = await database();
      const actor = c.get("actor");
      const server = await db.server.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
        include: {
          observations: { orderBy: { checkedAt: "desc" }, take: 1 },
        },
      });
      if (!server) return fail(c, 404, "E_NOT_FOUND", "Server not found.");
      const resolved = await sshTargetFor(db, server.id);
      if (!resolved.ok)
        return fail(
          c,
          422,
          resolved.code === "E_NOT_FOUND"
            ? "E_NOT_FOUND"
            : "E_PREFLIGHT_INVALID",
          resolved.message,
        );
      try {
        const observed = await runImportObservation(
          resolved.target,
          resolved.bastion,
          {
            serverId: server.id,
            requestId: c.get("requestId"),
            deadline: new Date(Date.now() + 20_000).toISOString(),
            kind: "importObserve",
          },
        );
        if (observed.state !== "confirmed")
          return fail(
            c,
            422,
            observed.code === "E_REMOTE_UNKNOWN"
              ? "E_REMOTE_UNKNOWN"
              : "E_PREFLIGHT_INVALID",
            "Read-only import observation impossible.",
          );
        const [clusters, points, services, volumes] = await Promise.all([
          db.cluster.findMany({
            where: { workspaceId: actor.workspaceId },
            select: { id: true, engine: true },
          }),
          db.accessPoint.findMany({
            where: {
              workspaceId: actor.workspaceId,
              lifecycle: { not: "retired" },
            },
            select: { id: true },
          }),
          db.serviceInstance.findMany({
            where: { workspaceId: actor.workspaceId },
            select: { id: true },
          }),
          db.volume.findMany({
            where: { workspaceId: actor.workspaceId },
            select: { name: true, lifecycle: true },
          }),
        ]);
        const matchers = managedImportMatchers({
          clusters,
          accessPoints: points,
          services,
          volumes,
        });
        const conflicts: string[] = [];
        const resources = observed.containers.map((container) => {
          if (matchers.isManagedContainer(container.name))
            conflicts.push(
              `Container ${container.name} matches a project already managed by this workspace; automatic adoption is not performed.`,
            );
          return {
            externalId: container.name,
            kind: kindFor(container.name, container.image),
            name: container.name,
            image: container.image,
            state: container.state,
            ownership: "external" as const,
            lifecycle: "unmanaged" as const,
          };
        });
        for (const volume of observed.volumes) {
          if (matchers.isWorkspaceVolume(volume))
            conflicts.push(
              `Volume ${volume} is already referenced by the workspace; read-only, no changes allowed.`,
            );
          else if (matchers.isManagedVolume(volume))
            conflicts.push(
              `Volume ${volume} matches a project already managed by this workspace; automatic adoption is not performed.`,
            );
        }
        const observation = server.observations[0];
        const fresh = observation
          ? observation.expiresAt.getTime() > Date.now()
          : false;
        const warnings: string[] = [];
        if (!fresh)
          warnings.push(
            "The server's SSH observation is stale; run a new diagnostic before any decision.",
          );
        const inactive = observed.containers.filter(
          (container) => container.state.toLowerCase() !== "running",
        ).length;
        if (inactive > 0)
          warnings.push(
            `${inactive} container${inactive === 1 ? "" : "s"} observed is not running.`,
          );
        if (conflicts.length > 0)
          warnings.push(
            "Resources already match projects managed by this workspace: adoption is not offered.",
          );
        const report = {
          serverId: server.id,
          observedAt: new Date().toISOString(),
          readOnly: true,
          lifecycle: "unmanaged" as const,
          network: {
            address: resolved.target.address,
            cidr: resolved.target.cidr,
            accessHealth: "ok" as const,
          },
          observationHealth: {
            fresh,
            code: observation?.outcome
              ? ((observation.outcome as { code?: string | null }).code ?? null)
              : null,
            checkedAt: observation?.checkedAt.toISOString() ?? null,
          },
          resources,
          volumes: observed.volumes.map((name) => ({
            externalId: name,
            name,
            ownership: "external" as const,
            lifecycle: "unmanaged" as const,
          })),
          conflicts,
          warnings,
          applySupported: false,
        };
        await db.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "import.observed",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: server.id,
          },
        });
        return c.json(importObservationView.parse(report));
      } finally {
        resolved.target.privateKey.fill(0);
        resolved.bastion?.privateKey.fill(0);
      }
    },
  );
}
