import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import {
  authentication,
  authOrigin,
  can,
  FixedWindowLimiter,
  type Permission,
  rateLimitConfig,
  readSecret,
  type WorkspaceActor,
} from "@ha-manager/auth";
import { database } from "@ha-manager/db";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { hashPassword } from "better-auth/crypto";
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { registerAccess } from "./access";
import { registerAlertNotifications } from "./alert-notifications";
import { registerBackupStorage } from "./backup-storage";
import { registerClusterConfig } from "./cluster-config";
import { registerClusters } from "./clusters";
import { registerDataAdmin } from "./data-admin";
import { registerExposures } from "./exposures";
import { localeCookieName, normalizeLocale } from "./i18n/config";
import { translate } from "./i18n/translate";
import { registerImports } from "./imports";
import { registerInventory } from "./inventory";
import { registerOperationsCenter } from "./operations-center";
import { registerOrchestration } from "./orchestration";
import { registerProfile } from "./profile";
import { registerServerUsage } from "./server-usage";

export type Environment = {
  Variables: {
    requestId: string;
    actor: WorkspaceActor;
  };
};
const signInRateLimit = rateLimitConfig();
const signInLimiter = new FixedWindowLimiter(
  signInRateLimit.max,
  signInRateLimit.windowMs,
);

const errorBody = z.object({
  code: z.string(),
  message: z.string(),
  requestId: z.uuid(),
});
const workspace = z.object({
  id: z.uuid(),
  name: z.string(),
  locale: z.enum(["fr", "en"]),
});
const status = z.object({ status: z.enum(["live", "ready", "unavailable"]) });
const setupStatus = z.object({ initialized: z.boolean() });
const mutation = z.strictObject({
  name: z.string().trim().min(1).max(100),
  locale: z.enum(["fr", "en"]),
});
const bootstrap = z.strictObject({
  token: z.string().trim().min(32).max(256),
  workspaceName: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(100),
  email: z
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(128),
});
const overview = z.object({
  servers: z.int(),
  postgres: z.int(),
  redis: z.int(),
  operations: z.int(),
});
const memberRole = z.enum(["admin", "operator", "viewer"]);
const member = z.object({
  userId: z.uuid(),
  role: memberRole,
  user: z.object({
    name: z.string(),
    email: z.email(),
    createdAt: z.string(),
  }),
});
const memberCreate = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email: z
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(128),
  role: memberRole,
});
const memberRoleUpdate = z.strictObject({ role: memberRole });
const response = <T extends z.ZodType>(description: string, schema: T) => ({
  description,
  content: { "application/json": { schema } },
});
const failures = {
  400: response("Invalid request", errorBody),
  401: response("Authentication required", errorBody),
  403: response("Permission denied", errorBody),
  404: response("Resource not found", errorBody),
  409: response("Already initialized", errorBody),
  503: response("Unavailable", errorBody),
};

export function fail<S extends ContentfulStatusCode>(
  c: Context<Environment>,
  statusCode: S,
  code: string,
  message: string,
) {
  const locale = normalizeLocale(
    getCookie(c, localeCookieName) ?? c.req.header("accept-language"),
  );
  return c.json(
    {
      code,
      message: translate(locale, message),
      requestId: c.get("requestId"),
    },
    statusCode,
  );
}

export const api = new OpenAPIHono<Environment>({
  defaultHook: (result, c) => {
    if (!result.success)
      return fail(c, 400, "E_INVALID_REQUEST", "Check the form fields.");
  },
}).basePath("/api/v1");

api.use("*", async (c, next) => {
  c.set("requestId", randomUUID());
  c.header("X-Request-ID", c.get("requestId"));
  c.header("Cache-Control", "no-store");
  if (["POST", "PATCH", "PUT", "DELETE"].includes(c.req.method)) {
    if (c.req.header("Origin") !== authOrigin().origin) {
      return fail(c, 403, "E_FORBIDDEN", "Request origin rejected.");
    }
  }
  await next();
});

api.onError((_error, c) =>
  fail(c, 503, "E_UNAVAILABLE", "The service is unavailable."),
);
api.notFound((c) =>
  fail(c, 404, "E_NOT_FOUND", "This resource was not found."),
);

api.openapi(
  createRoute({
    method: "get",
    path: "/health/live",
    responses: { 200: response("HTTP process live", status) },
  }),
  (c) => c.json({ status: "live" as const }, 200),
);

