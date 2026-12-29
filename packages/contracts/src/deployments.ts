import { z } from "zod";
import { alias, generation, port, resourceId, timestamp } from "./resources";

export const networkType = z.enum(["existing", "overlay"]);
const cidr = z.union([z.cidrv4(), z.cidrv6()]);

export const networkDraft = z.strictObject({
  name: z.string().trim().min(1).max(100),
  type: networkType,
  cidr,
  allowedEndpoints: z
    .array(z.string().trim().min(1).max(200))
    .max(50)
    .default([]),
});

export const networkPatch = z.strictObject({
  name: z.string().trim().min(1).max(100).optional(),
  type: networkType.optional(),
  allowedEndpoints: z
    .array(z.string().trim().min(1).max(200))
    .max(50)
    .optional(),
});

export const networkView = z.strictObject({
  id: resourceId,
  name: z.string(),
  type: networkType,
  cidr,
  allowedEndpoints: z.array(z.string()),
  serverCount: z.int().nonnegative(),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const serviceImage = z
  .string()
  .max(255)
  .regex(
    /^[a-z0-9][a-z0-9._/-]*(?::[a-zA-Z0-9._-]+)?(?:@sha256:[a-f0-9]{64})?$/,
    "Invalid image reference",
  );

export const volumeSpec = z.strictObject({
  name: alias,
  mountPath: z
    .string()
    .max(200)
    .regex(/^\/[a-zA-Z0-9][a-zA-Z0-9/_-]*$/),
});

export const serviceEnvKey = z.string().regex(/^[A-Z][A-Z0-9_]{0,127}$/);

export function hasControlCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) return true;
  }
  return false;
}

export const serviceEnvValue = z
  .string()
  .max(4096)
  .refine((value) => !hasControlCharacters(value), "Invalid environment value");

export const serviceEnvVar = z.strictObject({
  key: serviceEnvKey,
  value: serviceEnvValue,
});

export const serviceSecretRef = z.strictObject({
  key: serviceEnvKey,
  secretId: resourceId,
});

export const serviceTemplateRef = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,47}$/),
  version: z.int().positive(),
});

export const serviceDesired = z
  .strictObject({
    kind: z.literal("stateless"),
    name: alias,
    serverId: resourceId,
    image: serviceImage,
    containerPort: port,
    publishPort: port.nullable(),
    bindIp: z.enum(["127.0.0.1", "0.0.0.0"]),
    volume: volumeSpec.nullable(),
    env: z.array(serviceEnvVar).max(64).default([]),
    secrets: z.array(serviceSecretRef).max(32).default([]),
    pullPolicy: z.enum(["never", "missing"]).default("never"),
    template: serviceTemplateRef.nullable().default(null),
  })
  .refine(
    (value) => {
      const keys = [
        ...value.env.map((entry) => entry.key),
        ...value.secrets.map((entry) => entry.key),
      ];
      return new Set(keys).size === keys.length;
    },
    { message: "Duplicate environment key" },
  );

export const serviceApplyIntent = z.strictObject({
  kind: z.literal("service.apply"),
  resourceId,
  baseGeneration: generation,
  desired: serviceDesired,
});

export const serviceRemoveIntent = z.strictObject({
  kind: z.literal("service.remove"),
  resourceId,
  baseGeneration: generation,
});

export const serviceVolumeView = z.strictObject({
  id: resourceId,
  serverId: resourceId,
  serverName: z.string(),
  name: z.string(),
  mountPath: z.string(),
  dataPath: z.string(),
  lifecycle: z.string(),
});

export const deploymentVolumePurgeRequest = z.strictObject({
  confirmation: z.string().min(1).max(100),
  reason: z.string().trim().min(3).max(200).optional(),
});

export const deploymentVolumePurgeVolumeView = z.strictObject({
  serverId: resourceId,
  serverName: z.string(),
  name: z.string(),
  lifecycle: z.string(),
});

export const deploymentVolumePurgeView = z.strictObject({
  id: resourceId,
  deploymentId: resourceId,
  status: z.enum(["queued", "running", "succeeded", "failed"]),
  reason: z.string().nullable(),
  volumes: z.array(deploymentVolumePurgeVolumeView),
  requestedBy: resourceId,
  result: z.record(z.string(), z.unknown()).nullable(),
  error: z.string().nullable(),
  startedAt: timestamp.nullable(),
  finishedAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const deploymentView = z.strictObject({
  id: resourceId,
  name: alias,
  kind: z.literal("stateless"),
  serverId: resourceId,
  serverName: z.string(),
  generation,
  observedGeneration: generation.nullable(),
  status: z.enum([
    "draft",
    "provisioning",
    "ready",
    "degraded",
    "unreachable",
    "failed",
    "deleting",
    "deleted",
  ]),
  health: z.enum(["healthy", "degraded", "unhealthy", "unknown"]),
  desiredSpec: serviceDesired,
  desiredSpecHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  configRevision: z.int().nonnegative(),
  observed: z.record(z.string(), z.unknown()).nullable(),
  instances: z.array(z.string()),
  volumes: z.array(serviceVolumeView).default([]),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const preflightResult = z.strictObject({
  ready: z.boolean(),
  issues: z.array(
    z.strictObject({
      code: z.string(),
      message: z.string(),
    }),
  ),
  checkedAt: timestamp.nullable(),
});

export function serviceSecretPlaceholder(secretId: string): string {
  return `__HA_SECRET_${secretId}__`;
}

export function escapeServiceEnvValue(value: string): string {
  return value.replaceAll("$", () => "$$");
}

export function substituteServiceSecretPlaceholder(
  artifact: string,
  secretId: string,
  value: string,
): string {
  const placeholder = serviceSecretPlaceholder(secretId);
  if (!artifact.includes(placeholder)) return artifact;
  const encoded = JSON.stringify(escapeServiceEnvValue(value)).slice(1, -1);
  return artifact.split(placeholder).join(encoded);
}

export function hasUnresolvedServiceSecret(artifact: string): boolean {
  return (
    artifact.includes("__HA_SECRET_") &&
    /__HA_SECRET_[0-9a-f-]{36}__/.test(artifact)
  );
}
