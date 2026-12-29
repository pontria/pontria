import { z } from "zod";
import { alias, generation, resourceId, timestamp } from "./resources";

export const pgIdentifier = z
  .string()
  .regex(/^[a-z_][a-z0-9_]{0,62}$/)
  .refine(
    (value) =>
      ![
        "postgres",
        "template0",
        "template1",
        "pgbouncer",
        "ha_health",
        "replicator",
      ].includes(value),
    "Reserved identifier",
  );

export const secretReferenceView = z.strictObject({
  id: resourceId,
  kind: z.string(),
  version: generation,
});

export const pgRoleName = z
  .string()
  .regex(/^[a-z_][a-z0-9_]{0,62}$/)
  .refine(
    (value) =>
      ![
        "postgres",
        "template0",
        "template1",
        "pgbouncer",
        "ha_health",
        "replicator",
      ].includes(value),
    "Reserved role",
  );

export const pgOwnerRole = z.union([z.literal("postgres"), pgRoleName]);

export const pgGrant = z.enum(["connect", "read", "write"]);

export const pgGrants = z
  .array(pgGrant)
  .min(1)
  .max(3)
  .refine((items) => new Set(items).size === items.length)
  .refine((items) => items.includes("connect"));

export const pgRoleCreateRequest = z.strictObject({
  username: pgRoleName,
  password: z.string().min(8).max(128).optional(),
});

export const pgDatabaseCreateRequest = z.strictObject({
  name: pgIdentifier,
  ownerRole: pgOwnerRole.default("postgres"),
  newOwner: z
    .strictObject({
      password: z.string().min(8).max(128).optional(),
    })
    .optional(),
});

export const pgGrantUpdateRequest = z.strictObject({
  roleId: resourceId,
  grants: pgGrants,
});

export const pgChangeOwnerRequest = z.strictObject({
  ownerRole: pgOwnerRole,
  transferObjects: z.boolean().default(false),
});

export const pgSecretRotateRequest = z.strictObject({
  mode: z.enum(["stage", "apply"]),
});

export const pgRoleDeleteRequest = z.strictObject({
  confirmation: z.string().min(1).max(63),
});

export const pgCredentialsRevealRequest = z.strictObject({
  password: z.string().min(1).max(128),
});

export const pgDatabaseDropRequest = z.strictObject({
  confirmation: z.string().min(1).max(63),
});

export const pgMigrationRequest = z.strictObject({
  database: pgIdentifier,
  sql: z.string().min(1).max(65_536),
});

export const pgRoleGrantView = z.strictObject({
  databaseId: resourceId,
  databaseName: z.string(),
  grants: pgGrants,
});

export const pgRoleView = z.strictObject({
  id: resourceId,
  username: z.string(),
  status: z.string(),
  secretRef: secretReferenceView.nullable(),
  pendingSecretRef: secretReferenceView.nullable(),
  lastRotatedAt: timestamp.nullable(),
  createdAt: timestamp,
  ownedDatabases: z.array(z.strictObject({ id: resourceId, name: z.string() })),
  grants: z.array(pgRoleGrantView),
});

export const pgConnectionView = z.strictObject({
  database: z.string(),
  host: z.string().nullable(),
  port: z.int().nullable(),
  sslMode: z.string(),
  primaryMember: z.string().nullable(),
  uri: z.string().nullable(),
});

export const pgCredentialsView = z.strictObject({
  username: z.string(),
  password: z.string(),
  kind: z.string(),
  databases: z.array(z.string()),
  connections: z.array(pgConnectionView),
  caCertificate: z.string().nullable(),
});

export const redisAclPolicy = z.enum(["read_only", "read_write", "write_only"]);

export const redisAclCreateRequest = z.strictObject({
  username: z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/),
  policy: redisAclPolicy,
  keyPattern: z.string().regex(/^[a-z0-9:_-]{1,56}\*$/),
  password: z.string().min(8).max(128).optional(),
});

export const redisAclDeleteRequest = z.strictObject({
  confirmation: z.string().min(1).max(32),
});

export const redisCredentialsRevealRequest = z.strictObject({
  username: z.string().min(1).max(32),
  password: z.string().min(1).max(128),
});

export const redisSentinelEndpointView = z.strictObject({
  name: z.string(),
  host: z.string().nullable(),
  port: z.int(),
});

export const redisCredentialsView = z.strictObject({
  username: z.string(),
  password: z.string(),
  kind: z.string(),
  policy: z.string(),
  keyPattern: z.string(),
  masterSet: z.string(),
  sentinels: z.array(redisSentinelEndpointView),
  uri: z.string().nullable(),
  caCertificate: z.string().nullable(),
});

export const redisAclView = z.strictObject({
  id: resourceId,
  username: z.string(),
  policy: redisAclPolicy,
  keyPattern: z.string(),
  status: z.string(),
  secretRef: secretReferenceView.nullable(),
  lastRotatedAt: timestamp.nullable(),
  createdAt: timestamp,
});

