import { z } from "zod";
import { alias, port, secretAlias } from "./resources";

const apiVersion = z.literal("ha-manager.example/v1");
const metadata = z.strictObject({
  id: alias,
  name: z.string().min(1).optional(),
});
const versionRef = z.string().regex(/^catalog:[a-z][a-z0-9_-]+$/);
const backupPolicyRef = z.string().regex(/^backup:[a-z][a-z0-9_-]+$/);
const enabledTls = z.strictObject({
  enabled: z.literal(true),
  caRef: secretAlias,
});
const amount = z.int().positive();
const nonNegative = z.int().nonnegative();

function distinct<T>(items: T[], key: (item: T) => string) {
  return new Set(items.map(key)).size === items.length;
}

function uniqueHosts<T extends { serverRef: string }>(
  member: z.ZodType<T>,
  minimum: number,
) {
  return z
    .array(member)
    .min(minimum)
    .refine(
      (members) => distinct(members, (entry) => entry.serverRef),
      "Duplicate server",
    );
}

function exampleList<K extends string, T extends z.ZodType>(kind: K, spec: T) {
  return z.strictObject({
    apiVersion,
    kind: z.literal(kind),
    items: z
      .array(z.strictObject({ metadata, spec }))
      .min(1)
      .refine(
        (items) => distinct(items, (entry) => entry.metadata.id),
        "Duplicate resource alias",
      ),
  });
}

export const postgresExample = z.strictObject({
  apiVersion,
  kind: z.literal("PostgreSQLCluster"),
  metadata,
  spec: z
    .strictObject({
      lifecycle: z.literal("managed"),
      versionRef,
      networkRef: alias,
      failover: z.strictObject({
        engine: z.literal("patroni"),
        enabled: z.literal(true),
      }),
      replication: z.discriminatedUnion("mode", [
        z.strictObject({
          mode: z.literal("asynchronous"),
          maximumLagOnFailoverBytes: nonNegative,
          checkTimeline: z.boolean(),
        }),
        z.strictObject({
          mode: z.literal("synchronous"),
          synchronousNodeCount: amount,
          strict: z.boolean(),
          maximumLagOnFailoverBytes: nonNegative,
          checkTimeline: z.boolean(),
        }),
      ]),
      fencing: z.strictObject({
        watchdogMode: z.enum(["off", "auto", "required"]),
      }),
      members: uniqueHosts(
        z
          .strictObject({
            serverRef: alias,
            memberName: alias,
            pgPort: port,
            patroniPort: port,
          })
          .refine(
            (member) => member.pgPort !== member.patroniPort,
            "Ports must differ",
          ),
        3,
      ),
      consensus: z.strictObject({
        engine: z.literal("etcd"),
        members: uniqueHosts(
          z
            .strictObject({
              serverRef: alias,
              name: alias,
              clientPort: port,
              peerPort: port,
            })
            .refine(
              (member) => member.clientPort !== member.peerPort,
              "Ports must differ",
            ),
          3,
        ),
      }),
      tls: enabledTls,
      resourcesPerMember: z.strictObject({
        memoryLimitMiB: amount,
        cpuLimit: z.number().positive(),
        diskGiB: amount,
      }),
      databases: z
        .array(
          z.strictObject({
            name: z.string().regex(/^[a-z_][a-z0-9_]{0,62}$/),
            ownerRole: z.string().regex(/^[a-z_][a-z0-9_]{0,62}$/),
            secretRef: secretAlias,
          }),
        )
        .refine(
          (databases) => distinct(databases, (entry) => entry.name),
          "Duplicate database name",
        ),
      backupPolicyRef,
    })
    .superRefine((spec, ctx) => {
      if (
        spec.replication.mode === "synchronous" &&
        spec.replication.synchronousNodeCount >= spec.members.length
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["replication", "synchronousNodeCount"],
          message: "Insufficient standby members",
        });
      }
      if (
        !distinct(spec.members, (member) => member.memberName) ||
        !distinct(spec.consensus.members, (member) => member.name)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["members"],
          message: "Duplicate member name",
        });
      }
      const dataByServer = new Map(
        spec.members.map((member) => [
          member.serverRef,
          [member.pgPort, member.patroniPort],
        ]),
      );
      for (const [index, member] of spec.consensus.members.entries()) {
        const dataPorts = dataByServer.get(member.serverRef);
        if (
          dataPorts?.some(
            (port) => port === member.clientPort || port === member.peerPort,
          )
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["consensus", "members", index],
            message: "Consensus port overlaps with PostgreSQL on this server",
          });
        }
      }
    }),
});

