import { randomUUID } from "node:crypto";
import {
  hasUnresolvedServiceSecret,
  serviceDesired,
  substituteServiceSecretPlaceholder,
} from "@ha-manager/contracts";
import { type database, Prisma, resolveSecret } from "@ha-manager/db";
import type { SSHRequest, SSHResult } from "@ha-manager/ssh-executor";
import { z } from "zod";
import { executeAccessStep } from "./access-exec";
import { executeClusterStep, recoverClusterStep } from "./cluster-exec";
import { executeServiceRequest } from "./executor";
import {
  executeRedisClusterStep,
  isRedisCluster,
  recoverRedisClusterStep,
} from "./redis-exec";

type Db = Awaited<ReturnType<typeof database>>;
type Operation = Awaited<ReturnType<typeof loadOperation>>;
type Step = NonNullable<Operation>["steps"][number];
type StepOutcome = "continue" | "stop";
type ServiceRequest = Extract<
  SSHRequest,
  {
    kind:
      | "stageConfig"
      | "validateConfig"
      | "applyService"
      | "reloadService"
      | "drainService"
      | "inspectService"
      | "inspectOutcome";
  }
>;
type ErrorCode = Extract<SSHResult, { state: "failed" }>["code"];

const leaseMs = 12_000;
const heartbeatMs = 2_500;
const maxRecoveryAttempts = 3;
const activeStates = [
  "queued",
  "running",
  "blocked",
  "waiting_connection",
  "waiting_operator",
];
const terminalStates = ["succeeded", "failed", "canceled"];
const observationSchema = z.object({
  ssh: z.literal("connected"),
  sftp: z.literal("verified"),
  code: z.null(),
  facts: z.object({
    docker: z.literal("available"),
    composeVersion: z.string().min(1),
    listeningPorts: z.array(z.int().nonnegative()),
  }),
});

function json<T>(value: T) {
  return JSON.parse(JSON.stringify(value));
}

function loadOperation(db: Db, id: string) {
  return db.operation.findUniqueOrThrow({
    where: { id },
    include: {
      steps: { orderBy: { sequence: "asc" } },
    },
  });
}

function eventRow(
  operation: { workspaceId: string; id: string },
  type: string,
  payload: Record<string, unknown>,
) {
  return {
    workspaceId: operation.workspaceId,
    operationId: operation.id,
    type,
    payload: json(payload),
  };
}

async function claimOperation(db: Db, id: string, ownerId: string) {
  return db.$transaction(async (tx) => {
    const current = await tx.operation.findUnique({ where: { id } });
    if (!current) return null;
    const now = new Date();
    const leaseFree = !current.leaseUntil || current.leaseUntil < now;
    const eligible =
      current.state === "queued" ||
      ((current.state === "running" ||
        (current.state === "blocked" &&
          current.errorCode === "E_REMOTE_UNKNOWN")) &&
        leaseFree);
    if (!eligible) return null;
    const updated = await tx.operation.update({
      where: { id },
      data: {
        state: "running",
        ownerLease: ownerId,
        leaseUntil: new Date(now.getTime() + leaseMs),
        fencingToken: { increment: 1 },
        attempt: { increment: 1 },
        startedAt: current.startedAt ?? now,
        updatedAt: now,
      },
    });
    return { operation: updated, previousState: current.state };
  });
}

type LockOperation = Pick<
  Operation,
  "workspaceId" | "id" | "resourceKind" | "resourceId" | "fencingToken"
>;

async function lockKeysFor(
  db: Db,
  operation: LockOperation,
): Promise<string[]> {
  const keys = new Set<string>();
  if (operation.resourceId) {
    keys.add(
      `resource:${operation.resourceKind ?? "deployment"}:${operation.resourceId}`,
    );
    const service = await db.serviceInstance.findUnique({
      where: { id: operation.resourceId },
      select: { serverId: true },
    });
    if (service) keys.add(`server:${service.serverId}`);
    if (operation.resourceKind === "accessPoint") {
      const point = await db.accessPoint.findUnique({
        where: { id: operation.resourceId },
        select: {
          clusterId: true,
          upstreamId: true,
          replicas: { select: { serverId: true } },
          upstream: {
            select: { replicas: { select: { serverId: true } } },
          },
        },
      });
      if (point) {
        keys.add(`resource:cluster:${point.clusterId}`);
        if (point.upstreamId)
          keys.add(`resource:accessPoint:${point.upstreamId}`);
        for (const replica of point.replicas)
          keys.add(`server:${replica.serverId}`);
        for (const replica of point.upstream?.replicas ?? [])
          keys.add(`server:${replica.serverId}`);
      }
    }
  }
  if (operation.resourceId) {
    const reservations = await db.portReservation.findMany({
      where: { instanceId: operation.resourceId },
      select: { serverId: true, protocol: true, port: true },
    });
    for (const reservation of reservations)
      keys.add(
        `port:${reservation.serverId}:${reservation.protocol}:${reservation.port}`,
      );
  }
  return [...keys].sort();
}

