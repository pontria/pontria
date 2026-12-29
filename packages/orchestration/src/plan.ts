import { createHash } from "node:crypto";
import type {
  clusterApplyIntent,
  clusterConfigIntent,
  clusterReloadIntent,
  clusterRestartIntent,
  clusterSwitchoverIntent,
  serviceApplyIntent,
  serviceRemoveIntent,
} from "@ha-manager/contracts";
import {
  escapeServiceEnvValue,
  pgParameterTunables,
  pgTuningSchema,
  serviceSecretPlaceholder,
} from "@ha-manager/contracts";
import type { z } from "zod";

export type ServiceApplyIntent = z.infer<typeof serviceApplyIntent>;
export type ServiceRemoveIntent = z.infer<typeof serviceRemoveIntent>;
export type ClusterApplyIntent = z.infer<typeof clusterApplyIntent>;
export type ClusterSwitchoverIntent = z.infer<typeof clusterSwitchoverIntent>;
export type ClusterRestartIntent = z.infer<typeof clusterRestartIntent>;
export type ClusterConfigIntent = z.infer<typeof clusterConfigIntent>;
export type ClusterReloadIntent = z.infer<typeof clusterReloadIntent>;

export type PlanStep = {
  id: string;
  dependsOn: string[];
  actionKind: string;
  safetyClass:
    | "read"
    | "reversible"
    | "compensable"
    | "forward-only"
    | "destructive";
};

export type PlanDraft = {
  resourceKind: "deployment" | "accessPoint" | "cluster";
  desiredSpecHash: string;
  topologyDiff: { added: string[]; removedAfterDrain: string[] };
  steps: PlanStep[];
  risks: string[];
  blockingChecks: string[];
  requiredConfirmation: "none" | "approve" | "re-auth";
};

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));
  return `{${entries
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
    .join(",")}}`;
}

export function configurationHash(value: unknown): string {
  return `sha256:${createHash("sha256")
    .update(canonicalJson(value))
    .digest("hex")}`;
}

export function projectName(serviceId: string): string {
  return `ha-svc-${serviceId.replaceAll("-", "").slice(0, 12)}`;
}

export function remoteVolumeName(
  serviceId: string,
  volumeName: string,
): string {
  return `ha-${serviceId.replaceAll("-", "").slice(0, 12)}-${volumeName}`;
}

