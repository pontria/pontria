import { describe, expect, it } from "vitest";
import {
  effectivePgTuning,
  effectiveRedisTuning,
  formatPgParameterValue,
  formatRedisTunableValue,
  pgTuningSchema,
  redisTuningSchema,
} from "./cluster-config.js";
import { clusterDesired } from "./clusters.js";
import { planIntent } from "./operations.js";

const serverId = "1d8f7133-bd56-4689-bdf7-aa69a5a751b1";
const resourceId = "1d8f7133-bd56-4689-bdf7-aa69a5a751b0";

describe("cluster tuning contracts", () => {
  it("accepts only allowlisted PostgreSQL and Redis tuning keys", () => {
    expect(
      pgTuningSchema.safeParse({
        dcs: { loop_wait: 15 },
        postgresql: {
          parameters: {
            work_mem: "8MB",
            max_connections: 120,
            log_connections: true,
            log_statement: "ddl",
          },
        },
      }).success,
    ).toBe(true);
    expect(
      pgTuningSchema.safeParse({
        postgresql: { parameters: { password_encryption: "md5" } },
      }).success,
    ).toBe(false);
    expect(
      pgTuningSchema.safeParse({
        postgresql: { parameters: { work_mem: "beaucoup" } },
      }).success,
    ).toBe(false);
    expect(pgTuningSchema.safeParse({ dcs: { loop_wait: 0 } }).success).toBe(
      false,
    );
    expect(
      redisTuningSchema.safeParse({
        redis: { timeout: 120, "notify-keyspace-events": "Ex" },
        sentinel: { "down-after-milliseconds": 6000, "parallel-syncs": 2 },
      }).success,
    ).toBe(true);
    expect(
      redisTuningSchema.safeParse({
        redis: { "maxmemory-policy": "allkeys-lru" },
      }).success,
    ).toBe(false);
    expect(
      redisTuningSchema.safeParse({
        sentinel: { "down-after-milliseconds": 100 },
      }).success,
    ).toBe(false);
  });

  it("merges tuning over defaults without exposing managed structural keys", () => {
    const pg = effectivePgTuning({
      dcs: { ttl: 45 },
      postgresql: { parameters: { work_mem: "8MB", log_connections: true } },
    });
    expect(pg.ttl).toBe(45);
    expect(pg.loop_wait).toBe(10);
    expect(pg.postgresql.parameters.work_mem).toBe("8MB");
    expect(pg.postgresql.parameters.log_connections).toBe("on");
    expect(pg.postgresql.parameters.max_connections).toBe(100);
    const redis = effectiveRedisTuning({
      redis: { timeout: 120, "dynamic-hz": false },
      sentinel: { "parallel-syncs": 2 },
    });
    expect(redis.redis.timeout).toBe("120");
    expect(redis.redis["dynamic-hz"]).toBe("no");
    expect(redis.redis["maxmemory-policy"]).toBeUndefined();
    expect(redis.sentinel["parallel-syncs"]).toBe(2);
    expect(redis.sentinel["down-after-milliseconds"]).toBe(5000);
  });

  it("formats values per engine and accepts config intents", () => {
    expect(formatPgParameterValue(true)).toBe("on");
    expect(formatPgParameterValue(false)).toBe("off");
    expect(formatRedisTunableValue(true)).toBe("yes");
    expect(formatRedisTunableValue(false)).toBe("no");
    expect(
      planIntent.parse({
        kind: "cluster.reload",
        resourceId,
        baseGeneration: 2,
        desired: {},
      }).kind,
    ).toBe("cluster.reload");
    const pgDesired = {
      engine: "pg",
      name: "pg-lab",
      versionRef: "catalog:postgres-18.7",
      placement: [1, 2, 3].map((index) => ({
        serverId: serverId.replace(/1$/, String(index)),
        memberName: `pg-${index}`,
        pgPort: 5432,
        patroniPort: 8008,
      })),
      consensus: [1, 2, 3].map((index) => ({
        serverId: serverId.replace(/1$/, String(index)),
        name: `etcd-${index}`,
        clientPort: 2379,
        peerPort: 2380,
      })),
      replication: { mode: "asynchronous", maximumLagOnFailoverBytes: 4096 },
      fencing: { watchdogMode: "auto" },
      resources: { memoryLimitMiB: 768, cpuLimit: 1.5, diskGiB: 10 },
      tls: { enabled: true },
      databases: [],
      tuning: { dcs: { loop_wait: 15 } },
    };
    expect(clusterDesired.safeParse(pgDesired).success).toBe(true);
    expect(
      planIntent.parse({
        kind: "cluster.config",
        resourceId,
        baseGeneration: 2,
        desired: pgDesired,
      }).kind,
    ).toBe("cluster.config");
  });
});