export const redisExamples = exampleList(
  "RedisClusterList",
  z
    .strictObject({
      networkRef: alias,
      versionRef,
      failover: z.strictObject({
        engine: z.literal("sentinel"),
        enabled: z.literal(true),
        quorum: amount,
        masterSet: alias,
      }),
      initialPrimaryHint: alias,
      members: uniqueHosts(
        z
          .strictObject({
            serverRef: alias,
            dataPort: port,
            sentinelPort: port,
          })
          .refine(
            (member) => member.dataPort !== member.sentinelPort,
            "Ports must differ",
          ),
        3,
      ),
      persistence: z.discriminatedUnion("aof", [
        z.strictObject({
          aof: z.literal(true),
          appendfsync: z.enum(["always", "everysec", "no"]),
          rdb: z.boolean(),
        }),
        z.strictObject({ aof: z.literal(false), rdb: z.literal(true) }),
      ]),
      writeSafety: z.strictObject({
        minReplicasToWrite: nonNegative,
        minReplicasMaxLagSeconds: amount,
      }),
      resources: z.strictObject({
        maxmemoryMiB: amount,
        containerMemoryMiB: amount,
      }),
      evictionPolicy: z.enum([
        "noeviction",
        "allkeys-lru",
        "allkeys-lfu",
        "allkeys-random",
        "volatile-lru",
        "volatile-lfu",
        "volatile-random",
        "volatile-ttl",
      ]),
      tls: enabledTls,
      clientAclRef: secretAlias,
      backupPolicyRef,
    })
    .superRefine((spec, ctx) => {
      const count = spec.members.length;
      if (spec.failover.quorum < 2 || spec.failover.quorum > count) {
        ctx.addIssue({
          code: "custom",
          path: ["failover", "quorum"],
          message: "Quorum must fit the Sentinel membership",
        });
      }
      if (
        !spec.members.some(
          (member) => member.serverRef === spec.initialPrimaryHint,
        )
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["initialPrimaryHint"],
          message: "Primary hint must reference a member",
        });
      }
      if (spec.resources.maxmemoryMiB >= spec.resources.containerMemoryMiB) {
        ctx.addIssue({
          code: "custom",
          path: ["resources"],
          message: "Redis must have memory headroom",
        });
      }
      if (spec.writeSafety.minReplicasToWrite >= count) {
        ctx.addIssue({
          code: "custom",
          path: ["writeSafety", "minReplicasToWrite"],
          message: "Insufficient replica members",
        });
      }
    }),
);

const cidr = z.union([z.cidrv4(), z.cidrv6()]);
export const inventoryExample = z.strictObject({
  apiVersion,
  kind: z.literal("Inventory"),
  metadata: z.strictObject({ name: alias }),
  spec: z
    .strictObject({
      networks: z
        .array(
          z.strictObject({
            id: alias,
            type: z.enum(["existing", "overlay"]),
            cidrs: z.array(cidr).min(1),
          }),
        )
        .min(1)
        .refine(
          (items) => distinct(items, (entry) => entry.id),
          "Duplicate network",
        ),
      servers: z
        .array(
          z.strictObject({
            id: alias,
            privateAddress: z.union([z.ipv4(), z.ipv6()]),
            networkRef: alias,
            failureDomain: alias,
            resourceHints: z.strictObject({
              vcpus: amount,
              memoryMiB: amount,
              diskGiB: amount,
            }),
          }),
        )
        .min(1)
        .refine(
          (items) => distinct(items, (entry) => entry.id),
          "Duplicate server",
        ),
    })
    .refine(
      ({ servers, networks }) =>
        servers.every((server) =>
          networks.some((network) => network.id === server.networkRef),
        ),
      {
        path: ["servers"],
        message: "Server references an unknown network",
      },
    ),
});