api.openapi(
  createRoute({
    method: "get",
    path: "/health/ready",
    responses: {
      200: response("Control Plane ready", status),
      503: response("Control Plane unavailable", status),
    },
  }),
  async (c) => {
    try {
      await authentication();
      const db = await database();
      const [, heartbeat] = await Promise.all([
        db.workspace.count(),
        db.workerHeartbeat.findUnique({ where: { id: 1 } }),
      ]);
      const age = heartbeat
        ? Date.now() - Date.parse(heartbeat.seenAt)
        : Number.NaN;
      if (!(age >= 0 && age < 15_000))
        return c.json({ status: "unavailable" as const }, 503);
      return c.json({ status: "ready" as const }, 200);
    } catch {
      return c.json({ status: "unavailable" as const }, 503);
    }
  },
);

api.on(["GET", "POST"], "/auth/*", async (c) => {
  const route = new URL(c.req.url).pathname;
  const allowed =
    c.req.method === "GET" ? ["get-session"] : ["sign-in/email", "sign-out"];
  if (!allowed.some((path) => route === `/api/v1/auth/${path}`))
    return fail(c, 404, "E_NOT_FOUND", "This resource was not found.");
  if (c.req.method === "POST" && route === "/api/v1/auth/sign-in/email") {
    let key = "unknown";
    try {
      const body = await c.req.raw.clone().json();
      const email =
        body && typeof body === "object" && "email" in body
          ? (body as { email?: unknown }).email
          : undefined;
      if (typeof email === "string" && email.length > 0 && email.length <= 254)
        key = email.trim().toLowerCase();
    } catch {
      /* malformed JSON is rejected by Better Auth */
    }
    const decision = signInLimiter.check(`signin:${key}`);
    if (!decision.allowed) {
      c.header("Retry-After", String(decision.retryAfterSeconds));
      return fail(
        c,
        429,
        "E_RATE_LIMITED",
        "Too many sign-in attempts. Try again later.",
      );
    }
  }
  return (await authentication()).handler(c.req.raw);
});

api.openapi(
  createRoute({
    method: "get",
    path: "/setup",
    responses: {
      200: response("Deployment setup status", setupStatus),
      ...failures,
    },
  }),
  async (c) => {
    const db = await database();
    const current = await db.workspace.findUnique({
      where: { instance: 1 },
      select: { id: true },
    });
    return c.json({ initialized: Boolean(current) }, 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/setup",
    request: {
      body: {
        required: true,
        content: { "application/json": { schema: bootstrap } },
      },
    },
    responses: {
      201: response("Administrator created", setupStatus),
      ...failures,
    },
  }),
  async (c) => {
    const db = await database();
    if (
      await db.workspace.findUnique({
        where: { instance: 1 },
        select: { id: true },
      })
    ) {
      return fail(
        c,
        409,
        "E_CONFLICT",
        "The administrator account already exists.",
      );
    }
    const input = c.req.valid("json");
    const token = readSecret("HA_BOOTSTRAP_TOKEN");
    const digest = (value: string) =>
      createHash("sha256").update(value).digest();
    if (
      !token ||
      token.length < 32 ||
      !timingSafeEqual(digest(token), digest(input.token))
    ) {
      return fail(c, 403, "E_FORBIDDEN", "Invalid setup token.");
    }
    const password = await hashPassword(input.password);
    try {
      await db.$transaction(async (tx) => {
        const installed = await tx.workspace.create({
          data: { name: input.workspaceName, instance: 1, locale: "en" },
        });
        const user = await tx.user.create({
          data: { name: input.name, email: input.email },
        });
        await tx.account.create({
          data: {
            userId: user.id,
            providerId: "credential",
            accountId: user.id,
            password,
          },
        });
        await tx.membership.create({
          data: { workspaceId: installed.id, userId: user.id, role: "admin" },
        });
        await tx.audit.create({
          data: {
            workspaceId: installed.id,
            actorId: user.id,
            action: "setup.admin.created",
            targetId: user.id,
            requestId: c.get("requestId"),
            outcome: "success",
          },
        });
      });
    } catch (error) {
      if (
        await db.workspace.findUnique({
          where: { instance: 1 },
          select: { id: true },
        })
      ) {
        return fail(
          c,
          409,
          "E_CONFLICT",
          "The administrator account already exists.",
        );
      }
      throw error;
    }
    return c.json({ initialized: true }, 201);
  },
);

export async function currentActor(
  headers: Headers,
): Promise<WorkspaceActor | null> {
  const session = await (await authentication()).api.getSession({ headers });
  if (!session) return null;
  const db = await database();
  const membership = await db.membership.findFirst({
    where: { userId: session.user.id, workspace: { instance: 1 } },
    select: { role: true, workspaceId: true },
  });
  return membership ? { userId: session.user.id, ...membership } : null;
}