async function acquireLocks(
  db: Db,
  operation: LockOperation,
): Promise<boolean> {
  const keys = await lockKeysFor(db, operation);
  return db.$transaction(async (tx) => {
    for (const lockKey of keys) {
      const existing = await tx.operationLock.findUnique({
        where: {
          workspaceId_lockKey: {
            workspaceId: operation.workspaceId,
            lockKey,
          },
        },
      });
      if (existing && existing.operationId !== operation.id) {
        const other = await tx.operation.findUnique({
          where: { id: existing.operationId },
          select: { state: true },
        });
        if (other && activeStates.includes(other.state)) return false;
      }
      const expiresAt = new Date(Date.now() + leaseMs);
      if (existing) {
        await tx.operationLock.update({
          where: { id: existing.id },
          data: {
            operationId: operation.id,
            fencingToken: operation.fencingToken,
            expiresAt,
          },
        });
      } else {
        await tx.operationLock.create({
          data: {
            workspaceId: operation.workspaceId,
            lockKey,
            operationId: operation.id,
            fencingToken: operation.fencingToken,
            expiresAt,
          },
        });
      }
    }
    return true;
  });
}

async function releaseLocks(db: Db, operation: LockOperation) {
  await db.operationLock.deleteMany({
    where: {
      workspaceId: operation.workspaceId,
      operationId: operation.id,
      fencingToken: operation.fencingToken,
    },
  });
}

async function renewLease(
  db: Db,
  operation: Operation,
  ownerId: string,
): Promise<boolean> {
  const now = new Date();
  const leaseUntil = new Date(now.getTime() + leaseMs);
  const updated = await db.operation.updateMany({
    where: {
      id: operation.id,
      ownerLease: ownerId,
      fencingToken: operation.fencingToken,
      state: "running",
    },
    data: { leaseUntil, updatedAt: now },
  });
  if (!updated.count) return false;
  await db.operationLock.updateMany({
    where: {
      workspaceId: operation.workspaceId,
      operationId: operation.id,
      fencingToken: operation.fencingToken,
    },
    data: { expiresAt: leaseUntil },
  });
  return true;
}

function withHeartbeat<T>(
  db: Db,
  operation: Operation,
  ownerId: string,
  work: () => Promise<T>,
): Promise<T> {
  const timer = setInterval(() => {
    void renewLease(db, operation, ownerId).catch(() => undefined);
  }, heartbeatMs);
  timer.unref?.();
  return work().finally(() => clearInterval(timer));
}

async function finalizeTerminal(
  db: Db,
  operation: Operation,
  state: "succeeded" | "failed" | "canceled",
  extra: {
    errorCode?: string | null;
    errorMessage?: string | null;
  } = {},
) {
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.operation.update({
      where: { id: operation.id },
      data: {
        state,
        ownerLease: null,
        leaseUntil: null,
        errorCode: extra.errorCode ?? null,
        errorMessage: extra.errorMessage ?? null,
        finishedAt: now,
        updatedAt: now,
      },
    });
    await tx.operationLock.deleteMany({
      where: {
        workspaceId: operation.workspaceId,
        operationId: operation.id,
      },
    });
    await tx.event.create({
      data: eventRow(operation, "operation.state", {
        state,
        errorCode: extra.errorCode ?? null,
      }),
    });
  });
}

async function finalizeCanceled(db: Db, operation: Operation) {
  const now = new Date();
  const steps = await db.operationStep.findMany({
    where: { operationId: operation.id },
    orderBy: { sequence: "asc" },
  });
  const mutationApplied = steps.some(
    (step) =>
      ["applyService", "drainService", "reloadService"].includes(step.action) &&
      step.state === "succeeded",
  );
  await db.$transaction(async (tx) => {
    await tx.operationStep.updateMany({
      where: { operationId: operation.id, state: "pending" },
      data: { state: "skipped", finishedAt: now },
    });
    if (operation.resourceKind === "deployment" && operation.resourceId) {
      if (operation.kind === "service.apply" && !mutationApplied) {
        await tx.portReservation.deleteMany({
          where: { instanceId: operation.resourceId },
        });
        await tx.serviceInstance.updateMany({
          where: {
            id: operation.resourceId,
            workspaceId: operation.workspaceId,
          },
          data: { status: "failed", health: "unknown", updatedAt: now },
        });
      }
      if (operation.kind === "service.remove" && !mutationApplied) {
        await tx.serviceInstance.updateMany({
          where: {
            id: operation.resourceId,
            workspaceId: operation.workspaceId,
          },
          data: { status: "ready", updatedAt: now },
        });
      }
    }
    await tx.operation.update({
      where: { id: operation.id },
      data: {
        state: "canceled",
        ownerLease: null,
        leaseUntil: null,
        cancelRequested: false,
        errorCode: null,
        errorMessage: null,
        finishedAt: now,
        updatedAt: now,
      },
    });
    await tx.operationLock.deleteMany({
      where: {
        workspaceId: operation.workspaceId,
        operationId: operation.id,
      },
    });
    await tx.event.create({
      data: eventRow(operation, "operation.state", { state: "canceled" }),
    });
  });
}

