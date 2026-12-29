import { z } from "zod";

export type TunableMeta =
  | {
      kind: "integer";
      label: string;
      description: string;
      default: number;
      min: number;
      max: number;
      restart?: boolean;
    }
  | {
      kind: "number";
      label: string;
      description: string;
      default: number;
      min: number;
      max: number;
      restart?: boolean;
    }
  | {
      kind: "size";
      label: string;
      description: string;
      default: string;
      restart?: boolean;
    }
  | {
      kind: "duration";
      label: string;
      description: string;
      default: string;
      restart?: boolean;
    }
  | {
      kind: "boolean";
      label: string;
      description: string;
      default: boolean;
      restart?: boolean;
    }
  | {
      kind: "enum";
      label: string;
      description: string;
      default: string;
      values: readonly string[];
      restart?: boolean;
    }
  | {
      kind: "text";
      label: string;
      description: string;
      default: string;
      pattern?: RegExp;
      patternMessage?: string;
      maxLength?: number;
      restart?: boolean;
    };

export const pgDcsTunables: Record<string, TunableMeta> = {
  ttl: {
    kind: "integer",
    label: "TTL DCS (s)",
    description: "Leader lock TTL kept in etcd.",
    default: 30,
    min: 10,
    max: 120,
  },
  loop_wait: {
    kind: "integer",
    label: "Loop interval (s)",
    description: "Frequency at which Patroni evaluates cluster state.",
    default: 10,
    min: 1,
    max: 60,
  },
  retry_timeout: {
    kind: "integer",
    label: "Retry delay (s)",
    description: "Delay before retrying a failed DCS operation.",
    default: 10,
    min: 1,
    max: 60,
  },
};

function sizeSchema() {
  return z
    .string()
    .max(32)
    .regex(
      /^-?[0-9]+(?:\.[0-9]+)?(?:B|kB|MB|GB|TB)?$/,
      "Enter a valid PostgreSQL size (e.g. 128MB, 4GB).",
    );
}

function durationSchema() {
  return z
    .string()
    .max(32)
    .regex(
      /^[0-9]+(?:\.[0-9]+)?(?:ms|s|min|h|d)?$/,
      "Enter a valid PostgreSQL duration (e.g. 5min, 500ms).",
    );
}

