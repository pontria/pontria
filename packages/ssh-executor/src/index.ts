import {
  configurationHash,
  errorCode,
  generation,
  resourceId,
  timestamp,
} from "@ha-manager/contracts";
import { z } from "zod";

const context = {
  serverId: resourceId,
  requestId: resourceId,
  deadline: timestamp,
};
const actionContext = {
  ...context,
  operationId: resourceId,
  actionId: resourceId,
  expectedRevision: generation,
  configurationHash,
};
const service = { serviceId: resourceId };

const access = { accessId: resourceId };
const fileMetadata = z
  .array(
    z.strictObject({
      path: z.enum([
        "compose.yml",
        "configs/haproxy.cfg",
        "configs/pgbouncer.ini",
        "configs/userlist.txt",
        "configs/pgpass",
        "health/health.sh",
        "pki/ca.crt",
        "pki/frontend.pem",
        "pki/frontend-ca.crt",
        "pki/frontend.crt",
        "pki/frontend.key",
      ]),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
      mode: z.enum(["0600", "0644"]),
    }),
  )
  .min(1)
  .max(12)
  .refine(
    (files) => new Set(files.map((file) => file.path)).size === files.length,
  );

export const sshRequest = z.discriminatedUnion("kind", [
  z.strictObject({
    ...actionContext,
    ...access,
    kind: z.literal("stageAccessFiles"),
    artifactId: resourceId,
    files: fileMetadata,
  }),
  z.strictObject({
    ...actionContext,
    ...access,
    kind: z.literal("accessProxy"),
    effect: z.enum(["apply", "drain", "inspectApply", "inspectDrain", "probe"]),
    address: z
      .string()
      .regex(/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i),
    healthPort: z.int().min(1024).max(65535),
  }),
  z.strictObject({
    ...actionContext,
    ...access,
    kind: z.literal("accessPool"),
    effect: z.enum(["apply", "drain", "inspectApply", "inspectDrain", "probe"]),
    address: z
      .string()
      .regex(/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i),
    healthPort: z.int().min(1024).max(65535),
  }),
  z.strictObject({ ...context, kind: z.literal("testConnection") }),
  z.strictObject({ ...context, kind: z.literal("inspectHost") }),
  z.strictObject({ ...context, kind: z.literal("inspectHostUsage") }),
  z.strictObject({ ...context, ...service, kind: z.literal("inspectService") }),
  z.strictObject({
    ...context,
    ...service,
    kind: z.literal("readLogs"),
    maxLines: z.int().min(1).max(1000),
  }),
  z.strictObject({
    ...actionContext,
    ...service,
    kind: z.literal("stageConfig"),
    artifactId: resourceId,
  }),
  z.strictObject({
    ...actionContext,
    ...service,
    kind: z.literal("validateConfig"),
    artifactId: resourceId,
  }),
  z.strictObject({
    ...actionContext,
    ...service,
    kind: z.literal("applyService"),
    artifactId: resourceId,
  }),
  z.strictObject({
    ...actionContext,
    ...service,
    kind: z.literal("reloadService"),
  }),
  z.strictObject({
    ...actionContext,
    ...service,
    kind: z.literal("drainService"),
  }),
  z.strictObject({
    ...actionContext,
    ...service,
    kind: z.literal("servicePurgeVolumes"),
    volumes: z
      .array(z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/))
      .min(1)
      .max(60)
      .refine((items) => new Set(items).size === items.length),
  }),
  z.strictObject({
    ...actionContext,
    ...service,
    kind: z.literal("inspectOutcome"),
  }),
  z.strictObject({
    ...actionContext,
    kind: z.literal("stageClusterFiles"),
    engine: z.enum(["pg", "redis"]),
    clusterId: resourceId,
    memberName: z.string().min(1).max(120),
    nodeScoped: z.boolean().optional(),
    artifactId: resourceId,
    files: z
      .array(
        z.strictObject({
          path: z
            .string()
            .max(120)
            .regex(
              /^(compose\.yml|configs\/(patroni\.yml|pgbackrest\.conf|pgbackrest-keys\.json|local-backup\.sh|s3-ca\.crt|redis\.conf|users\.acl|sentinel\.conf)|pki\/ca\.crt|pki\/node\.crt|pki\/node\.key)$/,
            ),
          sha256: z.string().regex(/^[a-f0-9]{64}$/),
          mode: z.enum(["0600", "0644"]),
        }),
      )
      .min(1)
      .max(12),
  }),
  z.strictObject({
    ...actionContext,
    kind: z.literal("validateClusterNode"),
    engine: z.enum(["pg", "redis"]),
    clusterId: resourceId,
    memberName: z.string().min(1).max(120),
    nodeScoped: z.boolean().optional(),
    artifactId: resourceId,
  }),
  z.strictObject({
    ...actionContext,
    kind: z.literal("applyClusterNode"),
    engine: z.enum(["pg", "redis"]),
    clusterId: resourceId,
    memberName: z.string().min(1).max(120),
    nodeScoped: z.boolean().optional(),
    artifactId: resourceId,
    recreate: z.boolean().optional(),
    configOnly: z.boolean().optional(),
    service: z.enum(["redis", "sentinel"]).optional(),
  }),
  z.strictObject({
    ...context,
    kind: z.literal("inspectClusterNode"),
    engine: z.enum(["pg", "redis"]),
    clusterId: resourceId,
    memberName: z.string().min(1).max(120).optional(),
    nodeScoped: z.boolean().optional(),
  }),
  z.strictObject({
    ...actionContext,
    kind: z.literal("inspectClusterOutcome"),
    engine: z.enum(["pg", "redis"]),
    clusterId: resourceId,
    memberName: z.string().min(1).max(120).optional(),
    nodeScoped: z.boolean().optional(),
  }),
  z.strictObject({
    ...actionContext,
    kind: z.literal("clusterSql"),
    engine: z.enum(["pg", "redis"]),
    clusterId: resourceId,
    memberName: z.string().min(1).max(120),
    nodeScoped: z.boolean().optional(),
    database: z
      .string()
      .regex(/^[a-z_][a-z0-9_]{0,62}$/)
      .optional(),
  }),
  z.strictObject({ ...context, kind: z.literal("importObserve") }),
  z.strictObject({
    ...actionContext,
    kind: z.literal("clusterBackup"),
    engine: z.enum(["pg", "redis"]),
    clusterId: resourceId,
    memberName: z.string().min(1).max(120),
    nodeScoped: z.boolean().optional(),
    backupId: resourceId,
    effect: z.enum([
      "initStanza",
      "pgBackup",
      "pgRestore",
      "redisSnapshot",
      "redisRestore",
      "retire",
    ]),
    backupLabel: z.string().min(1).max(120).optional(),
    targetTime: timestamp.optional(),
    repository: z.enum(["posix", "s3"]).optional(),
    retentionCount: z.int().min(1).max(30).optional(),
    backupKeyId: z
      .string()
      .regex(/^(legacy|key-[a-z0-9_-]{1,48})$/)
      .optional(),
  }),
  z.strictObject({
    ...actionContext,
    kind: z.literal("clusterPurgeVolumes"),
    engine: z.enum(["pg", "redis"]),
    clusterId: resourceId,
    memberName: z.string().min(1).max(120),
    nodeScoped: z.boolean().optional(),
    volumes: z
      .array(z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/))
      .min(1)
      .max(60)
      .refine((items) => new Set(items).size === items.length),
  }),
]);

