import { isIP } from "node:net";
import {
  accessDraft,
  accessProxySettings,
  type accessRetireIntent,
  type accessScaleIntent,
  clusterDesired,
  type connectionBudgetView,
  pgbouncerSettings,
} from "@ha-manager/contracts";
import type { database, Prisma } from "@ha-manager/db";
import {
  accessTopologyPlan,
  configurationHash,
  validateAccessGraph,
} from "@ha-manager/orchestration";
import type { z } from "zod";
import { servicePreflight } from "./deployments";

export type AccessIntent = z.infer<
  typeof accessScaleIntent | typeof accessRetireIntent
>;
type Db = Awaited<ReturnType<typeof database>>;
type PoolSettings = z.infer<typeof pgbouncerSettings>;

export type PoolUpstreamSnapshot =
  | {
      kind: "access";
      accessPointId: string;
      generation: number;
      replicas: {
        serverId: string;
        address: string;
        poolPort: number;
      }[];
    }
  | { kind: "external"; host: string; port: number };

export type PoolEndpoint = {
  host: string;
  port: number;
  serverId: string | null;
};

export function accessAddress(address: string) {
  return (
    isIP(address) === 4 ||
    /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(address)
  );
}

export function loadAccess(
  db: Db | Prisma.TransactionClient,
  workspaceId: string,
  id: string,
) {
  return db.accessPoint.findFirst({
    where: { id, workspaceId },
    include: {
      cluster: true,
      replicas: {
        include: { server: { select: { name: true, failureDomain: true } } },
      },
      upstream: {
        include: {
          replicas: {
            include: {
              server: { select: { name: true, failureDomain: true } },
            },
          },
        },
      },
      exposures: {
        include: { loadBalancer: { select: { mode: true } } },
      },
      dependents: {
        where: { lifecycle: { not: "retired" } },
        select: { id: true, name: true },
      },
    },
  });
}

export function accessRevisionHash(
  settings: unknown,
  clusterGeneration: number,
) {
  return configurationHash({ settings, clusterGeneration });
}

export function selectPoolEndpoint(
  serverId: string,
  upstream: Extract<PoolUpstreamSnapshot, { kind: "access" }>,
): PoolEndpoint | null {
  const replicas = [...upstream.replicas].sort((left, right) =>
    left.serverId.localeCompare(right.serverId),
  );
  if (!replicas.length) return null;
  const local = replicas.find((replica) => replica.serverId === serverId);
  if (local)
    return {
      host: local.address,
      port: local.poolPort,
      serverId: local.serverId,
    };
  let hash = 0;
  for (const character of serverId)
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  const selected = replicas[hash % replicas.length];
  if (!selected) return null;
  return {
    host: selected.address,
    port: selected.poolPort,
    serverId: selected.serverId,
  };
}

export function selectExternalEndpoint(
  upstream: Extract<PoolUpstreamSnapshot, { kind: "external" }>,
): PoolEndpoint {
  return { host: upstream.host, port: upstream.port, serverId: null };
}

export function poolRevisionHash(input: {
  settings: PoolSettings;
  clusterGeneration: number;
  upstream: PoolUpstreamSnapshot;
  selected: PoolEndpoint;
  databases: { name: string; ownerRole: string }[];
}) {
  return configurationHash({
    kind: "pgbouncer",
    settings: input.settings,
    clusterGeneration: input.clusterGeneration,
    upstream:
      input.upstream.kind === "access"
        ? {
            kind: "access",
            accessPointId: input.upstream.accessPointId,
            generation: input.upstream.generation,
            replicas: input.upstream.replicas,
          }
        : input.upstream,
    selected: input.selected,
    databases: input.databases,
    health: { database: "ha_health", role: "ha_health" },
  });
}

export function computeConnectionBudget(input: {
  databases: number;
  roles: number;
  points: { replicas: number; settings: PoolSettings }[];
}): z.infer<typeof connectionBudgetView> {
  const maxConnections = 100;
  const adminReserve = 10;
  const directReserve = Math.max(4, input.databases * 2);
  const mappedDatabases = input.databases + 1;
  const roleCount = input.roles + 1;
  const perReplica = Math.max(
    0,
    ...[
      ...input.points.map(
        (point) =>
          mappedDatabases *
          roleCount *
          (point.settings.defaultPoolSize + point.settings.reservePoolSize),
      ),
      0,
    ],
  );
  const pooledMax = input.points.reduce(
    (total, point) =>
      total +
      point.replicas *
        mappedDatabases *
        roleCount *
        (point.settings.defaultPoolSize + point.settings.reservePoolSize),
    0,
  );
  const remaining = maxConnections - adminReserve - directReserve - pooledMax;
  return {
    maxConnections,
    adminReserve,
    directReserve,
    perReplica,
    pooledMax,
    remaining,
    sufficient: remaining >= 0,
  };
}

