import { randomUUID } from "node:crypto";
import { BlockList, isIP } from "node:net";
import {
  applyPlan,
  clusterDesired,
  deploymentTemplateCatalog,
  type deploymentView,
  deploymentVolumePurgeRequest,
  deploymentVolumePurgeView,
  networkDraft,
  networkPatch,
  networkType,
  planIntent,
  serviceDesired,
} from "@ha-manager/contracts";
import { database, Prisma, resolveSecret } from "@ha-manager/db";
import {
  buildComposeArtifact,
  clusterApplyPlan,
  clusterConfigPlan,
  clusterProjectName,
  clusterReloadPlan,
  clusterRestartPlan,
  clusterSwitchoverPlan,
  clusterVolumeName,
  configurationHash,
  type PlanDraft,
  remoteVolumeName,
  serviceApplyPlan,
  serviceRemovePlan,
  validateStepGraph,
} from "@ha-manager/orchestration";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { previewAccess } from "./access-shared";
import { type Environment, fail, requirePermission } from "./api";
import {
  extendClusterPki,
  generateClusterCredentials,
  generateClusterPki,
  generateRedisCredentials,
} from "./cluster-crypto";
import {
  clusterLeaderName,
  clusterNodeIdentities,
  clusterPlacementChangeIssues,
  clusterPorts,
  clusterPreflight,
  clusterServerIds,
  loadCluster,
} from "./cluster-shared";
import {
  findDeploymentTemplate,
  parseTemplatePlanRequest,
  prepareTemplateDeployment,
} from "./deployment-templates";
import {
  hostPrerequisites,
  parseDesiredSpec,
  parseObserved,
  servicePreflight,
} from "./deployments";

const uuid = z.uuid();
const planStepSchema = z.array(
  z.object({
    id: z.string().min(1),
    dependsOn: z.array(z.string()),
    actionKind: z.string().min(1),
    safetyClass: z.enum([
      "read",
      "reversible",
      "compensable",
      "forward-only",
      "destructive",
    ]),
  }),
);
const lastErrorSchema = z.object({ code: z.string(), message: z.string() });
const activeOperationStates = [
  "queued",
  "running",
  "blocked",
  "waiting_connection",
  "waiting_operator",
];
const terminalStates = ["succeeded", "failed", "canceled"];
type Db = Awaited<ReturnType<typeof database>>;
type Transaction = Parameters<Parameters<Db["$transaction"]>[0]>[0];
type PlanRecord = NonNullable<Awaited<ReturnType<Db["plan"]["findFirst"]>>>;
type ServiceRecord = NonNullable<
  Awaited<ReturnType<Db["serviceInstance"]["findFirst"]>>
>;