function currentServiceRequest(
  operation: Operation,
  step: Step,
  serverId: string,
  remoteActionId: string,
  artifactId: string | null,
): ServiceRequest | null {
  if (!operation.resourceId) return null;
  const deadline = new Date(
    Date.now() +
      (["applyService", "drainService", "reloadService"].includes(step.action)
        ? 45_000
        : 25_000),
  ).toISOString();
  const base = {
    serverId,
    requestId: randomUUID(),
    deadline,
  };
  const serviceId = operation.resourceId;
  if (step.action === "inspectService")
    return { ...base, kind: "inspectService", serviceId };
  const action = {
    ...base,
    operationId: operation.id,
    actionId: remoteActionId,
    expectedRevision: operation.resourceGeneration,
    configurationHash: step.specHash,
    serviceId,
  };
  if (step.action === "reloadService")
    return { ...action, kind: "reloadService" };
  if (step.action === "drainService")
    return { ...action, kind: "drainService" };
  if (!artifactId) return null;
  if (step.action === "stageConfig")
    return { ...action, artifactId, kind: "stageConfig" };
  if (step.action === "validateConfig")
    return { ...action, artifactId, kind: "validateConfig" };
  if (step.action === "applyService")
    return { ...action, artifactId, kind: "applyService" };
  return null;
}

async function recheckServiceFacts(db: Db, operation: Operation) {
  if (operation.resourceKind !== "deployment" || !operation.resourceId)
    return { ok: true as const };
  const service = await db.serviceInstance.findUnique({
    where: { id: operation.resourceId },
    include: {
      server: {
        include: {
          network: true,
          sshConnection: true,
          observations: { orderBy: { checkedAt: "desc" }, take: 1 },
        },
      },
    },
  });
  if (!service || service.workspaceId !== operation.workspaceId)
    return {
      ok: false as const,
      code: "E_NOT_FOUND" as ErrorCode,
      message: "Service not found.",
    };
  if (service.generation !== operation.resourceGeneration)
    return {
      ok: false as const,
      code: "E_STALE_PLAN" as ErrorCode,
      message: "The service generation changed.",
    };
  if (
    !service.server.sshConnection?.verifiedAt ||
    service.server.sshConnection.disabledAt ||
    !service.server.sshConnection.hostKey
  )
    return {
      ok: false as const,
      code: "E_SSH_AUTH" as ErrorCode,
      message: "SSH access not verified or disabled.",
    };
  const observation = service.server.observations[0];
  if (!observation || observation.expiresAt.getTime() <= Date.now())
    return {
      ok: false as const,
      code: "E_STALE_PLAN" as ErrorCode,
      message: "Stale SSH observation. Run a diagnostic before applying.",
    };
  const parsed = observationSchema.safeParse(observation.outcome);
  if (!parsed.success)
    return {
      ok: false as const,
      code: "E_PREFLIGHT_INVALID" as ErrorCode,
      message: "Docker Engine and Compose must be available on the host.",
    };
  const desired = z
    .object({ publishPort: z.int().nullable() })
    .safeParse(service.desiredSpec);
  if (!desired.success)
    return {
      ok: false as const,
      code: "E_INVALID_REQUEST" as ErrorCode,
      message: "Invalid service specification.",
    };
  if (
    operation.kind === "service.apply" &&
    service.desiredSpecHash !== operation.steps[0]?.specHash
  )
    return {
      ok: false as const,
      code: "E_STALE_PLAN" as ErrorCode,
      message: "The plan fingerprint no longer matches the service.",
    };
  if (desired.data.publishPort !== null) {
    const reservation = await db.portReservation.findFirst({
      where: {
        serverId: service.serverId,
        protocol: "tcp",
        port: desired.data.publishPort,
        instanceId: service.id,
        state: "reserved",
      },
    });
    if (!reservation)
      return {
        ok: false as const,
        code: "E_PORT_CONFLICT" as ErrorCode,
        message: "The service port reservation is missing.",
      };
    const listening = parsed.data.facts.listeningPorts.includes(
      desired.data.publishPort,
    );
    const observed = z
      .object({ publishPort: z.int().nullable() })
      .safeParse(service.observed);
    const previousPort = observed.success ? observed.data.publishPort : null;
    if (
      listening &&
      previousPort !== desired.data.publishPort &&
      service.observedGeneration === null
    )
      return {
        ok: false as const,
        code: "E_PORT_CONFLICT" as ErrorCode,
        message: "The published port is already listened on by the host.",
      };
  }
  return { ok: true as const };
}

