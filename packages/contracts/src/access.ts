import { z } from "zod";
import { generation, resourceId } from "./resources";

const port = z.int().min(1024).max(65535);
const placement = z
  .array(resourceId)
  .max(12)
  .refine(
    (servers) => new Set(servers).size === servers.length,
    "Duplicate server",
  );
const hostName = z
  .string()
  .max(253)
  .refine(
    (value) => /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(value) || isIp(value),
    "Invalid upstream address",
  );

function isIp(value: string) {
  return (
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(value) &&
    value.split(".").every((part) => Number(part) <= 255)
  );
}

export const accessProxySettings = z
  .strictObject({
    port,
    healthPort: port,
    /** TLS passthrough listener used by PgBouncer; required for pooled chains. */
    poolPort: port.optional(),
    maxLagBytes: z.int().min(0).max(2_000_000_000),
    fallbackPrimary: z.boolean(),
  })
  .refine(
    (settings) =>
      settings.port !== settings.healthPort &&
      settings.poolPort !== settings.port &&
      settings.poolPort !== settings.healthPort,
    {
      path: ["healthPort"],
      message: "Use distinct traffic, pool and health ports",
    },
  );

export const pgbouncerSettings = z
  .strictObject({
    port,
    healthPort: port,
    poolMode: z.enum(["session", "transaction"]),
    maxClientConn: z.int().min(1).max(5000),
    defaultPoolSize: z.int().min(1).max(100),
    reservePoolSize: z.int().min(0).max(100),
    maxPreparedStatements: z.int().min(0).max(1000),
    serverConnectTimeout: z.int().min(1).max(60),
    queryTimeout: z.int().min(0).max(3600),
    queryWaitTimeout: z.int().min(1).max(3600),
    clientIdleTimeout: z.int().min(0).max(3600),
    idleTransactionTimeout: z.int().min(0).max(3600),
  })
  .refine((settings) => settings.port !== settings.healthPort, {
    path: ["healthPort"],
    message: "Use distinct traffic and health ports",
  });

export const externalUpstream = z.strictObject({
  kind: z.literal("external"),
  host: hostName,
  port: z.int().min(1).max(65535),
  /** Explicit claim checked against static cluster member addresses. */
  roleAware: z.literal(true),
});

export const accessUpstream = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("access"),
    accessPointId: resourceId,
  }),
  externalUpstream,
]);

const base = {
  name: z.string().regex(/^[a-z][a-z0-9-]{1,62}$/),
  clusterId: resourceId,
};

export const accessDraft = z.discriminatedUnion("kind", [
  z.strictObject({
    ...base,
    kind: z.literal("haproxy"),
    target: z.enum(["write", "read"]),
    settings: accessProxySettings,
  }),
  z.strictObject({
    ...base,
    kind: z.literal("pgbouncer"),
    target: z.literal("write"),
    upstream: accessUpstream,
    settings: pgbouncerSettings,
  }),
  z.strictObject({
    ...base,
    kind: z.literal("direct_admin"),
    target: z.literal("admin"),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("sentinel_native"),
    target: z.literal("sentinel"),
  }),
]);

export const accessChainDraft = z
  .strictObject({
    clusterId: resourceId,
    name: z.string().regex(/^[a-z][a-z0-9-]{1,50}$/),
    haproxyPlacement: placement,
    poolPlacement: placement,
    haproxySettings: accessProxySettings,
    poolSettings: pgbouncerSettings,
  })
  .refine((chain) => chain.haproxySettings.poolPort !== undefined, {
    path: ["haproxySettings", "poolPort"],
    message: "The PgBouncer upstream port is required for a chain.",
  });

export const accessScaleIntent = z.strictObject({
  kind: z.literal("access.scale"),
  resourceId,
  baseGeneration: generation,
  desired: z.strictObject({
    placement,
    settings: z.union([accessProxySettings, pgbouncerSettings]).optional(),
  }),
});

export const accessRetireIntent = z.strictObject({
  kind: z.literal("access.retire"),
  resourceId,
  baseGeneration: generation,
  desired: z.strictObject({}),
});

export const accessEndpoint = z.strictObject({
  host: z.string(),
  port: z.int().min(1).max(65535),
  name: z.string(),
  failureDomain: z.string().nullable(),
  healthPort: port.optional(),
  health: z.enum(["unknown", "healthy", "unhealthy", "stale"]),
  checkedAt: z.iso.datetime().nullable(),
  revision: generation.nullable(),
});

export const accessUpstreamView = z.strictObject({
  kind: z.enum(["access", "external"]),
  id: resourceId.nullable(),
  name: z.string(),
  host: z.string().nullable(),
  port: z.int().nullable(),
  status: z.string().nullable(),
});

export const connectionBudgetView = z.strictObject({
  maxConnections: z.int(),
  adminReserve: z.int(),
  directReserve: z.int(),
  perReplica: z.int(),
  pooledMax: z.int(),
  remaining: z.int(),
  sufficient: z.boolean(),
});

export const accessView = z.strictObject({
  id: resourceId,
  generation,
  clusterName: z.string(),
  spec: accessDraft,
  lifecycle: z.string(),
  operationId: resourceId.nullable(),
  endpoints: z.array(accessEndpoint),
  placement: z.array(resourceId),
  warnings: z.array(z.string()),
  exposures: z.array(
    z.strictObject({
      id: resourceId,
      kind: z.string(),
      status: z.string(),
      generation,
      endpoint: z.string().nullable(),
      verifiedAt: z.iso.datetime().nullable(),
    }),
  ),
  masterSet: z.string().nullable(),
  upstream: accessUpstreamView.nullable(),
  budget: connectionBudgetView.nullable(),
});

export const accessChainResult = z.strictObject({
  upstream: accessView,
  pool: accessView,
});