class ApiFailure extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 412 | 422,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function json<T>(value: T) {
  return JSON.parse(JSON.stringify(value));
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

function networkDto(network: {
  id: string;
  name: string;
  type: string;
  cidr: string;
  allowedEndpoints: unknown;
  createdAt: Date;
  updatedAt: Date;
  _count?: { servers: number };
}) {
  const endpoints = z.array(z.string()).safeParse(network.allowedEndpoints);
  const type = networkType.safeParse(network.type);
  return {
    id: network.id,
    name: network.name,
    type: type.success ? type.data : ("existing" as const),
    cidr: network.cidr,
    allowedEndpoints: endpoints.success ? endpoints.data : [],
    serverCount: network._count?.servers ?? 0,
    createdAt: network.createdAt.toISOString(),
    updatedAt: network.updatedAt.toISOString(),
  };
}

type DeploymentServiceRecord = ServiceRecord & {
  server: { name: string };
  volumes: {
    id: string;
    serverId: string;
    name: string;
    mountPath: string;
    dataPath: string;
    lifecycle: string;
    server: { name: string };
  }[];
};

const deploymentVolumesInclude = {
  volumes: {
    orderBy: { name: "asc" as const },
    select: {
      id: true,
      serverId: true,
      name: true,
      mountPath: true,
      dataPath: true,
      lifecycle: true,
      server: { select: { name: true } },
    },
  },
} as const;

function deploymentDto(
  service: DeploymentServiceRecord,
): z.infer<typeof deploymentView> {
  const desired = serviceDesired.parse(service.desiredSpec);
  const statusSchema = z.enum([
    "draft",
    "provisioning",
    "ready",
    "degraded",
    "unreachable",
    "failed",
    "deleting",
    "deleted",
  ]);
  const healthSchema = z.enum(["healthy", "degraded", "unhealthy", "unknown"]);
  const observed = parseObserved(service.observed);
  const instances = observed?.container
    ? [String(observed.container).slice(0, 12)]
    : [];
  const status = statusSchema.safeParse(service.status);
  const health = healthSchema.safeParse(service.health);
  return {
    id: service.id,
    name: service.name,
    kind: "stateless",
    serverId: service.serverId,
    serverName: service.server.name,
    generation: service.generation,
    observedGeneration: service.observedGeneration,
    status: status.success ? status.data : "draft",
    health: health.success ? health.data : "unknown",
    desiredSpec: desired,
    desiredSpecHash: service.desiredSpecHash,
    configRevision: service.configRevision,
    observed,
    instances,
    volumes: service.volumes.map((volume) => ({
      id: volume.id,
      serverId: volume.serverId,
      serverName: volume.server.name,
      name: volume.name,
      mountPath: volume.mountPath,
      dataPath: volume.dataPath,
      lifecycle: volume.lifecycle,
    })),
    createdAt: service.createdAt.toISOString(),
    updatedAt: service.updatedAt.toISOString(),
  };
}

type ServiceVolumePurgeRecord = NonNullable<
  Awaited<ReturnType<Db["serviceVolumePurge"]["findFirst"]>>
>;

async function deploymentVolumePurgeDto(
  db: Db,
  request: ServiceVolumePurgeRecord,
) {
  const volumes = z
    .array(z.strictObject({ serverId: uuid, name: z.string() }))
    .parse(request.volumes);
  const serverIds = [...new Set(volumes.map((entry) => entry.serverId))];
  const [servers, rows, result] = await Promise.all([
    db.server.findMany({
      where: { id: { in: serverIds } },
      select: { id: true, name: true },
    }),
    db.volume.findMany({
      where: {
        workspaceId: request.workspaceId,
        OR: volumes.map((entry) => ({
          serverId: entry.serverId,
          name: entry.name,
        })),
      },
      select: { serverId: true, name: true, lifecycle: true },
    }),
    Promise.resolve(
      z.record(z.string(), z.unknown()).safeParse(request.result ?? null),
    ),
  ]);
  const serverNames = new Map(
    servers.map((server) => [server.id, server.name]),
  );
  const lifecycles = new Map(
    rows.map((row) => [`${row.serverId}:${row.name}`, row.lifecycle]),
  );
  return deploymentVolumePurgeView.parse({
    id: request.id,
    deploymentId: request.serviceInstanceId,
    status: request.status,
    reason: request.reason,
    volumes: volumes.map((entry) => ({
      serverId: entry.serverId,
      serverName: serverNames.get(entry.serverId) ?? entry.serverId,
      name: entry.name,
      lifecycle: lifecycles.get(`${entry.serverId}:${entry.name}`) ?? "retain",
    })),
    requestedBy: request.requestedBy,
    result: result.success ? result.data : null,
    error: request.error,
    startedAt: request.startedAt?.toISOString() ?? null,
    finishedAt: request.finishedAt?.toISOString() ?? null,
    createdAt: request.createdAt.toISOString(),
    updatedAt: request.updatedAt.toISOString(),
  });
}

const storedBlockingCheck = z.union([
  z.string(),
  z.strictObject({ code: z.string(), message: z.string() }),
]);

function parseStoredBlockingChecks(value: unknown) {
  const raw = z.array(storedBlockingCheck).parse(value);
  const details: { code: string; message: string }[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry === "string") continue;
    const key = `${entry.code}\u0000${entry.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    details.push({ code: entry.code, message: entry.message });
  }
  const codes = [
    ...new Set(
      raw.map((entry) => (typeof entry === "string" ? entry : entry.code)),
    ),
  ];
  const detailedCodes = new Set(details.map((entry) => entry.code));
  const checks = [
    ...codes.filter((code) => !detailedCodes.has(code)),
    ...codes.filter((code) => detailedCodes.has(code)),
  ];
  return { checks, details };
}

function planDto(plan: PlanRecord) {
  const steps = planStepSchema.parse(plan.steps);
  const diff = z
    .object({
      added: z.array(z.string()),
      removedAfterDrain: z.array(z.string()),
    })
    .parse(plan.topologyDiff);
  const risks = z.array(z.string()).parse(plan.risks);
  const parsedChecks = parseStoredBlockingChecks(plan.blockingChecks);
  const checks = parsedChecks.checks;
  const details = parsedChecks.details;
  const confirmation = z
    .enum(["none", "approve", "re-auth"])
    .parse(plan.requiredConfirmation);
  return {
    planId: plan.id,
    resourceId: plan.resourceId,
    baseGeneration: plan.baseGeneration,
    expiresAt: plan.expiresAt.toISOString(),
    specHash: plan.desiredSpecHash,
    topologyDiff: diff,
    steps,
    risks,
    blockingChecks: checks,
    ...(details.length > 0 ? { blockingDetails: details } : {}),
    requiredConfirmation: confirmation,
  };
}

function operationDto(
  operation: {
    id: string;
    planId: string | null;
    kind: string;
    state: string;
    resourceKind: string | null;
    resourceId: string | null;
    resourceGeneration: number;
    cancelRequested: boolean;
    errorCode: string | null;
    errorMessage: string | null;
    createdAt: Date;
    startedAt: Date | null;
    finishedAt: Date | null;
    steps: {
      stableKey: string;
      state: string;
      action: string;
      attempt: number;
      dependsOn: unknown;
      remoteActionId: string | null;
      lastError: unknown;
    }[];
  },
  requestId: string,
) {
  return {
    id: operation.id,
    planId: operation.planId ?? operation.id,
    kind: operation.kind,
    state: operation.state,
    ...(operation.resourceKind ? { resourceKind: operation.resourceKind } : {}),
    ...(operation.resourceId ? { resourceId: operation.resourceId } : {}),
    resourceGeneration: operation.resourceGeneration,
    cancelRequested: operation.cancelRequested,
    ...(operation.errorCode ? { errorCode: operation.errorCode } : {}),
    ...(operation.errorMessage ? { errorMessage: operation.errorMessage } : {}),
    createdAt: operation.createdAt.toISOString(),
    startedAt: operation.startedAt?.toISOString() ?? null,
    finishedAt: operation.finishedAt?.toISOString() ?? null,
    steps: operation.steps.map((step) => {
      const parsedError = lastErrorSchema.safeParse(step.lastError);
      const dependsOn = z.array(z.string()).safeParse(step.dependsOn);
      return {
        id: step.stableKey,
        state: step.state,
        actionKind: step.action,
        attempt: step.attempt,
        dependsOn: dependsOn.success ? dependsOn.data : [],
        remoteActionId: step.remoteActionId,
        ...(parsedError.success
          ? {
              error: {
                code: parsedError.data.code,
                message: parsedError.data.message,
                requestId,
              },
            }
          : {}),
      };
    }),
  };
}

function desiredWithoutTuning(desired: unknown) {
  if (!desired || typeof desired !== "object" || Array.isArray(desired))
    return desired;
  const copy = { ...(desired as Record<string, unknown>) };
  delete copy.tuning;
  return copy;
}

async function createPlan(
  c: Context<Environment>,
  body: unknown,
  idempotencyKey: string,
) {
  const parsed = planIntent.safeParse(body);
  if (!parsed.success)
    return fail(
      c,
      400,
      "E_INVALID_REQUEST",
      "Check the intent, resource, and generation.",
    );
  const intent = parsed.data;
  if (
    (intent.kind === "access.scale" || intent.kind === "access.retire") &&
    c.get("actor").role !== "admin"
  )
    return fail(
      c,
      403,
      "E_FORBIDDEN",
      "Managing access points is restricted to administrators.",
    );

  const db = await database();
  const actor = c.get("actor");
  const requestHash = configurationHash(intent);
  const existing = await db.plan.findUnique({
    where: {
      workspaceId_idempotencyKey: {
        workspaceId: actor.workspaceId,
        idempotencyKey,
      },
    },
  });
  if (existing) {
    if (existing.requestHash !== requestHash)
      return fail(
        c,
        409,
        "E_CONFLICT",
        "This idempotency key has already been used with another request.",
      );
    return c.json(planDto(existing), 201);
  }
  let draft: PlanDraft;
  let desiredSpec: unknown = intent;
  let desiredSpecHash: string;
  let blockingChecks: string[] = [];
  let blockingDetails: { code: string; message: string }[] = [];
  if (intent.kind === "service.apply") {
    const service = await db.serviceInstance.findFirst({
      where: { id: intent.resourceId, workspaceId: actor.workspaceId },
    });
    if (service?.status === "deleted")
      return fail(c, 409, "E_CONFLICT", "This service has been removed.");
    const expectedGeneration = service?.generation ?? 1;
    if (intent.baseGeneration !== expectedGeneration)
      return fail(
        c,
        412,
        "E_STALE_PLAN",
        "The service generation has changed. Create a new plan.",
      );
    const duplicate = await db.serviceInstance.findFirst({
      where: {
        workspaceId: actor.workspaceId,
        name: intent.desired.name,
      },
    });
    if (duplicate && duplicate.id !== intent.resourceId)
      return fail(
        c,
        409,
        "E_CONFLICT",
        "This deployment name is already in use.",
      );
    const server = await db.server.findFirst({
      where: { id: intent.desired.serverId, workspaceId: actor.workspaceId },
      select: { id: true },
    });
    if (!server)
      return fail(
        c,
        422,
        "E_PREFLIGHT_INVALID",
        "Select a server from this workspace.",
      );
    if (intent.desired.template) {
      const template = findDeploymentTemplate(intent.desired.template.id);
      if (
        !template ||
        template.version !== intent.desired.template.version ||
        template.image !== intent.desired.image ||
        template.containerPort !== intent.desired.containerPort ||
        template.pullPolicy !== intent.desired.pullPolicy ||
        (template.volume?.name ?? null) !==
          (intent.desired.volume?.name ?? null) ||
        (template.volume?.mountPath ?? null) !==
          (intent.desired.volume?.mountPath ?? null)
      )
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "The deployment template does not match the specification.",
        );
      const allowedEnv = new Set(
        template.env.filter((field) => !field.secret).map((field) => field.key),
      );
      const allowedSecrets = new Set(
        template.env.filter((field) => field.secret).map((field) => field.key),
      );
      if (
        intent.desired.env.some((entry) => !allowedEnv.has(entry.key)) ||
        intent.desired.secrets.some((entry) => !allowedSecrets.has(entry.key))
      )
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "Unknown variable or secret for this template.",
        );
    }
    if (intent.desired.secrets.length > 0) {
      if (!intent.desired.template)
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "Deployment secrets are restricted to templates.",
        );
      const secretIds = [
        ...new Set(intent.desired.secrets.map((entry) => entry.secretId)),
      ];
      const secrets = await db.secret.findMany({
        where: { workspaceId: actor.workspaceId, id: { in: secretIds } },
        select: { id: true, kind: true },
      });
      const kinds = new Map(
        secrets.map((entry) => [entry.id, entry.kind] as const),
      );
      if (
        secretIds.some(
          (secretId) =>
            !kinds
              .get(secretId)
              ?.startsWith(`deployment-env:${intent.desired.template?.id}:`),
        )
      )
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "A deployment secret is missing or invalid for this template.",
        );
      if (
        intent.desired.secrets.some(
          (entry) =>
            kinds.get(entry.secretId) !==
            `deployment-env:${intent.desired.template?.id}:${entry.key}`,
        )
      )
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "A deployment secret does not match its variable.",
        );
    }
    const preflight = await servicePreflight(db, actor.workspaceId, {
      resourceId: intent.resourceId,
      serverId: intent.desired.serverId,
      desired: intent.desired,
      ignoreOwnReservations: true,
    });
    blockingChecks = [...new Set(preflight.issues.map((issue) => issue.code))];
    blockingDetails = preflight.issues.map((issue) => ({
      code: issue.code,
      message: issue.message,
    }));
    draft = serviceApplyPlan({
      intent,
      existingName: service?.name ?? null,
    });
    draft.blockingChecks = blockingChecks;
    desiredSpec = intent.desired;
    desiredSpecHash = draft.desiredSpecHash;
  } else if (intent.kind === "service.remove") {
    const service = await db.serviceInstance.findFirst({
      where: { id: intent.resourceId, workspaceId: actor.workspaceId },
    });
    if (!service) return fail(c, 404, "E_NOT_FOUND", "Deployment not found.");
    if (service.generation !== intent.baseGeneration)
      return fail(
        c,
        412,
        "E_STALE_PLAN",
        "The service generation has changed. Create a new plan.",
      );
    const preflight = await hostPrerequisites(
      db,
      actor.workspaceId,
      service.serverId,
    );
    blockingChecks = [...new Set(preflight.issues.map((issue) => issue.code))];
    blockingDetails = preflight.issues.map((issue) => ({
      code: issue.code,
      message: issue.message,
    }));
    draft = serviceRemovePlan({ intent, existingName: service.name });
    draft.blockingChecks = blockingChecks;
    desiredSpec = { kind: "service.remove", resourceId: intent.resourceId };
    desiredSpecHash = draft.desiredSpecHash;
  } else if (intent.kind === "cluster.apply") {
    const cluster = await db.cluster.findFirst({
      where: { id: intent.resourceId, workspaceId: actor.workspaceId },
    });
    if (cluster && cluster.generation !== intent.baseGeneration)
      return fail(
        c,
        412,
        "E_STALE_PLAN",
        "The cluster generation has changed. Create a new plan.",
      );
    if (!cluster && intent.baseGeneration !== 1)
      return fail(
        c,
        412,
        "E_STALE_PLAN",
        "A new cluster requires generation 1.",
      );
    const duplicate = await db.cluster.findFirst({
      where: {
        workspaceId: actor.workspaceId,
        name: intent.desired.name,
        status: { not: "deleted" },
      },
    });
    if (duplicate && duplicate.id !== intent.resourceId)
      return fail(c, 409, "E_CONFLICT", "This cluster name is already in use.");
    const placement = cluster
      ? await clusterPlacementChangeIssues(
          db,
          actor.workspaceId,
          cluster,
          intent.desired,
        )
      : { issues: [], changed: false };
    const preflight = await clusterPreflight(db, actor.workspaceId, {
      resourceId: intent.resourceId,
      desired: intent.desired,
      existing: cluster
        ? { id: cluster.id, observedGeneration: cluster.observedGeneration }
        : null,
    });
    const clusterIssues = [...placement.issues, ...preflight.issues];
    blockingChecks = [...new Set(clusterIssues.map((issue) => issue.code))];
    blockingDetails = clusterIssues.map((issue) => ({
      code: issue.code,
      message: issue.message,
    }));
    draft = clusterApplyPlan({
      intent,
      existingName: cluster?.name ?? null,
    });
    draft.blockingChecks = blockingChecks;
    if (preflight.warnings.length) draft.risks.push(...preflight.warnings);
    if (placement.issues.length)
      draft.risks.push(...placement.issues.map((issue) => issue.message));
    if (placement.changed)
      draft.risks.push(
        "Data placement change: one step at a time, removed member volumes kept, no initdb replay.",
      );
    desiredSpec = intent.desired;
    desiredSpecHash = draft.desiredSpecHash;
  } else if (intent.kind === "cluster.config") {
    const cluster = await db.cluster.findFirst({
      where: { id: intent.resourceId, workspaceId: actor.workspaceId },
    });
    if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
    if (cluster.generation !== intent.baseGeneration)
      return fail(
        c,
        412,
        "E_STALE_PLAN",
        "The cluster generation has changed. Create a new plan.",
      );
    if (cluster.engine !== intent.desired.engine)
      return fail(
        c,
        422,
        "E_CONFLICT",
        "The cluster engine does not match the plan.",
      );
    const existingDesired = clusterDesired.safeParse(cluster.desiredSpec);
    if (!existingDesired.success)
      return fail(
        c,
        400,
        "E_INVALID_REQUEST",
        "Missing cluster specification.",
      );
    if (
      configurationHash(desiredWithoutTuning(existingDesired.data)) !==
      configurationHash(desiredWithoutTuning(intent.desired))
    )
      return fail(
        c,
        422,
        "E_INVALID_REQUEST",
        "Only custom settings can be changed from the configuration.",
      );
    draft = clusterConfigPlan({
      intent,
      previousTuning: existingDesired.data.tuning,
    });
    desiredSpec = intent.desired;
    desiredSpecHash = draft.desiredSpecHash;
  } else if (intent.kind === "cluster.reload") {
    const cluster = await db.cluster.findFirst({
      where: { id: intent.resourceId, workspaceId: actor.workspaceId },
    });
    if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
    if (cluster.generation !== intent.baseGeneration)
      return fail(
        c,
        412,
        "E_STALE_PLAN",
        "The cluster generation has changed. Create a new plan.",
      );
    if (cluster.engine !== "pg")
      return fail(
        c,
        422,
        "E_UNSUPPORTED",
        "Configuration reload is PostgreSQL-only.",
      );
    draft = clusterReloadPlan({ intent });
    desiredSpec = {};
    desiredSpecHash = draft.desiredSpecHash;
  } else if (
    intent.kind === "cluster.switchover" ||
    intent.kind === "cluster.restart"
  ) {
    const cluster = await loadCluster(db, actor.workspaceId, intent.resourceId);
    if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
    if (cluster.generation !== intent.baseGeneration)
      return fail(
        c,
        412,
        "E_STALE_PLAN",
        "The cluster generation has changed. Create a new plan.",
      );
    const parsedDesired = clusterDesired.safeParse(cluster.desiredSpec);
    if (!parsedDesired.success)
      return fail(
        c,
        400,
        "E_INVALID_REQUEST",
        "Missing cluster specification.",
      );
    if (
      intent.kind === "cluster.restart" &&
      parsedDesired.data.engine === "redis"
    )
      return fail(
        c,
        422,
        "E_UNSUPPORTED",
        "Manual Redis restart belongs to the inspected Sentinel recovery.",
      );
    const target = cluster.members.find(
      (member) => member.stableMemberName === intent.desired.targetMember,
    );
    if (!target)
      return fail(
        c,
        422,
        "E_PREFLIGHT_INVALID",
        "The target member does not belong to this cluster.",
      );
    const leaderName = clusterLeaderName(cluster.observed, cluster.members);
    const observed = z
      .record(z.string(), z.unknown())
      .safeParse(cluster.observed);
    const checks: string[] = [];
    if (cluster.status !== "ready" || cluster.health !== "healthy")
      checks.push("E_PREFLIGHT_INVALID");
    if (!leaderName) checks.push("E_PREFLIGHT_INVALID");
    if (
      parsedDesired.data.engine === "pg" &&
      observed.success &&
      (observed.data.etcdQuorum === false || observed.data.healthyEtcd === 0)
    )
      checks.push("E_QUORUM_UNSAFE");
    if (parsedDesired.data.engine === "redis" && observed.success) {
      const sentinelAgreement = z
        .int()
        .safeParse(observed.data.sentinelAgreement);
      if (
        observed.data.sentinelQuorum === false ||
        (sentinelAgreement.success &&
          sentinelAgreement.data < parsedDesired.data.failover.quorum)
      )
        checks.push("E_QUORUM_UNSAFE");
    }
    if (
      intent.kind === "cluster.switchover" &&
      (!leaderName ||
        target.stableMemberName === leaderName ||
        target.actualRole !== "replica")
    )
      checks.push("E_PREFLIGHT_INVALID");
    if (
      intent.kind === "cluster.switchover" &&
      parsedDesired.data.engine === "pg" &&
      parsedDesired.data.replication.mode === "synchronous"
    ) {
      const observedMembers = observed.success
        ? z
            .array(
              z.object({
                name: z.string(),
                patroniRole: z.string().optional(),
              }),
            )
            .safeParse(observed.data.members)
        : null;
      const candidate = observedMembers?.success
        ? observedMembers.data.find(
            (member) => member.name === target.stableMemberName,
          )
        : null;
      if (candidate?.patroniRole !== "sync_standby")
        checks.push("E_PREFLIGHT_INVALID");
    }
    draft =
      intent.kind === "cluster.switchover"
        ? clusterSwitchoverPlan({
            intent,
            leaderName: leaderName ?? intent.desired.targetMember,
          })
        : clusterRestartPlan({
            intent,
            leaderName: leaderName ?? intent.desired.targetMember,
          });
    draft.blockingChecks = [...new Set(checks)];
    blockingChecks = draft.blockingChecks;
    desiredSpec = intent.desired;
    desiredSpecHash = draft.desiredSpecHash;
  } else {
    const preview = await previewAccess(db, actor.workspaceId, intent);
    if (!preview) return fail(c, 404, "E_NOT_FOUND", "Access point not found.");
    draft = preview.draft;
    blockingChecks = draft.blockingChecks;
    blockingDetails = preview.blockingDetails;
    desiredSpec = preview.desired;
    desiredSpecHash = draft.desiredSpecHash;
  }
  const expiresAt = new Date(Date.now() + 15 * 60_000);
  try {
    const plan = await db.$transaction(async (tx) => {
      const created = await tx.plan.create({
        data: {
          workspaceId: actor.workspaceId,
          resourceKind: draft.resourceKind,
          resourceId: intent.resourceId,
          kind: intent.kind,
          baseGeneration: intent.baseGeneration,
          desiredSpec: json(desiredSpec),
          desiredSpecHash,
          topologyDiff: json(draft.topologyDiff),
          steps: json(draft.steps),
          risks: json(draft.risks),
          blockingChecks: json(
            blockingDetails.length > 0 ? blockingDetails : draft.blockingChecks,
          ),
          requiredConfirmation: draft.requiredConfirmation,
          expiresAt,
          idempotencyKey,
          requestHash,
          createdBy: actor.userId,
        },
      });
      await tx.audit.create({
        data: record(c, "plan.created", intent.resourceId),
      });
      return created;
    });
    return c.json(planDto(plan), 201);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const raced = await db.plan.findUnique({
        where: {
          workspaceId_idempotencyKey: {
            workspaceId: actor.workspaceId,
            idempotencyKey,
          },
        },
      });
      if (raced)
        return raced.requestHash === requestHash
          ? c.json(planDto(raced), 201)
          : fail(c, 409, "E_CONFLICT", "Idempotency key already used.");
    }
    throw error;
  }
}

async function reservePorts(
  tx: Transaction,
  input: {
    workspaceId: string;
    resourceId: string;
    serverId: string;
    publishPort: number | null;
    bindIp: string;
  },
) {
  await tx.portReservation.deleteMany({
    where: { instanceId: input.resourceId },
  });
  if (input.publishPort === null) return;
  const others = await tx.portReservation.findMany({
    where: {
      serverId: input.serverId,
      protocol: "tcp",
      port: input.publishPort,
      state: "reserved",
      NOT: { instanceId: input.resourceId },
    },
  });
  if (others.length)
    throw new ApiFailure(
      409,
      "E_PORT_CONFLICT",
      "This port is already reserved on this host.",
    );
  await tx.portReservation.create({
    data: {
      serverId: input.serverId,
      protocol: "tcp",
      address: input.bindIp,
      port: input.publishPort,
      instanceId: input.resourceId,
      state: "reserved",
    },
  });
}

async function applyPlanEndpoint(
  c: Context<Environment>,
  planId: string,
  body: unknown,
  idempotencyKey: string,
  ifMatch: string,
) {
  const input = applyPlan.safeParse(body);
  if (!input.success)
    return fail(
      c,
      400,
      "E_INVALID_REQUEST",
      "Check the fingerprint and plan generation.",
    );
  const match = /^"([1-9][0-9]*)"$/.exec(ifMatch);
  if (!match)
    return fail(c, 400, "E_INVALID_REQUEST", "Invalid If-Match header.");
  const ifMatchGeneration = Number(match[1]);
  const db = await database();
  const actor = c.get("actor");
  const requestHash = configurationHash({
    planId,
    specHash: input.data.specHash,
    baseGeneration: input.data.baseGeneration,
    ifMatch,
  });
  const storedKey = `apply:${idempotencyKey}`;
  function accepted(id: string) {
    return c.json(
      { operationId: id, statusUrl: `/api/v1/operations/${id}` },
      202,
    );
  }
  async function findReplay() {
    const replay = await db.operation.findUnique({
      where: {
        workspaceId_idempotencyKey: {
          workspaceId: actor.workspaceId,
          idempotencyKey: storedKey,
        },
      },
    });
    if (!replay) return undefined;
    if (replay.requestHash !== requestHash)
      return fail(
        c,
        409,
        "E_CONFLICT",
        "This idempotency key has already been used with another request.",
      );
    return accepted(replay.id);
  }
  const replay = await findReplay();
  if (replay) return replay;
  const plan = await db.plan.findFirst({
    where: { id: planId, workspaceId: actor.workspaceId },
  });
  if (!plan) return fail(c, 404, "E_NOT_FOUND", "Plan not found.");
  if (plan.resourceKind === "accessPoint" && actor.role !== "admin")
    return fail(
      c,
      403,
      "E_FORBIDDEN",
      "Managing access points is restricted to administrators.",
    );

  if (
    plan.desiredSpecHash !== input.data.specHash ||
    plan.baseGeneration !== input.data.baseGeneration ||
    plan.baseGeneration !== ifMatchGeneration
  )
    return fail(
      c,
      412,
      "E_STALE_PLAN",
      "The plan no longer matches the resource or generation.",
    );
  if (plan.status !== "draft" || plan.expiresAt.getTime() <= Date.now()) {
    if (plan.resourceKind === "accessPoint") {
      const concurrentReplay = await findReplay();
      if (concurrentReplay) return concurrentReplay;
    }
    return fail(
      c,
      412,
      "E_STALE_PLAN",
      "This plan has expired or was already applied. Create a new plan.",
    );
  }
  const storedChecks = parseStoredBlockingChecks(plan.blockingChecks);
  if (storedChecks.checks.length)
    return fail(
      c,
      422,
      "E_PREFLIGHT_INVALID",
      "The plan contains unmet prerequisites. Create a new plan.",
    );
  if (
    plan.requiredConfirmation !== "none" &&
    input.data.approval?.confirmed !== true
  )
    return fail(
      c,
      422,
      "E_PREFLIGHT_INVALID",
      "Explicitly confirm the plan before applying it.",
    );
  const active = await db.operation.findFirst({
    where: {
      workspaceId: actor.workspaceId,
      resourceKind: plan.resourceKind,
      resourceId: plan.resourceId,
      state: { in: activeOperationStates },
    },
    select: { id: true },
  });
  if (active) {
    if (plan.resourceKind === "accessPoint") {
      const concurrentReplay = await findReplay();
      if (concurrentReplay) return concurrentReplay;
    }
    return fail(
      c,
      409,
      "E_CONFLICT",
      "An operation is already running for this resource.",
    );
  }
  const accessSnapshot =
    plan.resourceKind === "accessPoint"
      ? z
          .object({ intent: z.unknown(), clusterGeneration: z.int() })
          .safeParse(plan.desiredSpec)
      : null;
  if (accessSnapshot && !accessSnapshot.success)
    return fail(
      c,
      412,
      "E_STALE_PLAN",
      "This access plan was created before this revision. Create a new plan.",
    );
  const selected = planIntent.safeParse({
    kind: plan.kind,
    resourceId: plan.resourceId,
    baseGeneration: plan.baseGeneration,
    ...(plan.kind === "service.remove"
      ? {}
      : { desired: accessSnapshot?.data?.intent ?? plan.desiredSpec }),
  });
  if (!selected.success)
    return fail(c, 400, "E_INVALID_REQUEST", "Corrupted plan.");
  const intent = selected.data;
  if (plan.kind === "service.apply" && intent.kind === "service.apply") {
    const service = await db.serviceInstance.findFirst({
      where: { id: plan.resourceId, workspaceId: actor.workspaceId },
    });
    if ((service?.generation ?? 1) !== plan.baseGeneration)
      return fail(
        c,
        412,
        "E_STALE_PLAN",
        "The generation has changed. Create a new plan.",
      );
    const preflight = await servicePreflight(db, actor.workspaceId, {
      resourceId: plan.resourceId,
      serverId: intent.desired.serverId,
      desired: intent.desired,
      ignoreOwnReservations: true,
    });
    if (!preflight.ready) {
      const conflict = preflight.issues.find(
        (issue) => issue.code === "E_PORT_CONFLICT",
      );
      if (conflict) return fail(c, 409, "E_PORT_CONFLICT", conflict.message);
      return fail(
        c,
        422,
        "E_PREFLIGHT_INVALID",
        preflight.issues[0]?.message ?? "Prerequisites not met.",
      );
    }
  }
  if (plan.kind === "cluster.apply" && intent.kind === "cluster.apply") {
    const cluster = await db.cluster.findFirst({
      where: { id: plan.resourceId, workspaceId: actor.workspaceId },
    });
    if ((cluster?.generation ?? 1) !== plan.baseGeneration)
      return fail(
        c,
        412,
        "E_STALE_PLAN",
        "The generation has changed. Create a new plan.",
      );
    if (cluster) {
      const placement = await clusterPlacementChangeIssues(
        db,
        actor.workspaceId,
        cluster,
        intent.desired,
      );
      if (placement.issues.length)
        return fail(
          c,
          placement.issues[0]?.code === "E_UNSUPPORTED" ? 422 : 422,
          placement.issues[0]?.code ?? "E_PREFLIGHT_INVALID",
          placement.issues[0]?.message ?? "Placement change denied.",
        );
    }
    const preflight = await clusterPreflight(db, actor.workspaceId, {
      resourceId: plan.resourceId,
      desired: intent.desired,
      existing: cluster
        ? { id: cluster.id, observedGeneration: cluster.observedGeneration }
        : null,
    });
    if (!preflight.ready) {
      const conflict = preflight.issues.find(
        (issue) => issue.code === "E_PORT_CONFLICT",
      );
      if (conflict) return fail(c, 409, "E_PORT_CONFLICT", conflict.message);
      return fail(
        c,
        422,
        "E_PREFLIGHT_INVALID",
        preflight.issues[0]?.message ?? "Prerequisites not met.",
      );
    }
  }
  if (
    (plan.kind === "cluster.switchover" || plan.kind === "cluster.restart") &&
    (intent.kind === "cluster.switchover" || intent.kind === "cluster.restart")
  ) {
    const cluster = await loadCluster(db, actor.workspaceId, plan.resourceId);
    if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
    if (cluster.generation !== plan.baseGeneration)
      return fail(
        c,
        412,
        "E_STALE_PLAN",
        "The generation has changed. Create a new plan.",
      );
    const member = cluster.members.find(
      (entry) => entry.stableMemberName === intent.desired.targetMember,
    );
    if (!member)
      return fail(
        c,
        422,
        "E_PREFLIGHT_INVALID",
        "The target member no longer belongs to the cluster.",
      );
  }
  if (plan.kind === "service.remove" && intent.kind === "service.remove") {
    const service = await db.serviceInstance.findFirst({
      where: { id: plan.resourceId, workspaceId: actor.workspaceId },
    });
    if (!service) return fail(c, 404, "E_NOT_FOUND", "Deployment not found.");
    if (service.generation !== plan.baseGeneration)
      return fail(
        c,
        412,
        "E_STALE_PLAN",
        "The generation has changed. Create a new plan.",
      );
    const preflight = await hostPrerequisites(
      db,
      actor.workspaceId,
      service.serverId,
    );
    if (preflight.issues.length)
      return fail(
        c,
        422,
        "E_PREFLIGHT_INVALID",
        preflight.issues[0]?.message ?? "Prerequisites not met.",
      );
  }
  if (plan.kind === "cluster.config" && intent.kind === "cluster.config") {
    const cluster = await db.cluster.findFirst({
      where: { id: plan.resourceId, workspaceId: actor.workspaceId },
    });
    if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
    if (cluster.generation !== plan.baseGeneration)
      return fail(
        c,
        412,
        "E_STALE_PLAN",
        "The generation has changed. Create a new plan.",
      );
    if (cluster.engine !== intent.desired.engine)
      return fail(
        c,
        422,
        "E_CONFLICT",
        "The cluster engine does not match the plan.",
      );
    const existingDesired = clusterDesired.safeParse(cluster.desiredSpec);
    if (
      !existingDesired.success ||
      configurationHash(desiredWithoutTuning(existingDesired.data)) !==
        configurationHash(desiredWithoutTuning(intent.desired))
    )
      return fail(
        c,
        422,
        "E_INVALID_REQUEST",
        "Only custom settings can be changed from the configuration.",
      );
  }
  if (plan.kind === "cluster.reload" && intent.kind === "cluster.reload") {
    const cluster = await db.cluster.findFirst({
      where: { id: plan.resourceId, workspaceId: actor.workspaceId },
    });
    if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
    if (cluster.engine !== "pg")
      return fail(
        c,
        422,
        "E_UNSUPPORTED",
        "Configuration reload is PostgreSQL-only.",
      );
    if (cluster.generation !== plan.baseGeneration)
      return fail(
        c,
        412,
        "E_STALE_PLAN",
        "The generation has changed. Create a new plan.",
      );
  }
  const precomputedSecrets: {
    pki?: ReturnType<typeof generateClusterPki>["secret"];
    credentials?: ReturnType<typeof generateClusterCredentials>["secret"];
  } = {};
  if (intent.kind === "cluster.apply") {
    const cluster = await db.cluster.findFirst({
      where: { id: plan.resourceId, workspaceId: actor.workspaceId },
    });
    if (!cluster?.pkiSecretId) {
      const identities = await clusterNodeIdentities(
        db,
        actor.workspaceId,
        intent.desired,
      );
      precomputedSecrets.pki = generateClusterPki(
        actor.workspaceId,
        intent.desired.name,
        identities,
      ).secret;
    } else {
      const pkiBuffer = await resolveSecret(
        actor.workspaceId,
        cluster.pkiSecretId,
      );
      if (pkiBuffer) {
        try {
          const existingPki = JSON.parse(pkiBuffer.toString("utf8")) as {
            caCert: string;
            caKey?: string;
            nodes: Record<string, { cert: string; key: string }>;
          };
          const missing = clusterServerIds(intent.desired).filter(
            (serverId) => !existingPki.nodes[serverId],
          );
          if (missing.length > 0) {
            const identities = (
              await clusterNodeIdentities(db, actor.workspaceId, intent.desired)
            ).filter((entry) => missing.includes(entry.serverId));
            precomputedSecrets.pki = extendClusterPki(
              actor.workspaceId,
              existingPki,
              identities,
            ).secret;
          }
        } finally {
          pkiBuffer.fill(0);
        }
      }
    }
    if (!cluster?.credentialsSecretId)
      precomputedSecrets.credentials =
        intent.desired.engine === "redis"
          ? generateRedisCredentials(
              actor.workspaceId,
              intent.desired.clientUser,
            ).secret
          : generateClusterCredentials(
              actor.workspaceId,
              intent.desired.databases,
            ).secret;
  }
  const access =
    intent.kind === "access.scale" || intent.kind === "access.retire"
      ? await previewAccess(db, actor.workspaceId, intent)
      : null;
  if (
    plan.resourceKind === "accessPoint" &&
    (!access ||
      access.draft.blockingChecks.length ||
      access.draft.desiredSpecHash !== plan.desiredSpecHash ||
      configurationHash(access.draft.steps) !== configurationHash(plan.steps))
  ) {
    const concurrentReplay = await findReplay();
    if (concurrentReplay) return concurrentReplay;
    return fail(
      c,
      412,
      "E_STALE_PLAN",
      "The access point prerequisites have changed. Create a new plan.",
    );
  }
  const operationId = randomUUID();
  try {
    const appliedOperationId = await db.$transaction(async (tx) => {
      const draftWhere = {
        id: plan.id,
        workspaceId: actor.workspaceId,
        status: "draft",
      };
      // Claim the access plan before reading. A worker commit can invalidate
      // SQLite's read snapshot before a deferred transaction's first write.
      const freshPlan = access
        ? (
            await tx.plan.updateManyAndReturn({
              where: draftWhere,
              data: { status: "applied" },
              select: { desiredSpecHash: true },
            })
          )[0]
        : await tx.plan.findFirst({ where: draftWhere });
      if (!freshPlan)
        throw new ApiFailure(
          412,
          "E_STALE_PLAN",
          "This plan has already been applied.",
        );
      let resourceGeneration = plan.baseGeneration + 1;
      if (intent.kind === "service.apply") {
        const existing = await tx.serviceInstance.findFirst({
          where: { id: plan.resourceId, workspaceId: actor.workspaceId },
        });
        const now = new Date();
        if (existing) {
          const changed = await tx.serviceInstance.updateMany({
            where: {
              id: existing.id,
              workspaceId: actor.workspaceId,
              generation: plan.baseGeneration,
            },
            data: {
              generation: plan.baseGeneration + 1,
              desiredSpec: json(intent.desired),
              desiredSpecHash: freshPlan.desiredSpecHash,
              serverId: intent.desired.serverId,
              name: intent.desired.name,
              status: "provisioning",
              health: "unknown",
              updatedAt: now,
            },
          });
          if (changed.count !== 1)
            throw new ApiFailure(
              412,
              "E_STALE_PLAN",
              "The generation changed during apply.",
            );
        } else {
          if (plan.baseGeneration !== 1)
            throw new ApiFailure(
              412,
              "E_STALE_PLAN",
              "A new resource requires generation 1.",
            );
          resourceGeneration = 1;
          await tx.serviceInstance.create({
            data: {
              id: plan.resourceId,
              workspaceId: actor.workspaceId,
              serverId: intent.desired.serverId,
              name: intent.desired.name,
              kind: "stateless",
              generation: 1,
              status: "provisioning",
              health: "unknown",
              desiredSpec: json(intent.desired),
              desiredSpecHash: freshPlan.desiredSpecHash,
              instanceName: `svc-${plan.resourceId.slice(0, 8)}`,
              createdAt: now,
              updatedAt: now,
            },
          });
        }
        await reservePorts(tx, {
          workspaceId: actor.workspaceId,
          resourceId: plan.resourceId,
          serverId: intent.desired.serverId,
          publishPort: intent.desired.publishPort,
          bindIp: intent.desired.bindIp,
        });
        if (intent.desired.volume) {
          const volumeName = remoteVolumeName(
            plan.resourceId,
            intent.desired.volume.name,
          );
          await tx.volume.upsert({
            where: {
              serverId_name: {
                serverId: intent.desired.serverId,
                name: volumeName,
              },
            },
            create: {
              workspaceId: actor.workspaceId,
              serverId: intent.desired.serverId,
              serviceInstanceId: plan.resourceId,
              name: volumeName,
              mountPath: intent.desired.volume.mountPath,
              dataPath: `/var/lib/docker/volumes/${volumeName}/_data`,
              lifecycle: "retain",
            },
            update: {
              serviceInstanceId: plan.resourceId,
              mountPath: intent.desired.volume.mountPath,
              lifecycle: "retain",
            },
          });
        }
        const artifact = buildComposeArtifact({
          serviceId: plan.resourceId,
          name: intent.desired.name,
          desired: intent.desired,
        });
        await tx.configArtifact.create({
          data: {
            id: randomUUID(),
            workspaceId: actor.workspaceId,
            operationId,
            serviceId: plan.resourceId,
            content: artifact,
            specHash: freshPlan.desiredSpecHash,
          },
        });
      } else if (intent.kind === "service.remove") {
        const changed = await tx.serviceInstance.updateMany({
          where: {
            id: plan.resourceId,
            workspaceId: actor.workspaceId,
            generation: plan.baseGeneration,
          },
          data: {
            generation: plan.baseGeneration + 1,
            status: "deleting",
            updatedAt: new Date(),
          },
        });
        if (changed.count !== 1)
          throw new ApiFailure(
            412,
            "E_STALE_PLAN",
            "The generation changed during apply.",
          );
      } else if (intent.kind === "cluster.apply") {
        const existing = await tx.cluster.findFirst({
          where: { id: plan.resourceId, workspaceId: actor.workspaceId },
        });
        const now = new Date();
        const engine = intent.desired.engine;
        if (existing && existing.engine !== engine)
          throw new ApiFailure(
            409,
            "E_CONFLICT",
            "The cluster engine does not match the plan.",
          );
        if (existing) {
          const changed = await tx.cluster.updateMany({
            where: {
              id: existing.id,
              workspaceId: actor.workspaceId,
              generation: plan.baseGeneration,
            },
            data: {
              generation: plan.baseGeneration + 1,
              name: intent.desired.name,
              desiredSpec: json(intent.desired),
              desiredSpecHash: freshPlan.desiredSpecHash,
              status: "provisioning",
              health: "unknown",
              updatedAt: now,
            },
          });
          if (changed.count !== 1)
            throw new ApiFailure(
              412,
              "E_STALE_PLAN",
              "The generation changed during apply.",
            );
          resourceGeneration = plan.baseGeneration + 1;
          let pkiSecretId = existing.pkiSecretId;
          let credentialsSecretId = existing.credentialsSecretId;
          if (
            precomputedSecrets.pki &&
            pkiSecretId !== precomputedSecrets.pki.id
          ) {
            await tx.secret.create({ data: precomputedSecrets.pki });
            pkiSecretId = precomputedSecrets.pki.id;
          }
          if (!credentialsSecretId && precomputedSecrets.credentials) {
            await tx.secret.create({ data: precomputedSecrets.credentials });
            credentialsSecretId = precomputedSecrets.credentials.id;
          }
          if (
            pkiSecretId !== existing.pkiSecretId ||
            credentialsSecretId !== existing.credentialsSecretId
          )
            await tx.cluster.update({
              where: { id: existing.id },
              data: { pkiSecretId, credentialsSecretId },
            });
          await tx.clusterMember.deleteMany({
            where: { clusterId: existing.id },
          });
          await tx.consensusMember.deleteMany({
            where: { clusterId: existing.id },
          });
          await tx.cluster.update({
            where: { id: existing.id },
            data: {
              updatedAt: now,
            },
          });
        } else {
          if (plan.baseGeneration !== 1)
            throw new ApiFailure(
              412,
              "E_STALE_PLAN",
              "A new resource requires generation 1.",
            );
          resourceGeneration = 1;
          if (!precomputedSecrets.pki || !precomputedSecrets.credentials)
            throw new ApiFailure(
              422,
              "E_PREFLIGHT_INVALID",
              "Cluster TLS material or credentials unavailable.",
            );
          await tx.secret.create({ data: precomputedSecrets.pki });
          await tx.secret.create({ data: precomputedSecrets.credentials });
          const deletedSameName = await tx.cluster.findFirst({
            where: {
              workspaceId: actor.workspaceId,
              name: intent.desired.name,
              status: "deleted",
            },
            select: { id: true },
          });
          if (deletedSameName)
            await tx.cluster.update({
              where: { id: deletedSameName.id },
              data: {
                name: `${intent.desired.name}#deleted-${deletedSameName.id.replaceAll("-", "").slice(0, 8)}`,
              },
            });
          await tx.cluster.create({
            data: {
              id: plan.resourceId,
              workspaceId: actor.workspaceId,
              name: intent.desired.name,
              engine,
              generation: 1,
              status: "provisioning",
              health: "unknown",
              desiredSpec: json(intent.desired),
              desiredSpecHash: freshPlan.desiredSpecHash,
              version: engine === "redis" ? "8.4.10" : "18.7",
              pkiSecretId: precomputedSecrets.pki.id,
              credentialsSecretId: precomputedSecrets.credentials.id,
              createdAt: now,
              updatedAt: now,
            },
          });
        }
        for (const member of intent.desired.placement) {
          await tx.clusterMember.create({
            data: {
              clusterId: plan.resourceId,
              serverId: member.serverId,
              stableMemberName: member.memberName,
            },
          });
        }
        for (const member of intent.desired.consensus) {
          await tx.consensusMember.create({
            data: {
              clusterId: plan.resourceId,
              serverId: member.serverId,
              kind: intent.desired.engine === "redis" ? "sentinel" : "etcd",
              configuredName: member.name,
            },
          });
        }
        for (const member of intent.desired.placement) {
          const volumeName = clusterVolumeName(
            plan.resourceId,
            member.memberName,
            engine === "redis" ? "data" : "pgdata",
            engine,
          );
          const mountPath =
            engine === "redis" ? "/data" : "/var/lib/postgresql/data";
          await tx.volume.upsert({
            where: {
              serverId_name: {
                serverId: member.serverId,
                name: volumeName,
              },
            },
            create: {
              workspaceId: actor.workspaceId,
              serverId: member.serverId,
              name: volumeName,
              mountPath,
              dataPath: `/var/lib/docker/volumes/${volumeName}/_data`,
              lifecycle: "retain",
            },
            update: {
              mountPath,
              dataPath: `/var/lib/docker/volumes/${volumeName}/_data`,
              lifecycle: "retain",
            },
          });
          if (engine === "pg") {
            const backupVolume = `${clusterProjectName(plan.resourceId, "pg")}-${member.memberName}-pgbackrest`;
            await tx.volume.upsert({
              where: {
                serverId_name: {
                  serverId: member.serverId,
                  name: backupVolume,
                },
              },
              create: {
                workspaceId: actor.workspaceId,
                serverId: member.serverId,
                name: backupVolume,
                mountPath: "/var/lib/pgbackrest",
                dataPath: `/var/lib/docker/volumes/${backupVolume}/_data`,
                lifecycle: "retain",
              },
              update: {
                mountPath: "/var/lib/pgbackrest",
                dataPath: `/var/lib/docker/volumes/${backupVolume}/_data`,
                lifecycle: "retain",
              },
            });
          }
        }
        for (const member of intent.desired.consensus) {
          const volumeName = clusterVolumeName(
            plan.resourceId,
            member.name,
            engine === "redis" ? "sentinel" : "etcd",
            engine,
          );
          const mountPath = engine === "redis" ? "/data" : "/etcd-data";
          await tx.volume.upsert({
            where: {
              serverId_name: {
                serverId: member.serverId,
                name: volumeName,
              },
            },
            create: {
              workspaceId: actor.workspaceId,
              serverId: member.serverId,
              name: volumeName,
              mountPath,
              dataPath: `/var/lib/docker/volumes/${volumeName}/_data`,
              lifecycle: "retain",
            },
            update: {
              mountPath,
              dataPath: `/var/lib/docker/volumes/${volumeName}/_data`,
              lifecycle: "retain",
            },
          });
        }
        await tx.portReservation.deleteMany({
          where: { instanceId: plan.resourceId },
        });
        for (const entry of clusterPorts(intent.desired)) {
          const conflict = await tx.portReservation.findFirst({
            where: {
              serverId: entry.serverId,
              protocol: "tcp",
              port: entry.port,
              state: "reserved",
              NOT: { instanceId: plan.resourceId },
            },
          });
          if (conflict)
            throw new ApiFailure(
              409,
              "E_PORT_CONFLICT",
              `Port ${entry.port} (${entry.role}) is already reserved.`,
            );
          await tx.portReservation.create({
            data: {
              serverId: entry.serverId,
              protocol: "tcp",
              address: "0.0.0.0",
              port: entry.port,
              instanceId: plan.resourceId,
              state: "reserved",
            },
          });
        }
        await tx.configArtifact.create({
          data: {
            id: randomUUID(),
            workspaceId: actor.workspaceId,
            operationId,
            serviceId: plan.resourceId,
            content: JSON.stringify({
              kind: "cluster",
              engine,
              project: clusterProjectName(plan.resourceId, engine),
            }),
            specHash: freshPlan.desiredSpecHash,
          },
        });
        if (intent.desired.engine === "pg") {
          const stored = await tx.cluster.findUnique({
            where: { id: plan.resourceId },
            select: { credentialsSecretId: true },
          });
          for (const database of intent.desired.databases) {
            await tx.database.upsert({
              where: {
                clusterId_name: {
                  clusterId: plan.resourceId,
                  name: database.name,
                },
              },
              create: {
                clusterId: plan.resourceId,
                name: database.name,
                ownerRole: database.ownerRole,
                status: "provisioning",
              },
              update: {
                ownerRole: database.ownerRole,
                status: "provisioning",
              },
            });
            await tx.clusterRole.upsert({
              where: {
                clusterId_username: {
                  clusterId: plan.resourceId,
                  username: database.ownerRole,
                },
              },
              create: {
                clusterId: plan.resourceId,
                username: database.ownerRole,
                status: "provisioning",
                secretId: stored?.credentialsSecretId ?? null,
              },
              update: {
                secretId: stored?.credentialsSecretId ?? null,
              },
            });
          }
        }
      } else if (
        intent.kind === "cluster.switchover" ||
        intent.kind === "cluster.restart"
      ) {
        const existing = await tx.cluster.findFirst({
          where: { id: plan.resourceId, workspaceId: actor.workspaceId },
        });
        if (!existing)
          throw new ApiFailure(404, "E_NOT_FOUND", "Cluster not found.");
        if (existing.generation !== plan.baseGeneration)
          throw new ApiFailure(
            412,
            "E_STALE_PLAN",
            "The generation changed during apply.",
          );
        resourceGeneration = plan.baseGeneration;
      } else if (intent.kind === "cluster.config") {
        const existing = await tx.cluster.findFirst({
          where: { id: plan.resourceId, workspaceId: actor.workspaceId },
        });
        if (!existing)
          throw new ApiFailure(404, "E_NOT_FOUND", "Cluster not found.");
        if (existing.generation !== plan.baseGeneration)
          throw new ApiFailure(
            412,
            "E_STALE_PLAN",
            "The generation changed during apply.",
          );
        if (existing.engine !== intent.desired.engine)
          throw new ApiFailure(
            409,
            "E_CONFLICT",
            "The cluster engine does not match the plan.",
          );
        const now = new Date();
        const changed = await tx.cluster.updateMany({
          where: {
            id: existing.id,
            workspaceId: actor.workspaceId,
            generation: plan.baseGeneration,
          },
          data: {
            generation: plan.baseGeneration + 1,
            desiredSpec: json(intent.desired),
            desiredSpecHash: freshPlan.desiredSpecHash,
            updatedAt: now,
          },
        });
        if (changed.count !== 1)
          throw new ApiFailure(
            412,
            "E_STALE_PLAN",
            "The generation changed during apply.",
          );
        resourceGeneration = plan.baseGeneration + 1;
        await tx.clusterConfigRevision.create({
          data: {
            workspaceId: actor.workspaceId,
            clusterId: existing.id,
            generation: resourceGeneration,
            tuning: json(intent.desired.tuning ?? {}),
            actorId: actor.userId,
          },
        });
        await tx.audit.create({
          data: record(c, "cluster.config.applied", existing.id),
        });
      } else if (intent.kind === "cluster.reload") {
        const existing = await tx.cluster.findFirst({
          where: { id: plan.resourceId, workspaceId: actor.workspaceId },
        });
        if (!existing)
          throw new ApiFailure(404, "E_NOT_FOUND", "Cluster not found.");
        if (existing.generation !== plan.baseGeneration)
          throw new ApiFailure(
            412,
            "E_STALE_PLAN",
            "The generation changed during apply.",
          );
        if (existing.engine !== "pg")
          throw new ApiFailure(
            422,
            "E_UNSUPPORTED",
            "Configuration reload is PostgreSQL-only.",
          );
        resourceGeneration = plan.baseGeneration;
      } else if (access) {
        const point = await tx.accessPoint.findFirst({
          where: {
            id: plan.resourceId,
            workspaceId: actor.workspaceId,
            generation: plan.baseGeneration,
          },
          include: {
            exposures: {
              where: { kind: { not: "private" }, status: { not: "retired" } },
              include: { loadBalancer: true },
            },
            dependents: { where: { lifecycle: { not: "retired" } } },
          },
        });
        if (!point || point.lifecycle === "retired")
          throw new ApiFailure(
            412,
            "E_STALE_PLAN",
            "The access point changed.",
          );
        const removes =
          intent.kind === "access.retire" ||
          access.draft.topologyDiff.removedAfterDrain.length > 0;
        const specChanged =
          configurationHash(point.spec) !== configurationHash(access.spec);
        const manualLbKinds = new Set(["tcp_lb", "dns_lb", "vip"]);
        const manualLbRemoval =
          point.dependents.length === 0 &&
          !specChanged &&
          removes &&
          point.exposures.length > 0 &&
          point.exposures.every(
            (exposure) =>
              manualLbKinds.has(exposure.kind) &&
              exposure.loadBalancer?.mode === "manual",
          );
        if (
          (point.exposures.length || point.dependents.length) &&
          (removes || specChanged) &&
          !manualLbRemoval
        )
          throw new ApiFailure(
            409,
            "E_CONFLICT",
            "Migrate dependencies before this operation.",
          );
        await tx.accessPoint.update({
          where: { id: point.id, generation: plan.baseGeneration },
          data: {
            generation: resourceGeneration,
            lifecycle: "updating",
          },
        });
        if (
          access.spec.kind === "haproxy" ||
          access.spec.kind === "pgbouncer"
        ) {
          const { port, healthPort } = access.spec.settings;
          const poolPort =
            access.spec.kind === "haproxy"
              ? (access.spec.settings.poolPort ?? null)
              : null;
          for (const host of access.hosts) {
            if (!host.sshConnection)
              throw new ApiFailure(
                422,
                "E_PREFLIGHT_INVALID",
                "SSH connection unavailable.",
              );
            const existing = access.point.replicas.find(
              (replica) => replica.serverId === host.id,
            );
            if (existing && existing.address !== host.sshConnection.address)
              throw new ApiFailure(
                409,
                "E_CONFLICT",
                "The proxy address changed. Migrate its placement.",
              );
            if (existing && existing.poolPort !== poolPort)
              throw new ApiFailure(
                409,
                "E_CONFLICT",
                "The PgBouncer upstream port changed. Create a new access point.",
              );
            const addresses = [
              port,
              healthPort,
              ...(poolPort === null ? [] : [poolPort]),
            ];
            for (const port of addresses) {
              const previous = await tx.portReservation.findFirst({
                where: { serverId: host.id, protocol: "tcp", port },
              });
              if (previous?.instanceId === point.id) continue;
              if (previous)
                throw new ApiFailure(
                  409,
                  "E_PORT_CONFLICT",
                  `Port ${port} is already reserved.`,
                );
              await tx.portReservation.create({
                data: {
                  serverId: host.id,
                  protocol: "tcp",
                  address: "0.0.0.0",
                  port,
                  instanceId: point.id,
                  state: "reserved",
                },
              });
            }
            if (!existing)
              await tx.accessReplica.create({
                data: {
                  accessPointId: point.id,
                  serverId: host.id,
                  address: host.sshConnection.address,
                  port,
                  poolPort,
                  healthPort,
                },
              });
          }
        }
        await tx.configArtifact.create({
          data: {
            id: randomUUID(),
            workspaceId: actor.workspaceId,
            operationId,
            serviceId: point.id,
            content: JSON.stringify({
              clusterGeneration: access.point.cluster.generation,
              spec: access.spec,
            }),
            specHash: freshPlan.desiredSpecHash,
          },
        });
      }
      const steps = planStepSchema.parse(plan.steps);
      validateStepGraph(steps);
      const now = new Date();
      const operation = await tx.operation.create({
        data: {
          id: operationId,
          workspaceId: actor.workspaceId,
          kind: plan.kind,
          state: "queued",
          idempotencyKey: storedKey,
          createdAt: now,
          updatedAt: now,
          planId: plan.id,
          resourceKind: plan.resourceKind,
          resourceId: plan.resourceId,
          resourceGeneration,
          actorId: actor.userId,
          requestHash,
          fencingToken: 0,
        },
      });
      for (const [index, step] of steps.entries()) {
        await tx.operationStep.create({
          data: {
            operationId: operation.id,
            stableKey: step.id,
            sequence: index + 1,
            dependsOn: json(step.dependsOn),
            action: step.actionKind,
            safetyClass: step.safetyClass,
            specHash: plan.desiredSpecHash,
            compensationClass: step.safetyClass,
          },
        });
      }
      if (!access)
        await tx.plan.update({
          where: { id: plan.id },
          data: { status: "applied" },
        });
      await tx.event.create({
        data: {
          workspaceId: actor.workspaceId,
          operationId: operation.id,
          type: "operation.queued",
          payload: json({
            planId: plan.id,
            kind: plan.kind,
            resourceId: plan.resourceId,
            resourceGeneration,
          }),
        },
      });
      await tx.audit.create({
        data: record(c, "plan.applied", plan.resourceId),
      });
      return operation.id;
    });
    return accepted(appliedOperationId);
  } catch (error) {
    if (error instanceof ApiFailure) {
      if (access && error.code === "E_STALE_PLAN") {
        const concurrentReplay = await findReplay();
        if (concurrentReplay) return concurrentReplay;
      }
      return fail(
        c,
        error.status as ContentfulStatusCode,
        error.code,
        error.message,
      );
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const raced = await db.operation.findUnique({
        where: {
          workspaceId_idempotencyKey: {
            workspaceId: actor.workspaceId,
            idempotencyKey: storedKey,
          },
        },
      });
      if (raced?.requestHash === requestHash)
        return c.json(
          {
            operationId: raced.id,
            statusUrl: `/api/v1/operations/${raced.id}`,
          },
          202,
        );
      return fail(
        c,
        409,
        "E_CONFLICT",
        "This port, name, or idempotency key is already in use.",
      );
    }
    throw error;
  }
}