export async function poolBudgetFor(
  db: Db,
  point: {
    workspaceId: string;
    id: string;
    clusterId: string;
    spec: unknown;
  },
  override?: { id: string; spec: unknown; placement: string[] },
) {
  const cluster = await db.cluster.findUnique({
    where: { id: point.clusterId },
    select: { desiredSpec: true },
  });
  const desired = clusterDesired.safeParse(cluster?.desiredSpec);
  if (!desired.success || desired.data.engine !== "pg") return null;
  const points = await db.accessPoint.findMany({
    where: {
      workspaceId: point.workspaceId,
      clusterId: point.clusterId,
      kind: "pgbouncer",
      lifecycle: { not: "retired" },
    },
    select: { id: true, spec: true, replicas: { select: { id: true } } },
  });
  const rows = points.map((entry) => {
    const spec = accessDraft.parse(entry.spec);
    if (spec.kind !== "pgbouncer") return null;
    if (override?.id === entry.id)
      return {
        replicas: override.placement.length,
        settings:
          (accessDraft.parse(override.spec) as { settings?: PoolSettings })
            .settings ?? spec.settings,
      };
    return { replicas: entry.replicas.length, settings: spec.settings };
  });
  if (override && !points.some((entry) => entry.id === override.id)) {
    const spec = accessDraft.parse(override.spec);
    if (spec.kind === "pgbouncer")
      rows.push({
        replicas: override.placement.length,
        settings: spec.settings,
      });
  }
  const valid = rows.filter(
    (row): row is NonNullable<typeof row> => row !== null,
  );
  return computeConnectionBudget({
    databases: desired.data.databases.length,
    roles: new Set(desired.data.databases.map((entry) => entry.ownerRole)).size,
    points: valid,
  });
}

export async function clusterNodeAddresses(
  db: Db,
  workspaceId: string,
  cluster: {
    desiredSpec: unknown;
  },
) {
  const desired = clusterDesired.safeParse(cluster.desiredSpec);
  if (!desired.success) return [];
  const ids = new Set<string>();
  for (const entry of desired.data.placement) ids.add(entry.serverId);
  for (const entry of desired.data.consensus) ids.add(entry.serverId);
  const servers = await db.server.findMany({
    where: { workspaceId, id: { in: [...ids] } },
    include: { sshConnection: { select: { address: true } } },
  });
  return servers
    .map((server) => server.sshConnection?.address)
    .filter((address): address is string => Boolean(address));
}

export async function resolvePoolUpstream(
  db: Db,
  workspaceId: string,
  point: {
    id: string;
    clusterId: string;
    cluster: { desiredSpec: unknown };
  },
  spec: Extract<z.infer<typeof accessDraft>, { kind: "pgbouncer" }>,
): Promise<{
  upstream: PoolUpstreamSnapshot | null;
  blockers: { code: string; message: string }[];
}> {
  const blocked = (code: string, message: string) => ({
    upstream: null,
    blockers: [{ code, message }],
  });
  if (spec.upstream.kind === "external") {
    const nodeAddresses = await clusterNodeAddresses(
      db,
      workspaceId,
      point.cluster,
    );
    if (nodeAddresses.includes(spec.upstream.host)) {
      return blocked(
        "E_PREFLIGHT_INVALID",
        "The external upstream points to a static cluster member. Use an HA endpoint that discovers the primary.",
      );
    }
    return {
      upstream: {
        kind: "external",
        host: spec.upstream.host,
        port: spec.upstream.port,
      },
      blockers: [],
    };
  }
  const upstream = await db.accessPoint.findFirst({
    where: {
      id: spec.upstream.accessPointId,
      workspaceId,
      NOT: { id: point.id },
    },
    include: { replicas: true },
  });
  if (!upstream) {
    return blocked(
      "E_PREFLIGHT_INVALID",
      "The upstream HAProxy access point was not found.",
    );
  }
  if (
    upstream.kind !== "haproxy" ||
    upstream.target !== "write" ||
    upstream.clusterId !== point.clusterId
  ) {
    return blocked(
      "E_UNSUPPORTED",
      "PgBouncer requires a write PostgreSQL HAProxy from the same cluster as upstream.",
    );
  }
  if (upstream.lifecycle !== "ready") {
    return blocked(
      "E_PREFLIGHT_INVALID",
      "Deploy the upstream HAProxy first with a TLS passthrough port for PgBouncer.",
    );
  }
  const replicas = upstream.replicas
    .filter(
      (replica) =>
        replica.status === "ready" &&
        typeof replica.poolPort === "number" &&
        replica.poolPort > 0,
    )
    .map((replica) => ({
      serverId: replica.serverId,
      address: replica.address,
      poolPort: replica.poolPort as number,
    }))
    .sort((left, right) => left.serverId.localeCompare(right.serverId));
  if (!replicas.length) {
    return blocked(
      "E_PREFLIGHT_INVALID",
      "The upstream HAProxy exposes no active PgBouncer passthrough port. Recreate it with a dedicated upstream port.",
    );
  }
  return {
    upstream: {
      kind: "access",
      accessPointId: upstream.id,
      generation: upstream.generation,
      replicas,
    },
    blockers: [],
  };
}

