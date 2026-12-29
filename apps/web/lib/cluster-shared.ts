import { isIP } from "node:net";
import { clusterDesired, type clusterView } from "@ha-manager/contracts";
import type { database } from "@ha-manager/db";
import type { z } from "zod";
import { z as zod } from "zod";
import { bindIpsConflict, hostPrerequisites } from "./deployments";

type Db = Awaited<ReturnType<typeof database>>;
export type ClusterDesired = z.infer<typeof clusterDesired>;
export type ClusterView = z.infer<typeof clusterView>;
export type PreflightIssue = { code: string; message: string };

export function failureDomainWarning(
  domains: (string | null | undefined)[],
  role: string,
) {
  if (domains.length === 0) return null;
  const missing = domains.filter((domain) => !domain).length;
  const present = domains.filter((domain): domain is string => Boolean(domain));
  const duplicate = new Set(present).size < present.length;
  const messages: string[] = [];
  if (missing === domains.length)
    messages.push(
      `No failure domain is set for ${role} : physical distribution is not guaranteed.`,
    );
  else if (missing > 0)
    messages.push(
      `Some ${role} have no failure domain: physical distribution is only partially guaranteed.`,
    );
  if (duplicate)
    messages.push(
      `Some ${role} share the same failure domain: risk of correlated failure.`,
    );
  return messages.length > 0 ? messages.join(" ") : null;
}

const observationsSchema = zod.object({
  ssh: zod.string(),
  sftp: zod.string(),
  code: zod.string().nullable(),
  facts: zod
    .object({
      docker: zod.string(),
      composeVersion: zod.string().nullable(),
      addresses: zod.array(zod.string()),
      listeningPorts: zod.array(zod.int().nonnegative()),
    })
    .optional(),
});

export function clusterPorts(desired: ClusterDesired) {
  const entries: { serverId: string; port: number; role: string }[] = [];
  if (desired.engine === "pg") {
    for (const member of desired.placement) {
      entries.push({
        serverId: member.serverId,
        port: member.pgPort,
        role: "pg",
      });
      entries.push({
        serverId: member.serverId,
        port: member.patroniPort,
        role: "patroni",
      });
    }
    for (const member of desired.consensus) {
      entries.push({
        serverId: member.serverId,
        port: member.clientPort,
        role: "etcd-client",
      });
      entries.push({
        serverId: member.serverId,
        port: member.peerPort,
        role: "etcd-peer",
      });
    }
  } else {
    for (const member of desired.placement)
      entries.push({
        serverId: member.serverId,
        port: member.dataPort,
        role: "redis",
      });
    for (const member of desired.consensus)
      entries.push({
        serverId: member.serverId,
        port: member.sentinelPort,
        role: "sentinel",
      });
  }
  return entries;
}

function portRoleLabel(role: string) {
  switch (role) {
    case "pg":
      return "PostgreSQL";
    case "patroni":
      return "Patroni";
    case "etcd-client":
      return "etcd client";
    case "etcd-peer":
      return "etcd pair";
    case "redis":
      return "Redis";
    case "sentinel":
      return "Sentinel";
    default:
      return role;
  }
}

export function clusterServerIds(desired: ClusterDesired) {
  return [
    ...new Set([
      ...desired.placement.map((member) => member.serverId),
      ...desired.consensus.map((member) => member.serverId),
    ]),
  ];
}