export const pgParameterTunables: Record<string, TunableMeta> = {
  max_connections: {
    kind: "integer",
    label: "Maximum connections",
    description:
      "Maximum number of simultaneous connections accepted by PostgreSQL.",
    default: 100,
    min: 10,
    max: 1000,
    restart: true,
  },
  shared_buffers: {
    kind: "size",
    label: "Shared memory",
    description: "PostgreSQL shared cache size.",
    default: "128MB",
    restart: true,
  },
  work_mem: {
    kind: "size",
    label: "Work memory",
    description: "Memory allocated for internal sorting or hashing.",
    default: "4MB",
  },
  maintenance_work_mem: {
    kind: "size",
    label: "Maintenance memory",
    description:
      "Memory allocated to VACUUM, CREATE INDEX, and ALTER TABLE operations.",
    default: "64MB",
  },
  effective_cache_size: {
    kind: "size",
    label: "Estimated system cache",
    description: "Estimated memory available for the system disk cache.",
    default: "4GB",
  },
  max_worker_processes: {
    kind: "integer",
    label: "Background processes",
    description: "Maximum number of simultaneous background processes.",
    default: 8,
    min: 1,
    max: 128,
    restart: true,
  },
  max_parallel_workers: {
    kind: "integer",
    label: "Parallel workers",
    description: "Maximum number of parallel workers.",
    default: 8,
    min: 0,
    max: 128,
  },
  checkpoint_completion_target: {
    kind: "number",
    label: "Checkpoint completion target",
    description: "Fraction of the checkpoint interval dedicated to writing.",
    default: 0.9,
    min: 0,
    max: 1,
  },
  checkpoint_timeout: {
    kind: "duration",
    label: "Delay between checkpoints",
    description: "Maximum interval between two checkpoints.",
    default: "5min",
  },
  wal_compression: {
    kind: "enum",
    label: "Compression WAL",
    description: "Compresses full page images in the WAL.",
    default: "off",
    values: ["off", "on"],
  },
  wal_keep_size: {
    kind: "size",
    label: "Retained WAL size",
    description: "Minimum amount of WAL retained for replicas.",
    default: "0",
  },
  log_min_duration_statement: {
    kind: "integer",
    label: "SQL logging threshold (ms)",
    description: "Minimum statement duration to log (-1 disables).",
    default: -1,
    min: -1,
    max: 86_400_000,
  },
  log_statement: {
    kind: "enum",
    label: "Statement logging",
    description: "Logged statement categories.",
    default: "none",
    values: ["none", "ddl", "mod", "all"],
  },
  log_connections: {
    kind: "boolean",
    label: "Log connections",
    description: "Logs each new connection.",
    default: false,
  },
  log_disconnections: {
    kind: "boolean",
    label: "Log disconnections",
    description: "Logs session termination.",
    default: false,
  },
  log_lock_waits: {
    kind: "boolean",
    label: "Log lock waits",
    description: "Logs long lock waits.",
    default: false,
  },
  log_temp_files: {
    kind: "integer",
    label: "Temporary files threshold (kB)",
    description: "Minimum size of logged temporary files (-1 disables).",
    default: -1,
    min: -1,
    max: 1_048_576,
  },
  log_checkpoints: {
    kind: "boolean",
    label: "Log checkpoints",
    description: "Logs checkpoints and restart points.",
    default: false,
  },
  autovacuum: {
    kind: "boolean",
    label: "Autovacuum",
    description: "Enables automatic table cleanup.",
    default: true,
  },
  autovacuum_max_workers: {
    kind: "integer",
    label: "Autovacuum workers",
    description: "Maximum number of simultaneous autovacuum processes.",
    default: 3,
    min: 1,
    max: 64,
    restart: true,
  },
  autovacuum_naptime: {
    kind: "duration",
    label: "Autovacuum delay",
    description: "Interval between two autovacuum runs.",
    default: "1min",
  },
  autovacuum_vacuum_scale_factor: {
    kind: "number",
    label: "VACUUM threshold factor",
    description: "Fraction of the table triggering automatic VACUUM.",
    default: 0.2,
    min: 0,
    max: 1,
  },
  autovacuum_analyze_scale_factor: {
    kind: "number",
    label: "ANALYZE threshold factor",
    description: "Fraction of the table triggering automatic ANALYZE.",
    default: 0.1,
    min: 0,
    max: 1,
  },
  random_page_cost: {
    kind: "number",
    label: "Random page cost",
    description: "Planner cost of a random page read.",
    default: 4,
    min: 0,
    max: 100,
  },
  effective_io_concurrency: {
    kind: "integer",
    label: "I/O concurrency",
    description: "Estimated number of concurrent I/O requests.",
    default: 1,
    min: 0,
    max: 1000,
  },
  default_statistics_target: {
    kind: "integer",
    label: "Statistics target",
    description: "Default planner statistics detail level.",
    default: 100,
    min: 1,
    max: 10_000,
  },
  temp_buffers: {
    kind: "size",
    label: "Temp buffers",
    description: "Memory for temporary tables per session.",
    default: "8MB",
  },
  hot_standby_feedback: {
    kind: "boolean",
    label: "Standby feedback",
    description: "Forwards standby activity to the primary to limit conflicts.",
    default: false,
  },
  statement_timeout: {
    kind: "duration",
    label: "Statement timeout",
    description: "Cancels queries exceeding this duration (0 disables).",
    default: "0",
  },
  lock_timeout: {
    kind: "duration",
    label: "Lock timeout",
    description: "Cancels queries waiting for a lock beyond this duration.",
    default: "0",
  },
  idle_in_transaction_session_timeout: {
    kind: "duration",
    label: "Idle transaction timeout",
    description: "Closes sessions blocked in an open transaction.",
    default: "0",
  },
  track_functions: {
    kind: "enum",
    label: "Function tracking",
    description: "Enables function call statistics.",
    default: "off",
    values: ["off", "pl", "all"],
  },
};

