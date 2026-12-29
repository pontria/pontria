import { z } from "zod";
import { resourceId, timestamp } from "./resources";

export const importResourceKind = z.enum([
  "postgresql",
  "redis",
  "etcd",
  "sentinel",
  "proxy",
  "container",
]);

export const importObservationView = z.strictObject({
  serverId: resourceId,
  observedAt: timestamp,
  readOnly: z.literal(true),
  lifecycle: z.literal("unmanaged"),
  network: z.strictObject({
    address: z.string(),
    cidr: z.string(),
    accessHealth: z.literal("ok"),
  }),
  observationHealth: z.strictObject({
    fresh: z.boolean(),
    code: z.string().nullable(),
    checkedAt: timestamp.nullable(),
  }),
  resources: z.array(
    z.strictObject({
      externalId: z.string(),
      kind: importResourceKind,
      name: z.string(),
      image: z.string(),
      state: z.string(),
      ownership: z.literal("external"),
      lifecycle: z.literal("unmanaged"),
    }),
  ),
  volumes: z.array(
    z.strictObject({
      externalId: z.string(),
      name: z.string(),
      ownership: z.literal("external"),
      lifecycle: z.literal("unmanaged"),
    }),
  ),
  conflicts: z.array(z.string()),
  warnings: z.array(z.string()),
  applySupported: z.literal(false),
});