export function accessTransition(
  point: NonNullable<Awaited<ReturnType<typeof loadAccess>>>,
  intent: AccessIntent,
) {
  const spec = accessDraft.parse(point.spec);
  if (spec.kind === "haproxy") {
    const settings =
      intent.kind === "access.scale" && intent.desired.settings
        ? accessProxySettings.parse(intent.desired.settings)
        : spec.settings;
    return {
      spec: { ...spec, settings },
      placement: intent.kind === "access.scale" ? intent.desired.placement : [],
      settingsChanged:
        configurationHash(settings) !== configurationHash(spec.settings),
    };
  }
  if (spec.kind === "pgbouncer") {
    const settings =
      intent.kind === "access.scale" && intent.desired.settings
        ? pgbouncerSettings.parse(intent.desired.settings)
        : spec.settings;
    return {
      spec: { ...spec, settings },
      placement: intent.kind === "access.scale" ? intent.desired.placement : [],
      settingsChanged:
        configurationHash(settings) !== configurationHash(spec.settings),
    };
  }
  return { spec, placement: [] as string[], settingsChanged: false };
}

export async function previewAccess(
  db: Db,
  workspaceId: string,
  intent: AccessIntent,
) {
  const point = await loadAccess(db, workspaceId, intent.resourceId);
  if (!point) return null;
  const { spec, placement, settingsChanged } = accessTransition(point, intent);
  const blockingDetails: { code: string; message: string }[] = [];
  const block = (code: string, message: string) => {
    blockingDetails.push({ code, message });
  };
  const risks: string[] = [];
  if (
    point.lifecycle === "retired" ||
    point.generation !== intent.baseGeneration
  )
    block(
      "E_STALE_PLAN",
      "The access point changed or was removed. Refresh its page before preparing a new plan.",
    );
  const graph = await db.accessPoint.findMany({
    where: { workspaceId },
    select: { id: true, upstreamId: true },
  });
  try {
    validateAccessGraph(graph);
  } catch {
    block(
      "E_PREFLIGHT_INVALID",
      "A loop exists between access points. Fix their upstream configuration.",
    );
  }
  const cluster = clusterDesired.safeParse(point.cluster.desiredSpec);
  if (!cluster.success || point.cluster.status !== "ready")
    block(
      "E_PREFLIGHT_INVALID",
      `Cluster "${point.cluster.name}" must be active and properly configured.`,
    );
  if (spec.kind !== "pgbouncer" && point.upstreamId)
    block(
      "E_PREFLIGHT_INVALID",
      "This access point type cannot use another access point as upstream.",
    );
  const current = point.replicas;
  const removal =
    current.some((entry) => !placement.includes(entry.serverId)) ||
    intent.kind === "access.retire";
  const existing = new Map(current.map((entry) => [entry.serverId, entry]));
  const hosts = await db.server.findMany({
    where: { workspaceId, id: { in: placement } },
    include: { sshConnection: true },
  });
  const labels = new Map(
    current.map((entry) => [entry.serverId, entry.server.name]),
  );
  for (const host of hosts) labels.set(host.id, host.name);
  if (hosts.length !== placement.length)
    block(
      "E_NOT_FOUND",
      "One of the selected servers cannot be found. Check the placement.",
    );

  let poolUpstream: PoolUpstreamSnapshot | null = null;
  let budget = null as ReturnType<typeof computeConnectionBudget> | null;
  let hashFor = (_serverId: string): string | null => null;
  if (spec.kind === "haproxy") {
    const proxyHash = accessRevisionHash(
      spec.settings,
      point.cluster.generation,
    );
    hashFor = () => proxyHash;
  }
  if (spec.kind === "pgbouncer") {
    const resolved = await resolvePoolUpstream(db, workspaceId, point, spec);
    blockingDetails.push(...resolved.blockers);
    poolUpstream = resolved.upstream;
    if (cluster.success && cluster.data.engine === "pg" && poolUpstream) {
      const databases = cluster.data.databases;
      const snapshot = poolUpstream;
      hashFor = (serverId) => {
        const selected =
          snapshot.kind === "access"
            ? selectPoolEndpoint(serverId, snapshot)
            : selectExternalEndpoint(snapshot);
        if (!selected) return null;
        return poolRevisionHash({
          settings: spec.settings,
          clusterGeneration: point.cluster.generation,
          upstream: snapshot,
          selected,
          databases,
        });
      };
      budget = await poolBudgetFor(db, point, {
        id: point.id,
        spec,
        placement: intent.kind === "access.retire" ? [] : placement,
      });
      if (budget && !budget.sufficient) {
        block(
          "E_PREFLIGHT_INVALID",
          `Insufficient connection budget: ${budget.pooledMax} pool connections, ${budget.directReserve} direct and ${budget.adminReserve} reserved connections exceed max_connections=${budget.maxConnections}. Reduce defaultPoolSize/reservePoolSize or the number of replicas.`,
        );
      }
    }
  }

  const replacements = placement.filter((id) => {
    const replica = existing.get(id);
    const expectedHash = hashFor(id);
    return (
      replica?.status !== "ready" ||
      !expectedHash ||
      replica.configHash !== expectedHash
    );
  });
  const activeExposures = point.exposures.filter(
    (item) => item.kind !== "private" && item.status !== "retired",
  );
  const manualLbKinds = new Set(["tcp_lb", "dns_lb", "vip"]);
  const manualLbGate =
    removal &&
    !settingsChanged &&
    point.dependents.length === 0 &&
    activeExposures.length > 0 &&
    activeExposures.every(
      (item) =>
        manualLbKinds.has(item.kind) && item.loadBalancer?.mode === "manual",
    );
  if (settingsChanged || removal) {
    if (point.dependents.length > 0) {
      const names = point.dependents
        .map((dependent) => dependent.name)
        .join(", ");
      block(
        "E_CONFLICT",
        `Dependent access points: ${names}. Point them to another upstream or remove them before applying this plan.`,
      );
    }
    if (activeExposures.length > 0 && !manualLbGate) {
      const addresses = activeExposures
        .map((exposure) => exposure.hostname)
        .filter(Boolean);
      block(
        "E_CONFLICT",
        addresses.length > 0
          ? `Active exposures (${addresses.join(", ")}). Migrate them to another access point or remove them before applying this plan.`
          : "Exposures use this access point. Migrate or remove them before applying the plan.",
      );
    }
  }
  if (
    (spec.kind === "haproxy" || spec.kind === "pgbouncer") &&
    intent.kind === "access.scale"
  ) {
    if (!placement.length)
      block("E_PREFLIGHT_INVALID", "Select at least one proxy server.");
    if (cluster.success && cluster.data.engine !== "pg")
      block(
        "E_PREFLIGHT_INVALID",
        "This proxy type requires a PostgreSQL cluster.",
      );
    if (
      spec.kind === "haproxy" &&
      spec.target === "write" &&
      spec.settings.fallbackPrimary
    )
      block(
        "E_PREFLIGHT_INVALID",
        "Primary fallback is restricted to a read access point.",
      );
    if (
      spec.kind === "pgbouncer" &&
      cluster.success &&
      cluster.data.engine === "pg" &&
      poolUpstream
    ) {
      const selectedFor = (id: string) =>
        poolUpstream?.kind === "access"
          ? selectPoolEndpoint(id, poolUpstream)
          : selectExternalEndpoint(
              poolUpstream as Extract<
                PoolUpstreamSnapshot,
                { kind: "external" }
              >,
            );
      if (placement.some((id) => !selectedFor(id)))
        block(
          "E_PREFLIGHT_INVALID",
          "No PgBouncer upstream usable for at least one selected server.",
        );
    }
    const targetPorts =
      spec.kind === "haproxy" && spec.settings.poolPort
        ? [spec.settings.port, spec.settings.healthPort, spec.settings.poolPort]
        : [spec.settings.port, spec.settings.healthPort];
    if (
      current.some(
        (entry) =>
          entry.port !== spec.settings.port ||
          entry.healthPort !== spec.settings.healthPort ||
          (spec.kind === "haproxy" &&
            entry.poolPort !== (spec.settings.poolPort ?? null)),
      )
    ) {
      block(
        "E_UNSUPPORTED",
        "Create a second access point to migrate a deployed service's ports.",
      );
    }
    if (placement.length === 1)
      risks.push(
        "A single proxy is a single point of failure at the entry point.",
      );
    if (
      hosts.length > 1 &&
      new Set(hosts.map((host) => host.failureDomain)).size < hosts.length
    )
      risks.push("Proxies share a failure domain.");
    for (const host of hosts) {
      if (!host.sshConnection || !accessAddress(host.sshConnection.address))
        block(
          "E_PREFLIGHT_INVALID",
          `Server "${host.name}" must have an SSH address usable by the proxy.`,
        );
      if (!replacements.includes(host.id)) continue;
      for (const port of targetPorts) {
        const result = await servicePreflight(db, workspaceId, {
          resourceId: point.id,
          serverId: host.id,
          desired: { publishPort: port, bindIp: "0.0.0.0" },
          ignoreOwnReservations: true,
        });
        for (const issue of result.issues) {
          const own = existing.get(host.id);
          if (
            issue.code === "E_PORT_CONFLICT" &&
            issue.message.includes("listened") &&
            own &&
            [own.port, own.healthPort, own.poolPort].includes(port)
          )
            continue;
          block(issue.code, `${host.name} · ${issue.message}`);
        }
      }
    }
  } else if (
    placement.length ||
    (intent.kind === "access.scale" && intent.desired.settings)
  ) {
    block(
      "E_PREFLIGHT_INVALID",
      "This access point type uses cluster addresses and does not support proxy placement or settings.",
    );
  }
  if (intent.kind === "access.retire")
    risks.push(
      "After removal, applications must use another connection address.",
    );
  const desiredSpec = {
    intent: intent.desired,
    clusterGeneration: point.cluster.generation,
    ...(poolUpstream ? { upstream: poolUpstream } : {}),
  };
  const draft = accessTopologyPlan({
    desired: desiredSpec,
    placement,
    current,
    replacements,
    labels,
    risks: [...new Set(risks)],
    blockingChecks: [...new Set(blockingDetails.map(({ code }) => code))],
  });
  if (manualLbGate) {
    const configure = draft.steps.filter(
      (step) => step.actionKind === "configureAccessReplica",
    );
    const verify = draft.steps.filter(
      (step) => step.actionKind === "verifyAccessReplica",
    );
    const drain = draft.steps.filter(
      (step) => step.actionKind === "drainAccessReplica",
    );
    const gate = {
      id: "confirm-manual-lb",
      dependsOn: verify.map((step) => step.id),
      actionKind: "confirmManualLb",
      safetyClass: "reversible" as const,
    };
    const gatedDrain = drain.map((step) => ({
      ...step,
      dependsOn: [...step.dependsOn, gate.id],
    }));
    draft.steps = [
      ...configure,
      ...verify,
      gate,
      ...gatedDrain,
      {
        id: "finish",
        dependsOn: [...configure, ...verify, gate, ...gatedDrain].map(
          (step) => step.id,
        ),
        actionKind: "publishAccessTopology",
        safetyClass: "read",
      },
    ];
    draft.risks = [
      ...new Set([
        ...draft.risks,
        "Existing TCP load balancer: remove the old backends, confirm removal in the exposure, then resume the operation before draining.",
      ]),
    ];
  }
  return {
    point,
    spec,
    placement,
    hosts,
    desired: desiredSpec,
    upstream: poolUpstream,
    budget,
    blockingDetails,
    draft,
  };
}
