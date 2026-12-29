import type { database } from "@ha-manager/db";
import { z } from "zod";

type Db = Awaited<ReturnType<typeof database>>;
export type PreflightIssue = { code: string; message: string };

const observationSchema = z.object({
  ssh: z.literal("connected"),
  sftp: z.literal("verified"),
  code: z.null(),
  facts: z.object({
    docker: z.enum(["available", "missing", "inaccessible", "unknown"]),
    composeVersion: z.string().nullable(),
    listeningPorts: z.array(z.int().nonnegative()),
  }),
});
const desiredSchema = z.object({
  publishPort: z.int().nullable(),
  bindIp: z.string(),
});
const observedSchema = z.object({
  publishPort: z.int().nullable().optional(),
});

export function bindIpsConflict(left: string, right: string) {
  return (
    left === right ||
    left === "0.0.0.0" ||
    right === "0.0.0.0" ||
    left === "0.0.0.0" ||
    left === "::" ||
    right === "::"
  );
}

export async function hostPrerequisites(
  db: Db,
  workspaceId: string,
  serverId: string,
): Promise<{ issues: PreflightIssue[]; checkedAt: string | null }> {
  const server = await db.server.findFirst({
    where: { id: serverId, workspaceId },
    include: {
      sshConnection: true,
      observations: { orderBy: { checkedAt: "desc" }, take: 1 },
    },
  });
  if (!server)
    return {
      issues: [{ code: "E_NOT_FOUND", message: "Server not found." }],
      checkedAt: null,
    };
  const issues: PreflightIssue[] = [];
  const ssh = server.sshConnection;
  if (!ssh) {
    issues.push({
      code: "E_SSH_HOST_KEY_UNKNOWN",
      message: "No SSH connection configured.",
    });
    return { issues, checkedAt: null };
  }
  if (!ssh.verifiedAt)
    issues.push({
      code: "E_SSH_HOST_KEY_UNKNOWN",
      message: "Confirm the host key out of band.",
    });
  if (ssh.disabledAt)
    issues.push({
      code: "E_SSH_AUTH",
      message: "The server's SSH access is disabled.",
    });
  const observation = server.observations[0];
  const checkedAt = observation?.checkedAt.toISOString() ?? null;
  if (!observation || observation.expiresAt.getTime() <= Date.now()) {
    issues.push({
      code: "E_STALE_PLAN",
      message: "Stale SSH observation. Run a recent diagnostic.",
    });
    return { issues, checkedAt };
  }
  const parsed = observationSchema.safeParse(observation.outcome);
  if (!parsed.success) {
    issues.push({
      code: "E_SSH_UNREACHABLE",
      message: "The latest SSH observation did not complete.",
    });
    return { issues, checkedAt };
  }
  if (parsed.data.facts.docker === "missing")
    issues.push({
      code: "E_PREFLIGHT_INVALID",
      message: "Docker Engine is missing from the host.",
    });
  if (parsed.data.facts.docker === "inaccessible")
    issues.push({
      code: "E_PREFLIGHT_INVALID",
      message: "The Docker daemon is unreachable from the dedicated account.",
    });
  if (parsed.data.facts.docker === "unknown")
    issues.push({
      code: "E_PREFLIGHT_INVALID",
      message: "The Docker daemon state is unknown.",
    });
  if (!parsed.data.facts.composeVersion)
    issues.push({
      code: "E_PREFLIGHT_INVALID",
      message: "Docker Compose is missing or unavailable.",
    });
  return { issues, checkedAt };
}

export async function servicePreflight(
  db: Db,
  workspaceId: string,
  input: {
    resourceId: string;
    serverId: string;
    desired: { publishPort: number | null; bindIp: string };
    ignoreOwnReservations: boolean;
  },
): Promise<{
  ready: boolean;
  issues: PreflightIssue[];
  checkedAt: string | null;
  facts?: z.infer<typeof observationSchema>["facts"];
}> {
  const host = await hostPrerequisites(db, workspaceId, input.serverId);
  const issues = [...host.issues];
  const server = await db.server.findFirst({
    where: { id: input.serverId, workspaceId },
    include: {
      observations: { orderBy: { checkedAt: "desc" }, take: 1 },
    },
  });
  const parsed = z
    .object({ outcome: observationSchema })
    .safeParse(
      server?.observations[0]
        ? { outcome: server.observations[0].outcome }
        : null,
    );
  if (input.desired.publishPort !== null) {
    const port = input.desired.publishPort;
    const reservations = await db.portReservation.findMany({
      where: {
        serverId: input.serverId,
        protocol: "tcp",
        port,
        state: "reserved",
        ...(input.ignoreOwnReservations
          ? { NOT: { instanceId: input.resourceId } }
          : {}),
      },
    });
    if (
      reservations.some((entry) =>
        bindIpsConflict(entry.address, input.desired.bindIp),
      )
    )
      issues.push({
        code: "E_PORT_CONFLICT",
        message: `Port ${port} is already reserved on this host.`,
      });
    if (parsed.success) {
      const listening = parsed.data.outcome.facts.listeningPorts.includes(port);
      const existing = await db.serviceInstance.findFirst({
        where: { id: input.resourceId, workspaceId },
        select: { observed: true, observedGeneration: true },
      });
      const previous = observedSchema.safeParse(existing?.observed);
      const previousPort = previous.success
        ? (previous.data.publishPort ?? null)
        : null;
      const firstDeployment = !existing || existing.observedGeneration === null;
      if (listening && firstDeployment && previousPort !== port)
        issues.push({
          code: "E_PORT_CONFLICT",
          message: `Port ${port} is already listened on by this host.`,
        });
    }
  }
  return {
    ready: issues.length === 0,
    issues,
    checkedAt: host.checkedAt,
    ...(parsed.success ? { facts: parsed.data.outcome.facts } : {}),
  };
}

export function parseDesiredSpec(value: unknown) {
  const parsed = z
    .object({
      publishPort: z.int().nullable(),
      bindIp: z.string(),
    })
    .safeParse(value);
  return parsed.success ? parsed.data : { publishPort: null, bindIp: "" };
}

export function parseObserved(value: unknown) {
  const parsed = z.record(z.string(), z.unknown()).safeParse(value);
  return parsed.success ? parsed.data : null;
}

export { desiredSchema, observationSchema, observedSchema };