export function requirePermission(permission: Permission) {
  return async (c: Context<Environment>, next: () => Promise<void>) => {
    const actor = await currentActor(c.req.raw.headers);
    if (!actor) return fail(c, 401, "E_UNAUTHORIZED", "Sign in to continue.");
    if (!can(actor.role, permission))
      return fail(
        c,
        403,
        "E_FORBIDDEN",
        "You do not have access to this action.",
      );
    c.set("actor", actor);
    await next();
  };
}

api.openapi(
  createRoute({
    method: "get",
    path: "/overview",
    middleware: requirePermission("workspace:read"),
    responses: { 200: response("Workspace totals", overview), ...failures },
  }),
  async (c) => {
    const db = await database();
    const where = { workspaceId: c.get("actor").workspaceId };
    const [servers, postgres, redis, operations] = await db.$transaction([
      db.server.count({ where }),
      db.cluster.count({ where: { ...where, engine: "pg" } }),
      db.cluster.count({ where: { ...where, engine: "redis" } }),
      db.operation.count({ where }),
    ]);
    return c.json({ servers, postgres, redis, operations }, 200);
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/settings",
    middleware: requirePermission("workspace:read"),
    responses: { 200: response("Workspace settings", workspace), ...failures },
  }),
  async (c) => {
    const db = await database();
    const settings = await db.workspace.findUniqueOrThrow({
      where: { id: c.get("actor").workspaceId },
      select: { id: true, name: true, locale: true },
    });
    return c.json(workspace.parse(settings), 200);
  },
);

api.openapi(
  createRoute({
    method: "patch",
    path: "/settings",
    middleware: requirePermission("workspace:edit"),
    request: {
      body: {
        required: true,
        content: { "application/json": { schema: mutation } },
      },
    },
    responses: {
      200: response("Updated workspace settings", workspace),
      ...failures,
    },
  }),
  async (c) => {
    const db = await database();
    const actor = c.get("actor");
    const [settings] = await db.$transaction([
      db.workspace.update({
        where: { id: actor.workspaceId },
        data: c.req.valid("json"),
        select: { id: true, name: true, locale: true },
      }),
      db.audit.create({
        data: {
          workspaceId: actor.workspaceId,
          actorId: actor.userId,
          action: "workspace.settings.updated",
          targetId: actor.workspaceId,
          requestId: c.get("requestId"),
          outcome: "success",
        },
      }),
    ]);
    return c.json(workspace.parse(settings), 200);
  },
);

const memberSelect = {
  userId: true,
  role: true,
  user: { select: { name: true, email: true, createdAt: true } },
} as const;

async function memberDto<T extends { user: { createdAt: Date } }>(row: T) {
  return {
    ...row,
    user: { ...row.user, createdAt: row.user.createdAt.toISOString() },
  };
}

api.openapi(
  createRoute({
    method: "get",
    path: "/users",
    middleware: requirePermission("users:read"),
    responses: {
      200: response("Workspace members", z.array(member)),
      ...failures,
    },
  }),
  async (c) => {
    const db = await database();
    const members = await db.membership.findMany({
      where: { workspaceId: c.get("actor").workspaceId },
      select: memberSelect,
      orderBy: { user: { email: "asc" } },
    });
    return c.json(await Promise.all(members.map(memberDto)), 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/users",
    middleware: requirePermission("users:write"),
    request: {
      body: {
        required: true,
        content: { "application/json": { schema: memberCreate } },
      },
    },
    responses: {
      201: response("Workspace member created", member),
      ...failures,
    },
  }),
  async (c) => {
    const db = await database();
    const actor = c.get("actor");
    const input = c.req.valid("json");
    if (
      await db.user.findUnique({
        where: { email: input.email },
        select: { id: true },
      })
    )
      return fail(
        c,
        409,
        "E_CONFLICT",
        "An account already uses this email address.",
      );
    const password = await hashPassword(input.password);
    try {
      const created = await db.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: { name: input.name, email: input.email },
          select: { id: true, name: true, email: true, createdAt: true },
        });
        await tx.account.create({
          data: {
            userId: user.id,
            providerId: "credential",
            accountId: user.id,
            password,
          },
        });
        await tx.membership.create({
          data: {
            workspaceId: actor.workspaceId,
            userId: user.id,
            role: input.role,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "member.created",
            targetId: user.id,
            requestId: c.get("requestId"),
            outcome: "success",
          },
        });
        return {
          userId: user.id,
          role: input.role,
          user: {
            name: user.name,
            email: user.email,
            createdAt: user.createdAt.toISOString(),
          },
        };
      });
      return c.json(created, 201);
    } catch (error) {
      if (
        await db.user.findUnique({
          where: { email: input.email },
          select: { id: true },
        })
      )
        return fail(
          c,
          409,
          "E_CONFLICT",
          "An account already uses this email address.",
        );
      throw error;
    }
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/users/{id}",
    middleware: requirePermission("users:read"),
    request: { params: z.object({ id: z.uuid() }) },
    responses: { 200: response("Workspace member", member), ...failures },
  }),
  async (c) => {
    const db = await database();
    const actor = c.get("actor");
    const match = await db.membership.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: actor.workspaceId,
          userId: c.req.valid("param").id,
        },
      },
      select: memberSelect,
    });
    if (!match)
      return fail(c, 404, "E_NOT_FOUND", "This account was not found.");
    return c.json(await memberDto(match), 200);
  },
);

