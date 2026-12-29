import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { database, secretRecord } from "@ha-manager/db";
import {
  addressInNetwork,
  generateIdentity,
  hostFingerprint,
  serverDraft,
  sshHostKey,
} from "@ha-manager/ssh-executor/transport";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";
import { z } from "zod";
import { type Environment, fail, requirePermission } from "./api";

const uuid = z.uuid();
const fingerprint = z.string().regex(/^SHA256:[a-zA-Z0-9+/]{43}$/);
const verification = z.strictObject({ hostKey: sshHostKey, fingerprint });
type Db = Awaited<ReturnType<typeof database>>;
type Transaction = Parameters<Parameters<Db["$transaction"]>[0]>[0];

const details = {
  network: true,
  sshConnection: true,
  observations: { orderBy: { checkedAt: "desc" }, take: 1 },
  diagnostics: { orderBy: { queuedAt: "desc" }, take: 1 },
} as const;

async function getServer(db: Db, workspaceId: string, id: string) {
  return db.server.findFirst({ where: { id, workspaceId }, include: details });
}

function dto(server: NonNullable<Awaited<ReturnType<typeof getServer>>>) {
  const ssh = server.sshConnection;
  const observation = server.observations[0];
  return {
    id: server.id,
    name: server.name,
    failureDomain: server.failureDomain,
    network: server.network?.cidr ?? null,
    connection: ssh
      ? {
          address: ssh.address,
          port: ssh.port,
          username: ssh.username,
          route: ssh.route,
          bastionId: ssh.bastionId,
          publicKey: ssh.publicKey,
          hostFingerprint: ssh.hostFingerprint,
          verifiedAt: ssh.verifiedAt,
          disabledAt: ssh.disabledAt,
          revokedAt: ssh.revokedAt,
          candidatePublicKey: ssh.candidatePublicKey,
          candidateVerifiedAt: ssh.candidateVerifiedAt,
        }
      : null,
    observation: observation
      ? {
          checkedAt: observation.checkedAt,
          expiresAt: observation.expiresAt,
          outcome: observation.outcome,
        }
      : null,
    diagnostic: server.diagnostics[0] ?? null,
  };
}

async function jsonBody<S extends z.ZodType>(
  c: Context<Environment>,
  schema: S,
) {
  return schema.safeParse(await c.req.json().catch(() => null));
}

type DiagnosticKind = "inspect" | "connect" | "candidate" | "rotate" | "revoke";

async function enqueue(
  tx: Transaction,
  serverId: string,
  kind: DiagnosticKind,
  requestId: string,
) {
  const id = crypto.randomUUID();
  await tx.$executeRaw`INSERT INTO "SSHDiagnostic" (id, serverId, kind, state, requestId, queuedAt)
    VALUES (${id}, ${serverId}, ${kind}, 'queued', ${requestId}, ${new Date()}) ON CONFLICT DO NOTHING`;
  return tx.sSHDiagnostic.findUnique({ where: { id } });
}

function record(c: Context<Environment>, action: string, targetId: string) {
  const actor = c.get("actor");
  return {
    actorId: actor.userId,
    workspaceId: actor.workspaceId,
    action,
    targetId,
    outcome: "success",
    requestId: c.get("requestId"),
  };
}

async function defaultCidr(address: string) {
  const family = isIP(address);
  if (family === 4) return `${address}/32`;
  if (family === 6) return `${address}/128`;
  try {
    const answers = await lookup(address, { all: true });
    const answer =
      answers.find(({ family: value }) => value === 4) ?? answers[0];
    if (answer) return `${answer.address}/${answer.family === 6 ? 128 : 32}`;
  } catch {
    /* DNS may only be resolvable from the worker network. */
  }
  return "0.0.0.0/0";
}