async function failStep(
  db: Db,
  operation: Operation,
  step: Step,
  code: string,
  message: string,
  state: "failed" | "blocked" | "waiting_connection" = "failed",
): Promise<StepOutcome> {
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.operationStep.update({
      where: { id: step.id },
      data: {
        state: "failed",
        finishedAt: now,
        lastError: json({ code, message }),
      },
    });
    await tx.operation.update({
      where: { id: operation.id },
      data: {
        state,
        errorCode: code,
        errorMessage: message,
        ownerLease: null,
        leaseUntil: state === "blocked" ? new Date(Date.now() + 3000) : null,
        finishedAt: state === "blocked" ? null : now,
        updatedAt: now,
      },
    });
    if (operation.resourceKind === "accessPoint" && operation.resourceId) {
      await tx.accessPoint.updateMany({
        where: { id: operation.resourceId, workspaceId: operation.workspaceId },
        data: { lifecycle: "degraded" },
      });
    }
    if (state !== "blocked")
      await tx.operationLock.deleteMany({
        where: {
          workspaceId: operation.workspaceId,
          operationId: operation.id,
        },
      });
    await tx.event.create({
      data: eventRow(operation, "step.failed", {
        step: step.stableKey,
        action: step.action,
        code,
      }),
    });
    if (state !== "blocked")
      await tx.event.create({
        data: eventRow(operation, "operation.state", {
          state,
          errorCode: code,
        }),
      });
  });
  return "stop";
}

async function executeLocalReleasePort(
  db: Db,
  operation: Operation,
  step: Step,
): Promise<StepOutcome> {
  if (!operation.resourceId)
    return failStep(
      db,
      operation,
      step,
      "E_INVALID_REQUEST",
      "Resource missing.",
    );
  const now = new Date();
  const resourceId = operation.resourceId;
  const existing = await db.serviceInstance.findUnique({
    where: { id: resourceId },
    select: { observed: true },
  });
  const observed = z
    .record(z.string(), z.unknown())
    .safeParse(existing?.observed);
  await db.$transaction(async (tx) => {
    await tx.portReservation.deleteMany({
      where: { instanceId: resourceId },
    });
    await tx.serviceInstance.update({
      where: { id: resourceId },
      data: {
        status: "deleted",
        health: "unknown",
        observedGeneration: operation.resourceGeneration,
        observed: json({
          ...(observed.success ? observed.data : {}),
          container: null,
          running: false,
          removedAt: now.toISOString(),
        }),
        updatedAt: now,
      },
    });
    await tx.operationStep.update({
      where: { id: step.id },
      data: { state: "succeeded", finishedAt: now, lastError: Prisma.DbNull },
    });
    await tx.event.create({
      data: eventRow(operation, "step.succeeded", {
        step: step.stableKey,
        action: step.action,
        volumesRetained: true,
      }),
    });
  });
  return "continue";
}

async function materializeServiceArtifact(
  db: Db,
  workspaceId: string,
  serviceId: string,
  artifact: string,
): Promise<
  | { ok: true; artifact: string }
  | { ok: false; code: ErrorCode; message: string }
> {
  const service = await db.serviceInstance.findFirst({
    where: { id: serviceId, workspaceId },
    select: { desiredSpec: true },
  });
  const desired = serviceDesired.safeParse(service?.desiredSpec);
  if (!desired.success)
    return {
      ok: false,
      code: "E_INVALID_REQUEST",
      message: "Invalid service specification.",
    };
  if (desired.data.secrets.length === 0) return { ok: true, artifact };
  let materialized = artifact;
  let missing = false;
  for (const secret of desired.data.secrets) {
    const raw = await resolveSecret(workspaceId, secret.secretId);
    if (!raw) {
      missing = true;
      break;
    }
    materialized = substituteServiceSecretPlaceholder(
      materialized,
      secret.secretId,
      raw.toString("utf8"),
    );
    raw.fill(0);
  }
  if (missing)
    return {
      ok: false,
      code: "E_NOT_FOUND",
      message: "Deployment secret not found.",
    };
  if (hasUnresolvedServiceSecret(materialized))
    return {
      ok: false,
      code: "E_INVALID_REQUEST",
      message: "Unresolved deployment secret.",
    };
  return { ok: true, artifact: materialized };
}

