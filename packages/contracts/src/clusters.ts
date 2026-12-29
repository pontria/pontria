import { z } from "zod";
import { pgTuningSchema, redisTuningSchema } from "./cluster-config";
import { alias, generation, port, resourceId, timestamp } from "./resources";

const identifier = z.string().regex(/^[a-z_][a-z0-9_]{0,62}$/);
const amount = z.int().positive();

export const clusterMemberPlacement = z
  .strictObject({
    serverId: resourceId,
    memberName: alias,
    pgPort: port,
    patroniPort: port,
  })
  .refine((member) => member.pgPort !== member.patroniPort, {
    path: ["patroniPort"],
    message: "PostgreSQL and Patroni ports must differ.",
  });

export const consensusMemberPlacement = z
  .strictObject({
    serverId: resourceId,
    name: alias,
    clientPort: port,
    peerPort: port,
  })
  .refine((member) => member.clientPort !== member.peerPort, {
    path: ["peerPort"],
    message: "etcd client and peer ports must differ.",
  });

export const clusterReplication = z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("asynchronous"),
    maximumLagOnFailoverBytes: z.int().nonnegative(),
  }),
  z.strictObject({
    mode: z.literal("synchronous"),
    synchronousNodeCount: z.int().min(1).max(2),
    strict: z.boolean(),
    maximumLagOnFailoverBytes: z.int().nonnegative(),
  }),
]);

export const postgresClusterDesired = z
  .strictObject({
    engine: z.literal("pg"),
    name: alias,
    versionRef: z.literal("catalog:postgres-18.7"),
    placement: z.array(clusterMemberPlacement).min(3).max(4),
    consensus: z.array(consensusMemberPlacement).length(3),
    replication: clusterReplication,
    fencing: z.strictObject({
      watchdogMode: z.enum(["off", "auto", "required"]),
    }),
    resources: z.strictObject({
      memoryLimitMiB: amount,
      cpuLimit: z.number().positive().max(64),
      diskGiB: amount,
    }),
    tls: z.strictObject({ enabled: z.literal(true) }),
    tuning: pgTuningSchema.optional(),
    databases: z
      .array(
        z.strictObject({
          name: identifier.refine(
            (name) =>
              ![
                "postgres",
                "template0",
                "template1",
                "pgbouncer",
                "ha_health",
              ].includes(name),
            "Reserved database name",
          ),
          ownerRole: identifier.refine(
            (role) => !["postgres", "replicator", "ha_health"].includes(role),
            "Reserved role",
          ),
        }),
      )
      .max(8)
      .refine(
        (items) =>
          new Set(items.map((item) => item.name)).size === items.length,
        "Duplicate database name",
      )
      .refine(
        (items) =>
          new Set(items.map((item) => item.ownerRole)).size === items.length,
        "Duplicate owner role",
      ),
  })
  .superRefine((spec, ctx) => {
    const unique = <T>(items: T[], key: (item: T) => string) =>
      new Set(items.map(key)).size === items.length;
    if (!unique(spec.placement, (item) => item.serverId))
      ctx.addIssue({
        code: "custom",
        path: ["placement"],
        message: "A server can host only one PostgreSQL member of the cluster.",
      });
    if (!unique(spec.placement, (item) => item.memberName))
      ctx.addIssue({
        code: "custom",
        path: ["placement"],
        message: "Duplicate PostgreSQL member name.",
      });
    if (!unique(spec.consensus, (item) => item.serverId))
      ctx.addIssue({
        code: "custom",
        path: ["consensus"],
        message: "A server can host only one etcd voter of the cluster.",
      });
    if (!unique(spec.consensus, (item) => item.name))
      ctx.addIssue({
        code: "custom",
        path: ["consensus"],
        message: "Duplicate etcd member name.",
      });
    const byServer = new Map(
      spec.placement.map((member) => [
        member.serverId,
        [member.pgPort, member.patroniPort],
      ]),
    );
    for (const [index, member] of spec.consensus.entries()) {
      const dataPorts = byServer.get(member.serverId);
      if (
        dataPorts?.some(
          (value) => value === member.clientPort || value === member.peerPort,
        )
      )
        ctx.addIssue({
          code: "custom",
          path: ["consensus", index],
          message: "etcd port conflicts with PostgreSQL on this server.",
        });
    }
  });

export const redisDataPlacement = z.strictObject({
  serverId: resourceId,
  memberName: alias,
  dataPort: port,
});

export const redisSentinelPlacement = z.strictObject({
  serverId: resourceId,
  name: alias,
  sentinelPort: port,
});

export const redisPersistence = z.discriminatedUnion("aof", [
  z.strictObject({
    aof: z.literal(true),
    appendfsync: z.enum(["always", "everysec", "no"]),
    rdb: z.boolean(),
  }),
  z.strictObject({ aof: z.literal(false), rdb: z.literal(true) }),
]);

export const redisEvictionPolicy = z.enum([
  "noeviction",
  "allkeys-lru",
  "allkeys-lfu",
  "allkeys-random",
  "volatile-lru",
  "volatile-lfu",
  "volatile-random",
  "volatile-ttl",
]);

