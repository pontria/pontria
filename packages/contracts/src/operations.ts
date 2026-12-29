import { z } from "zod";
import { accessRetireIntent, accessScaleIntent } from "./access";

export { accessScaleIntent } from "./access";

import {
  clusterApplyIntent,
  clusterConfigIntent,
  clusterReloadIntent,
  clusterRestartIntent,
  clusterSwitchoverIntent,
} from "./clusters";
import { serviceApplyIntent, serviceRemoveIntent } from "./deployments";
import { generation, resourceId, timestamp } from "./resources";

export const configurationHash = z.string().regex(/^sha256:[a-f0-9]{64}$/);
export const operationState = z.enum([
  "queued",
  "running",
  "waiting_connection",
  "waiting_operator",
  "succeeded",
  "failed",
  "canceled",
  "blocked",
]);
export const stepState = z.enum([
  "pending",
  "running",
  "succeeded",
  "failed",
  "skipped",
  "unknown",
]);
export const errorCode = z.enum([
  "E_INVALID_REQUEST",
  "E_UNAUTHORIZED",
  "E_FORBIDDEN",
  "E_NOT_FOUND",
  "E_CONFLICT",
  "E_RATE_LIMIT",
  "E_UNAVAILABLE",
  "E_PREFLIGHT_INVALID",
  "E_SSH_UNREACHABLE",
  "E_SSH_HOST_KEY_UNKNOWN",
  "E_SSH_HOST_KEY_CHANGED",
  "E_SSH_AUTH",
  "E_SSH_PERMISSION",
  "E_REMOTE_UNKNOWN",
  "E_PORT_CONFLICT",
  "E_QUORUM_UNSAFE",
  "E_ROLE_AMBIGUOUS",
  "E_BACKUP_REQUIRED",
  "E_STALE_PLAN",
  "E_UNSUPPORTED",
  "E_TLS",
  "E_DRIFT",
]);

export const apiError = z.strictObject({
  code: errorCode,
  message: z.string().min(1),
  requestId: resourceId,
  details: z
    .array(z.strictObject({ field: z.string(), code: z.string() }))
    .optional(),
});

export const planIntent = z.discriminatedUnion("kind", [
  accessScaleIntent,
  accessRetireIntent,
  serviceApplyIntent,
  serviceRemoveIntent,
  clusterApplyIntent,
  clusterSwitchoverIntent,
  clusterRestartIntent,
  clusterConfigIntent,
  clusterReloadIntent,
]);

export const plan = z.strictObject({
  planId: resourceId,
  resourceId,
  baseGeneration: generation,
  expiresAt: timestamp,
  specHash: configurationHash,
  topologyDiff: z.strictObject({
    added: z.array(z.string()),
    removedAfterDrain: z.array(z.string()),
  }),
  steps: z.array(
    z.strictObject({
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
  ),
  risks: z.array(z.string()),
  blockingChecks: z.array(errorCode),
  blockingDetails: z
    .array(z.strictObject({ code: errorCode, message: z.string().min(1) }))
    .optional(),
  requiredConfirmation: z.enum(["none", "approve", "re-auth"]),
});

export const applyPlan = z.strictObject({
  specHash: configurationHash,
  baseGeneration: generation,
  approval: z.strictObject({ confirmed: z.literal(true) }).optional(),
});

export const acceptedOperation = z.strictObject({
  operationId: resourceId,
  statusUrl: z.string().regex(/^\/api\/v1\/operations\/[a-f0-9-]+$/i),
});

export const operation = z.strictObject({
  id: resourceId,
  planId: resourceId,
  kind: z.string().optional(),
  state: operationState,
  resourceKind: z.string().optional(),
  resourceId: resourceId.optional(),
  resourceGeneration: generation.optional(),
  cancelRequested: z.boolean().optional(),
  errorCode: errorCode.optional(),
  errorMessage: z.string().optional(),
  createdAt: timestamp.optional(),
  startedAt: timestamp.nullable().optional(),
  finishedAt: timestamp.nullable().optional(),
  steps: z.array(
    z.strictObject({
      id: z.string(),
      state: stepState,
      actionKind: z.string().optional(),
      attempt: z.int().nonnegative().optional(),
      dependsOn: z.array(z.string()).optional(),
      remoteActionId: resourceId.nullable().optional(),
      error: apiError.optional(),
    }),
  ),
});

export const operationEvent = z.strictObject({
  id: z.int().nonnegative(),
  type: z.string().min(1),
  operationId: resourceId,
  payload: z.record(z.string(), z.unknown()),
  createdAt: timestamp,
});