export async function clusterPreflight(
  db: Db,
  workspaceId: string,
  input: {
    resourceId: string;
    desired: ClusterDesired;
    existing: {
      id: string;
      observedGeneration: number | null;
    } | null;
  },
): Promise<{
  ready: boolean;
  issues: PreflightIssue[];
  warnings: string[];
  checkedAt: string | null;
}> {
  const issues: PreflightIssue[] = [];
  const warnings: string[] = [];
  const serverIds = clusterServerIds(input.desired);
  const servers = await db.server.findMany({
    where: { workspaceId, id: { in: serverIds } },
    include: {
      sshConnection: true,
      observations: { orderBy: { checkedAt: "desc" }, take: 1 },
    },
  });
  const byId = new Map(servers.map((server) => [server.id, server]));
  for (const serverId of serverIds) {
    if (!byId.has(serverId)) {
      issues.push({
        code: "E_NOT_FOUND",
        message: "A cluster server was not found in this workspace.",
      });
      continue;
    }
    const host = await hostPrerequisites(db, workspaceId, serverId);
    issues.push(...host.issues);
  }
  const domains: (string | null | undefined)[] = [];
  for (const member of input.desired.placement) {
    const server = byId.get(member.serverId);
    if (server) domains.push(server.failureDomain);
  }
  const placementWarning = failureDomainWarning(domains, "data members");
  if (placementWarning) warnings.push(placementWarning);
  const sentinelDomains: (string | null | undefined)[] = [];
  for (const member of input.desired.consensus) {
    const server = byId.get(member.serverId);
    if (server) sentinelDomains.push(server.failureDomain);
  }
  const consensusWarning = failureDomainWarning(
    sentinelDomains,
    input.desired.engine === "pg" ? "etcd voters" : "Sentinel voters",
  );
  if (consensusWarning) warnings.push(consensusWarning);
  if (
    input.desired.engine === "pg" &&
    input.desired.fencing.watchdogMode === "required"
  )
    issues.push({
      code: "E_PREFLIGHT_INVALID",
      message:
        "The `required` watchdog mode is not certified on these hosts; use auto/off in this version.",
    });
  if (input.desired.engine === "redis") {
    const masterSet = input.desired.masterSet;
    const redisClusters = await db.cluster.findMany({
      where: { workspaceId, engine: "redis", NOT: { id: input.resourceId } },
      select: { desiredSpec: true },
    });
    if (
      redisClusters.some((cluster) => {
        const parsed = clusterDesired.safeParse(cluster.desiredSpec);
        return (
          parsed.success &&
          parsed.data.engine === "redis" &&
          parsed.data.masterSet === masterSet
        );
      })
    )
      issues.push({
        code: "E_CONFLICT",
        message: "This Redis master set name is already used by a cluster.",
      });
  }
  const firstDeployment =
    !input.existing || input.existing.observedGeneration === null;
  const hostAddress = new Map(
    servers.map((server) => [
      server.id,
      server.sshConnection?.address ?? server.id,
    ]),
  );
  const usedHostPorts = new Map<string, { role: string; serverName: string }>();
  for (const entry of clusterPorts(input.desired)) {
    const host = hostAddress.get(entry.serverId) ?? entry.serverId;
    const key = `${host}:${entry.port}`;
    const existingPort = usedHostPorts.get(key);
    if (existingPort) {
      issues.push({
        code: "E_PORT_CONFLICT",
        message: `Port ${entry.port} (${portRoleLabel(entry.role)}) conflicts with ${existingPort.role} on ${existingPort.serverName} (same host ${host}). Choose different ports for each member.`,
      });
      continue;
    }
    usedHostPorts.set(key, {
      role: portRoleLabel(entry.role),
      serverName: byId.get(entry.serverId)?.name ?? entry.serverId,
    });
  }
  for (const entry of clusterPorts(input.desired)) {
    const server = byId.get(entry.serverId);
    const serverLabel = server?.name ?? "a cluster server";
    const roleLabel = portRoleLabel(entry.role);
    const reservations = await db.portReservation.findMany({
      where: {
        serverId: entry.serverId,
        protocol: "tcp",
        port: entry.port,
        state: "reserved",
        NOT: { instanceId: input.resourceId },
      },
    });
    if (
      reservations.some((reservation) =>
        bindIpsConflict(reservation.address, "0.0.0.0"),
      )
    ) {
      issues.push({
        code: "E_PORT_CONFLICT",
        message: `Port ${entry.port} (${roleLabel}) is already reserved on ${serverLabel}. Free the port or choose another port.`,
      });
      continue;
    }
    if (!firstDeployment) continue;
    const observation = server?.observations[0];
    if (!observation || observation.expiresAt.getTime() <= Date.now()) continue;
    const parsed = observationsSchema.safeParse(observation.outcome);
    if (
      parsed.success &&
      parsed.data.facts?.listeningPorts.includes(entry.port)
    )
      issues.push({
        code: "E_PORT_CONFLICT",
        message: `Port ${entry.port} (${roleLabel}) is already listened on by ${serverLabel}. Free the port or choose another port.`,
      });
  }
  const uniqueIssues = issues.filter(
    (issue, index) =>
      issues.findIndex(
        (candidate) =>
          candidate.code === issue.code && candidate.message === issue.message,
      ) === index,
  );
  return {
    ready: uniqueIssues.length === 0,
    issues: uniqueIssues,
    warnings,
    checkedAt:
      servers
        .map(
          (server) => server.observations[0]?.checkedAt.toISOString() ?? null,
        )
        .filter(Boolean)
        .sort()
        .at(-1) ?? null,
  };
}