async function executeStep(
  db: Db,
  operation: Operation,
  step: Step,
  ownerId: string,
): Promise<StepOutcome> {
  if (operation.resourceKind === "accessPoint") {
    return executeAccessStep(
      db,
      operation,
      step,
      {
        renewLease: () => renewLease(db, operation, ownerId),
        failStep: (target, code, message, state) =>
          failStep(db, operation, target, code, message, state),
      },
      false,
    );
  }
  if (operation.resourceKind === "cluster") {
    const hooks = {
      renewLease: () => renewLease(db, operation, ownerId),
      failStep: (
        target: Step,
        code: string,
        message: string,
        state?: "failed" | "blocked" | "waiting_connection",
      ) => failStep(db, operation, target, code, message, state),
    };
    if (
      operation.resourceId &&
      (await isRedisCluster(db, operation.resourceId))
    )
      return executeRedisClusterStep(db, operation, step, hooks);
    return executeClusterStep(db, operation, step, hooks);
  }
  if (step.action === "releasePort")
    return executeLocalReleasePort(db, operation, step);
  if (
    ["stageConfig", "applyService", "drainService", "reloadService"].includes(
      step.action,
    )
  ) {
    const check = await recheckServiceFacts(db, operation);
    if (!check.ok)
      return failStep(db, operation, step, check.code, check.message);
  }
  const serviceId = operation.resourceId;
  const service = serviceId
    ? await db.serviceInstance.findUnique({
        where: { id: serviceId },
        select: { serverId: true },
      })
    : null;
  if (!service || !serviceId)
    return failStep(db, operation, step, "E_NOT_FOUND", "Service not found.");
  const needsArtifact = [
    "stageConfig",
    "validateConfig",
    "applyService",
  ].includes(step.action);
  const artifact = needsArtifact
    ? await db.configArtifact.findFirst({
        where: {
          operationId: operation.id,
          serviceId: operation.resourceId ?? "",
        },
        orderBy: { createdAt: "desc" },
      })
    : null;
  if (needsArtifact && !artifact)
    return failStep(
      db,
      operation,
      step,
      "E_NOT_FOUND",
      "Configuration artifact not found.",
    );
  const now = new Date();
  const actionId = step.remoteActionId ?? randomUUID();
  const prepared = await db.$transaction(async (tx) => {
    if (step.remoteActionId) {
      const existing = await tx.remoteAction.findUnique({
        where: { id: step.remoteActionId },
      });
      if (existing) {
        return tx.remoteAction.update({
          where: { id: existing.id },
          data: {
            state: "running",
            startedAt: now,
            finishedAt: null,
            fencingToken: operation.fencingToken,
            generation: operation.resourceGeneration,
            specHash: step.specHash,
          },
        });
      }
    }
    const created = await tx.remoteAction.create({
      data: {
        id: actionId,
        workspaceId: operation.workspaceId,
        serverId: service.serverId,
        operationId: operation.id,
        stepId: step.id,
        actionKind: step.action,
        generation: operation.resourceGeneration,
        fencingToken: operation.fencingToken,
        specHash: step.specHash,
        requestId: randomUUID(),
        state: "running",
        startedAt: now,
      },
    });
    await tx.operationStep.update({
      where: { id: step.id },
      data: {
        remoteActionId: actionId,
        state: "running",
        attempt: { increment: 1 },
        startedAt: step.startedAt ?? now,
        lastError: Prisma.DbNull,
      },
    });
    await tx.event.create({
      data: eventRow(operation, "step.started", {
        step: step.stableKey,
        action: step.action,
        attempt: step.attempt + 1,
        actionId,
      }),
    });
    return created;
  });
  const request = currentServiceRequest(
    operation,
    step,
    service.serverId,
    prepared.id,
    artifact?.id ?? null,
  );
  if (!request)
    return failStep(
      db,
      operation,
      step,
      "E_INVALID_REQUEST",
      "Invalid typed action.",
    );
  const stillOwner = await renewLease(db, operation, ownerId);
  if (!stillOwner) return "stop";
  let artifactContent =
    step.action === "stageConfig" ? artifact?.content : undefined;
  if (step.action === "stageConfig" && artifactContent !== undefined) {
    const materialized = await materializeServiceArtifact(
      db,
      operation.workspaceId,
      serviceId,
      artifactContent,
    );
    if (!materialized.ok)
      return failStep(
        db,
        operation,
        step,
        materialized.code,
        materialized.message,
      );
    artifactContent = materialized.artifact;
  }
  const result = await withHeartbeat(db, operation, ownerId, () =>
    executeServiceRequest(db, service.serverId, request, artifactContent),
  );
  const finishedAt = new Date();
  if (result.state === "confirmed") {
    if (!(await renewLease(db, operation, ownerId))) return "stop";
    await db.$transaction(async (tx) => {
      await tx.remoteAction.update({
        where: { id: prepared.id },
        data: {
          state: "confirmed",
          finishedAt,
          evidenceRef: result.proof.evidenceId,
          result: json(result),
        },
      });
      await tx.operationStep.update({
        where: { id: step.id },
        data: {
          state: "succeeded",
          finishedAt,
          lastError: Prisma.DbNull,
        },
      });
      if (step.action === "inspectService" && operation.resourceId) {
        const existing = await tx.serviceInstance.findUnique({
          where: { id: operation.resourceId },
        });
        if (existing) {
          const desired = z
            .object({
              publishPort: z.int().nullable(),
              bindIp: z.string(),
              containerPort: z.int(),
              volume: z
                .object({ name: z.string(), mountPath: z.string() })
                .nullable(),
            })
            .safeParse(existing.desiredSpec);
          const observed = {
            ...result.proof.details,
            observedAt: result.proof.observedAt,
            specHash: step.specHash,
            generation: operation.resourceGeneration,
            ...(desired.success
              ? {
                  publishPort: desired.data.publishPort,
                  bindIp: desired.data.bindIp,
                  containerPort: desired.data.containerPort,
                  volume: desired.data.volume,
                }
              : {}),
          };
          await tx.serviceInstance.update({
            where: { id: existing.id },
            data: {
              status: "ready",
              health: "healthy",
              observedGeneration: operation.resourceGeneration,
              configRevision: operation.resourceGeneration,
              observed: json(observed),
              updatedAt: finishedAt,
            },
          });
          await tx.event.create({
            data: eventRow(operation, "observation", {
              resourceId: existing.id,
              container: result.proof.details?.container ?? "unknown",
              generation: operation.resourceGeneration,
              health: "healthy",
            }),
          });
        }
      }
      await tx.event.create({
        data: eventRow(operation, "step.succeeded", {
          step: step.stableKey,
          action: step.action,
          details: result.proof.details ?? {},
        }),
      });
    });
    return "continue";
  }
  if (result.state === "failed") {
    await db.remoteAction.update({
      where: { id: prepared.id },
      data: {
        state: "failed",
        finishedAt,
        exitStatus: result.code,
        result: json(result),
      },
    });
    const definitive =
      !["applyService", "drainService", "reloadService"].includes(
        step.action,
      ) ||
      [
        "E_DRIFT",
        "E_CONFLICT",
        "E_NOT_FOUND",
        "E_STALE_PLAN",
        "E_PORT_CONFLICT",
        "E_PREFLIGHT_INVALID",
        "E_SSH_AUTH",
        "E_SSH_HOST_KEY_CHANGED",
        "E_SSH_HOST_KEY_UNKNOWN",
      ].includes(result.code);
    if (definitive)
      return failStep(
        db,
        operation,
        step,
        result.code,
        "The remote action failed.",
      );
    // A mutation without proof must be inspected before any other action.
    const blocked = {
      state: "unknown" as const,
      durationMs: result.durationMs,
      code: "E_REMOTE_UNKNOWN" as const,
      details: { reason: "mutation_failure_requires_inspection" },
    } satisfies SSHResult;
    await db.$transaction(async (tx) => {
      await tx.remoteAction.update({
        where: { id: prepared.id },
        data: {
          state: "unknown",
          result: json(blocked),
        },
      });
      await tx.operationStep.update({
        where: { id: step.id },
        data: {
          state: "unknown",
          lastError: json({
            code: result.code,
            message: "Inspection required.",
          }),
        },
      });
      await tx.operation.update({
        where: { id: operation.id },
        data: {
          state: "blocked",
          errorCode: "E_REMOTE_UNKNOWN",
          errorMessage:
            "Uncertain remote result. Read-only inspection required.",
          ownerLease: null,
          leaseUntil: new Date(Date.now() + 2000),
          updatedAt: finishedAt,
        },
      });
      await tx.event.create({
        data: eventRow(operation, "step.unknown", {
          step: step.stableKey,
          action: step.action,
          code: result.code,
        }),
      });
    });
    return "stop";
  }
  await db.$transaction(async (tx) => {
    await tx.remoteAction.update({
      where: { id: prepared.id },
      data: {
        state: "unknown",
        finishedAt,
        exitStatus: result.code,
        result: json(result),
      },
    });
    await tx.operationStep.update({
      where: { id: step.id },
      data: {
        state: "unknown",
        lastError: json({
          code: result.code,
          message: "Uncertain remote result.",
        }),
      },
    });
    await tx.operation.update({
      where: { id: operation.id },
      data: {
        state: "blocked",
        errorCode: "E_REMOTE_UNKNOWN",
        errorMessage: "Uncertain remote result. Read-only inspection required.",
        ownerLease: null,
        leaseUntil: new Date(Date.now() + 2000),
        updatedAt: finishedAt,
      },
    });
    await tx.event.create({
      data: eventRow(operation, "step.unknown", {
        step: step.stableKey,
        action: step.action,
        code: result.code,
      }),
    });
  });
  return "stop";
}