function cidrsOverlap(left: string, right: string): boolean {
  const [leftBase, leftPrefix] = left.split("/");
  const [rightBase, rightPrefix] = right.split("/");
  if (
    !leftBase ||
    !rightBase ||
    !leftPrefix ||
    !rightPrefix ||
    isIP(leftBase) === 0 ||
    isIP(leftBase) !== isIP(rightBase)
  )
    return false;
  const family = isIP(leftBase) === 6 ? "ipv6" : "ipv4";
  const leftList = new BlockList();
  leftList.addSubnet(leftBase, Number(leftPrefix), family);
  const rightList = new BlockList();
  rightList.addSubnet(rightBase, Number(rightPrefix), family);
  return (
    leftList.check(leftBase, family) &&
    (leftList.check(rightBase, family) || rightList.check(leftBase, family))
  );
}

export function registerOrchestration(api: OpenAPIHono<Environment>) {
  const routes = [
    ["post", "/plans", 201],
    ["get", "/plans/{id}", 200],
    ["post", "/plans/{id}/apply", 202],
    ["get", "/operations", 200],
    ["get", "/operations/{id}", 200],
    ["get", "/operations/{id}/events", 200],
    ["post", "/operations/{id}/cancel", 202],
    ["post", "/operations/{id}/resume", 202],
    ["get", "/networks", 200],
    ["post", "/networks", 201],
    ["patch", "/networks/{id}", 200],
    ["get", "/networks/{id}/diagnostics", 200],
    ["get", "/deployments", 200],
    ["get", "/deployments/{id}", 200],
    ["delete", "/deployments/{id}", 204],
    ["get", "/deployments/{id}/preflight", 200],
    ["get", "/deployments/{id}/volume-purges", 200],
    ["post", "/deployments/{id}/volume-purges", 201],
  ] as const;
  api.openAPIRegistry.registerPath({
    method: "get",
    path: "/deployments/templates",
    responses: { 200: { description: "GET /deployments/templates" } },
  });
  api.openAPIRegistry.registerPath({
    method: "post",
    path: "/deployments/templates/{templateId}/plan",
    request: { params: z.object({ templateId: z.string() }) },
    responses: {
      201: { description: "POST /deployments/templates/{templateId}/plan" },
    },
  });
  for (const [method, path, status] of routes) {
    const params = path.match(/\{([^}]+)\}/g);
    api.openAPIRegistry.registerPath({
      method,
      path,
      ...(params
        ? {
            request: {
              params: z.object(
                Object.fromEntries(
                  params.map((entry) => [entry.slice(1, -1), z.uuid()]),
                ),
              ),
            },
          }
        : {}),
      responses: {
        [status]: { description: `${method.toUpperCase()} ${path}` },
        401: { description: "Authentication required" },
        403: { description: "Permission denied" },
        404: { description: "Resource not found" },
      },
    });
  }

  // --- Networks ---
  api.get("/networks", requirePermission("workspace:read"), async (c) => {
    const db = await database();
    const networks = await db.network.findMany({
      where: { workspaceId: c.get("actor").workspaceId },
      include: { _count: { select: { servers: true } } },
      orderBy: { createdAt: "asc" },
    });
    return c.json(networks.map(networkDto));
  });

  api.post("/networks", requirePermission("networks:write"), async (c) => {
    const input = networkDraft.safeParse(await c.req.json().catch(() => null));
    if (!input.success)
      return fail(
        c,
        400,
        "E_INVALID_REQUEST",
        "Check the name, type, CIDR, and allowed access points.",
      );
    const db = await database();
    const actor = c.get("actor");
    try {
      const network = await db.$transaction(async (tx) => {
        const created = await tx.network.create({
          data: {
            workspaceId: actor.workspaceId,
            name: input.data.name,
            type: input.data.type,
            cidr: input.data.cidr,
            allowedEndpoints: json(input.data.allowedEndpoints),
          },
          include: { _count: { select: { servers: true } } },
        });
        await tx.audit.create({
          data: record(c, "network.created", created.id),
        });
        return created;
      });
      return c.json(networkDto(network), 201);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        return fail(
          c,
          409,
          "E_CONFLICT",
          "This name or CIDR already exists in the workspace.",
        );
      throw error;
    }
  });

  api.patch("/networks/:id", requirePermission("networks:write"), async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Network not found.");
    const input = networkPatch.safeParse(await c.req.json().catch(() => null));
    if (!input.success)
      return fail(c, 400, "E_INVALID_REQUEST", "Check the network fields.");
    const db = await database();
    const actor = c.get("actor");
    const existing = await db.network.findFirst({
      where: { id: id.data, workspaceId: actor.workspaceId },
    });
    if (!existing) return fail(c, 404, "E_NOT_FOUND", "Network not found.");
    try {
      const network = await db.$transaction(async (tx) => {
        const updated = await tx.network.update({
          where: { id: existing.id },
          data: {
            ...(input.data.name !== undefined ? { name: input.data.name } : {}),
            ...(input.data.type !== undefined ? { type: input.data.type } : {}),
            ...(input.data.allowedEndpoints !== undefined
              ? { allowedEndpoints: json(input.data.allowedEndpoints) }
              : {}),
            updatedAt: new Date(),
          },
          include: { _count: { select: { servers: true } } },
        });
        await tx.audit.create({
          data: record(c, "network.updated", updated.id),
        });
        return updated;
      });
      return c.json(networkDto(network));
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        return fail(
          c,
          409,
          "E_CONFLICT",
          "This network name is already in use.",
        );
      throw error;
    }
  });

  api.get(
    "/networks/:id/diagnostics",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Network not found.");
      const db = await database();
      const workspaceId = c.get("actor").workspaceId;
      const network = await db.network.findFirst({
        where: { id: id.data, workspaceId },
        include: {
          servers: {
            include: {
              sshConnection: true,
              observations: { orderBy: { checkedAt: "desc" }, take: 1 },
              portReservations: true,
            },
            orderBy: { name: "asc" },
          },
        },
      });
      if (!network) return fail(c, 404, "E_NOT_FOUND", "Network not found.");
      const allNetworks = await db.network.findMany({
        where: { workspaceId },
        select: { id: true, name: true, cidr: true },
      });
      const warnings: string[] = [];
      const overlaps = allNetworks.filter(
        (other) =>
          other.id !== network.id && cidrsOverlap(network.cidr, other.cidr),
      );
      for (const overlap of overlaps)
        warnings.push(
          `CIDR overlaps network ${overlap.name} (${overlap.cidr}).`,
        );
      const servers = network.servers.map((server) => {
        const observation = server.observations[0];
        const stale =
          !observation || observation.expiresAt.getTime() <= Date.now();
        const parsed = z
          .object({
            ssh: z.string(),
            code: z.string().nullable(),
            facts: z
              .object({
                addresses: z.array(z.string()),
              })
              .optional(),
          })
          .safeParse(observation?.outcome);
        if (stale) warnings.push(`Stale observation for ${server.name}.`);
        if (!server.sshConnection?.verifiedAt)
          warnings.push(`Host key not verified for ${server.name}.`);
        if (server.sshConnection?.disabledAt)
          warnings.push(`SSH access disabled for ${server.name}.`);
        return {
          id: server.id,
          name: server.name,
          failureDomain: server.failureDomain,
          ssh: server.sshConnection?.disabledAt
            ? "disabled"
            : !server.sshConnection?.verifiedAt
              ? "unverified"
              : stale
                ? "stale"
                : parsed.success && parsed.data.ssh === "connected"
                  ? "connected"
                  : "failed",
          checkedAt: observation?.checkedAt.toISOString() ?? null,
          expiresAt: observation?.expiresAt.toISOString() ?? null,
          addresses: parsed.success ? (parsed.data.facts?.addresses ?? []) : [],
          reservations: server.portReservations.map((reservation) => ({
            protocol: reservation.protocol,
            address: reservation.address,
            port: reservation.port,
            instanceId: reservation.instanceId,
          })),
        };
      });
      const domains = new Map<string, string[]>();
      for (const server of servers) {
        const domain = server.failureDomain ?? "unknown";
        domains.set(domain, [...(domains.get(domain) ?? []), server.name]);
      }
      if (servers.length > 1 && domains.size === 1)
        warnings.push("All servers share the same failure domain: SPOF risk.");
      const pairwise = servers.flatMap((left, index) =>
        servers.slice(index + 1).map((right) => ({
          from: left.id,
          to: right.id,
          sameNetwork: true,
          path: left.addresses.some((address) =>
            right.addresses.includes(address),
          )
            ? "shared-address"
            : "routed-network",
          latencyMs: null,
        })),
      );
      return c.json({
        network: networkDto(network),
        servers,
        failureDomains: Object.fromEntries(domains),
        pairwise,
        warnings,
        latencyNote: "Pairwise latency is not measured by the worker yet.",
      });
    },
  );

  // --- Deployments ---
  api.get("/deployments", requirePermission("workspace:read"), async (c) => {
    const filters = z
      .object({
        cursor: uuid.optional(),
        status: z
          .enum([
            "draft",
            "provisioning",
            "ready",
            "degraded",
            "unreachable",
            "failed",
            "deleting",
            "deleted",
          ])
          .optional(),
        health: z
          .enum(["healthy", "degraded", "unhealthy", "unknown"])
          .optional(),
        serverId: uuid.optional(),
        q: z.string().trim().min(1).max(100).optional(),
      })
      .safeParse({
        ...(c.req.query("cursor") ? { cursor: c.req.query("cursor") } : {}),
        ...(c.req.query("status") ? { status: c.req.query("status") } : {}),
        ...(c.req.query("health") ? { health: c.req.query("health") } : {}),
        ...(c.req.query("serverId")
          ? { serverId: c.req.query("serverId") }
          : {}),
        ...(c.req.query("q") ? { q: c.req.query("q") } : {}),
      });
    if (!filters.success)
      return fail(c, 400, "E_INVALID_REQUEST", "Invalid deployments filter.");
    const db = await database();
    const services = await db.serviceInstance.findMany({
      where: {
        workspaceId: c.get("actor").workspaceId,
        ...(filters.data.cursor ? { id: { gt: filters.data.cursor } } : {}),
        ...(filters.data.status ? { status: filters.data.status } : {}),
        ...(filters.data.health ? { health: filters.data.health } : {}),
        ...(filters.data.serverId ? { serverId: filters.data.serverId } : {}),
        ...(filters.data.q
          ? {
              OR: [
                { name: { contains: filters.data.q } },
                { server: { name: { contains: filters.data.q } } },
              ],
            }
          : {}),
      },
      include: {
        server: { select: { name: true } },
        ...deploymentVolumesInclude,
      },
      orderBy: { id: "asc" },
      take: 51,
    });
    return c.json({
      items: services.slice(0, 50).map(deploymentDto),
      nextCursor: services.length > 50 ? (services[49]?.id ?? null) : null,
    });
  });

  api.get(
    "/deployments/templates",
    requirePermission("workspace:read"),
    async (c) => c.json({ items: deploymentTemplateCatalog }),
  );

  api.post(
    "/deployments/templates/:templateId/plan",
    requirePermission("deployments:write"),
    async (c) => {
      const key = c.req.header("Idempotency-Key");
      if (!key || key.length > 128)
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "Idempotency-Key header required.",
        );
      const template = findDeploymentTemplate(c.req.param("templateId") ?? "");
      if (!template)
        return fail(c, 404, "E_NOT_FOUND", "Deployment template not found.");
      const parsed = parseTemplatePlanRequest(
        await c.req.json().catch(() => null),
      );
      if (!parsed.success)
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "Check the template name, server, port, and variables.",
        );
      const db = await database();
      const actor = c.get("actor");
      const existingPlan = await db.plan.findUnique({
        where: {
          workspaceId_idempotencyKey: {
            workspaceId: actor.workspaceId,
            idempotencyKey: key,
          },
        },
      });
      if (existingPlan) return c.json(planDto(existingPlan), 201);
      const existingService = await db.serviceInstance.findFirst({
        where: { id: parsed.data.resourceId, workspaceId: actor.workspaceId },
        select: { desiredSpec: true },
      });
      const existingDesired = existingService
        ? serviceDesired.safeParse(existingService.desiredSpec)
        : null;
      const prepared = prepareTemplateDeployment({
        template,
        request: parsed.data,
        workspaceId: actor.workspaceId,
        existingDesired:
          existingDesired?.success && existingDesired.data.template
            ? existingDesired.data
            : null,
      });
      if (!prepared.ok)
        return fail(c, 400, "E_INVALID_REQUEST", prepared.message);
      try {
        if (prepared.records.length > 0)
          await db.secret.createMany({ data: prepared.records });
        const response = await createPlan(
          c,
          {
            kind: "service.apply",
            resourceId: parsed.data.resourceId,
            baseGeneration: parsed.data.baseGeneration,
            desired: prepared.desired,
          },
          key,
        );
        if (response.status >= 400 && prepared.secretIds.length > 0)
          await db.secret.deleteMany({
            where: {
              workspaceId: actor.workspaceId,
              id: { in: prepared.secretIds },
            },
          });
        return response;
      } catch (error) {
        if (prepared.secretIds.length > 0)
          await db.secret
            .deleteMany({
              where: {
                workspaceId: actor.workspaceId,
                id: { in: prepared.secretIds },
              },
            })
            .catch(() => undefined);
        throw error;
      }
    },
  );

  api.get(
    "/deployments/:id",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success)
        return fail(c, 404, "E_NOT_FOUND", "Deployment not found.");
      const db = await database();
      const service = await db.serviceInstance.findFirst({
        where: { id: id.data, workspaceId: c.get("actor").workspaceId },
        include: {
          server: { select: { name: true } },
          ...deploymentVolumesInclude,
        },
      });
      return service
        ? c.json(deploymentDto(service))
        : fail(c, 404, "E_NOT_FOUND", "Deployment not found.");
    },
  );

  api.delete(
    "/deployments/:id",
    requirePermission("deployments:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success)
        return fail(c, 404, "E_NOT_FOUND", "Deployment not found.");
      const db = await database();
      const actor = c.get("actor");
      const service = await db.serviceInstance.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
        select: { id: true, name: true, status: true },
      });
      if (!service) return fail(c, 404, "E_NOT_FOUND", "Deployment not found.");
      if (service.status !== "deleted")
        return fail(
          c,
          409,
          "E_CONFLICT",
          "The deployment must be removed before it can be deleted from the list.",
        );
      const retainedVolumes = await db.volume.count({
        where: {
          workspaceId: actor.workspaceId,
          serviceInstanceId: service.id,
          lifecycle: { not: "deleted" },
        },
      });
      if (retainedVolumes > 0)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "Purge the retained volumes first before removing this deployment from the list.",
        );
      const activeOperation = await db.operation.findFirst({
        where: {
          workspaceId: actor.workspaceId,
          resourceKind: "deployment",
          resourceId: service.id,
          state: {
            in: [
              "queued",
              "running",
              "waiting_connection",
              "waiting_operator",
              "blocked",
            ],
          },
        },
        select: { id: true },
      });
      if (activeOperation)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "An operation is running or stuck on this deployment.",
        );
      const activePurge = await db.serviceVolumePurge.findFirst({
        where: {
          workspaceId: actor.workspaceId,
          serviceInstanceId: service.id,
          status: { in: ["queued", "running"] },
        },
        select: { id: true },
      });
      if (activePurge)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "A volume purge is in progress for this deployment.",
        );
      await db.$transaction(async (tx) => {
        await tx.portReservation.deleteMany({
          where: { instanceId: service.id },
        });
        await tx.volume.deleteMany({
          where: {
            workspaceId: actor.workspaceId,
            serviceInstanceId: service.id,
          },
        });
        await tx.serviceVolumePurge.deleteMany({
          where: {
            workspaceId: actor.workspaceId,
            serviceInstanceId: service.id,
          },
        });
        await tx.serviceInstance.delete({ where: { id: service.id } });
        await tx.audit.create({
          data: record(c, "deployment.removed_from_list", service.id),
        });
      });
      return c.body(null, 204);
    },
  );

  api.get(
    "/deployments/:id/volume-purges",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success)
        return fail(c, 404, "E_NOT_FOUND", "Deployment not found.");
      const db = await database();
      const service = await db.serviceInstance.findFirst({
        where: { id: id.data, workspaceId: c.get("actor").workspaceId },
        select: { id: true },
      });
      if (!service) return fail(c, 404, "E_NOT_FOUND", "Deployment not found.");
      const rows = await db.serviceVolumePurge.findMany({
        where: {
          workspaceId: c.get("actor").workspaceId,
          serviceInstanceId: service.id,
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      return c.json({
        items: await Promise.all(
          rows.map((row) => deploymentVolumePurgeDto(db, row)),
        ),
      });
    },
  );

  api.post(
    "/deployments/:id/volume-purges",
    requirePermission("deployments:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success)
        return fail(c, 404, "E_NOT_FOUND", "Deployment not found.");
      const input = deploymentVolumePurgeRequest.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "Typed confirmation required.",
        );
      const db = await database();
      const actor = c.get("actor");
      const service = await db.serviceInstance.findFirst({
        where: { id: id.data, workspaceId: actor.workspaceId },
        select: { id: true, name: true, status: true },
      });
      if (!service) return fail(c, 404, "E_NOT_FOUND", "Deployment not found.");
      if (service.status !== "deleted")
        return fail(
          c,
          409,
          "E_CONFLICT",
          "The deployment must be removed before its volumes can be purged.",
        );
      if (input.data.confirmation !== service.name)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Enter the exact deployment name to confirm the purge.",
        );
      const activeOperation = await db.operation.findFirst({
        where: {
          workspaceId: actor.workspaceId,
          resourceKind: "deployment",
          resourceId: service.id,
          state: {
            in: [
              "queued",
              "running",
              "waiting_connection",
              "waiting_operator",
              "blocked",
            ],
          },
        },
        select: { id: true },
      });
      if (activeOperation)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "An operation is running or stuck on this deployment.",
        );
      const activePurge = await db.serviceVolumePurge.findFirst({
        where: {
          workspaceId: actor.workspaceId,
          serviceInstanceId: service.id,
          status: { in: ["queued", "running"] },
        },
        select: { id: true },
      });
      if (activePurge)
        return fail(
          c,
          409,
          "E_CONFLICT",
          "A volume purge is already in progress for this deployment.",
        );
      const volumes = await db.volume.findMany({
        where: {
          workspaceId: actor.workspaceId,
          serviceInstanceId: service.id,
          lifecycle: { not: "deleted" },
        },
        orderBy: { name: "asc" },
        select: { serverId: true, name: true },
      });
      if (volumes.length === 0)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "No retained volume is inventoried for this deployment.",
        );
      if (volumes.length > 60)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "Volume inventory too large for a purge.",
        );
      const prefix = `ha-${service.id.replaceAll("-", "").slice(0, 12)}-`;
      if (volumes.some((volume) => !volume.name.startsWith(prefix)))
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "An inventoried volume is outside this deployment's scope.",
        );
      const created = await db.$transaction(async (tx) => {
        const request = await tx.serviceVolumePurge.create({
          data: {
            workspaceId: actor.workspaceId,
            serviceInstanceId: service.id,
            status: "queued",
            confirmation: input.data.confirmation,
            reason: input.data.reason ?? null,
            volumes: json(
              volumes.map((volume) => ({
                serverId: volume.serverId,
                name: volume.name,
              })),
            ),
            requestedBy: actor.userId,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "deployment_volume_purge.requested",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: request.id,
          },
        });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "deployment_volume_purge.queued",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: request.id,
          },
        });
        return request;
      });
      return c.json(await deploymentVolumePurgeDto(db, created), 201);
    },
  );

  api.get(
    "/deployments/:id/preflight",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success)
        return fail(c, 404, "E_NOT_FOUND", "Deployment not found.");
      const db = await database();
      const workspaceId = c.get("actor").workspaceId;
      const service = await db.serviceInstance.findFirst({
        where: { id: id.data, workspaceId },
      });
      if (!service) return fail(c, 404, "E_NOT_FOUND", "Deployment not found.");
      const desired = parseDesiredSpec(service.desiredSpec);
      const preflight = await servicePreflight(db, workspaceId, {
        resourceId: service.id,
        serverId: service.serverId,
        desired,
        ignoreOwnReservations: true,
      });
      return c.json({
        ready: preflight.ready,
        issues: preflight.issues,
        checkedAt: preflight.checkedAt,
      });
    },
  );

  // --- Plans ---
  api.post("/plans", requirePermission("deployments:write"), async (c) => {
    const key = c.req.header("Idempotency-Key");
    if (!key || key.length > 128)
      return fail(
        c,
        400,
        "E_INVALID_REQUEST",
        "Idempotency-Key header required.",
      );
    const body = await c.req.json().catch(() => null);
    return createPlan(c, body, key);
  });

  api.get("/plans/:id", requirePermission("workspace:read"), async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Plan not found.");
    const db = await database();
    const plan = await db.plan.findFirst({
      where: { id: id.data, workspaceId: c.get("actor").workspaceId },
    });
    return plan
      ? c.json(planDto(plan))
      : fail(c, 404, "E_NOT_FOUND", "Plan not found.");
  });

  api.post(
    "/plans/:id/apply",
    requirePermission("deployments:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Plan not found.");
      const key = c.req.header("Idempotency-Key");
      const ifMatch = c.req.header("If-Match");
      if (!key || !ifMatch)
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "Idempotency-Key and If-Match headers required.",
        );
      const body = await c.req.json().catch(() => null);
      return applyPlanEndpoint(c, id.data, body, key, ifMatch);
    },
  );

  // --- Operations ---
  const operationInclude = {
    steps: { orderBy: { sequence: "asc" as const } },
  };
  api.get("/operations", requirePermission("workspace:read"), async (c) => {
    const filters = z
      .object({
        cursor: uuid.optional(),
        resourceKind: z.string().trim().min(1).max(80).optional(),
        resourceId: uuid.optional(),
        state: z
          .enum([
            "queued",
            "running",
            "waiting_connection",
            "waiting_operator",
            "succeeded",
            "failed",
            "canceled",
            "blocked",
          ])
          .optional(),
        kind: z.string().trim().min(1).max(80).optional(),
      })
      .safeParse({
        ...(c.req.query("cursor") ? { cursor: c.req.query("cursor") } : {}),
        ...(c.req.query("resourceKind")
          ? { resourceKind: c.req.query("resourceKind") }
          : {}),
        ...(c.req.query("resourceId")
          ? { resourceId: c.req.query("resourceId") }
          : {}),
        ...(c.req.query("state") ? { state: c.req.query("state") } : {}),
        ...(c.req.query("kind") ? { kind: c.req.query("kind") } : {}),
      });
    if (!filters.success)
      return fail(c, 400, "E_INVALID_REQUEST", "Invalid operations filter.");
    const db = await database();
    const workspaceId = c.get("actor").workspaceId;
    const anchor = filters.data.cursor
      ? await db.operation.findFirst({
          where: { id: filters.data.cursor, workspaceId },
          select: { createdAt: true, id: true },
        })
      : null;
    const operations = await db.operation.findMany({
      where: {
        workspaceId,
        ...(filters.data.resourceKind
          ? { resourceKind: filters.data.resourceKind }
          : {}),
        ...(filters.data.resourceId
          ? { resourceId: filters.data.resourceId }
          : {}),
        ...(filters.data.state ? { state: filters.data.state } : {}),
        ...(filters.data.kind ? { kind: filters.data.kind } : {}),
        ...(anchor
          ? {
              OR: [
                { createdAt: { lt: anchor.createdAt } },
                { createdAt: anchor.createdAt, id: { lt: anchor.id } },
              ],
            }
          : {}),
      },
      include: operationInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 51,
    });
    return c.json({
      items: operations
        .slice(0, 50)
        .map((operation) => operationDto(operation, c.get("requestId"))),
      nextCursor: operations.length > 50 ? (operations[49]?.id ?? null) : null,
    });
  });

  api.get("/operations/:id", requirePermission("workspace:read"), async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Operation not found.");
    const db = await database();
    const operation = await db.operation.findFirst({
      where: { id: id.data, workspaceId: c.get("actor").workspaceId },
      include: operationInclude,
    });
    return operation
      ? c.json(operationDto(operation, c.get("requestId")))
      : fail(c, 404, "E_NOT_FOUND", "Operation not found.");
  });

  api.get(
    "/operations/:id/events",
    requirePermission("workspace:read"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success)
        return fail(c, 404, "E_NOT_FOUND", "Operation not found.");
      const db = await database();
      const workspaceId = c.get("actor").workspaceId;
      const operation = await db.operation.findFirst({
        where: { id: id.data, workspaceId },
        select: { id: true },
      });
      if (!operation)
        return fail(c, 404, "E_NOT_FOUND", "Operation not found.");
      const header =
        c.req.header("Last-Event-ID") ?? c.req.query("lastEventId") ?? "0";
      const lastEventId = /^\d+$/.test(header) ? Number(header) : 0;
      c.header("Content-Type", "text/event-stream; charset=utf-8");
      c.header("Cache-Control", "no-cache, no-transform");
      c.header("Connection", "keep-alive");
      c.header("X-Accel-Buffering", "no");
      return streamSSE(c, async (stream) => {
        let cursor = lastEventId;
        let aborted = false;
        stream.onAbort(() => {
          aborted = true;
        });
        const deadline = Date.now() + 60_000;
        while (!aborted && Date.now() < deadline) {
          const events = await db.event.findMany({
            where: {
              workspaceId,
              operationId: operation.id,
              id: { gt: cursor },
            },
            orderBy: { id: "asc" },
            take: 100,
          });
          for (const event of events) {
            await stream.writeSSE({
              id: String(event.id),
              event: event.type,
              data: JSON.stringify({
                id: event.id,
                type: event.type,
                operationId: operation.id,
                payload: event.payload,
                createdAt: event.createdAt.toISOString(),
              }),
            });
            cursor = event.id;
          }
          if (events.length === 0) {
            const current = await db.operation.findUnique({
              where: { id: operation.id },
              select: { state: true },
            });
            if (!current || terminalStates.includes(current.state)) break;
            await stream.write(": keepalive\n\n");
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
        }
        await stream.close();
      });
    },
  );

  api.post(
    "/operations/:id/cancel",
    requirePermission("operations:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success)
        return fail(c, 404, "E_NOT_FOUND", "Operation not found.");
      const db = await database();
      const workspaceId = c.get("actor").workspaceId;
      const operation = await db.operation.findFirst({
        where: { id: id.data, workspaceId },
      });
      if (!operation)
        return fail(c, 404, "E_NOT_FOUND", "Operation not found.");
      if (operation.resourceKind === "accessPoint")
        return fail(
          c,
          409,
          "E_CONFLICT",
          "Let the access plan complete before scheduling removal or revision.",
        );
      if (terminalStates.includes(operation.state))
        return fail(
          c,
          409,
          "E_CONFLICT",
          "This operation is already finished.",
        );
      const updated = await db.$transaction(async (tx) => {
        const now = new Date();
        const cancellingImmediately =
          operation.state === "queued" ||
          operation.state === "waiting_operator";
        if (cancellingImmediately) {
          await tx.operationStep.updateMany({
            where: { operationId: operation.id, state: "pending" },
            data: { state: "skipped", finishedAt: now },
          });
          if (operation.resourceKind === "deployment" && operation.resourceId) {
            if (operation.kind === "service.apply") {
              await tx.portReservation.deleteMany({
                where: { instanceId: operation.resourceId },
              });
              await tx.serviceInstance.updateMany({
                where: { id: operation.resourceId, workspaceId },
                data: { status: "failed", health: "unknown", updatedAt: now },
              });
            }
            if (operation.kind === "service.remove") {
              await tx.serviceInstance.updateMany({
                where: { id: operation.resourceId, workspaceId },
                data: { status: "ready", updatedAt: now },
              });
            }
          }
          await tx.operationLock.deleteMany({
            where: { workspaceId, operationId: operation.id },
          });
        }
        const value = await tx.operation.update({
          where: { id: operation.id },
          data: {
            cancelRequested: true,
            updatedAt: now,
            ...(cancellingImmediately
              ? {
                  state: "canceled",
                  finishedAt: now,
                  ownerLease: null,
                  leaseUntil: null,
                  cancelRequested: false,
                  errorCode: null,
                  errorMessage: null,
                }
              : {}),
          },
          include: operationInclude,
        });
        await tx.event.create({
          data: {
            workspaceId,
            operationId: operation.id,
            type: "operation.cancel_requested",
            payload: json({ requestedBy: c.get("actor").userId }),
          },
        });
        if (cancellingImmediately)
          await tx.event.create({
            data: {
              workspaceId,
              operationId: operation.id,
              type: "operation.state",
              payload: json({ state: "canceled" }),
            },
          });
        await tx.audit.create({
          data: record(c, "operation.cancel.requested", operation.id),
        });
        return value;
      });
      return c.json(operationDto(updated, c.get("requestId")), 202);
    },
  );

  api.post(
    "/operations/:id/resume",
    requirePermission("operations:write"),
    async (c) => {
      const id = uuid.safeParse(c.req.param("id"));
      if (!id.success)
        return fail(c, 404, "E_NOT_FOUND", "Operation not found.");
      const db = await database();
      const workspaceId = c.get("actor").workspaceId;
      const operation = await db.operation.findFirst({
        where: { id: id.data, workspaceId },
        include: operationInclude,
      });
      if (!operation)
        return fail(c, 404, "E_NOT_FOUND", "Operation not found.");
      const isAccess = operation.resourceKind === "accessPoint";
      if (isAccess && c.get("actor").role !== "admin")
        return fail(
          c,
          403,
          "E_FORBIDDEN",
          "Managing access points is restricted to administrators.",
        );
      const inspectAccess = isAccess && operation.state === "waiting_operator";
      const inspectCluster =
        operation.resourceKind === "cluster" &&
        operation.state === "waiting_operator" &&
        operation.steps.some((step) => step.state === "unknown");
      const inspectRecovery = inspectAccess || inspectCluster;
      if (
        !inspectRecovery &&
        !["failed", "blocked", "waiting_connection"].includes(operation.state)
      )
        return fail(
          c,
          409,
          "E_CONFLICT",
          "Only a failed or stuck operation can be resumed.",
        );
      if (
        !inspectRecovery &&
        operation.steps.some((step) => step.state === "unknown")
      )
        return fail(
          c,
          409,
          "E_REMOTE_UNKNOWN",
          "A remote inspection is required before any resume.",
        );
      if (isAccess) {
        const point =
          operation.resourceId &&
          (await db.accessPoint.findFirst({
            where: { workspaceId, id: operation.resourceId },
            select: { generation: true },
          }));
        if (!point || point.generation !== operation.resourceGeneration)
          return fail(
            c,
            409,
            "E_STALE_PLAN",
            "A newer access generation exists.",
          );
      }
      await db.$transaction(async (tx) => {
        await tx.operationStep.updateMany({
          where: {
            operationId: operation.id,
            state: { in: ["failed", "skipped", "pending"] },
          },
          data: {
            state: "pending",
            attempt: 0,
            lastError: Prisma.DbNull,
            finishedAt: null,
          },
        });
        if (inspectCluster) {
          await tx.operationStep.updateMany({
            where: { operationId: operation.id, state: "unknown" },
            data: { attempt: 0 },
          });
        }
        await tx.operation.update({
          where: { id: operation.id },
          data: {
            state: "queued",
            cancelRequested: false,
            errorCode: null,
            errorMessage: null,
            ownerLease: null,
            leaseUntil: null,
            finishedAt: null,
            updatedAt: new Date(),
          },
        });
        await tx.event.create({
          data: {
            workspaceId,
            operationId: operation.id,
            type: "operation.resumed",
            payload: json({ requestedBy: c.get("actor").userId }),
          },
        });
        await tx.audit.create({
          data: record(c, "operation.resumed", operation.id),
        });
      });
      const updated = await db.operation.findUniqueOrThrow({
        where: { id: operation.id },
        include: operationInclude,
      });
      return c.json(operationDto(updated, c.get("requestId")), 202);
    },
  );
}