export async function clusterNodeIdentities(
  db: Db,
  workspaceId: string,
  desired: ClusterDesired,
) {
  const serverIds = clusterServerIds(desired);
  const servers = await db.server.findMany({
    where: { workspaceId, id: { in: serverIds } },
    include: {
      sshConnection: true,
      observations: { orderBy: { checkedAt: "desc" }, take: 1 },
    },
  });
  return servers.map((server) => {
    const hostnames = new Set<string>();
    if (server.sshConnection?.address)
      hostnames.add(server.sshConnection.address);
    for (const member of desired.placement)
      if (member.serverId === server.id) hostnames.add(member.memberName);
    for (const member of desired.consensus)
      if (member.serverId === server.id) hostnames.add(member.name);
    const parsed = observationsSchema.safeParse(
      server.observations[0]?.outcome,
    );
    const addresses = (
      parsed.success ? (parsed.data.facts?.addresses ?? []) : []
    )
      .map((address) => address.split("/")[0] ?? "")
      .filter(
        (address) =>
          isIP(address) !== 0 &&
          !address.startsWith("127.") &&
          address !== "::1",
      );
    return {
      serverId: server.id,
      hostnames: [...hostnames],
      addresses,
    };
  });
}

export function clusterLeaderName(
  observed: unknown,
  members: { actualRole: string; stableMemberName: string }[],
) {
  if (observed && typeof observed === "object" && "leaderName" in observed) {
    const leader = (observed as { leaderName?: unknown }).leaderName;
    if (typeof leader === "string" && leader.length > 0) return leader;
  }
  return (
    members.find((member) => member.actualRole === "primary")
      ?.stableMemberName ?? null
  );
}

export function clusterDto(cluster: {
  id: string;
  name: string;
  engine: string;
  generation: number;
  observedGeneration: number | null;
  status: string;
  health: string;
  version: string | null;
  desiredSpec: unknown;
  desiredSpecHash: string | null;
  observed: unknown;
  createdAt: Date;
  updatedAt: Date;
  members: {
    serverId: string;
    stableMemberName: string;
    actualRole: string;
    state: string;
    timeline: number | null;
    lagBytes: number | null;
    lastObservedAt: Date | null;
    server?: { name: string; failureDomain: string | null } | null;
  }[];
  consensus: {
    serverId: string;
    configuredName: string;
    kind: string;
    state: string;
    lastObservedAt: Date | null;
    server?: { name: string } | null;
  }[];
}): ClusterView {
  const desired = clusterDesired.safeParse(cluster.desiredSpec);
  const health = zod
    .enum(["healthy", "degraded", "unhealthy", "unknown"])
    .safeParse(cluster.health);
  const observed = zod
    .record(zod.string(), zod.unknown())
    .safeParse(cluster.observed);
  return {
    id: cluster.id,
    name: cluster.name,
    engine: cluster.engine === "redis" ? "redis" : "pg",
    generation: cluster.generation,
    observedGeneration: cluster.observedGeneration,
    status: cluster.status,
    health: health.success ? health.data : "unknown",
    version: cluster.version,
    desiredSpec: desired.success ? desired.data : null,
    desiredSpecHash: cluster.desiredSpecHash,
    observed: observed.success ? observed.data : null,
    members: cluster.members.map((member) => {
      const role = zod
        .enum(["primary", "replica", "unknown"])
        .safeParse(member.actualRole);
      return {
        memberName: member.stableMemberName,
        serverId: member.serverId,
        serverName: member.server?.name ?? member.serverId,
        failureDomain: member.server?.failureDomain ?? null,
        actualRole: role.success ? role.data : "unknown",
        state: member.state,
        timeline: member.timeline,
        lagBytes: member.lagBytes,
        lastObservedAt: member.lastObservedAt?.toISOString() ?? null,
      };
    }),
    consensus: cluster.consensus.map((member) => ({
      name: member.configuredName,
      serverId: member.serverId,
      serverName: member.server?.name ?? member.serverId,
      kind: member.kind,
      state: member.state,
      lastObservedAt: member.lastObservedAt?.toISOString() ?? null,
    })),
    createdAt: cluster.createdAt.toISOString(),
    updatedAt: cluster.updatedAt.toISOString(),
  };
}

export async function loadCluster(db: Db, workspaceId: string, id: string) {
  return db.cluster.findFirst({
    where: { id, workspaceId },
    include: {
      members: {
        include: { server: { select: { name: true, failureDomain: true } } },
      },
      consensus: { include: { server: { select: { name: true } } } },
    },
  });
}