export const redisClusterDesired = z
  .strictObject({
    engine: z.literal("redis"),
    name: alias,
    versionRef: z.literal("catalog:redis-8.4.10"),
    masterSet: alias,
    placement: z.array(redisDataPlacement).length(3),
    consensus: z.array(redisSentinelPlacement).length(3),
    initialPrimaryHint: alias,
    failover: z.strictObject({
      engine: z.literal("sentinel"),
      quorum: z.int().min(2).max(3),
    }),
    persistence: redisPersistence,
    writeSafety: z.strictObject({
      minReplicasToWrite: z.int().min(0).max(2),
      minReplicasMaxLagSeconds: z.int().positive(),
    }),
    resources: z
      .strictObject({
        maxmemoryMiB: amount,
        containerMemoryMiB: amount,
      })
      .refine(
        (resources) => resources.maxmemoryMiB < resources.containerMemoryMiB,
        {
          path: ["maxmemoryMiB"],
          message: "Redis must keep a memory margin above maxmemory.",
        },
      ),
    evictionPolicy: redisEvictionPolicy,
    tls: z.strictObject({ enabled: z.literal(true) }),
    clientUser: identifier,
    tuning: redisTuningSchema.optional(),
  })
  .superRefine((spec, ctx) => {
    const unique = <T>(items: T[], key: (item: T) => string) =>
      new Set(items.map(key)).size === items.length;
    if (!unique(spec.placement, (item) => item.serverId))
      ctx.addIssue({
        code: "custom",
        path: ["placement"],
        message: "A server can host only one Redis member of the cluster.",
      });
    if (!unique(spec.placement, (item) => item.memberName))
      ctx.addIssue({
        code: "custom",
        path: ["placement"],
        message: "Duplicate Redis member name.",
      });
    if (!unique(spec.consensus, (item) => item.serverId))
      ctx.addIssue({
        code: "custom",
        path: ["consensus"],
        message: "A server can host only one Sentinel for the cluster.",
      });
    if (!unique(spec.consensus, (item) => item.name))
      ctx.addIssue({
        code: "custom",
        path: ["consensus"],
        message: "Duplicate Sentinel name.",
      });
    if (
      !spec.placement.some(
        (member) => member.memberName === spec.initialPrimaryHint,
      )
    )
      ctx.addIssue({
        code: "custom",
        path: ["initialPrimaryHint"],
        message: "The primary index must reference a member.",
      });
    if (spec.failover.quorum > spec.consensus.length)
      ctx.addIssue({
        code: "custom",
        path: ["failover", "quorum"],
        message: "Sentinel quorum must fit within the placement.",
      });
    const dataByServer = new Map(
      spec.placement.map((member) => [member.serverId, member.dataPort]),
    );
    for (const [index, sentinel] of spec.consensus.entries()) {
      if (dataByServer.get(sentinel.serverId) === sentinel.sentinelPort)
        ctx.addIssue({
          code: "custom",
          path: ["consensus", index],
          message: "Sentinel port conflicts with Redis on this server.",
        });
    }
  });

export const clusterDesired = z.union([
  postgresClusterDesired,
  redisClusterDesired,
]);

export const clusterApplyIntent = z.strictObject({
  kind: z.literal("cluster.apply"),
  resourceId,
  baseGeneration: generation,
  desired: clusterDesired,
});

export const clusterSwitchoverIntent = z.strictObject({
  kind: z.literal("cluster.switchover"),
  resourceId,
  baseGeneration: generation,
  desired: z.strictObject({ targetMember: alias }),
});

export const clusterRestartIntent = z.strictObject({
  kind: z.literal("cluster.restart"),
  resourceId,
  baseGeneration: generation,
  desired: z.strictObject({ targetMember: alias }),
});

export const clusterConfigIntent = z.strictObject({
  kind: z.literal("cluster.config"),
  resourceId,
  baseGeneration: generation,
  desired: clusterDesired,
});

export const clusterReloadIntent = z.strictObject({
  kind: z.literal("cluster.reload"),
  resourceId,
  baseGeneration: generation,
  desired: z.strictObject({}),
});

export const clusterMemberView = z.strictObject({
  memberName: z.string(),
  serverId: resourceId,
  serverName: z.string(),
  failureDomain: z.string().nullable(),
  actualRole: z.enum(["primary", "replica", "unknown"]),
  state: z.string(),
  timeline: z.int().nullable(),
  lagBytes: z.int().nullable(),
  lastObservedAt: timestamp.nullable(),
});

export const consensusMemberView = z.strictObject({
  name: z.string(),
  serverId: resourceId,
  serverName: z.string(),
  kind: z.string(),
  state: z.string(),
  lastObservedAt: timestamp.nullable(),
});

export const clusterView = z.strictObject({
  id: resourceId,
  name: alias,
  engine: z.enum(["pg", "redis"]),
  generation,
  observedGeneration: generation.nullable(),
  status: z.string(),
  health: z.enum(["healthy", "degraded", "unhealthy", "unknown"]),
  version: z.string().nullable(),
  desiredSpec: clusterDesired.nullable(),
  desiredSpecHash: z.string().nullable(),
  observed: z.record(z.string(), z.unknown()).nullable(),
  members: z.array(clusterMemberView),
  consensus: z.array(consensusMemberView),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const databaseView = z.strictObject({
  id: resourceId,
  name: z.string(),
  ownerRole: z.string(),
  status: z.string(),
  secretRef: z
    .strictObject({ id: resourceId, kind: z.string(), version: generation })
    .nullable(),
  grants: z.array(
    z.strictObject({
      roleId: resourceId,
      username: z.string(),
      grants: z.array(z.enum(["connect", "read", "write"])),
    }),
  ),
  createdAt: timestamp,
});
