import { z } from "zod";
import { generation, resourceId, timestamp } from "./resources";

const hostname = z
  .string()
  .max(253)
  .regex(/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i, "Invalid hostname");
const port = z.int().min(1).max(65535);
const tlsMode = z.enum(["passthrough", "terminate"]);
const healthPath = z
  .string()
  .max(200)
  .regex(/^\/[a-zA-Z0-9_./-]*$/, "Invalid health path");

export const lbHealthPolicy = z.strictObject({
  kind: z.literal("http-functional"),
  path: healthPath,
  intervalSeconds: z.int().min(5).max(300),
});

export const manualLbDraft = z.discriminatedUnion("kind", [
  z.strictObject({
    accessPointId: resourceId,
    kind: z.literal("tcp_lb"),
    hostname,
    port,
    tlsMode,
    health: lbHealthPolicy,
  }),
  z.strictObject({
    accessPointId: resourceId,
    kind: z.literal("dns_lb"),
    hostname,
    port,
    tlsMode,
    health: lbHealthPolicy,
  }),
  z.strictObject({
    accessPointId: resourceId,
    kind: z.literal("vip"),
    hostname: hostname.nullable(),
    port,
    tlsMode,
    health: lbHealthPolicy,
    notes: z.string().max(500),
  }),
]);

export const exposureKind = z.enum([
  "private",
  "direct",
  "tcp_lb",
  "dns_lb",
  "vip",
]);

export const exposurePatch = z.strictObject({
  baseGeneration: generation,
  hostname: hostname.optional(),
  port: port.optional(),
  tlsMode: tlsMode.optional(),
  health: lbHealthPolicy.optional(),
  notes: z.string().max(500).optional(),
  retired: z.literal(true).optional(),
});

export const exposureBackend = z.strictObject({
  serverId: resourceId,
  serverName: z.string(),
  failureDomain: z.string().nullable(),
  host: z.string(),
  port,
  healthPort: port.nullable(),
  health: z.enum(["unknown", "healthy", "unhealthy", "stale"]),
});

export const exposureView = z.strictObject({
  id: resourceId,
  accessPointId: resourceId,
  accessPointName: z.string(),
  clusterId: resourceId,
  clusterName: z.string(),
  clusterEngine: z.string(),
  kind: exposureKind,
  hostname: z.string().nullable(),
  port: z.int().nullable(),
  tlsMode: z.enum(["passthrough", "terminate"]).nullable(),
  endpoint: z.string().nullable(),
  generation,
  status: z.string(),
  verifiedAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
  warnings: z.array(z.string()),
  backends: z.array(exposureBackend),
  loadBalancer: z
    .strictObject({
      mode: z.string(),
      modeType: z.string(),
      providerStatus: z.string().nullable(),
      manualConfirmedOperationId: resourceId.nullable(),
      manualConfirmedAt: timestamp.nullable(),
    })
    .nullable(),
});

export const exposureGuide = z.strictObject({
  exposureId: resourceId,
  kind: exposureKind,
  title: z.string(),
  endpoint: z.string(),
  backends: z.array(exposureBackend),
  tls: z.strictObject({
    mode: z.string(),
    instructions: z.array(z.string()),
  }),
  firewall: z.array(z.string()),
  health: z.strictObject({
    path: z.string(),
    intervalSeconds: z.int(),
  }),
  checklist: z.array(z.string()),
  warnings: z.array(z.string()),
  snippets: z.array(
    z.strictObject({
      label: z.string(),
      text: z.string(),
    }),
  ),
});

export const exposureVerifyRequest = z
  .strictObject({
    confirmBackendRemoval: z.boolean().optional(),
    operationId: resourceId.optional(),
    probeHost: hostname.optional(),
    probePort: port.optional(),
  })
  .refine((body) => !body.confirmBackendRemoval || Boolean(body.operationId), {
    path: ["operationId"],
    message: "Pending operation required to confirm removal.",
  });

export const exposureVerifyResponse = z.strictObject({
  exposure: exposureView,
  probe: z
    .strictObject({
      checkedAt: timestamp,
      targetHost: z.string(),
      targetPort: port,
      reachable: z.boolean(),
    })
    .nullable(),
});