export const redisDataTunables: Record<string, TunableMeta> = {
  timeout: {
    kind: "integer",
    label: "Client idle timeout (s)",
    description: "Closes inactive client connections (0 disables).",
    default: 0,
    min: 0,
    max: 86_400,
  },
  "tcp-keepalive": {
    kind: "integer",
    label: "TCP keepalive (s)",
    description: "TCP keepalive probe interval.",
    default: 300,
    min: 0,
    max: 3600,
  },
  hz: {
    kind: "integer",
    label: "Background task frequency (Hz)",
    description: "Number of background task cycles per second.",
    default: 10,
    min: 1,
    max: 500,
  },
  "dynamic-hz": {
    kind: "boolean",
    label: "Dynamic Hz",
    description: "Automatically adjusts background task frequency.",
    default: true,
  },
  maxclients: {
    kind: "integer",
    label: "Maximum clients",
    description: "Maximum number of simultaneous client connections.",
    default: 10_000,
    min: 1,
    max: 100_000,
  },
  "lazyfree-lazy-eviction": {
    kind: "boolean",
    label: "Deferred free on eviction",
    description: "Frees memory asynchronously on eviction.",
    default: false,
  },
  "lazyfree-lazy-expire": {
    kind: "boolean",
    label: "Deferred free on expiration",
    description: "Frees memory asynchronously on expiration.",
    default: false,
  },
  "lazyfree-lazy-server-del": {
    kind: "boolean",
    label: "Deferred free server deletion",
    description: "Frees memory asynchronously on internal deletion.",
    default: false,
  },
  "lazyfree-lazy-user-del": {
    kind: "boolean",
    label: "Deferred free DEL",
    description: "Frees memory asynchronously on DEL commands.",
    default: false,
  },
  "lazyfree-lazy-user-flush": {
    kind: "boolean",
    label: "Deferred free FLUSH",
    description: "Frees memory asynchronously on FLUSH commands.",
    default: false,
  },
  "slowlog-log-slower-than": {
    kind: "integer",
    label: "Slowlog threshold (µs)",
    description:
      "Minimum command duration to record in the slowlog (-1 disables).",
    default: 10_000,
    min: -1,
    max: 1_000_000_000,
  },
  "slowlog-max-len": {
    kind: "integer",
    label: "Slowlog size",
    description: "Maximum number of entries kept in the slowlog.",
    default: 128,
    min: 0,
    max: 1_048_576,
  },
  "latency-monitor-threshold": {
    kind: "integer",
    label: "Latency monitor threshold (ms)",
    description: "Minimum operation duration to record by the latency monitor.",
    default: 0,
    min: 0,
    max: 1_000_000_000,
  },
  "notify-keyspace-events": {
    kind: "text",
    label: "Keyspace events",
    description: "Notification event classes (e.g. Ex, KEA).",
    default: "",
    pattern: /^[A-Za-z]{0,20}$/,
    patternMessage: "Use only Redis event class letters (e.g. Ex).",
    maxLength: 20,
  },
  activerehashing: {
    kind: "boolean",
    label: "Active rehashing",
    description: "Enables progressive rehashing of hash tables.",
    default: true,
  },
  "maxmemory-samples": {
    kind: "integer",
    label: "Maxmemory samples",
    description: "Number of samples for eviction approximations.",
    default: 5,
    min: 1,
    max: 64,
  },
  activedefrag: {
    kind: "boolean",
    label: "Active defragmentation",
    description: "Enables active memory defragmentation.",
    default: false,
  },
};

export const redisSentinelTunables: Record<string, TunableMeta> = {
  "down-after-milliseconds": {
    kind: "integer",
    label: "Failure declaration delay (ms)",
    description:
      "No-response duration before a master or replica is declared offline.",
    default: 5000,
    min: 1000,
    max: 600_000,
  },
  "failover-timeout": {
    kind: "integer",
    label: "Failover delay (ms)",
    description: "Total window allowed to complete a failover.",
    default: 20_000,
    min: 1000,
    max: 600_000,
  },
  "parallel-syncs": {
    kind: "integer",
    label: "Parallel synchronization",
    description:
      "Number of replicas resynchronized simultaneously after a failover.",
    default: 1,
    min: 1,
    max: 10,
  },
};