api.openapi(
  createRoute({
    method: "patch",
    path: "/users/{id}",
    middleware: requirePermission("users:write"),
    request: {
      params: z.object({ id: z.uuid() }),
      body: {
        required: true,
        content: { "application/json": { schema: memberRoleUpdate } },
      },
    },
    responses: {
      200: response("Workspace member updated", member),
      ...failures,
    },
  }),
  async (c) => {
    const db = await database();
    const actor = c.get("actor");
    const targetId = c.req.valid("param").id;
    const { role } = c.req.valid("json");
    const match = await db.membership.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: actor.workspaceId,
          userId: targetId,
        },
      },
      select: memberSelect,
    });
    if (!match)
      return fail(c, 404, "E_NOT_FOUND", "This account was not found.");
    if (targetId === actor.userId)
      return fail(c, 409, "E_CONFLICT", "You cannot change your own role.");
    if (match.role === "admin" && role !== "admin") {
      const admins = await db.membership.count({
        where: { workspaceId: actor.workspaceId, role: "admin" },
      });
      if (admins <= 1)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "The workspace must keep at least one administrator.",
        );
    }
    const updated = await db.$transaction(async (tx) => {
      await tx.membership.update({
        where: {
          workspaceId_userId: {
            workspaceId: actor.workspaceId,
            userId: targetId,
          },
        },
        data: { role },
      });
      await tx.audit.create({
        data: {
          workspaceId: actor.workspaceId,
          actorId: actor.userId,
          action: "member.role.updated",
          targetId,
          requestId: c.get("requestId"),
          outcome: "success",
        },
      });
      return {
        ...match,
        role,
        user: {
          name: match.user.name,
          email: match.user.email,
          createdAt: match.user.createdAt.toISOString(),
        },
      };
    });
    return c.json(updated, 200);
  },
);

api.openapi(
  createRoute({
    method: "delete",
    path: "/users/{id}",
    middleware: requirePermission("users:write"),
    request: { params: z.object({ id: z.uuid() }) },
    responses: {
      204: { description: "Workspace member removed" },
      ...failures,
    },
  }),
  async (c) => {
    const db = await database();
    const actor = c.get("actor");
    const targetId = c.req.valid("param").id;
    if (targetId === actor.userId)
      return fail(c, 409, "E_CONFLICT", "You cannot remove your own account.");
    const match = await db.membership.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: actor.workspaceId,
          userId: targetId,
        },
      },
      select: { role: true },
    });
    if (!match)
      return fail(c, 404, "E_NOT_FOUND", "This account was not found.");
    if (match.role === "admin") {
      const admins = await db.membership.count({
        where: { workspaceId: actor.workspaceId, role: "admin" },
      });
      if (admins <= 1)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "The workspace must keep at least one administrator.",
        );
    }
    await db.$transaction(async (tx) => {
      await tx.membership.delete({
        where: {
          workspaceId_userId: {
            workspaceId: actor.workspaceId,
            userId: targetId,
          },
        },
      });
      await tx.user.delete({ where: { id: targetId } });
      await tx.audit.create({
        data: {
          workspaceId: actor.workspaceId,
          actorId: actor.userId,
          action: "member.removed",
          targetId,
          requestId: c.get("requestId"),
          outcome: "success",
        },
      });
    });
    return c.body(null, 204);
  },
);

registerInventory(api);
registerServerUsage(api);
registerOrchestration(api);
registerClusters(api);
registerClusterConfig(api);
registerAccess(api);
registerExposures(api);
registerOperationsCenter(api);
registerBackupStorage(api);
registerAlertNotifications(api);
registerDataAdmin(api);
registerImports(api);
registerProfile(api);

api.doc("/openapi.json", {
  openapi: "3.0.3",
  info: { title: "HA Manager Control Plane", version: "0.3.0" },
});