async function recoverUnknownStep(
  db: Db,
  operation: Operation,
  step: Step,
  ownerId: string,
): Promise<StepOutcome> {
  if (operation.resourceKind === "accessPoint") {
    return executeAccessStep(
      db,
      operation,
      step,
      {
        renewLease: () => renewLease(db, operation, ownerId),
        failStep: (target, code, message, state) =>
          failStep(db, operation, target, code, message, state),
      },
      true,
    );
  }
  if (operation.resourceKind === "cluster") {
    const hooks = {
      renewLease: () => renewLease(db, operation, ownerId),
      failStep: (
        target: Step,
        code: string,
        message: string,
        state?: "failed" | "blocked" | "waiting_connection",
      ) => failStep(db, operation, target, code, message, state),
    };
    if (
      operation.resourceId &&
      (await isRedisCluster(db, operation.resourceId))
    )
      return recoverRedisClusterStep(db, operation, step, hooks);
    return recoverClusterStep(db, operation, step, hooks);
  }
  if (!operation.resourceId)
    return failStep(
      db,
      operation,
      step,
      "E_INVALID_REQUEST",
      "Resource missing.",
    );
  const original = step.remoteActionId
    ? await db.remoteAction.findUnique({ where: { id: step.remoteActionId } })
    : null;
  if (!original)
    return failStep(
      db,
      operation,
      step,
      "E_REMOTE_UNKNOWN",
      "Remote action not found for inspection.",
      "blocked",
    );
  if (step.attempt > 3) {
    await db.$transaction(async (tx) => {
      await tx.operation.update({
        where: { id: operation.id },
        data: {
          state: "waiting_operator",
          errorCode: "E_REMOTE_UNKNOWN",
          errorMessage:
            "Remote inspection did not succeed after several attempts. Check the server's SSH access and retry inspection.",
          ownerLease: null,
          leaseUntil: null,
          updatedAt: new Date(),
        },
      });
      await tx.event.create({
        data: eventRow(operation, "operation.inspection_pending", {
          step: step.stableKey,
          parked: true,
        }),
      });
    });
    return "stop";
  }
  await db.operationStep.update({
    where: { id: step.id },
    data: { attempt: { increment: 1 } },
  });
  const service = await db.serviceInstance.findUnique({
    where: { id: operation.resourceId },
    select: { serverId: true },
  });
  if (!service)
    return failStep(db, operation, step, "E_NOT_FOUND", "Service not found.");
  const request: ServiceRequest = {
    serverId: service.serverId,
    requestId: randomUUID(),
    deadline: new Date(Date.now() + 15_000).toISOString(),
    kind: "inspectOutcome",
    operationId: operation.id,
    actionId: original.id,
    expectedRevision: operation.resourceGeneration,
    configurationHash: step.specHash,
    serviceId: operation.resourceId,
  };
  const inspectionId = randomUUID();
  const now = new Date();
  await db.remoteAction.create({
    data: {
      id: inspectionId,
      workspaceId: operation.workspaceId,
      serverId: service.serverId,
      operationId: operation.id,
      stepId: step.id,
      actionKind: "inspectOutcome",
      generation: operation.resourceGeneration,
      fencingToken: operation.fencingToken,
      specHash: step.specHash,
      requestId: request.requestId,
      state: "running",
      startedAt: now,
    },
  });
  if (!(await renewLease(db, operation, ownerId))) return "stop";
  const result = await withHeartbeat(db, operation, ownerId, () =>
    executeServiceRequest(db, service.serverId, request),
  );
  const finishedAt = new Date();
  if (result.state === "confirmed") {
    if (!(await renewLease(db, operation, ownerId))) return "stop";
    await db.$transaction(async (tx) => {
      await tx.remoteAction.update({
        where: { id: inspectionId },
        data: {
          state: "confirmed",
          finishedAt,
          evidenceRef: result.proof.evidenceId,
          result: json(result),
        },
      });
      await tx.remoteAction.update({
        where: { id: original.id },
        data: {
          state: "confirmed",
          finishedAt,
          evidenceRef: result.proof.evidenceId,
          result: json(result),
        },
      });
      await tx.operationStep.update({
        where: { id: step.id },
        data: {
          state: "succeeded",
          finishedAt,
          lastError: Prisma.DbNull,
        },
      });
      await tx.operation.update({
        where: { id: operation.id },
        data: {
          state: "running",
          errorCode: null,
          errorMessage: null,
          updatedAt: finishedAt,
        },
      });
      await tx.event.create({
        data: eventRow(operation, "step.recovered", {
          step: step.stableKey,
          action: step.action,
          outcome: "confirmed",
        }),
      });
    });
    return "continue";
  }
  if (result.state === "failed" && result.code === "E_DRIFT") {
    await db.remoteAction.update({
      where: { id: inspectionId },
      data: {
        state: "failed",
        finishedAt,
        exitStatus: result.code,
        result: json(result),
      },
    });
    if (step.attempt >= maxRecoveryAttempts)
      return failStep(
        db,
        operation,
        step,
        "E_DRIFT",
        "Effect observed absent, but attempt limit reached.",
        "blocked",
      );
    await db.$transaction(async (tx) => {
      await tx.remoteAction.update({
        where: { id: original.id },
        data: {
          state: "pending",
          result: Prisma.DbNull,
          evidenceRef: null,
          exitStatus: null,
        },
      });
      await tx.operationStep.update({
        where: { id: step.id },
        data: { state: "pending", lastError: Prisma.DbNull },
      });
      await tx.operation.update({
        where: { id: operation.id },
        data: {
          state: "running",
          errorCode: null,
          errorMessage: null,
          updatedAt: finishedAt,
        },
      });
      await tx.event.create({
        data: eventRow(operation, "step.retry_after_inspection", {
          step: step.stableKey,
          action: step.action,
          outcome: "absent",
        }),
      });
    });
    return "continue";
  }
  await db.remoteAction.update({
    where: { id: inspectionId },
    data: {
      state: result.state === "unknown" ? "unknown" : "failed",
      finishedAt,
      exitStatus: result.state === "failed" ? result.code : "E_REMOTE_UNKNOWN",
      result: json(result),
    },
  });
  const code =
    result.state === "failed" && result.code !== "E_REMOTE_UNKNOWN"
      ? result.code
      : "E_REMOTE_UNKNOWN";
  await db.$transaction(async (tx) => {
    await tx.operation.update({
      where: { id: operation.id },
      data: {
        state: "blocked",
        errorCode: "E_REMOTE_UNKNOWN",
        errorMessage: `Inspection failed (${code}).`,
        ownerLease: null,
        leaseUntil: new Date(Date.now() + 3000),
        updatedAt: finishedAt,
      },
    });
    await tx.event.create({
      data: eventRow(operation, "operation.inspection_pending", {
        step: step.stableKey,
        code,
      }),
    });
  });
  return "stop";
}

