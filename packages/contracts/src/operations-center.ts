import { z } from "zod";
import { generation, resourceId, timestamp } from "./resources";

const backupKind = z.enum(["pg_full", "redis_rdb", "cp_sqlite"]);
export const backupDestination = z.enum(["local", "s3", "both"]);
const schedule = z.enum(["manual", "hourly", "daily"]);
const timeOfDay = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);
const backupName = z.string().regex(/^[a-z][a-z0-9-]{1,62}$/);
const timezone = z.string().min(1).max(80);

function validTimezone(value: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}

export const backupPolicyDraft = z
  .strictObject({
    name: backupName,
    clusterId: resourceId.nullable(),
    kind: backupKind,
    schedule,
    timeOfDay,
    timezone,
    retentionCount: z.int().min(1).max(30),
    destination: backupDestination.default("local"),
    enabled: z.boolean(),
  })
  .superRefine((value, ctx) => {
    if (value.kind === "cp_sqlite" && value.clusterId !== null)
      ctx.addIssue({
        code: "custom",
        path: ["clusterId"],
        message: "The Control Plane backup is not linked to any cluster.",
      });
    if (value.kind !== "cp_sqlite" && value.clusterId === null)
      ctx.addIssue({
        code: "custom",
        path: ["clusterId"],
        message: "A cluster is required for this backup.",
      });
    if (!validTimezone(value.timezone))
      ctx.addIssue({
        code: "custom",
        path: ["timezone"],
        message: "Invalid time zone.",
      });
  });

export const backupPolicyPatch = z
  .strictObject({
    name: backupName.optional(),
    schedule: schedule.optional(),
    timeOfDay: timeOfDay.optional(),
    timezone: timezone.optional(),
    retentionCount: z.int().min(1).max(30).optional(),
    destination: backupDestination.optional(),
    enabled: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (Object.keys(value).length === 0)
      ctx.addIssue({
        code: "custom",
        path: [],
        message: "At least one field must be changed.",
      });
    if (value.timezone !== undefined && !validTimezone(value.timezone))
      ctx.addIssue({
        code: "custom",
        path: ["timezone"],
        message: "Invalid time zone.",
      });
  });

export const backupPolicyView = z.strictObject({
  id: resourceId,
  name: z.string(),
  clusterId: resourceId.nullable(),
  clusterName: z.string().nullable(),
  kind: backupKind,
  schedule,
  timeOfDay,
  timezone: z.string(),
  retentionCount: z.int(),
  destination: backupDestination,
  enabled: z.boolean(),
  lastRunAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const backupRunView = z.strictObject({
  id: resourceId,
  policyId: resourceId.nullable(),
  clusterId: resourceId.nullable(),
  clusterName: z.string().nullable(),
  kind: backupKind,
  destination: backupDestination,
  status: z.enum(["queued", "running", "succeeded", "failed", "verified"]),
  startedAt: timestamp.nullable(),
  finishedAt: timestamp.nullable(),
  artifactRef: z.string().nullable(),
  checksum: z.string().nullable(),
  sizeBytes: z.int().nullable(),
  manifest: z.record(z.string(), z.unknown()).nullable(),
  error: z.string().nullable(),
  createdAt: timestamp,
});

export const backupNowRequest = z
  .strictObject({
    policyId: resourceId.optional(),
    kind: backupKind.optional(),
    clusterId: resourceId.nullable().optional(),
    destination: backupDestination.optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.policyId && !value.kind)
      ctx.addIssue({
        code: "custom",
        path: ["kind"],
        message: "Specify the backup type or a policy.",
      });
    if (value.kind === "cp_sqlite" && value.clusterId)
      ctx.addIssue({
        code: "custom",
        path: ["clusterId"],
        message: "The Control Plane backup is not linked to any cluster.",
      });
    if (
      !value.policyId &&
      value.kind !== undefined &&
      value.kind !== "cp_sqlite" &&
      !value.clusterId
    )
      ctx.addIssue({
        code: "custom",
        path: ["clusterId"],
        message: "A cluster is required for this backup.",
      });
  });

export const restorePlanRequest = z.strictObject({
  targetTime: timestamp.optional(),
});

export const restorePlanView = z.strictObject({
  backupRunId: resourceId,
  kind: backupKind,
  isolatedDestination: z.literal(true),
  targetTime: timestamp.nullable(),
  steps: z.array(
    z.strictObject({
      id: z.string(),
      description: z.string(),
    }),
  ),
  warnings: z.array(z.string()),
});

export const restoreRunView = z.strictObject({
  id: resourceId,
  backupRunId: resourceId,
  status: z.enum(["queued", "running", "succeeded", "failed"]),
  targetTime: timestamp.nullable(),
  startedAt: timestamp.nullable(),
  finishedAt: timestamp.nullable(),
  result: z.record(z.string(), z.unknown()).nullable(),
  error: z.string().nullable(),
  createdAt: timestamp,
});

export const metricView = z.strictObject({
  id: z.int(),
  resourceKind: z.string(),
  resourceId: resourceId,
  metric: z.string(),
  value: z.number(),
  unit: z.string(),
  capturedAt: timestamp,
});

export const alertView = z.strictObject({
  id: resourceId,
  dedupKey: z.string(),
  resourceKind: z.string(),
  resourceId: resourceId,
  rule: z.string(),
  severity: z.enum(["info", "warning", "critical"]),
  status: z.enum(["open", "acknowledged", "resolved"]),
  message: z.string(),
  evidence: z.record(z.string(), z.unknown()).nullable(),
  firstSeenAt: timestamp,
  lastSeenAt: timestamp,
  acknowledgedAt: timestamp.nullable(),
  snoozedUntil: timestamp.nullable(),
  resolvedAt: timestamp.nullable(),
});

export const alertActionRequest = z.strictObject({
  baseGeneration: generation.optional(),
});

export const alertSnoozeRequest = z.strictObject({
  minutes: z.int().min(5).max(10_080),
});
