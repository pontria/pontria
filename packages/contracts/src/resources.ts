import { z } from "zod";

export const resourceId = z.uuid();
export const generation = z.int().min(1);
export const timestamp = z.iso.datetime();
export const port = z.int().min(1).max(65535);
export const alias = z.string().regex(/^[a-z][a-z0-9_-]{0,62}$/);
export const secretAlias = z.string().regex(/^secret:[a-z][a-z0-9_-]{0,62}$/);
export const secretRef = z.strictObject({
  id: resourceId,
  version: generation,
});
export const resourceKind = z.enum([
  "server",
  "network",
  "cluster",
  "accessPoint",
  "exposure",
  "backupPolicy",
]);
export const status = z.enum([
  "draft",
  "provisioning",
  "ready",
  "degraded",
  "unreachable",
  "failed",
  "deleting",
  "deleted",
]);
export const health = z.enum(["healthy", "degraded", "unhealthy", "unknown"]);

export const resource = z
  .strictObject({
    id: resourceId,
    workspaceId: resourceId,
    kind: resourceKind,
    generation,
    observedGeneration: generation.nullable(),
    status,
    health,
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  .refine(
    (value) =>
      value.observedGeneration === null ||
      value.observedGeneration <= value.generation,
    {
      path: ["observedGeneration"],
      message: "Observation generation exceeds desired generation",
    },
  );

export const observation = z.strictObject({
  resourceId,
  source: z.enum(["ssh", "docker", "engine", "proxy", "provider"]),
  observedAt: timestamp,
  receivedAt: timestamp,
  expiresAt: timestamp,
  revision: z.string().min(1).max(128),
  health,
  role: z
    .enum(["primary", "replica", "sentinel", "consensus", "unknown"])
    .optional(),
  replicationLagBytes: z.int().nonnegative().optional(),
});