export function registerInventory(api: OpenAPIHono<Environment>) {
  const paths = [
    {
      method: "get",
      path: "/servers",
      status: 200,
      description: "List server inventory in the workspace",
    },
    {
      method: "post",
      path: "/servers",
      status: 201,
      description: "Register a server and generate a dedicated SSH identity",
    },
    {
      method: "get",
      path: "/servers/{id}",
      status: 200,
      description: "Read a server and its last observation",
    },
    {
      method: "delete",
      path: "/servers/{id}",
      status: 204,
      description: "Remove an unused server from the inventory",
    },
    {
      method: "post",
      path: "/servers/{id}/ssh-connection",
      status: 201,
      description: "Add the SSH connection to an existing inventory record",
    },
    {
      method: "post",
      path: "/servers/{id}/verify-host-key",
      status: 200,
      description: "Confirm an independently verified Ed25519 host key",
    },
    {
      method: "post",
      path: "/servers/{id}/connect",
      status: 202,
      description:
        "Trust the host key on first successful SSH connection, inspect the host and install Docker/Compose when missing",
    },
    {
      method: "post",
      path: "/servers/{id}/test-connection",
      status: 202,
      description: "Queue a read-only SSH and SFTP diagnostic",
    },
    {
      method: "get",
      path: "/servers/{id}/diagnostics/{jobId}",
      status: 200,
      description: "Read a diagnostic result",
    },
    {
      method: "get",
      path: "/servers/{id}/preflight",
      status: 200,
      description: "List unmet prerequisites from the last confirmed inventory",
    },
    {
      method: "post",
      path: "/servers/{id}/rotate-key",
      status: 201,
      description: "Generate a replacement SSH identity",
    },
    {
      method: "post",
      path: "/servers/{id}/rotate-key/verify",
      status: 202,
      description: "Verify the replacement identity",
    },
    {
      method: "post",
      path: "/servers/{id}/rotate-key/complete",
      status: 202,
      description: "Verify that the old identity is no longer accepted",
    },
    {
      method: "post",
      path: "/servers/{id}/disable-access",
      status: 200,
      description: "Disable diagnostics for the target",
    },
    {
      method: "post",
      path: "/servers/{id}/disable-access/verify",
      status: 202,
      description: "Check the remote removal of a disabled identity",
    },
    {
      method: "post",
      path: "/servers/{id}/regenerate-key",
      status: 201,
      description:
        "Generate a fresh SSH identity after confirmed access revocation",
    },
  ] as const;
  for (const { method, path, status, description } of paths) {
    api.openAPIRegistry.registerPath({
      method,
      path,
      ...(path.includes("{id}")
        ? {
            request: {
              params: z.object(
                path.includes("{jobId}")
                  ? { id: z.uuid(), jobId: z.uuid() }
                  : { id: z.uuid() },
              ),
            },
          }
        : {}),
      responses: {
        [status]: { description },
        401: { description: "Authentication required" },
        403: { description: "Permission denied" },
      },
    });
  }

  api.get("/servers", requirePermission("workspace:read"), async (c) => {
    const cursor = uuid.optional().safeParse(c.req.query("cursor"));
    if (!cursor.success)
      return fail(c, 400, "E_INVALID_REQUEST", "Invalid cursor.");
    const db = await database();
    const servers = await db.server.findMany({
      where: {
        workspaceId: c.get("actor").workspaceId,
        ...(cursor.data ? { id: { gt: cursor.data } } : {}),
      },
      include: details,
      take: 51,
      orderBy: { id: "asc" },
    });
    return c.json({
      items: servers.slice(0, 50).map(dto),
      nextCursor: servers.length > 50 ? servers[49]?.id : null,
    });
  });

  api.get("/servers/:id", requirePermission("workspace:read"), async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Server not found.");
    const db = await database();
    const server = await getServer(db, c.get("actor").workspaceId, id.data);
    return server
      ? c.json(dto(server))
      : fail(c, 404, "E_NOT_FOUND", "Server not found.");
  });

  api.delete("/servers/:id", requirePermission("servers:write"), async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Server not found.");
    const db = await database();
    const { workspaceId } = c.get("actor");
    const result = await db.$transaction(async (tx) => {
      const server = await tx.server.findFirst({
        where: { id: id.data, workspaceId },
        include: { sshConnection: true },
      });
      if (!server) return { status: "not_found" as const };
      const activeDiagnostic = await tx.sSHDiagnostic.findFirst({
        where: {
          serverId: server.id,
          state: { in: ["queued", "running"] },
        },
        select: { id: true },
      });
      if (activeDiagnostic)
        return {
          status: "conflict" as const,
          message:
            "A diagnostic is running for this server. Try again when it finishes.",
        };
      const bastionDependent = await tx.sSHConnection.findFirst({
        where: { bastionId: server.id },
        select: { serverId: true },
      });
      if (bastionDependent)
        return {
          status: "conflict" as const,
          message:
            "This server is a bastion for another server. Update that access first.",
        };
      const [
        services,
        volumes,
        clusterMembers,
        consensusMembers,
        accessReplicas,
      ] = await Promise.all([
        tx.serviceInstance.count({
          where: { serverId: server.id, status: { not: "deleted" } },
        }),
        tx.volume.count({
          where: { serverId: server.id, lifecycle: { not: "deleted" } },
        }),
        tx.clusterMember.count({ where: { serverId: server.id } }),
        tx.consensusMember.count({ where: { serverId: server.id } }),
        tx.accessReplica.count({ where: { serverId: server.id } }),
      ]);
      const countLabel = (count: number, singular: string, plural: string) =>
        `${count} ${count > 1 ? plural : singular}`;
      const resources = [
        services > 0 ? countLabel(services, "deployment", "deployments") : null,
        volumes > 0 ? countLabel(volumes, "volume", "volumes") : null,
        clusterMembers > 0
          ? `${countLabel(clusterMembers, "member", "members")} PostgreSQL cluster`
          : null,
        consensusMembers > 0
          ? `${countLabel(consensusMembers, "etcd or Sentinel voter", "etcd or Sentinel voters")}`
          : null,
        accessReplicas > 0
          ? `${countLabel(accessReplicas, "replica", "replicas")} access point`
          : null,
      ].filter((entry): entry is string => Boolean(entry));
      if (resources.length > 0)
        return {
          status: "conflict" as const,
          message: `This server still hosts ${resources.join(", ")}. Remove or move these resources before deleting it.`,
        };
      const secretIds = [
        server.sshConnection?.secretId,
        server.sshConnection?.candidateSecretId,
      ].filter((value): value is string => Boolean(value));
      await tx.sSHDiagnostic.deleteMany({
        where: { serverId: server.id },
      });
      await tx.hostObservation.deleteMany({
        where: { serverId: server.id },
      });
      await tx.portReservation.deleteMany({
        where: { serverId: server.id },
      });
      await tx.sSHConnection.deleteMany({
        where: { serverId: server.id },
      });
      if (secretIds.length > 0)
        await tx.secret.deleteMany({
          where: { id: { in: secretIds }, workspaceId },
        });
      await tx.server.delete({ where: { id: server.id } });
      await tx.audit.create({
        data: record(c, "server.deleted", server.id),
      });
      return { status: "deleted" as const };
    });
    if (result.status === "not_found")
      return fail(c, 404, "E_NOT_FOUND", "Server not found.");
    if (result.status === "conflict")
      return fail(c, 409, "E_CONFLICT", result.message);
    return c.body(null, 204);
  });

  api.get(
    "/servers/:id/preflight",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Server not found.");
      const db = await database();
      const server = await getServer(db, c.get("actor").workspaceId, id.data);
      if (!server) return fail(c, 404, "E_NOT_FOUND", "Server not found.");

      const observation = server.observations[0];
      const result = z
        .object({
          ssh: z.literal("connected"),
          sftp: z.literal("verified"),
          facts: z.object({
            docker: z.enum(["available", "missing", "inaccessible", "unknown"]),
            composeVersion: z.string().nullable(),
          }),
        })
        .safeParse(observation?.outcome);
      const prerequisites: string[] = [];
      if (server.sshConnection?.disabledAt)
        prerequisites.push("SSH access is disabled.");
      if (
        !observation ||
        observation.expiresAt.getTime() <= Date.now() ||
        !result.success
      ) {
        prerequisites.push("Get a recent SSH and SFTP observation.");
      } else {
        if (result.data.facts.docker === "missing")
          prerequisites.push(
            "Plan for Docker Engine installation on the host.",
          );
        if (result.data.facts.docker === "inaccessible")
          prerequisites.push(
            "Check the Docker service and dedicated account permissions.",
          );
        if (result.data.facts.docker === "unknown")
          prerequisites.push("Check the Docker daemon state from the host.");
        if (!result.data.facts.composeVersion)
          prerequisites.push(
            "Plan for Docker Compose installation or verification.",
          );
      }
      return c.json({
        ready: prerequisites.length === 0,
        prerequisites,
        checkedAt: observation?.checkedAt ?? null,
      });
    },
  );

  async function saveServer(c: Context<Environment>) {
    const input = await jsonBody(c, serverDraft);
    if (!input.success)
      return fail(
        c,
        400,
        "E_INVALID_REQUEST",
        "Check the address, port, and path.",
      );
    const value = input.data;
    const cidrValue = value.cidr ?? (await defaultCidr(value.address));
    if (isIP(value.address) && !addressInNetwork(value.address, cidrValue)) {
      return fail(
        c,
        422,
        "E_PREFLIGHT_INVALID",
        "This address is forbidden or outside the allowed network.",
      );
    }
    const db = await database();
    const { workspaceId } = c.get("actor");
    const suppliedId = uuid.optional().safeParse(c.req.param("id"));
    if (!suppliedId.success)
      return fail(c, 404, "E_NOT_FOUND", "Server not found.");
    const existing = suppliedId.data
      ? await getServer(db, workspaceId, suppliedId.data)
      : null;
    if (suppliedId.data && !existing)
      return fail(c, 404, "E_NOT_FOUND", "Server not found.");
    if (existing?.sshConnection)
      return fail(
        c,
        409,
        "E_CONFLICT",
        "This server already has an SSH connection.",
      );
    if (value.bastionId) {
      const bastion = await getServer(db, workspaceId, value.bastionId);
      if (
        !bastion?.sshConnection?.verifiedAt ||
        bastion.sshConnection.bastionId ||
        bastion.sshConnection.disabledAt
      ) {
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Select a verified, active bastion.",
        );
      }
    }
    if (
      !existing &&
      (await db.server.findUnique({
        where: { workspaceId_name: { workspaceId, name: value.name } },
      }))
    ) {
      return fail(c, 409, "E_CONFLICT", "This server name is already in use.");
    }
    const key = await generateIdentity();
    try {
      const secret = secretRecord(
        workspaceId,
        "ssh-private-key",
        key.privateKey,
      );
      const child = await db.$transaction(async (tx) => {
        const network = await tx.network.upsert({
          where: { workspaceId_cidr: { workspaceId, cidr: cidrValue } },
          create: {
            workspaceId,
            name: cidrValue,
            type: "existing",
            cidr: cidrValue,
            allowedEndpoints: [],
          },
          update: {},
        });
        await tx.secret.create({ data: secret });
        const data = {
          failureDomain: value.failureDomain ?? null,
          networkId: network.id,
          sshConnection: {
            create: {
              address: value.address,
              port: value.port,
              username: value.username,
              route: value.route,
              bastionId: value.bastionId,
              publicKey: key.publicKey,
              secretId: secret.id,
            },
          },
        };
        const server = existing
          ? await tx.server.update({
              where: { id: existing.id, workspaceId, sshConnection: null },
              data,
              include: details,
            })
          : await tx.server.create({
              data: { workspaceId, name: value.name, ...data },
              include: details,
            });
        await tx.audit.create({
          data: record(
            c,
            existing ? "server.ssh.configured" : "server.registered",
            server.id,
          ),
        });
        return server;
      });
      return c.json(dto(child), 201);
    } finally {
      key.privateKey.fill(0);
    }
  }

  api.post("/servers", requirePermission("servers:write"), saveServer);
  api.post(
    "/servers/:id/ssh-connection",
    requirePermission("servers:write"),
    saveServer,
  );

  api.post(
    "/servers/:id/verify-host-key",
    requirePermission("servers:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Server not found.");
      const input = await jsonBody(c, verification);
      if (
        !input.success ||
        hostFingerprint(input.data.hostKey) !== input.data.fingerprint
      ) {
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "The host key and fingerprint do not match.",
        );
      }
      const db = await database();
      const server = await getServer(db, c.get("actor").workspaceId, id.data);
      if (!server?.sshConnection)
        return fail(c, 404, "E_NOT_FOUND", "Server not found.");
      if (server.sshConnection.disabledAt)
        return fail(c, 409, "E_CONFLICT", "Server access is disabled.");
      await db.$transaction(async (tx) => {
        await tx.sSHConnection.update({
          where: { serverId: id.data },
          data: {
            hostKey: input.data.hostKey,
            hostFingerprint: input.data.fingerprint,
            verifiedAt: new Date(),
          },
        });
        await tx.hostObservation.updateMany({
          where: { serverId: id.data, expiresAt: { gt: new Date() } },
          data: { expiresAt: new Date() },
        });
        await tx.audit.create({
          data: record(c, "server.host_key.verified", id.data),
        });
      });
      const updated = await getServer(db, c.get("actor").workspaceId, id.data);
      return updated
        ? c.json(dto(updated))
        : fail(c, 404, "E_NOT_FOUND", "Server not found.");
    },
  );

  const endpoints = [
    ["connect", "connect"],
    ["test-connection", "inspect"],
    ["rotate-key/verify", "candidate"],
    ["rotate-key/complete", "rotate"],
    ["disable-access/verify", "revoke"],
  ] as const;
  for (const [path, kind] of endpoints) {
    api.post(
      `/servers/:id/${path}`,
      requirePermission(
        kind === "inspect" ? "servers:diagnose" : "servers:write",
      ),
      async (c) => {
        const id = uuid.safeParse(c.req.param("id"));
        if (!id.success)
          return fail(c, 404, "E_NOT_FOUND", "Server not found.");
        const db = await database();
        const server = await getServer(db, c.get("actor").workspaceId, id.data);
        const ssh = server?.sshConnection;
        if (!ssh) return fail(c, 404, "E_NOT_FOUND", "Server not found.");
        if (kind === "connect") {
          if (ssh.disabledAt)
            return fail(
              c,
              409,
              "E_CONFLICT",
              "SSH access is disabled for this server.",
            );
        } else {
          if (!ssh.verifiedAt)
            return fail(
              c,
              409,
              "E_SSH_HOST_KEY_UNKNOWN",
              "Confirm the host key first.",
            );
          if (
            kind === "revoke"
              ? !ssh.disabledAt || ssh.revokedAt
              : Boolean(ssh.disabledAt)
          ) {
            return fail(
              c,
              409,
              "E_CONFLICT",
              "The state of this access does not allow this diagnostic.",
            );
          }
          if (
            (kind === "candidate" && !ssh.candidateSecretId) ||
            (kind === "rotate" && !ssh.candidateVerifiedAt)
          ) {
            return fail(
              c,
              409,
              "E_CONFLICT",
              "First verify the new key on an independent session.",
            );
          }
        }
        const job = await db.$transaction(async (tx) => {
          const queued = await enqueue(tx, id.data, kind, c.get("requestId"));
          if (queued)
            await tx.audit.create({
              data: record(c, `server.ssh.${kind}.requested`, id.data),
            });
          return queued;
        });
        return job
          ? c.json({ id: job.id, state: job.state }, 202)
          : fail(c, 409, "E_CONFLICT", "A diagnostic is already running.");
      },
    );
  }

  api.get(
    "/servers/:id/diagnostics/:jobId",
    requirePermission("workspace:read"),
    async (c) => {
      const ids = z.object({ id: uuid, jobId: uuid }).safeParse(c.req.param());
      if (!ids.success)
        return fail(c, 404, "E_NOT_FOUND", "Diagnostic not found.");
      const db = await database();
      const job = await db.sSHDiagnostic.findFirst({
        where: {
          id: ids.data.jobId,
          serverId: ids.data.id,
          server: { workspaceId: c.get("actor").workspaceId },
        },
      });
      return job
        ? c.json(job)
        : fail(c, 404, "E_NOT_FOUND", "Diagnostic not found.");
    },
  );

  api.post(
    "/servers/:id/rotate-key",
    requirePermission("servers:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Server not found.");
      const db = await database();
      const { workspaceId } = c.get("actor");
      const server = await getServer(db, workspaceId, id.data);
      const ssh = server?.sshConnection;
      if (!ssh) return fail(c, 404, "E_NOT_FOUND", "Server not found.");
      if (!ssh.verifiedAt || ssh.disabledAt || ssh.candidateSecretId) {
        return fail(
          c,
          409,
          "E_CONFLICT",
          "A verified connection with no active rotation is required.",
        );
      }
      const key = await generateIdentity();
      try {
        const secret = secretRecord(
          workspaceId,
          "ssh-private-key",
          key.privateKey,
        );
        const changed = await db.$transaction(async (tx) => {
          const update = await tx.sSHConnection.updateMany({
            where: {
              serverId: id.data,
              candidateSecretId: null,
              disabledAt: null,
            },
            data: {
              candidateSecretId: secret.id,
              candidatePublicKey: key.publicKey,
              candidateVerifiedAt: null,
            },
          });
          if (!update.count) return false;
          await tx.secret.create({ data: secret });
          await tx.audit.create({
            data: record(c, "server.ssh.rotation.started", id.data),
          });
          return true;
        });
        return changed
          ? c.json({ publicKey: key.publicKey }, 201)
          : fail(c, 409, "E_CONFLICT", "A rotation already exists.");
      } finally {
        key.privateKey.fill(0);
      }
    },
  );

  api.post(
    "/servers/:id/regenerate-key",
    requirePermission("servers:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Server not found.");
      const db = await database();
      const { workspaceId } = c.get("actor");
      const server = await getServer(db, workspaceId, id.data);
      const ssh = server?.sshConnection;
      if (!ssh) return fail(c, 404, "E_NOT_FOUND", "Server not found.");
      if (!ssh.disabledAt || !ssh.revokedAt) {
        return fail(
          c,
          409,
          "E_CONFLICT",
          "First confirm key removal on the server before regenerating access.",
        );
      }
      const key = await generateIdentity();
      try {
        const secret = secretRecord(
          workspaceId,
          "ssh-private-key",
          key.privateKey,
        );
        const previous = [ssh.secretId, ssh.candidateSecretId].filter(
          (value): value is string => Boolean(value),
        );
        await db.$transaction(async (tx) => {
          await tx.secret.create({ data: secret });
          await tx.sSHConnection.update({
            where: { serverId: id.data },
            data: {
              secretId: secret.id,
              publicKey: key.publicKey,
              hostKey: null,
              hostFingerprint: null,
              verifiedAt: null,
              candidateSecretId: null,
              candidatePublicKey: null,
              candidateVerifiedAt: null,
              disabledAt: null,
              revokedAt: null,
            },
          });
          if (previous.length > 0)
            await tx.secret.deleteMany({
              where: { id: { in: previous }, workspaceId },
            });
          await tx.audit.create({
            data: record(c, "server.ssh.key.regenerated", id.data),
          });
        });
        const updated = await getServer(db, workspaceId, id.data);
        return updated
          ? c.json(dto(updated), 201)
          : fail(c, 404, "E_NOT_FOUND", "Server not found.");
      } finally {
        key.privateKey.fill(0);
      }
    },
  );

  api.post(
    "/servers/:id/disable-access",
    requirePermission("servers:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Server not found.");
      const db = await database();
      const server = await getServer(db, c.get("actor").workspaceId, id.data);
      if (!server?.sshConnection)
        return fail(c, 404, "E_NOT_FOUND", "Server not found.");
      if (
        server.sshConnection.disabledAt ||
        server.sshConnection.candidateSecretId
      ) {
        return fail(
          c,
          409,
          "E_CONFLICT",
          "Finish the ongoing rotation before disabling this access.",
        );
      }
      await db.$transaction(async (tx) => {
        await tx.sSHConnection.update({
          where: { serverId: id.data },
          data: { disabledAt: new Date() },
        });
        await tx.audit.create({
          data: record(c, "server.ssh.disabled", id.data),
        });
      });
      return c.json({ disabled: true });
    },
  );
}