const placement = uniqueHosts(
  z
    .strictObject({
      serverRef: alias,
      bindPort: port,
      healthPort: port,
    })
    .refine(
      (entry) => entry.bindPort !== entry.healthPort,
      "Ports must differ",
    ),
  1,
);

export const accessExamples = exampleList(
  "AccessPointList",
  z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("haproxy"),
      clusterRef: alias,
      target: z.enum(["write", "read"]),
      placement,
      maximumLagBytes: nonNegative.optional(),
      fallbackPrimary: z.literal(false).optional(),
      healthPolicy: z
        .discriminatedUnion("kind", [
          z.strictObject({
            kind: z.literal("patroni-primary"),
            requireFunctionalHealth: z.literal(true),
          }),
          z.strictObject({
            kind: z.literal("sentinel-majority-epoch-role"),
            failClosed: z.literal(true),
          }),
        ])
        .optional(),
      warning: z.literal("single-proxy-SPOF").optional(),
    }),
    z.strictObject({
      kind: z.literal("pgbouncer"),
      clusterRef: alias,
      target: z.literal("write"),
      placement,
      upstreamRef: alias,
      upstreamStrategy: z
        .string()
        .regex(/^(verified-ha-endpoint|per-host-haproxy):[a-z][a-z0-9_-]+$/),
      poolMode: z.enum(["session", "transaction"]),
      poolSettings: z.strictObject({
        maxClientConn: amount,
        defaultPoolSize: amount,
      }),
    }),
    z.strictObject({
      kind: z.literal("sentinel_native"),
      clusterRef: alias,
      target: z.literal("sentinel"),
    }),
    z.strictObject({
      kind: z.literal("direct_admin"),
      clusterRef: alias,
      target: z.literal("admin"),
    }),
  ]),
);

const exposure = { accessPointRef: alias, verification: z.literal("required") };
export const exposureExamples = exampleList(
  "ExposureList",
  z.discriminatedUnion("type", [
    z.strictObject({
      ...exposure,
      type: z.literal("tcp_lb"),
      management: z.literal("manual"),
      hostname: z.hostname(),
      port,
      health: z.strictObject({
        kind: z.literal("http-functional"),
        path: z.string().regex(/^\/[a-z0-9/_-]*$/),
        intervalSeconds: amount,
      }),
      backendsFrom: z.literal("healthy-access-replicas").optional(),
      tls: z.literal("passthrough"),
    }),
    z.strictObject({
      ...exposure,
      type: z.literal("dns_lb"),
      management: z.literal("manual"),
      hostname: z.hostname(),
      port,
      health: z.strictObject({
        kind: z.literal("http-functional"),
        path: z.string().regex(/^\/[a-z0-9/_-]*$/),
        intervalSeconds: amount,
      }),
      backendsFrom: z.literal("healthy-access-replicas").optional(),
      tls: z.literal("passthrough"),
      warnings: z.array(z.string()),
    }),
  ]),
);

export const accessScaleExample = z.strictObject({
  kind: z.literal("access.scale"),
  resourceId: alias,
  baseGeneration: amount,
  desired: z.strictObject({
    placement: z
      .array(alias)
      .min(1)
      .refine((items) => new Set(items).size === items.length),
  }),
  preview: z.strictObject({
    add: z.array(z.string()),
    removeAfterDrain: z.array(z.string()),
    unchangedDataMembers: z.array(alias),
    risks: z.array(z.string()),
    steps: z.array(
      z.strictObject({
        id: alias,
        kind: z.string(),
        target: z.string().optional(),
        dependsOn: z.array(alias),
      }),
    ),
  }),
});
