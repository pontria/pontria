import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  postgresClusterDesired,
  redisClusterDesired,
  serviceDesired,
} from "@ha-manager/contracts";
import { database, secretRecord } from "@ha-manager/db";
import { type DevEnv, root } from "./dev-env";

async function hashPassword(password: string): Promise<string> {
  const require = createRequire(resolve(root, "apps/web/package.json"));
  const loaded = (await import(
    pathToFileURL(require.resolve("better-auth/crypto")).href
  )) as { hashPassword: (value: string) => Promise<string> };
  return loaded.hashPassword(password);
}

export async function bootstrapAdmin(env: DevEnv): Promise<void> {
  const db = await database();
  const password = await hashPassword(env.HA_DEV_PASSWORD);
  const existing = await db.workspace.findUnique({
    where: { instance: 1 },
    select: { id: true },
  });
  if (existing) {
    const user = await db.user.findUnique({
      where: { email: env.HA_DEV_EMAIL },
      select: { id: true },
    });
    if (!user) return;
    await db.account.updateMany({
      where: { userId: user.id, providerId: "credential" },
      data: { password },
    });
    return;
  }

  await db.$transaction(async (tx) => {
    const workspace = await tx.workspace.create({
      data: { name: env.HA_DEV_WORKSPACE, instance: 1, locale: "en" },
    });
    const user = await tx.user.create({
      data: { name: env.HA_DEV_NAME, email: env.HA_DEV_EMAIL },
    });
    await tx.account.create({
      data: {
        userId: user.id,
        providerId: "credential",
        accountId: user.id,
        password,
      },
    });
    await tx.membership.create({
      data: { workspaceId: workspace.id, userId: user.id, role: "admin" },
    });
    await tx.audit.create({
      data: {
        workspaceId: workspace.id,
        actorId: user.id,
        action: "setup.admin.created",
        targetId: user.id,
        requestId: "dev-seed",
        outcome: "success",
      },
    });
  });
}