function valueSchema(meta: TunableMeta) {
  switch (meta.kind) {
    case "integer":
      return z.int().min(meta.min).max(meta.max);
    case "number":
      return z.number().min(meta.min).max(meta.max);
    case "size":
      return sizeSchema();
    case "duration":
      return durationSchema();
    case "boolean":
      return z.boolean();
    case "enum":
      return z.enum(meta.values as [string, ...string[]]);
    case "text": {
      let schema = z.string().max(meta.maxLength ?? 200);
      if (meta.pattern)
        schema = schema.regex(meta.pattern, meta.patternMessage);
      return schema;
    }
  }
}

function tunablesSchema(map: Record<string, TunableMeta>) {
  return z.strictObject(
    Object.fromEntries(
      Object.entries(map).map(([name, meta]) => [
        name,
        valueSchema(meta).optional(),
      ]),
    ),
  );
}

export const pgDcsTuningSchema = tunablesSchema(pgDcsTunables);
export const pgParameterTuningSchema = tunablesSchema(pgParameterTunables);
export const redisDataTuningSchema = tunablesSchema(redisDataTunables);
export const redisSentinelTuningSchema = tunablesSchema(redisSentinelTunables);

export const pgTuningSchema = z
  .strictObject({
    dcs: pgDcsTuningSchema.optional(),
    postgresql: z
      .strictObject({
        parameters: pgParameterTuningSchema.optional(),
      })
      .optional(),
  })
  .strict();

export const redisTuningSchema = z
  .strictObject({
    redis: redisDataTuningSchema.optional(),
    sentinel: redisSentinelTuningSchema.optional(),
  })
  .strict();

export type PgTuning = z.infer<typeof pgTuningSchema>;
export type RedisTuning = z.infer<typeof redisTuningSchema>;

export function formatPgParameterValue(
  value: string | number | boolean,
): string {
  if (typeof value === "boolean") return value ? "on" : "off";
  return String(value);
}

export function formatRedisTunableValue(
  value: string | number | boolean,
): string {
  if (typeof value === "boolean") return value ? "yes" : "no";
  return String(value);
}

export function effectivePgTuning(tuning: PgTuning | undefined) {
  const dcs = tuning?.dcs as Record<string, unknown> | undefined;
  const parameters = Object.fromEntries(
    Object.entries(pgParameterTunables).map(([name, meta]) => {
      const value = (
        tuning?.postgresql?.parameters as Record<string, unknown> | undefined
      )?.[name];
      return [
        name,
        value === undefined
          ? meta.default
          : formatPgParameterValue(value as string | number | boolean),
      ];
    }),
  );
  return {
    ttl: Number(dcs?.ttl ?? pgDcsTunables.ttl?.default ?? 30),
    loop_wait: Number(dcs?.loop_wait ?? pgDcsTunables.loop_wait?.default ?? 10),
    retry_timeout: Number(
      dcs?.retry_timeout ?? pgDcsTunables.retry_timeout?.default ?? 10,
    ),
    postgresql: { parameters },
  };
}

export function effectiveRedisTuning(tuning: RedisTuning | undefined) {
  const redis = Object.fromEntries(
    Object.entries(redisDataTunables).map(([name, meta]) => {
      const value = (tuning?.redis as Record<string, unknown> | undefined)?.[
        name
      ];
      return [
        name,
        value === undefined
          ? formatRedisTunableValue(meta.default as string | number | boolean)
          : formatRedisTunableValue(value as string | number | boolean),
      ];
    }),
  );
  const sentinel = Object.fromEntries(
    Object.entries(redisSentinelTunables).map(([name, meta]) => [
      name,
      (tuning?.sentinel as Record<string, unknown> | undefined)?.[name] ??
        meta.default,
    ]),
  );
  return { redis, sentinel };
}

export const clusterConfigRevisionView = z.strictObject({
  id: z.string().uuid(),
  generation: z.int().positive(),
  actorName: z.string(),
  createdAt: z.string(),
  tuning: z.unknown(),
});

export const clusterConfigView = z.strictObject({
  clusterId: z.string().uuid(),
  engine: z.enum(["pg", "redis"]),
  generation: z.int().positive(),
  tuning: z.unknown(),
  effective: z.unknown(),
  files: z.array(
    z.strictObject({
      path: z.string().min(1),
      content: z.string(),
    }),
  ),
  history: z.array(clusterConfigRevisionView),
  restartParameters: z.array(z.string()),
});
