import { authentication } from "@ha-manager/auth";
import {
  profilePasswordResult,
  profilePasswordUpdate,
  profileUpdate,
  profileView,
} from "@ha-manager/contracts";
import { database } from "@ha-manager/db";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { type Environment, fail, requirePermission } from "./api";

async function profileDto(
  db: Awaited<ReturnType<typeof database>>,
  actor: {
    userId: string;
    workspaceId: string;
    role: "admin" | "operator" | "viewer";
  },
) {
  const [user, workspace, account] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: { name: true, email: true, createdAt: true },
    }),
    db.workspace.findUniqueOrThrow({
      where: { id: actor.workspaceId },
      select: { name: true },
    }),
    db.account.findFirst({
      where: {
        userId: actor.userId,
        providerId: "credential",
        password: { not: null },
      },
      select: { id: true },
    }),
  ]);
  return profileView.parse({
    name: user.name,
    email: user.email,
    createdAt: user.createdAt.toISOString(),
    role: actor.role,
    workspaceName: workspace.name,
    hasPassword: Boolean(account),
  });
}

export function registerProfile(api: OpenAPIHono<Environment>) {
  for (const [method, path, status] of [
    ["get", "/profile", 200],
    ["patch", "/profile", 200],
    ["patch", "/profile/password", 200],
  ] as const) {
    api.openAPIRegistry.registerPath({
      method,
      path,
      responses: {
        [status]: { description: "Current user profile" },
        401: { description: "Authentication required" },
        403: { description: "Permission denied" },
        409: { description: "Conflict" },
        422: { description: "Invalid validation" },
      },
    });
  }

  api.get("/profile", requirePermission("workspace:read"), async (c) => {
    const db = await database();
    return c.json(await profileDto(db, c.get("actor")), 200);
  });

  api.patch("/profile", requirePermission("workspace:read"), async (c) => {
    const input = profileUpdate.safeParse(await c.req.json().catch(() => null));
    if (!input.success)
      return fail(
        c,
        422,
        "E_PREFLIGHT_INVALID",
        input.error.issues[0]?.message ?? "Invalid profile.",
      );
    const db = await database();
    const actor = c.get("actor");
    const data = input.data;
    const duplicate = await db.user.findFirst({
      where: { email: data.email, id: { not: actor.userId } },
      select: { id: true },
    });
    if (duplicate)
      return fail(
        c,
        409,
        "E_CONFLICT",
        "An account already uses this email address.",
      );
    try {
      await db.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: actor.userId },
          data: { name: data.name, email: data.email },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "profile.updated",
            targetId: actor.userId,
            requestId: c.get("requestId"),
            outcome: "success",
          },
        });
      });
    } catch (error) {
      const conflict = await db.user.findFirst({
        where: { email: data.email, id: { not: actor.userId } },
        select: { id: true },
      });
      if (conflict)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "An account already uses this email address.",
        );
      throw error;
    }
    return c.json(await profileDto(db, actor), 200);
  });

  api.patch(
    "/profile/password",
    requirePermission("workspace:read"),
    async (c) => {
      const input = profilePasswordUpdate.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          input.error.issues[0]?.message ??
            "The new password must be at least 12 characters long.",
        );
      const db = await database();
      const actor = c.get("actor");
      const account = await db.account.findFirst({
        where: { userId: actor.userId, providerId: "credential" },
        select: { id: true, password: true },
      });
      if (!account?.password)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "This account does not use a local password.",
        );
      const valid = await verifyPassword({
        hash: account.password,
        password: input.data.currentPassword,
      });
      if (!valid)
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "The current password is incorrect.",
        );
      if (input.data.newPassword === input.data.currentPassword)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "The new password must differ from the current one.",
        );
      const hash = await hashPassword(input.data.newPassword);
      const session = await (await authentication()).api.getSession({
        headers: c.req.raw.headers,
      });
      const currentSessionId = session?.session.id;
      const revoked = await db.$transaction(async (tx) => {
        await tx.account.update({
          where: { id: account.id },
          data: { password: hash },
        });
        const deleted = await tx.session.deleteMany({
          where: {
            userId: actor.userId,
            ...(currentSessionId ? { id: { not: currentSessionId } } : {}),
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "profile.password.changed",
            targetId: actor.userId,
            requestId: c.get("requestId"),
            outcome: "success",
          },
        });
        return deleted.count;
      });
      return c.json(
        profilePasswordResult.parse({
          changed: true,
          otherSessionsRevoked: revoked,
        }),
        200,
      );
    },
  );
}