export async function seedDemoData(): Promise<"seeded" | "kept"> {
  const db = await database();
  const workspace = await db.workspace.findFirstOrThrow();
  if ((await db.server.count({ where: { workspaceId: workspace.id } })) > 0) {
    return "kept";
  }

  const now = Date.now();
  const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000);
  const iso = (minutesAgo: number) => at(minutesAgo).toISOString();
  const observationTtlMs = 7 * 24 * 60 * 60_000;

  const networkPrivate = await db.network.create({
    data: {
      workspaceId: workspace.id,
      name: "prod-private",
      type: "existing",
      cidr: "10.20.0.0/24",
      allowedEndpoints: [
        "10.20.0.11:5432",
        "10.20.0.11:6432",
        "10.20.0.12:5432",
      ],
    },
  });
  const networkMesh = await db.network.create({
    data: {
      workspaceId: workspace.id,
      name: "edge-mesh",
      type: "overlay",
      cidr: "10.30.0.0/24",
      allowedEndpoints: ["10.30.0.10:6432"],
    },
  });

  const serverSpecs = [
    {
      name: "pg-eu-1",
      ip: "10.20.0.11",
      verified: true,
      zone: "eu-west-a",
      networkId: networkPrivate.id,
    },
    {
      name: "pg-eu-2",
      ip: "10.20.0.12",
      verified: true,
      zone: "eu-west-b",
      networkId: networkPrivate.id,
    },
    {
      name: "pg-eu-3",
      ip: "10.20.0.13",
      verified: true,
      zone: "eu-west-c",
      networkId: networkPrivate.id,
    },
    {
      name: "redis-eu-1",
      ip: "10.20.0.21",
      verified: true,
      zone: "eu-west-a",
      networkId: networkPrivate.id,
    },
    {
      name: "edge-fra-1",
      ip: "10.30.0.10",
      verified: false,
      zone: "fra-1",
      networkId: networkMesh.id,
    },
    {
      name: "lab-draft",
      ip: null,
      verified: false,
      zone: null,
      networkId: null,
    },
  ];
  const servers = new Map<string, { id: string; ip: string | null }>();
  for (const spec of serverSpecs) {
    const created = await db.server.create({
      data: {
        workspaceId: workspace.id,
        name: spec.name,
        status: spec.verified ? "ready" : "draft",
        failureDomain: spec.zone,
        networkId: spec.networkId,
      },
    });
    servers.set(spec.name, { id: created.id, ip: spec.ip });
    if (spec.ip) {
      await db.sSHConnection.create({
        data: {
          serverId: created.id,
          address: spec.ip,
          port: 22,
          username: "ha-admin",
          route: "direct",
          publicKey:
            "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDevPublicKeyPlaceholder",
          secretId: `secret-dev-${spec.name}`,
          hostFingerprint: `SHA256:dev-${spec.name}`,
          // Leave unverified so the worker does not overwrite demo observations
          // against unreachable seed hosts.
          verifiedAt: null,
        },
      });
    }
    if (spec.verified && spec.ip) {
      await db.hostObservation.create({
        data: {
          serverId: created.id,
          checkedAt: at(2),
          expiresAt: new Date(now + observationTtlMs),
          outcome: {
            ssh: "connected",
            sftp: "verified",
            code: null,
            checkedAt: iso(2),
            facts: {
              os: "Debian 13",
              architecture: "arm64",
              cpuCount: 4,
              memoryMiB: 8192,
              availableDiskMiB: 42000,
              addresses: [spec.ip],
              listeningPorts: spec.name.startsWith("pg")
                ? [22, 5432, 6432]
                : [22, 6379, 26379],
              networkReported: true,
              portsReported: true,
              docker: "available",
              dockerVersion: "29.10.2",
              composeVersion: "2.40.0",
              externalContainers: [],
            },
          },
        },
      });
      await db.portReservation.create({
        data: {
          serverId: created.id,
          protocol: "tcp",
          address: spec.ip,
          port: spec.name.startsWith("pg") ? 5432 : 6379,
          state: "reserved",
        },
      });
    }
  }

  const server = (name: string) => {
    const found = servers.get(name);
    if (!found) throw new Error(`Missing seed server ${name}`);
    return found;
  };

  const pgPlacement = (cluster: string) =>
    ["pg-eu-1", "pg-eu-2", "pg-eu-3"].map((name, i) => ({
      serverId: server(name).id,
      memberName: `${cluster}-${i + 1}`,
      pgPort: 5432,
      patroniPort: 8008,
    }));
  const pgConsensus = (cluster: string) =>
    ["pg-eu-1", "pg-eu-2", "pg-eu-3"].map((name, i) => ({
      serverId: server(name).id,
      name: `${cluster}-etcd-${i + 1}`,
      clientPort: 2379,
      peerPort: 2380,
    }));
  const redisPlacement = (cluster: string) =>
    ["redis-eu-1", "pg-eu-1", "pg-eu-2"].map((name, i) => ({
      serverId: server(name).id,
      memberName: `${cluster}-${i + 1}`,
      dataPort: 6379,
    }));
  const redisConsensus = (cluster: string) =>
    ["redis-eu-1", "pg-eu-1", "pg-eu-2"].map((name, i) => ({
      serverId: server(name).id,
      name: `${cluster}-sentinel-${i + 1}`,
      sentinelPort: 26379,
    }));

  const pgDesired = (cluster: string, strict: boolean) =>
    postgresClusterDesired.parse({
      engine: "pg",
      name: cluster,
      versionRef: "catalog:postgres-18.7",
      placement: pgPlacement(cluster),
      consensus: pgConsensus(cluster),
      replication: strict
        ? {
            mode: "synchronous",
            synchronousNodeCount: 1,
            strict: true,
            maximumLagOnFailoverBytes: 4096,
          }
        : { mode: "asynchronous", maximumLagOnFailoverBytes: 8192 },
      fencing: { watchdogMode: "off" },
      resources: { memoryLimitMiB: 768, cpuLimit: 1.5, diskGiB: 10 },
      tls: { enabled: true },
      databases:
        cluster === "pg-prod"
          ? [{ name: "app_orders", ownerRole: "app_orders_owner" }]
          : [],
    });
  const redisDesired = (cluster: string) =>
    redisClusterDesired.parse({
      engine: "redis",
      name: cluster,
      versionRef: "catalog:redis-8.4.10",
      masterSet: "redis-master",
      placement: redisPlacement(cluster),
      consensus: redisConsensus(cluster),
      initialPrimaryHint: `${cluster}-1`,
      failover: { engine: "sentinel", quorum: 2 },
      persistence: { aof: true, appendfsync: "everysec", rdb: true },
      writeSafety: { minReplicasToWrite: 1, minReplicasMaxLagSeconds: 10 },
      resources: { maxmemoryMiB: 256, containerMemoryMiB: 512 },
      evictionPolicy: "noeviction",
      tls: { enabled: true },
      clientUser: "app",
    });

  async function createPgCluster(cluster: {
    name: string;
    status: string;
    health: string;
    strict: boolean;
    quorum: boolean;
    healthyEtcd: number;
  }) {
    const desired = pgDesired(cluster.name, cluster.strict);
    const created = await db.cluster.create({
      data: {
        workspaceId: workspace.id,
        name: cluster.name,
        engine: "pg",
        status: cluster.status,
        health: cluster.health,
        version: "18.7",
        generation: 2,
        observedGeneration: 2,
        desiredSpec: desired,
        desiredSpecHash: `sha256:${"a".repeat(64)}`,
        observed: {
          checkedAt: iso(1),
          leaderName: `${cluster.name}-1`,
          etcdHealthy: pgConsensus(cluster.name)
            .slice(0, cluster.healthyEtcd)
            .map((member) => member.name),
          etcdQuorum: cluster.quorum,
          etcdExpected: 3,
          members: pgPlacement(cluster.name).map((member, i) => ({
            name: member.memberName,
            patroniRole:
              i === 0
                ? "leader"
                : cluster.strict && i === 1
                  ? "sync_standby"
                  : "replica",
          })),
        },
      },
    });
    for (const [i, member] of pgPlacement(cluster.name).entries()) {
      await db.clusterMember.create({
        data: {
          clusterId: created.id,
          serverId: member.serverId,
          stableMemberName: member.memberName,
          actualRole: i === 0 ? "primary" : "replica",
          state: i === 0 ? "running" : "streaming",
          timeline: 1,
          lagBytes: i === 0 ? 0 : 1024 * i,
          lastObservedAt: at(1),
        },
      });
    }
    for (const [i, member] of pgConsensus(cluster.name).entries()) {
      await db.consensusMember.create({
        data: {
          clusterId: created.id,
          serverId: member.serverId,
          kind: "etcd",
          configuredName: member.name,
          state: i < cluster.healthyEtcd ? "healthy" : "unknown",
          lastObservedAt: at(1),
        },
      });
    }
    return created;
  }

  async function createRedisCluster(cluster: {
    name: string;
    status: string;
    health: string;
    known: boolean;
  }) {
    const desired = redisDesired(cluster.name);
    const created = await db.cluster.create({
      data: {
        workspaceId: workspace.id,
        name: cluster.name,
        engine: "redis",
        status: cluster.status,
        health: cluster.health,
        version: "8.4.10",
        generation: 1,
        observedGeneration: cluster.known ? 1 : null,
        desiredSpec: desired,
        desiredSpecHash: `sha256:${"b".repeat(64)}`,
        ...(cluster.known
          ? {
              observed: {
                checkedAt: iso(1),
                masterSet: "redis-master",
                leaderName: `${cluster.name}-1`,
                masterAddress: "10.20.0.21:6379",
                sentinelHealthy: redisConsensus(cluster.name).map(
                  (member) => member.name,
                ),
                sentinelExpected: 3,
                sentinelAgreement: 3,
                sentinelQuorum: true,
                replication: "asynchronous",
                members: redisPlacement(cluster.name).map((member, i) => ({
                  name: member.memberName,
                  role: i === 0 ? "master" : "replica",
                  state: "running",
                })),
              },
            }
          : {}),
      },
    });
    for (const [i, member] of redisPlacement(cluster.name).entries()) {
      await db.clusterMember.create({
        data: {
          clusterId: created.id,
          serverId: member.serverId,
          stableMemberName: member.memberName,
          actualRole: i === 0 ? "primary" : "replica",
          state: cluster.known ? "running" : "unknown",
          lagBytes: i === 0 ? 0 : 512 * i,
          lastObservedAt: cluster.known ? at(1) : null,
        },
      });
    }
    for (const member of redisConsensus(cluster.name)) {
      await db.consensusMember.create({
        data: {
          clusterId: created.id,
          serverId: member.serverId,
          kind: "sentinel",
          configuredName: member.name,
          state: cluster.known ? "healthy" : "unknown",
          lastObservedAt: cluster.known ? at(1) : null,
        },
      });
    }
    return created;
  }

  const pgProd = await createPgCluster({
    name: "pg-prod",
    status: "ready",
    health: "healthy",
    strict: true,
    quorum: true,
    healthyEtcd: 3,
  });
  const pgStaging = await createPgCluster({
    name: "pg-staging",
    status: "degraded",
    health: "degraded",
    strict: false,
    quorum: false,
    healthyEtcd: 2,
  });
  const redisProd = await createRedisCluster({
    name: "redis-prod",
    status: "ready",
    health: "healthy",
    known: true,
  });
  await createRedisCluster({
    name: "redis-edge",
    status: "ready",
    health: "unknown",
    known: false,
  });

  const pgHaproxySpec = {
    name: "pg-prod-rw",
    kind: "haproxy",
    clusterId: pgProd.id,
    target: "write",
    settings: {
      port: 6432,
      healthPort: 8404,
      poolPort: 6434,
      maxLagBytes: 1048576,
      fallbackPrimary: true,
    },
  };
  const haproxy = await db.accessPoint.create({
    data: {
      workspaceId: workspace.id,
      clusterId: pgProd.id,
      name: "pg-prod-rw",
      kind: "haproxy",
      target: "write",
      lifecycle: "ready",
      spec: pgHaproxySpec,
      updatedAt: at(30),
    },
  });
  for (const name of ["pg-eu-1", "pg-eu-2"]) {
    const host = server(name);
    await db.accessReplica.create({
      data: {
        accessPointId: haproxy.id,
        serverId: host.id,
        address: host.ip ?? "10.20.0.11",
        port: 6432,
        poolPort: 6434,
        healthPort: 8404,
        status: "ready",
        health: "healthy",
        checkedAt: at(1),
        generation: 1,
        configRevision: 1,
        configHash: `sha256:${"c".repeat(64)}`,
      },
    });
  }
  const pgbouncerSpec = {
    name: "pg-prod-pool",
    kind: "pgbouncer",
    clusterId: pgProd.id,
    target: "write",
    upstream: { kind: "access", accessPointId: haproxy.id },
    settings: {
      port: 6433,
      healthPort: 8405,
      poolMode: "transaction",
      maxClientConn: 100,
      defaultPoolSize: 10,
      reservePoolSize: 5,
      maxPreparedStatements: 100,
      serverConnectTimeout: 5,
      queryTimeout: 0,
      queryWaitTimeout: 10,
      clientIdleTimeout: 0,
      idleTransactionTimeout: 0,
    },
  };
  const pool = await db.accessPoint.create({
    data: {
      workspaceId: workspace.id,
      clusterId: pgProd.id,
      name: "pg-prod-pool",
      kind: "pgbouncer",
      target: "write",
      lifecycle: "ready",
      spec: pgbouncerSpec,
      upstreamId: haproxy.id,
      updatedAt: at(20),
    },
  });
  for (const [i, name] of ["pg-eu-1", "pg-eu-2"].entries()) {
    const host = server(name);
    await db.accessReplica.create({
      data: {
        accessPointId: pool.id,
        serverId: host.id,
        address: host.ip ?? "10.20.0.11",
        port: 6433,
        healthPort: 8405,
        status: i === 0 ? "ready" : "pending",
        health: i === 0 ? "healthy" : "unknown",
        checkedAt: i === 0 ? at(1) : null,
        generation: 1,
      },
    });
  }
  const sentinelSpec = {
    name: "redis-prod-sentinel",
    kind: "sentinel_native",
    clusterId: redisProd.id,
    target: "sentinel",
  };
  await db.accessPoint.create({
    data: {
      workspaceId: workspace.id,
      clusterId: redisProd.id,
      name: "redis-prod-sentinel",
      kind: "sentinel_native",
      target: "sentinel",
      lifecycle: "ready",
      spec: sentinelSpec,
      updatedAt: at(10),
    },
  });

  const lbExposure = await db.exposure.create({
    data: {
      accessPointId: haproxy.id,
      kind: "tcp_lb",
      hostname: "pg-prod.db.dev.test",
      port: 25432,
      tlsMode: "passthrough",
      status: "ready",
      verifiedAt: at(5),
    },
  });
  await db.loadBalancer.create({
    data: {
      exposureId: lbExposure.id,
      mode: "manual",
      modeType: "tcp_lb",
      healthPolicy: {
        kind: "http-functional",
        path: "/ready",
        intervalSeconds: 10,
      },
      manualConfirmedAt: at(5),
    },
  });

  const pgPolicy = await db.backupPolicy.create({
    data: {
      workspaceId: workspace.id,
      clusterId: pgProd.id,
      name: "pg-prod-quotidien",
      kind: "pg_full",
      schedule: "daily",
      timeOfDay: "02:00",
      timezone: "UTC",
      retentionCount: 3,
      enabled: true,
      lastRunAt: at(180),
    },
  });
  const redisPolicy = await db.backupPolicy.create({
    data: {
      workspaceId: workspace.id,
      clusterId: redisProd.id,
      name: "redis-prod-horaire",
      kind: "redis_rdb",
      schedule: "hourly",
      timeOfDay: "02:00",
      timezone: "UTC",
      retentionCount: 2,
      enabled: true,
      lastRunAt: at(30),
    },
  });
  await db.backupPolicy.create({
    data: {
      workspaceId: workspace.id,
      clusterId: null,
      name: "cp-quotidien",
      kind: "cp_sqlite",
      schedule: "daily",
      timeOfDay: "03:00",
      timezone: "UTC",
      retentionCount: 3,
      enabled: true,
      lastRunAt: at(200),
    },
  });
  const pgRun = await db.backupRun.create({
    data: {
      workspaceId: workspace.id,
      policyId: pgPolicy.id,
      clusterId: pgProd.id,
      kind: "pg_full",
      status: "verified",
      startedAt: at(180),
      finishedAt: at(175),
      artifactRef: "s3://dev/pg-prod/base-20261226",
      checksum: "sha256:dev-pg-full",
      sizeBytes: 123456789,
      manifest: { pruned: false, backupStopTime: iso(175) },
    },
  });
  await db.backupRun.create({
    data: {
      workspaceId: workspace.id,
      policyId: redisPolicy.id,
      clusterId: redisProd.id,
      kind: "redis_rdb",
      status: "verified",
      startedAt: at(60),
      finishedAt: at(58),
      artifactRef: "s3://dev/redis-prod/dump-20261226.rdb.enc",
      checksum: "sha256:dev-redis-rdb",
      sizeBytes: 8388608,
      manifest: { pruned: false },
    },
  });
  await db.restoreRun.create({
    data: {
      workspaceId: workspace.id,
      backupRunId: pgRun.id,
      clusterId: pgProd.id,
      status: "succeeded",
      startedAt: at(30),
      finishedAt: at(25),
      result: { isolated: true, verified: true },
    },
  });

  for (const [i, operation] of [
    {
      kind: "service.apply",
      state: "succeeded",
      resourceKind: "service",
      minutes: 12,
    },
    {
      kind: "cluster.restart",
      state: "failed",
      resourceKind: "cluster",
      minutes: 64,
    },
    {
      kind: "access.scale",
      state: "waiting_operator",
      resourceKind: "accessPoint",
      minutes: 78,
    },
    {
      kind: "cluster.replace_consensus",
      state: "waiting_operator",
      resourceKind: "cluster",
      minutes: 96,
    },
  ].entries()) {
    const op = await db.operation.create({
      data: {
        workspaceId: workspace.id,
        kind: operation.kind,
        state: operation.state,
        idempotencyKey: `dev-op-${i}`,
        resourceKind: operation.resourceKind,
        resourceId:
          operation.resourceKind === "cluster" ? pgStaging.id : pgProd.id,
        createdAt: at(operation.minutes),
        updatedAt: at(operation.minutes),
      },
    });
    await db.operationStep.create({
      data: {
        operationId: op.id,
        stableKey: "plan",
        sequence: 1,
        dependsOn: [],
        action: "prepare",
        safetyClass: "reversible",
        specHash: `sha256:${"d".repeat(64)}`,
        state:
          operation.state === "succeeded"
            ? "succeeded"
            : operation.state === "failed"
              ? "failed"
              : "pending",
      },
    });
  }

  for (const [index, service] of [
    {
      name: "web-lab",
      status: "ready",
      health: "healthy",
      observedGeneration: 1,
      image: "docker.io/library/nginx:1.27",
      publishPort: 18080,
    },
    {
      name: "worker-lab",
      status: "degraded",
      health: "unknown",
      observedGeneration: null,
      image: "docker.io/library/busybox:1.36",
      publishPort: null,
    },
  ].entries()) {
    const desired = serviceDesired.parse({
      kind: "stateless",
      name: service.name,
      serverId: server("pg-eu-1").id,
      image: service.image,
      containerPort: 80,
      publishPort: service.publishPort,
      bindIp: "127.0.0.1",
      volume: null,
    });
    await db.serviceInstance.create({
      data: {
        workspaceId: workspace.id,
        serverId: server("pg-eu-1").id,
        name: service.name,
        kind: "stateless",
        generation: 1,
        observedGeneration: service.observedGeneration,
        status: service.status,
        health: service.health,
        desiredSpec: desired,
        desiredSpecHash: `sha256:${String(index + 1).repeat(64)}`,
        instanceName: `${service.name}-dev`,
        configRevision: 1,
        ...(service.observedGeneration
          ? { observed: { container: `container-${service.name}` } }
          : {}),
      },
    });
  }

  const ordersDb = await db.database.create({
    data: {
      clusterId: pgProd.id,
      name: "app_orders",
      ownerRole: "app_orders_owner",
      status: "ready",
    },
  });
  await db.clusterRole.create({
    data: {
      clusterId: pgProd.id,
      username: "app_orders_owner",
      status: "ready",
    },
  });
  const readerSecret = secretRecord(
    workspace.id,
    "pg_credential",
    Buffer.from(
      JSON.stringify({
        username: "app_orders_reader",
        password: "dev-reader-password",
      }),
      "utf8",
    ),
  );
  await db.secret.create({ data: readerSecret });
  const readerRole = await db.clusterRole.create({
    data: {
      clusterId: pgProd.id,
      username: "app_orders_reader",
      status: "ready",
      secretId: readerSecret.id,
      lastRotatedAt: at(1440),
    },
  });
  await db.databaseGrant.create({
    data: {
      databaseId: ordersDb.id,
      roleId: readerRole.id,
      grants: ["connect", "read"],
    },
  });
  await db.redisAcl.create({
    data: {
      workspaceId: workspace.id,
      clusterId: redisProd.id,
      username: "app_reader",
      policy: "read_only",
      keyPattern: "app:*",
      status: "active",
      lastRotatedAt: at(60),
    },
  });
  await db.dataTask.create({
    data: {
      workspaceId: workspace.id,
      clusterId: pgProd.id,
      kind: "pg_create_database",
      status: "succeeded",
      startedAt: at(10),
      finishedAt: at(9),
      result: { database: "app_orders" },
    },
  });

  for (const [index, sample] of [
    {
      resourceKind: "cluster",
      resourceId: pgProd.id,
      metric: "cpu_usage",
      value: 42.5,
      unit: "percent",
    },
    {
      resourceKind: "cluster",
      resourceId: pgProd.id,
      metric: "memory_usage",
      value: 3184,
      unit: "MiB",
    },
    {
      resourceKind: "cluster",
      resourceId: pgProd.id,
      metric: "replication_lag",
      value: 2048,
      unit: "bytes",
    },
    {
      resourceKind: "cluster",
      resourceId: redisProd.id,
      metric: "memory_usage",
      value: 196,
      unit: "MiB",
    },
    {
      resourceKind: "cluster",
      resourceId: redisProd.id,
      metric: "connected_clients",
      value: 37,
      unit: "clients",
    },
  ].entries()) {
    await db.metricSample.create({
      data: { workspaceId: workspace.id, ...sample, capturedAt: at(index + 1) },
    });
  }
  await db.alert.create({
    data: {
      workspaceId: workspace.id,
      dedupKey: "dev-backup-stale",
      resourceKind: "backup",
      resourceId: pgRun.id,
      rule: "backup_stale",
      severity: "warning",
      status: "open",
      message: "Late pg-prod backup",
      firstSeenAt: at(120),
      lastSeenAt: at(4),
    },
  });
  await db.alert.create({
    data: {
      workspaceId: workspace.id,
      dedupKey: "dev-restore-failed",
      resourceKind: "cluster",
      resourceId: pgStaging.id,
      rule: "restore_failed",
      severity: "critical",
      status: "open",
      message: "Isolated restore failed on pg-staging",
      firstSeenAt: at(240),
      lastSeenAt: at(15),
    },
  });

  return "seeded";
}
