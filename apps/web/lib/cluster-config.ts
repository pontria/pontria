import {
  type clusterConfigRevisionView,
  type clusterConfigView,
  clusterDesired,
  effectivePgTuning,
  effectiveRedisTuning,
  formatPgParameterValue,
  pgDcsTunables,
  pgParameterTunables,
  redisDataTunables,
  redisSentinelTunables,
} from "@ha-manager/contracts";
import { database } from "@ha-manager/db";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { z as zod } from "zod";
import { type Environment, fail, requirePermission } from "./api";
import { clusterDto, loadCluster } from "./cluster-shared";

type ConfigView = zod.infer<typeof clusterConfigView>;
type RevisionView = zod.infer<typeof clusterConfigRevisionView>;
type Desired = zod.infer<typeof clusterDesired>;

const pgBaseParameters: Record<string, string | number> = {
  ssl: "on",
  ssl_cert_file: "/run/ha/pki/node.crt",
  ssl_key_file: "/run/ha/pki/node.key",
  ssl_ca_file: "/run/ha/pki/ca.crt",
  password_encryption: "scram-sha-256",
  wal_level: "replica",
  hot_standby: "on",
  wal_log_hints: "on",
  max_connections: 100,
  unix_socket_directories: "/var/run/postgresql",
  archive_mode: "on",
  archive_timeout: "60",
};

function pgEffective(desired: Extract<Desired, { engine: "pg" }>) {
  const tuning = effectivePgTuning(desired.tuning);
  const parameters = { ...pgBaseParameters };
  for (const [name, value] of Object.entries(
    tuning.postgresql.parameters as Record<string, string>,
  )) {
    parameters[name] = value;
  }
  return {
    ttl: tuning.ttl,
    loop_wait: tuning.loop_wait,
    retry_timeout: tuning.retry_timeout,
    maximum_lag_on_failover: desired.replication.maximumLagOnFailoverBytes,
    synchronous_mode: desired.replication.mode === "synchronous",
    ...(desired.replication.mode === "synchronous"
      ? {
          synchronous_mode_strict: desired.replication.strict,
          synchronous_node_count: desired.replication.synchronousNodeCount,
        }
      : {}),
    postgresql: { parameters },
  };
}

function pgConfigFile(desired: Extract<Desired, { engine: "pg" }>) {
  const tuning = effectivePgTuning(desired.tuning);
  const custom = desired.tuning?.postgresql?.parameters ?? {};
  const project = `ha-pg-${desired.name}-cluster`;
  const lines = [
    "# patroni.yml — managed sections preview (secrets masked)",
    `scope: ${JSON.stringify(project)}`,
    'name: "<member>"',
    "bootstrap:",
    "  dcs:",
    `    ttl: ${tuning.ttl}`,
    `    loop_wait: ${tuning.loop_wait}`,
    `    retry_timeout: ${tuning.retry_timeout}`,
    `    maximum_lag_on_failover: ${desired.replication.maximumLagOnFailoverBytes}`,
    `    synchronous_mode: ${desired.replication.mode === "synchronous"}`,
    ...(desired.replication.mode === "synchronous"
      ? [
          `    synchronous_mode_strict: ${desired.replication.strict}`,
          `    synchronous_node_count: ${desired.replication.synchronousNodeCount}`,
        ]
      : []),
    "    postgresql:",
    "      parameters:",
    ...(Object.keys(custom).length === 0
      ? ["        {} # no custom setting"]
      : Object.entries(custom).map(
          ([name, value]) =>
            `        ${name}: ${JSON.stringify(
              formatPgParameterValue(value as string | number | boolean),
            )}`,
        )),
    "restapi:",
    "  authentication:",
    "    username: patroni",
    '    password: "••••••"',
    "etcd3:",
    "  protocol: https",
    "postgresql:",
    "  parameters:",
    ...Object.entries(pgBaseParameters).map(
      ([name, value]) => `    ${name}: ${JSON.stringify(value)}`,
    ),
    "  authentication:",
    "    superuser:",
    '      password: "••••••"',
    "    replication:",
    '      password: "••••••"',
  ];
  return lines.join("\n");
}

function redisEffective(desired: Extract<Desired, { engine: "redis" }>) {
  return effectiveRedisTuning(desired.tuning);
}

