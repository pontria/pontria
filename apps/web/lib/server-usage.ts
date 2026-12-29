import { serverUsageView } from "@ha-manager/contracts";
import { database } from "@ha-manager/db";
import { runHostUsage } from "@ha-manager/ssh-executor";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";
import { type Environment, fail, requirePermission } from "./api";
import { sshTargetFor } from "./ssh-target";

const uuid = z.uuid();

export function registerServerUsage(api: OpenAPIHono<Environment>) {
  api.openAPIRegistry.registerPath({
    method: "get",
    path: "/servers/{id}/usage",
    request: { params: z.object({ id: uuid }) },
    responses: {
      200: { description: "Live host usage sample" },
      401: { description: "Authentication required" },
      403: { description: "Permission denied" },
      404: { description: "Server not found" },
    },
  });

  api.get(
    "/servers/:id/usage",
    requirePermission("servers:diagnose"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Server not found.");
      const db = await database();
      const actor = c.get("actor");
      const server = await db.server.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
        select: { id: true },
      });
      if (!server) return fail(c, 404, "E_NOT_FOUND", "Server not found.");
      const resolved = await sshTargetFor(db, server.id);
      if (!resolved.ok)
        return fail(
          c,
          resolved.code === "E_NOT_FOUND" ? 404 : 422,
          resolved.code === "E_NOT_FOUND"
            ? "E_NOT_FOUND"
            : "E_PREFLIGHT_INVALID",
          resolved.message,
        );
      const signal = c.req.raw.signal;
      try {
        const observed = await runHostUsage(
          resolved.target,
          resolved.bastion,
          {
            serverId: server.id,
            requestId: c.get("requestId"),
            deadline: new Date(Date.now() + 12_000).toISOString(),
            kind: "inspectHostUsage",
          },
          signal,
        );
        if (signal.aborted)
          return fail(c, 422, "E_REMOTE_UNKNOWN", "Read interrupted.");
        if (observed.state !== "confirmed")
          return fail(
            c,
            422,
            observed.code === "E_REMOTE_UNKNOWN"
              ? "E_REMOTE_UNKNOWN"
              : "E_PREFLIGHT_INVALID",
            "Could not read usage.",
          );
        return c.json(
          serverUsageView.parse({
            serverId: server.id,
            capturedAt: new Date().toISOString(),
            ...observed.sample,
          }),
        );
      } finally {
        resolved.target.privateKey.fill(0);
        resolved.bastion?.privateKey.fill(0);
      }
    },
  );
}