async function processOperation(db: Db, operation: Operation, ownerId: string) {
  if (!(await acquireLocks(db, operation))) {
    await db.operation.update({
      where: { id: operation.id },
      data: {
        state: operation.state,
        ownerLease: null,
        leaseUntil: new Date(Date.now() + 1500),
        updatedAt: new Date(),
      },
    });
    return;
  }
  try {
    // A step left running by a crashed worker has an uncertain remote effect.
    const running = await db.operationStep.findMany({
      where: { operationId: operation.id, state: "running" },
    });
    if (running.length) {
      const now = new Date();
      await db.$transaction(async (tx) => {
        await tx.operationStep.updateMany({
          where: { operationId: operation.id, state: "running" },
          data: { state: "unknown" },
        });
        if (!operation.cancelRequested)
          await tx.operation.update({
            where: { id: operation.id },
            data: {
              state: "blocked",
              errorCode: "E_REMOTE_UNKNOWN",
              errorMessage: "Action interrupted by worker shutdown.",
              updatedAt: now,
            },
          });
      });
    }
    for (;;) {
      if (!(await renewLease(db, operation, ownerId))) return;
      const current = await loadOperation(db, operation.id);
      if (terminalStates.includes(current.state)) return;
      if (current.cancelRequested) {
        await finalizeCanceled(db, current);
        return;
      }
      const unknown = current.steps.find((step) => step.state === "unknown");
      if (unknown) {
        const outcome = await recoverUnknownStep(db, current, unknown, ownerId);
        if (outcome === "continue") continue;
        return;
      }
      const byKey = new Map(
        current.steps.map((step) => [step.stableKey, step]),
      );
      let ready: Step | null = null;
      let skipped = false;
      for (const step of current.steps.filter(
        (entry) => entry.state === "pending",
      )) {
        const dependencies = Array.isArray(step.dependsOn)
          ? (step.dependsOn as string[])
          : [];
        const dependencyStates = dependencies.map(
          (key) => byKey.get(key)?.state ?? "failed",
        );
        if (dependencyStates.some((state) => state !== "succeeded")) {
          if (
            dependencyStates.some(
              (state) => state === "skipped" || state === "failed",
            )
          ) {
            await db.operationStep.update({
              where: { id: step.id },
              data: {
                state: "skipped",
                finishedAt: new Date(),
              },
            });
            skipped = true;
            break;
          }
          continue;
        }
        ready = step;
        break;
      }
      if (skipped) continue;
      if (!ready) {
        if (current.steps.every((step) => step.state === "succeeded")) {
          await finalizeTerminal(db, current, "succeeded");
          return;
        }
        const failed = current.steps.find((step) => step.state === "failed");
        const lastError = z
          .object({ code: z.string(), message: z.string() })
          .safeParse(failed?.lastError);
        await finalizeTerminal(db, current, "failed", {
          errorCode: lastError.success
            ? lastError.data.code
            : "E_REMOTE_UNKNOWN",
          errorMessage: lastError.success
            ? lastError.data.message
            : "A step did not complete.",
        });
        return;
      }
      const outcome = await executeStep(db, current, ready, ownerId);
      if (outcome === "stop") return;
    }
  } catch {
    try {
      await db.operation.update({
        where: {
          id: operation.id,
          ownerLease: ownerId,
          fencingToken: operation.fencingToken,
        },
        data: {
          state: "blocked",
          errorCode: "E_REMOTE_UNKNOWN",
          errorMessage: "Worker internal error. Inspection required.",
          ownerLease: null,
          leaseUntil: new Date(Date.now() + 3000),
          updatedAt: new Date(),
        },
      });
    } catch {
      /* database unavailable */
    }
  } finally {
    const latest = await db.operation
      .findUnique({ where: { id: operation.id }, select: { state: true } })
      .catch(() => null);
    if (!latest || terminalStates.includes(latest.state)) {
      await releaseLocks(db, operation).catch(() => undefined);
    }
  }
}

export async function runNextOperation(
  db: Db,
  ownerId: string,
): Promise<boolean> {
  const now = new Date();
  const candidates = await db.operation.findMany({
    where: {
      OR: [
        { state: "queued" },
        {
          state: "running",
          OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
        },
        {
          state: "blocked",
          errorCode: "E_REMOTE_UNKNOWN",
          OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
        },
      ],
    },
    orderBy: { createdAt: "asc" },
    take: 20,
  });
  for (const candidate of candidates) {
    const claimed = await claimOperation(db, candidate.id, ownerId);
    if (!claimed) continue;
    const operation = await loadOperation(db, claimed.operation.id);
    await processOperation(db, operation, ownerId);
    return true;
  }
  return false;
}