const safeDetail = z.record(
  z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/),
  z.union([z.string().max(200), z.number(), z.boolean()]),
);
const proof = z.strictObject({
  observedAt: timestamp,
  evidenceId: resourceId,
  observedRevision: generation.optional(),
  observedConfigurationHash: configurationHash.optional(),
  details: safeDetail.optional(),
});
const duration = { durationMs: z.int().nonnegative() };

export const sshResult = z.discriminatedUnion("state", [
  z.strictObject({ ...duration, state: z.literal("confirmed"), proof }),
  z.strictObject({
    ...duration,
    state: z.literal("failed"),
    code: errorCode,
    details: safeDetail.optional(),
  }),
  z.strictObject({
    ...duration,
    state: z.literal("unknown"),
    code: z.literal("E_REMOTE_UNKNOWN"),
    details: safeDetail.optional(),
  }),
]);

export type SSHRequest = z.infer<typeof sshRequest>;
export type SSHResult = z.infer<typeof sshResult>;

export interface SSHExecutor {
  execute(request: SSHRequest): Promise<SSHResult>;
}

export * from "./transport";

export type ImportObservationRequest = Extract<
  SSHRequest,
  { kind: "importObserve" }
>;
export type HostUsageRequest = Extract<
  SSHRequest,
  { kind: "inspectHostUsage" }
>;
export type HostUsageSample = {
  cpuPercent: number;
  memoryPercent: number;
  memoryUsedMiB: number;
  memoryTotalMiB: number;
  rxBytesPerSec: number;
  txBytesPerSec: number;
  intervalMs: number;
};
export type HostUsageResult =
  | {
      state: "confirmed";
      durationMs: number;
      sample: HostUsageSample;
    }
  | { state: "failed"; durationMs: number; code: string }
  | { state: "unknown"; durationMs: number; code: "E_REMOTE_UNKNOWN" };
export type ImportObservationResult =
  | {
      state: "confirmed";
      durationMs: number;
      containers: { name: string; image: string; state: string }[];
      volumes: string[];
    }
  | { state: "failed"; durationMs: number; code: string }
  | { state: "unknown"; durationMs: number; code: "E_REMOTE_UNKNOWN" };