export function validateStepGraph(steps: PlanStep[]): void {
  const ids = new Set<string>();
  for (const step of steps) {
    if (ids.has(step.id)) throw new Error(`Duplicate plan step: ${step.id}`);
    ids.add(step.id);
  }
  const byId = new Map(steps.map((step) => [step.id, step]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(id: string) {
    if (visited.has(id)) return;
    if (visiting.has(id)) throw new Error("Plan step graph contains a cycle");
    const step = byId.get(id);
    if (!step) throw new Error(`Unknown plan dependency: ${id}`);
    visiting.add(id);
    for (const dependency of step.dependsOn) visit(dependency);
    visiting.delete(id);
    visited.add(id);
  }
  for (const step of steps) visit(step.id);
}

export function serviceApplyPlan(input: {
  intent: ServiceApplyIntent;
  existingName: string | null;
  existingForwarded?: boolean;
}): PlanDraft {
  const steps: PlanStep[] = [
    {
      id: "stage-config",
      dependsOn: [],
      actionKind: "stageConfig",
      safetyClass: "reversible",
    },
    {
      id: "validate-config",
      dependsOn: ["stage-config"],
      actionKind: "validateConfig",
      safetyClass: "read",
    },
    {
      id: "apply-service",
      dependsOn: ["validate-config"],
      actionKind: "applyService",
      safetyClass: "reversible",
    },
    {
      id: "verify-service",
      dependsOn: ["apply-service"],
      actionKind: "inspectService",
      safetyClass: "read",
    },
  ];
  validateStepGraph(steps);
  const name = input.existingName ?? input.intent.desired.name;
  const risks: string[] = [];
  if (input.intent.desired.publishPort !== null)
    risks.push("The published port is exposed on the chosen address.");
  if (input.intent.desired.bindIp === "0.0.0.0")
    risks.push(
      "The published port listens on all network interfaces of the host.",
    );
  if (input.intent.desired.volume)
    risks.push("The data volume is kept during removal.");
  if (input.intent.desired.env.length > 0)
    risks.push(
      "Non-secret environment variables are written to the host Compose file.",
    );
  if (input.intent.desired.secrets.length > 0)
    risks.push(
      "Secrets are encrypted in Pontria, transferred over SSH, and written to the host Compose file (mode 0600).",
    );
  if (input.intent.desired.pullPolicy === "missing")
    risks.push(
      "Docker Compose downloads the image on the host if it is missing.",
    );
  return {
    resourceKind: "deployment",
    desiredSpecHash: configurationHash(input.intent.desired),
    topologyDiff: {
      added: [name],
      removedAfterDrain: [],
    },
    steps,
    risks,
    blockingChecks: [],
    requiredConfirmation: "approve",
  };
}

export function serviceRemovePlan(input: {
  intent: ServiceRemoveIntent;
  existingName: string;
}): PlanDraft {
  const steps: PlanStep[] = [
    {
      id: "drain-service",
      dependsOn: [],
      actionKind: "drainService",
      safetyClass: "reversible",
    },
    {
      id: "release-port",
      dependsOn: ["drain-service"],
      actionKind: "releasePort",
      safetyClass: "reversible",
    },
  ];
  validateStepGraph(steps);
  return {
    resourceKind: "deployment",
    desiredSpecHash: configurationHash({
      remove: input.intent.resourceId,
      baseGeneration: input.intent.baseGeneration,
      name: input.existingName,
    }),
    topologyDiff: {
      added: [],
      removedAfterDrain: [input.existingName],
    },
    steps,
    risks: [
      "The service is stopped and removed from the node; volumes are kept.",
    ],
    blockingChecks: [],
    requiredConfirmation: "approve",
  };
}

export function buildComposeArtifact(input: {
  serviceId: string;
  name: string;
  desired: ServiceApplyIntent["desired"];
}): string {
  const { desired } = input;
  const project = projectName(input.serviceId);
  const lines = [
    `# Generated by HA Manager for ${input.name} (${input.serviceId})`,
    "services:",
    "  app:",
    `    image: ${JSON.stringify(desired.image)}`,
    `    pull_policy: ${JSON.stringify(desired.pullPolicy)}`,
    "    restart: unless-stopped",
  ];
  if (desired.publishPort !== null) {
    lines.push(
      "    ports:",
      `      - ${JSON.stringify(
        `${desired.bindIp}:${desired.publishPort}:${desired.containerPort}`,
      )}`,
    );
  }
  if (desired.env.length > 0 || desired.secrets.length > 0) {
    lines.push("    environment:");
    for (const entry of desired.env)
      lines.push(
        `      ${entry.key}: ${JSON.stringify(escapeServiceEnvValue(entry.value))}`,
      );
    for (const entry of desired.secrets)
      lines.push(
        `      ${entry.key}: ${JSON.stringify(serviceSecretPlaceholder(entry.secretId))}`,
      );
  }
  lines.push(
    "    labels:",
    `      ha-manager.service-id: ${JSON.stringify(input.serviceId)}`,
    `      ha-manager.project: ${JSON.stringify(project)}`,
  );
  if (desired.volume) {
    lines.push(
      "    volumes:",
      `      - ${JSON.stringify(`${desired.volume.name}:${desired.volume.mountPath}`)}`,
    );
    lines.push(
      "volumes:",
      `  ${desired.volume.name}:`,
      `    name: ${JSON.stringify(remoteVolumeName(input.serviceId, desired.volume.name))}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

export function clusterApplyPlan(input: {
  intent: ClusterApplyIntent;
  existingName: string | null;
}): PlanDraft {
  const servers = [
    ...new Set([
      ...input.intent.desired.placement.map((member) => member.serverId),
      ...input.intent.desired.consensus.map((member) => member.serverId),
    ]),
  ];
  const steps: PlanStep[] = [];
  for (const serverId of servers) {
    steps.push({
      id: `stage:${serverId}`,
      dependsOn: [],
      actionKind: "clusterStage",
      safetyClass: "reversible",
    });
    steps.push({
      id: `validate:${serverId}`,
      dependsOn: [`stage:${serverId}`],
      actionKind: "clusterValidate",
      safetyClass: "read",
    });
  }
  let previousApply: string | null = null;
  for (const serverId of servers) {
    const applyId = `apply:${serverId}`;
    steps.push({
      id: applyId,
      dependsOn: [
        `validate:${serverId}`,
        ...(previousApply ? [previousApply] : []),
      ],
      actionKind: "clusterApply",
      safetyClass: "reversible",
    });
    previousApply = applyId;
  }
  const applySteps = servers.map((serverId) => `apply:${serverId}`);
  steps.push({
    id: "observe:cluster",
    dependsOn: applySteps,
    actionKind: "clusterObserve",
    safetyClass: "read",
  });
  const desired = input.intent.desired;
  const risks: string[] = [];
  if (desired.engine === "pg") {
    steps.push({
      id: "provision:databases",
      dependsOn: ["observe:cluster"],
      actionKind: "clusterProvision",
      safetyClass: "reversible",
    });
    risks.push(
      "PostgreSQL and etcd volumes are kept; no replay runs initdb on an existing volume.",
    );
    const replication = desired.replication;
    if (replication.mode === "asynchronous")
      risks.push(
        "Available profile: acknowledged writes may be lost during failover.",
      );
    else if (replication.strict)
      risks.push(
        "Strict durability profile: writes may block without an eligible synchronous standby.",
      );
    else
      risks.push(
        "Balanced profile: Patroni may fall back to asynchronous without an eligible synchronous standby.",
      );
    if (desired.fencing.watchdogMode === "required")
      risks.push(
        "Watchdog required: profile not certified without dedicated hardware validation.",
      );
    else
      risks.push(
        "Watchdog auto/off: no split-brain certification through hardware fencing.",
      );
    risks.push(
      "TLS and SCRAM are enabled; SQL access remains limited to the private network.",
    );
  } else {
    risks.push(
      "Redis replication is asynchronous: acknowledged writes may be lost during failover; no RPO 0 guarantee is made.",
    );
    risks.push(
      "Sentinel quorum and min-replicas-to-write reduce the risk of isolated writes without providing data consensus.",
    );
    if (desired.evictionPolicy === "noeviction")
      risks.push(
        "noeviction policy: writes may fail at the maxmemory limit; this protects queues without guaranteeing availability.",
      );
    else
      risks.push(
        `Eviction policy ${desired.evictionPolicy} : keys may be evicted under memory pressure.`,
      );
    risks.push(
      "TLS, client/replica/Sentinel ACLs, and persistent volumes are enabled; ports remain on the private network.",
    );
  }
  validateStepGraph(steps);
  return {
    resourceKind: "cluster",
    desiredSpecHash: configurationHash(desired),
    topologyDiff: {
      added: [input.existingName ?? desired.name],
      removedAfterDrain: [],
    },
    steps,
    risks,
    blockingChecks: [],
    requiredConfirmation: "approve",
  };
}

export function restartParametersRequiringReload(
  previousTuning: unknown,
  desired: ClusterConfigIntent["desired"],
): string[] {
  if (desired.engine !== "pg") return [];
  const parsed = pgTuningSchema.safeParse(desired.tuning);
  if (!parsed.success) return [];
  const previous =
    previousTuning && typeof previousTuning === "object"
      ? ((
          previousTuning as {
            postgresql?: { parameters?: Record<string, unknown> };
          }
        ).postgresql?.parameters ?? {})
      : {};
  const next = parsed.data.postgresql?.parameters ?? {};
  return Object.entries(pgParameterTunables)
    .filter(([name, meta]) => {
      if (!meta.restart) return false;
      const before = previous[name];
      const after = (next as Record<string, unknown>)[name];
      return before !== after;
    })
    .map(([name]) => name);
}

export function clusterConfigPlan(input: {
  intent: ClusterConfigIntent;
  previousTuning?: unknown;
}): PlanDraft {
  const steps: PlanStep[] = [
    {
      id: "config:cluster",
      dependsOn: [],
      actionKind: "clusterConfig",
      safetyClass: "reversible",
    },
    {
      id: "observe:cluster",
      dependsOn: ["config:cluster"],
      actionKind: "clusterObserve",
      safetyClass: "read",
    },
  ];
  validateStepGraph(steps);
  const desired = input.intent.desired;
  const restartParameters = restartParametersRequiringReload(
    input.previousTuning,
    desired,
  );
  const risks: string[] = [
    "Custom settings are validated then applied; secrets, ports, TLS, replication, and volumes remain managed by the platform.",
  ];
  if (desired.engine === "pg") {
    risks.push(
      "PostgreSQL: dynamic configuration is updated through the Patroni API then reloaded on all members (SIGHUP); no restart is triggered automatically.",
    );
    if (restartParameters.length > 0)
      risks.push(
        `Settings requiring a PostgreSQL restart: ${restartParameters.join(", ")}. Use "Restart a member" after applying to activate them.`,
      );
  } else {
    risks.push(
      "Redis: settings are applied live on each data node (CONFIG SET then CONFIG REWRITE) and on each Sentinel (SENTINEL SET then FLUSHCONFIG).",
    );
  }
  return {
    resourceKind: "cluster",
    desiredSpecHash: configurationHash(desired),
    topologyDiff: { added: [], removedAfterDrain: [] },
    steps,
    risks,
    blockingChecks: [],
    requiredConfirmation: "approve",
  };
}

export function clusterReloadPlan(input: {
  intent: ClusterReloadIntent;
}): PlanDraft {
  const steps: PlanStep[] = [
    {
      id: "reload:cluster",
      dependsOn: [],
      actionKind: "clusterReload",
      safetyClass: "reversible",
    },
    {
      id: "observe:cluster",
      dependsOn: ["reload:cluster"],
      actionKind: "clusterObserve",
      safetyClass: "read",
    },
  ];
  validateStepGraph(steps);
  return {
    resourceKind: "cluster",
    desiredSpecHash: configurationHash({
      reload: true,
      baseGeneration: input.intent.baseGeneration,
    }),
    topologyDiff: { added: [], removedAfterDrain: [] },
    steps,
    risks: [
      "Reload the PostgreSQL configuration on all members through the Patroni API (SIGHUP); no outage is caused.",
    ],
    blockingChecks: [],
    requiredConfirmation: "approve",
  };
}

export function clusterSwitchoverPlan(input: {
  intent: ClusterSwitchoverIntent;
  leaderName: string;
}): PlanDraft {
  const target = input.intent.desired.targetMember;
  const steps: PlanStep[] = [
    {
      id: `switchover:${target}`,
      dependsOn: [],
      actionKind: "clusterSwitchover",
      safetyClass: "reversible",
    },
    {
      id: "observe:cluster",
      dependsOn: [`switchover:${target}`],
      actionKind: "clusterObserve",
      safetyClass: "read",
    },
  ];
  validateStepGraph(steps);
  return {
    resourceKind: "cluster",
    desiredSpecHash: configurationHash({
      switchover: target,
      leader: input.leaderName,
      baseGeneration: input.intent.baseGeneration,
    }),
    topologyDiff: { added: [], removedAfterDrain: [] },
    steps,
    risks: [
      `Planned switchover from ${input.leaderName} to ${target} via the native Patroni API.`,
      "No forced promotion: a failed switchover lets Patroni apply its native policy.",
    ],
    blockingChecks: [],
    requiredConfirmation: "approve",
  };
}

export function clusterRestartPlan(input: {
  intent: ClusterRestartIntent;
  leaderName: string;
}): PlanDraft {
  const target = input.intent.desired.targetMember;
  const steps: PlanStep[] = [
    {
      id: `restart:${target}`,
      dependsOn: [],
      actionKind: "clusterRestart",
      safetyClass: "compensable",
    },
    {
      id: "observe:cluster",
      dependsOn: [`restart:${target}`],
      actionKind: "clusterObserve",
      safetyClass: "read",
    },
  ];
  validateStepGraph(steps);
  return {
    resourceKind: "cluster",
    desiredSpecHash: configurationHash({
      restart: target,
      baseGeneration: input.intent.baseGeneration,
    }),
    topologyDiff: { added: [], removedAfterDrain: [] },
    steps,
    risks: [
      `Controlled restart of member ${target} via the Patroni API.`,
      target === input.leaderName
        ? "The target is the current primary: Patroni may trigger a switchover."
        : "The target member is a replica; check lag before the operation.",
    ],
    blockingChecks: [],
    requiredConfirmation: "approve",
  };
}

export function clusterProjectName(
  clusterId: string,
  engine: "pg" | "redis" = "pg",
): string {
  return `${engine === "redis" ? "ha-rd" : "ha-pg"}-${clusterId.replaceAll("-", "").slice(0, 12)}`;
}

export function clusterVolumeName(
  clusterId: string,
  memberName: string,
  role: "pgdata" | "etcd" | "data" | "sentinel",
  engine: "pg" | "redis" = "pg",
): string {
  return `${clusterProjectName(clusterId, engine)}-${memberName}-${role}`;
}

export function accessTopologyPlan(input: {
  desired: unknown;
  placement: string[];
  current: { serverId: string; address: string }[];
  replacements: string[];
  labels: Map<string, string>;
  risks: string[];
  blockingChecks: string[];
}): PlanDraft {
  const desired = new Set(input.placement);
  const previous = new Set(input.current.map((entry) => entry.serverId));
  const removed = input.current.filter((entry) => !desired.has(entry.serverId));
  const configure = input.replacements.map(
    (id): PlanStep => ({
      id: `configure:${id}`,
      dependsOn: [],
      actionKind: "configureAccessReplica",
      safetyClass: "reversible",
    }),
  );
  const verify = input.placement.map(
    (id): PlanStep => ({
      id: `verify:${id}`,
      dependsOn: input.replacements.includes(id) ? [`configure:${id}`] : [],
      actionKind: "verifyAccessReplica",
      safetyClass: "read",
    }),
  );
  const drain = removed.map(
    ({ serverId }): PlanStep => ({
      id: `drain:${serverId}`,
      dependsOn: verify.map((step) => step.id),
      actionKind: "drainAccessReplica",
      safetyClass: "reversible",
    }),
  );
  const steps = [...configure, ...verify, ...drain];
  steps.push({
    id: "finish",
    dependsOn: steps.map((step) => step.id),
    actionKind: "publishAccessTopology",
    safetyClass: "read",
  });
  validateStepGraph(steps);
  return {
    resourceKind: "accessPoint",
    desiredSpecHash: configurationHash(input.desired),
    topologyDiff: {
      added: input.placement
        .filter((id) => !previous.has(id))
        .map((id) => input.labels.get(id) ?? id),
      removedAfterDrain: removed.map(
        ({ serverId, address }) => input.labels.get(serverId) ?? address,
      ),
    },
    steps,
    blockingChecks: input.blockingChecks,
    risks: input.risks,
    requiredConfirmation: "approve",
  };
}

export function validateAccessGraph(
  nodes: { id: string; upstreamId: string | null }[],
) {
  validateStepGraph(
    nodes.map(({ id, upstreamId }) => ({
      id,
      dependsOn: upstreamId ? [upstreamId] : [],
      actionKind: "read",
      safetyClass: "read",
    })),
  );
}