function redisConfigFiles(desired: Extract<Desired, { engine: "redis" }>) {
  const placement = desired.placement[0];
  const consensus = desired.consensus[0];
  const effective = effectiveRedisTuning(desired.tuning);
  const customRedis = desired.tuning?.redis ?? {};
  const redisLines = [
    "# redis.conf — preview (secrets masked)",
    "port 0",
    `tls-port ${placement?.dataPort ?? 6379}`,
    "tls-cert-file /pki/node.crt",
    "tls-key-file /pki/node.key",
    "tls-ca-cert-file /pki/ca.crt",
    "tls-auth-clients yes",
    "tls-replication yes",
    "bind 0.0.0.0",
    "protected-mode yes",
    "daemonize no",
    "dir /data",
    "aclfile /data/users.acl",
    "dbfilename dump.rdb",
    `appendonly ${desired.persistence.aof ? "yes" : "no"}`,
    ...(desired.persistence.aof
      ? [
          `appendfsync ${desired.persistence.appendfsync}`,
          "aof-use-rdb-preamble yes",
        ]
      : []),
    ...(desired.persistence.rdb
      ? ['save "3600 1 300 100 60 10000"']
      : ['save ""']),
    `maxmemory ${desired.resources.maxmemoryMiB * 1024 * 1024}`,
    `maxmemory-policy ${desired.evictionPolicy}`,
    `min-replicas-to-write ${desired.writeSafety.minReplicasToWrite}`,
    `min-replicas-max-lag ${desired.writeSafety.minReplicasMaxLagSeconds}`,
    "replica-read-only yes",
    "masteruser replica",
    'masterauth "••••••"',
    'replica-announce-ip "<address>"',
    `replica-announce-port ${placement?.dataPort ?? 6379}`,
    "loglevel notice",
    ...Object.keys(customRedis).map(
      (name) => `${name} ${effective.redis[name]}`,
    ),
  ];
  const sentinelLines = [
    "# sentinel.conf — preview (secrets masked)",
    "port 0",
    `tls-port ${consensus?.sentinelPort ?? 26379}`,
    "tls-cert-file /pki/node.crt",
    "tls-key-file /pki/node.key",
    "tls-ca-cert-file /pki/ca.crt",
    "tls-auth-clients yes",
    "tls-replication yes",
    "bind 0.0.0.0",
    "protected-mode yes",
    "daemonize no",
    "dir /data",
    `sentinel monitor ${desired.masterSet} <primary> ${placement?.dataPort ?? 6379} ${desired.failover.quorum}`,
    `sentinel auth-user ${desired.masterSet} sentinel`,
    `sentinel auth-pass ${desired.masterSet} "••••••"`,
    `sentinel down-after-milliseconds ${desired.masterSet} ${effective.sentinel["down-after-milliseconds"]}`,
    `sentinel parallel-syncs ${desired.masterSet} ${effective.sentinel["parallel-syncs"]}`,
    `sentinel failover-timeout ${desired.masterSet} ${effective.sentinel["failover-timeout"]}`,
    "sentinel deny-scripts-reconfig yes",
    'requirepass "••••••"',
    'sentinel sentinel-pass "••••••"',
    "loglevel notice",
  ];
  return [
    { path: "configs/redis.conf", content: redisLines.join("\n") },
    { path: "configs/sentinel.conf", content: sentinelLines.join("\n") },
  ];
}

export function clusterConfigPayload(
  cluster: {
    id: string;
    engine: string;
    generation: number;
    desiredSpec: unknown;
  },
  history: RevisionView[] = [],
): ConfigView | null {
  const parsed = clusterDesired.safeParse(cluster.desiredSpec);
  if (!parsed.success) return null;
  const desired = parsed.data;
  if (desired.engine === "pg") {
    const tuning = desired.tuning ?? {};
    const configuredRestart = Object.entries(
      desired.tuning?.postgresql?.parameters ?? {},
    )
      .filter(([name]) => pgParameterTunables[name]?.restart)
      .map(([name]) => name);
    return {
      clusterId: cluster.id,
      engine: "pg",
      generation: cluster.generation,
      tuning,
      effective: pgEffective(desired),
      files: [{ path: "configs/patroni.yml", content: pgConfigFile(desired) }],
      history,
      restartParameters: configuredRestart,
    };
  }
  return {
    clusterId: cluster.id,
    engine: "redis",
    generation: cluster.generation,
    tuning: desired.tuning ?? {},
    effective: redisEffective(desired),
    files: redisConfigFiles(desired),
    history,
    restartParameters: [],
  };
}

export function registerClusterConfig(api: OpenAPIHono<Environment>) {
  api.openAPIRegistry.registerPath({
    method: "get",
    path: "/clusters/{id}/config",
    request: { params: zod.object({ id: zod.uuid() }) },
    responses: {
      200: { description: "GET /clusters/{id}/config" },
      401: { description: "Authentication required" },
      403: { description: "Permission denied" },
      404: { description: "Cluster not found" },
    },
  });

  api.get(
    "/clusters/:id/config",
    requirePermission("workspace:read"),
    async (c) => {
      const id = zod.uuid().safeParse(c.req.param("id"));
      if (!id.success) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      const db = await database();
      const cluster = await loadCluster(
        db,
        c.get("actor").workspaceId,
        id.data,
      );
      if (!cluster) return fail(c, 404, "E_NOT_FOUND", "Cluster not found.");
      if (cluster.engine !== "pg" && cluster.engine !== "redis")
        return fail(c, 400, "E_INVALID_REQUEST", "Unsupported cluster engine.");
      const view = clusterDto(cluster);
      const revisions = await db.clusterConfigRevision.findMany({
        where: { clusterId: cluster.id },
        orderBy: { createdAt: "desc" },
        take: 20,
      });
      const actorIds = [...new Set(revisions.map((entry) => entry.actorId))];
      const users = actorIds.length
        ? await db.user.findMany({
            where: { id: { in: actorIds } },
            select: { id: true, name: true },
          })
        : [];
      const actorNames = new Map(users.map((user) => [user.id, user.name]));
      const history: RevisionView[] = revisions.map((entry) => ({
        id: entry.id,
        generation: entry.generation,
        actorName: actorNames.get(entry.actorId) ?? "Administrator",
        createdAt: entry.createdAt.toISOString(),
        tuning: entry.tuning,
      }));
      const payload = clusterConfigPayload(
        {
          id: view.id,
          engine: view.engine,
          generation: view.generation,
          desiredSpec: view.desiredSpec,
        },
        history,
      );
      if (!payload)
        return fail(
          c,
          400,
          "E_INVALID_REQUEST",
          "The cluster's declared configuration is unreadable.",
        );
      return c.json(payload, 200);
    },
  );
}

export const clusterConfigTunableLabels = {
  dcs: pgDcsTunables,
  parameters: pgParameterTunables,
  redis: redisDataTunables,
  sentinel: redisSentinelTunables,
} as const;