export async function clusterPlacementChangeIssues(
  db: Db,
  workspaceId: string,
  cluster: {
    id: string;
    engine: string;
    generation: number;
    desiredSpec: unknown;
  },
  desired: ClusterDesired,
): Promise<{ issues: PreflightIssue[]; changed: boolean }> {
  const existing = clusterDesired.safeParse(cluster.desiredSpec);
  if (!existing.success)
    return {
      issues: [
        {
          code: "E_PREFLIGHT_INVALID",
          message: "Unreadable existing cluster specification.",
        },
      ],
      changed: false,
    };
  if (existing.data.engine !== desired.engine)
    return {
      issues: [
        {
          code: "E_CONFLICT",
          message: "The cluster engine does not match the plan.",
        },
      ],
      changed: false,
    };
  const consensusKey = (spec: ClusterDesired) =>
    spec.engine === "pg"
      ? spec.consensus
          .map(
            (entry) =>
              `${entry.serverId}:${entry.name}:${entry.clientPort}:${entry.peerPort}`,
          )
          .sort()
          .join("|")
      : spec.consensus
          .map(
            (entry) => `${entry.serverId}:${entry.name}:${entry.sentinelPort}`,
          )
          .sort()
          .join("|");
  const placementKey = (spec: ClusterDesired) =>
    spec.engine === "pg"
      ? spec.placement
          .map(
            (entry) =>
              `${entry.serverId}:${entry.memberName}:${entry.pgPort}:${entry.patroniPort}`,
          )
          .sort()
          .join("|")
      : spec.placement
          .map(
            (entry) =>
              `${entry.serverId}:${entry.memberName}:${entry.dataPort}`,
          )
          .sort()
          .join("|");
  const issues: PreflightIssue[] = [];
  if (consensusKey(existing.data) !== consensusKey(desired))
    issues.push({
      code: "E_UNSUPPORTED",
      message:
        "Membership changes for etcd/Sentinel are not performed by this plan; a separate native reconfiguration procedure is required.",
    });
  if (placementKey(existing.data) === placementKey(desired))
    return { issues, changed: false };
  if (desired.engine !== "pg" || existing.data.engine !== "pg") {
    issues.push({
      code: "E_UNSUPPORTED",
      message:
        "Redis placement changes require a dedicated Sentinel procedure; use a new cluster or a runbook.",
    });
    return { issues, changed: true };
  }
  if (existing.data.engine !== "pg" || desired.engine !== "pg")
    return { issues, changed: false };
  const oldById = new Map(
    existing.data.placement.map((entry) => [entry.serverId, entry]),
  );
  const newById = new Map(
    desired.placement.map((entry) => [entry.serverId, entry]),
  );
  for (const [serverId, oldEntry] of oldById) {
    const next = newById.get(serverId);
    if (!next) continue;
    if (
      next.memberName !== oldEntry.memberName ||
      next.pgPort !== oldEntry.pgPort ||
      next.patroniPort !== oldEntry.patroniPort
    )
      issues.push({
        code: "E_UNSUPPORTED",
        message:
          "An existing member cannot change its name or ports in this plan; use a temporary member or a dedicated migration.",
      });
  }
  const added = desired.placement.filter(
    (entry) => !oldById.has(entry.serverId),
  );
  const removed = existing.data.placement.filter(
    (entry) => !newById.has(entry.serverId),
  );
  if (added.length > 1 || removed.length > 1)
    issues.push({
      code: "E_PREFLIGHT_INVALID",
      message: "Only one data placement change at a time is allowed.",
    });
  if (added.length > 0 && removed.length > 0)
    issues.push({
      code: "E_PREFLIGHT_INVALID",
      message:
        "Add the new member first and verify catch-up before removing the old one.",
    });
  if (removed.length > 0) {
    if (desired.placement.length < 3)
      issues.push({
        code: "E_PREFLIGHT_INVALID",
        message:
          "The PostgreSQL cluster must keep at least three data members.",
      });
    const removedEntry = removed[0];
    const member = removedEntry
      ? await db.clusterMember.findFirst({
          where: {
            clusterId: cluster.id,
            stableMemberName: removedEntry.memberName,
          },
        })
      : null;
    if (!member || member.actualRole !== "replica")
      issues.push({
        code: "E_PREFLIGHT_INVALID",
        message:
          "Direct removal of a primary or unknown role is forbidden; check the primary and switch over first if needed.",
      });
    const maxAgeHours = Number(
      process.env.HA_DESTRUCTIVE_BACKUP_MAX_AGE_HOURS ?? "24",
    );
    const recent = await db.backupRun.findFirst({
      where: {
        workspaceId,
        clusterId: cluster.id,
        kind: "pg_full",
        status: "verified",
        finishedAt: { gte: new Date(Date.now() - maxAgeHours * 3_600_000) },
      },
      select: { id: true },
    });
    if (!recent)
      issues.push({
        code: "E_PREFLIGHT_INVALID",
        message:
          "A recent verified PostgreSQL backup is required before removing a data member.",
      });
  }
  return { issues, changed: true };
}