export const dataTaskKind = z.enum([
  "pg_create_database",
  "pg_create_role",
  "pg_drop_role",
  "pg_apply_grant",
  "pg_change_database_owner",
  "pg_create_principal",
  "pg_rotate_stage",
  "pg_rotate_apply",
  "pg_drop_database",
  "pg_migration",
  "redis_acl_create",
  "redis_acl_delete",
  "redis_acl_rotate",
  "cluster_retire",
  "cluster_rotate_pki",
  "cluster_replace_consensus",
  "cluster_purge_volumes",
  "cluster_rotate_credentials",
]);

export const dataTaskView = z.strictObject({
  id: resourceId,
  clusterId: resourceId,
  kind: dataTaskKind,
  status: z.enum(["queued", "running", "succeeded", "failed"]),
  result: z.record(z.string(), z.unknown()).nullable(),
  error: z.string().nullable(),
  startedAt: timestamp.nullable(),
  finishedAt: timestamp.nullable(),
  createdAt: timestamp,
});

export type DataTaskView = z.infer<typeof dataTaskView>;

export const clusterRetireRequest = z.strictObject({
  confirmation: z.string().min(1).max(100),
  deleteVolumes: z.boolean().optional(),
});

export const clusterRotatePkiRequest = z.strictObject({
  reason: z.string().trim().min(3).max(200).optional(),
});

export const internalCredentialTarget = z.enum([
  "superuser",
  "replication",
  "restapi",
  "health",
  "backup",
]);

export const redisInternalCredentialTarget = z.enum([
  "admin",
  "replica",
  "sentinel",
  "sentinel-node",
  "client",
]);

export const clusterInternalCredentialTarget = z.union([
  internalCredentialTarget,
  redisInternalCredentialTarget,
]);

export const clusterRotateCredentialsRequest = z
  .strictObject({
    mode: z.enum(["stage", "apply"]),
    confirmation: z.string().min(1).max(100),
    reason: z.string().trim().min(3).max(200).optional(),
    targets: z
      .array(clusterInternalCredentialTarget)
      .min(1)
      .max(5)
      .refine((items) => new Set(items).size === items.length)
      .refine((items) => {
        const pgTargets = new Set<string>(internalCredentialTarget.options);
        const hasPg = items.some((item) => pgTargets.has(item));
        const hasRedis = items.some((item) => !pgTargets.has(item));
        return !(hasPg && hasRedis);
      }, "Mixed PostgreSQL and Redis targets")
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.mode === "apply" && value.targets)
      ctx.addIssue({
        code: "custom",
        path: ["targets"],
        message: "Targets are defined at the preparation step.",
      });
  });

export const clusterInternalCredentialsView = z.strictObject({
  pending: z.boolean(),
  pendingTargets: z.array(internalCredentialTarget).nullable(),
  pendingSince: timestamp.nullable(),
  backupKeyId: z.string(),
  backupKeyHistory: z.array(
    z.strictObject({
      keyId: z.string(),
      retiredAt: timestamp,
    }),
  ),
});

export const redisInternalCredentialsView = z.strictObject({
  pending: z.boolean(),
  pendingTargets: z.array(redisInternalCredentialTarget).nullable(),
  pendingSince: timestamp.nullable(),
});

export const clusterReplaceConsensusRequest = z.strictObject({
  memberName: alias,
  replacementServerId: resourceId,
  confirmation: z.string().min(1).max(100),
  reason: z.string().trim().min(3).max(200).optional(),
});

export const volumePurgeVolumeView = z.strictObject({
  serverId: resourceId,
  serverName: z.string(),
  name: z.string(),
  lifecycle: z.string(),
});

export const volumePurgeApprovalView = z.strictObject({
  userId: resourceId,
  approvedAt: timestamp,
});

export const volumePurgeRequestView = z.strictObject({
  id: resourceId,
  clusterId: resourceId,
  status: z.enum([
    "pending_approval",
    "queued",
    "running",
    "succeeded",
    "failed",
  ]),
  reason: z.string().nullable(),
  backupRunId: resourceId,
  volumes: z.array(volumePurgeVolumeView),
  requestedBy: resourceId,
  approvals: z.array(volumePurgeApprovalView),
  approvalCount: z.int().min(0).max(2),
  taskId: resourceId.nullable(),
  result: z.record(z.string(), z.unknown()).nullable(),
  expiresAt: timestamp,
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const volumePurgeCreateRequest = z.strictObject({
  confirmation: z.string().min(1).max(100),
  password: z.string().min(8).max(128),
  reason: z.string().trim().min(3).max(200).optional(),
});

export const volumePurgeApproveRequest = z.strictObject({
  confirmation: z.string().min(1).max(100),
  password: z.string().min(8).max(128),
});
