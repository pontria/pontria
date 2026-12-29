import { describe, expect, it } from "vitest";
import { accessChainDraft, accessDraft, pgbouncerSettings } from "./access.js";
import {
  clusterApplyIntent,
  clusterDesired,
  redisClusterDesired,
} from "./clusters.js";
import {
  deploymentVolumePurgeRequest,
  deploymentVolumePurgeView,
  networkDraft,
  serviceApplyIntent,
} from "./deployments.js";
import {
  exposureKind,
  exposurePatch,
  exposureVerifyRequest,
  manualLbDraft,
} from "./exposures.js";
import {
  accessScaleIntent,
  apiError,
  operationEvent,
  operationState,
  planIntent,
} from "./operations.js";
import { resource } from "./resources.js";
import { serverUsageView } from "./servers.js";

const id = "1d8f7133-bd56-4689-bdf7-aa69a5a751b0";
const instant = "2026-12-24T12:00:00.000Z";

describe("HTTP contracts", () => {
  const intent = {
    kind: "access.scale",
    resourceId: id,
    baseGeneration: 4,
    desired: { placement: [id] },
  };

  it("accepts an access scale plan with persistent UUIDs", () => {
    expect(accessScaleIntent.parse(intent)).toEqual(intent);
  });

  it.each([
    { resourceId: "pg-pool" },
    { baseGeneration: 0 },
    { desired: { placement: [id, id] } },
    { desired: { placement: [id], command: "ignored" } },
  ])("rejects an invalid plan payload %j", (invalid) => {
    expect(accessScaleIntent.safeParse({ ...intent, ...invalid }).success).toBe(
      false,
    );
  });

  it("rejects a future observation generation", () => {
    expect(
      resource.safeParse({
        id,
        workspaceId: id,
        kind: "cluster",
        status: "draft",
        health: "unknown",
        generation: 1,
        observedGeneration: 2,
        createdAt: instant,
        updatedAt: instant,
      }).success,
    ).toBe(false);
  });

  it("validates deployment volume purge requests and views", () => {
    expect(
      deploymentVolumePurgeRequest.parse({
        confirmation: "pgadmin4",
        reason: "disk space reclamation",
      }),
    ).toEqual({
      confirmation: "pgadmin4",
      reason: "disk space reclamation",
    });
    expect(deploymentVolumePurgeRequest.safeParse({}).success).toBe(false);
    expect(
      deploymentVolumePurgeView.parse({
        id,
        deploymentId: id,
        status: "queued",
        reason: null,
        volumes: [
          {
            serverId: id,
            serverName: "host-1",
            name: "ha-1d8f7133bd56-data",
            lifecycle: "retain",
          },
        ],
        requestedBy: id,
        result: null,
        error: null,
        startedAt: null,
        finishedAt: null,
        createdAt: instant,
        updatedAt: instant,
      }).status,
    ).toBe("queued");
  });

  it("validates stateless service intents, networks and sanitized events", () => {
    const service = {
      kind: "service.apply",
      resourceId: id,
      baseGeneration: 1,
      desired: {
        kind: "stateless",
        name: "web-lab",
        serverId: id,
        image: "ha-manager-lab-stateless:1",
        containerPort: 8080,
        publishPort: 18080,
        bindIp: "127.0.0.1",
        volume: { name: "data", mountPath: "/data" },
        env: [],
        secrets: [],
        pullPolicy: "never",
        template: null,
      },
    };
    expect(serviceApplyIntent.parse(service)).toEqual(service);
    expect(planIntent.parse(service).kind).toBe("service.apply");
    expect(
      planIntent.parse({
        kind: "service.remove",
        resourceId: id,
        baseGeneration: 2,
      }).kind,
    ).toBe("service.remove");
    expect(
      serviceApplyIntent.safeParse({
        ...service,
        desired: { ...service.desired, image: "nginx; rm -rf /" },
      }).success,
    ).toBe(false);
    expect(
      serviceApplyIntent.safeParse({
        ...service,
        desired: { ...service.desired, command: "sh -c id" },
      }).success,
    ).toBe(false);
    expect(
      networkDraft.safeParse({
        name: "lab-private",
        type: "overlay",
        cidr: "10.99.0.0/24",
        allowedEndpoints: ["10.99.0.1:443"],
      }).success,
    ).toBe(true);
    expect(
      operationEvent.parse({
        id: 1,
        type: "step.started",
        operationId: id,
        payload: { step: "stage-config" },
        createdAt: instant,
      }).type,
    ).toBe("step.started");
  });

  it("validates PostgreSQL cluster topology, replication and port isolation", () => {
    const desired = {
      engine: "pg",
      name: "pg-lab",
      versionRef: "catalog:postgres-18.7",
      placement: [
        { serverId: id, memberName: "pg-one", pgPort: 5432, patroniPort: 8008 },
        { serverId: id, memberName: "pg-two", pgPort: 5432, patroniPort: 8008 },
        {
          serverId: id,
          memberName: "pg-three",
          pgPort: 5432,
          patroniPort: 8008,
        },
      ],
      consensus: [
        { serverId: id, name: "etcd-one", clientPort: 2379, peerPort: 2380 },
        { serverId: id, name: "etcd-two", clientPort: 2379, peerPort: 2380 },
        { serverId: id, name: "etcd-three", clientPort: 2379, peerPort: 2380 },
      ],
      replication: {
        mode: "synchronous",
        synchronousNodeCount: 1,
        strict: true,
        maximumLagOnFailoverBytes: 4096,
      },
      fencing: { watchdogMode: "auto" },
      resources: { memoryLimitMiB: 768, cpuLimit: 1.5, diskGiB: 10 },
      tls: { enabled: true },
      databases: [{ name: "lab_jobs", ownerRole: "lab_jobs_owner" }],
    };
    expect(clusterDesired.safeParse(desired).success).toBe(false);
    const distinct = {
      ...desired,
      placement: desired.placement.map((member, index) => ({
        ...member,
        serverId: [
          "1d8f7133-bd56-4689-bdf7-aa69a5a751b1",
          "1d8f7133-bd56-4689-bdf7-aa69a5a751b2",
          "1d8f7133-bd56-4689-bdf7-aa69a5a751b3",
        ][index],
      })),
      consensus: desired.consensus.map((member, index) => ({
        ...member,
        serverId: [
          "1d8f7133-bd56-4689-bdf7-aa69a5a751b1",
          "1d8f7133-bd56-4689-bdf7-aa69a5a751b2",
          "1d8f7133-bd56-4689-bdf7-aa69a5a751b3",
        ][index],
      })),
    };
    expect(
      clusterApplyIntent.safeParse({
        kind: "cluster.apply",
        resourceId: id,
        baseGeneration: 1,
        desired: distinct,
      }).success,
    ).toBe(true);
    expect(
      clusterDesired.safeParse({
        ...distinct,
        consensus: distinct.consensus.map((member, index) =>
          index === 0 ? { ...member, clientPort: 8008 } : member,
        ),
      }).success,
    ).toBe(false);
    expect(
      clusterDesired.safeParse({
        ...distinct,
        replication: {
          mode: "synchronous",
          synchronousNodeCount: 3,
          strict: true,
          maximumLagOnFailoverBytes: 4096,
        },
      }).success,
    ).toBe(false);
    expect(
      clusterDesired.safeParse({
        ...distinct,
        placement: distinct.placement.slice(0, 2),
      }).success,
    ).toBe(false);
    expect(
      clusterDesired.safeParse({
        ...distinct,
        replication: { mode: "asynchronous", maximumLagOnFailoverBytes: 4096 },
        fencing: { watchdogMode: "required" },
      }).success,
    ).toBe(true);
  });

  it("validates Redis Sentinel desired state, memory headroom and port isolation", () => {
    const desired = {
      engine: "redis",
      name: "redis-jobs",
      versionRef: "catalog:redis-8.4.10",
      masterSet: "redis-jobs-master",
      placement: [
        {
          serverId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b1",
          memberName: "redis-one",
          dataPort: 6379,
        },
        {
          serverId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b2",
          memberName: "redis-two",
          dataPort: 6379,
        },
        {
          serverId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b3",
          memberName: "redis-three",
          dataPort: 6379,
        },
      ],
      consensus: [
        {
          serverId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b1",
          name: "sentinel-one",
          sentinelPort: 26379,
        },
        {
          serverId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b2",
          name: "sentinel-two",
          sentinelPort: 26379,
        },
        {
          serverId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b3",
          name: "sentinel-three",
          sentinelPort: 26379,
        },
      ],
      initialPrimaryHint: "redis-one",
      failover: { engine: "sentinel", quorum: 2 },
      persistence: { aof: true, appendfsync: "everysec", rdb: true },
      writeSafety: { minReplicasToWrite: 1, minReplicasMaxLagSeconds: 10 },
      resources: { maxmemoryMiB: 256, containerMemoryMiB: 512 },
      evictionPolicy: "noeviction",
      tls: { enabled: true },
      clientUser: "app_jobs",
    };
    expect(redisClusterDesired.parse(desired)).toEqual(desired);
    expect(clusterDesired.parse(desired).engine).toBe("redis");
    expect(
      redisClusterDesired.safeParse({
        ...desired,
        resources: { maxmemoryMiB: 512, containerMemoryMiB: 512 },
      }).success,
    ).toBe(false);
    expect(
      redisClusterDesired.safeParse({
        ...desired,
        initialPrimaryHint: "missing-member",
      }).success,
    ).toBe(false);
    expect(
      redisClusterDesired.safeParse({
        ...desired,
        consensus: desired.consensus.map((member, index) =>
          index === 0 ? { ...member, sentinelPort: 6379 } : member,
        ),
      }).success,
    ).toBe(false);
    expect(
      redisClusterDesired.safeParse({
        ...desired,
        failover: { engine: "sentinel", quorum: 4 },
      }).success,
    ).toBe(false);
  });

  it("keeps unknown SSH errors and waiting operation state explicit", () => {
    expect(
      apiError.safeParse({
        code: "E_REMOTE_UNKNOWN",
        message: "Inspection required",
        requestId: id,
      }).success,
    ).toBe(true);
    expect(operationState.safeParse("waiting_connection").success).toBe(true);
    expect(operationState.safeParse("healthy").success).toBe(false);
  });
});

it("validates PgBouncer pool settings, upstream selector and HA chain drafts", () => {
  const settings = {
    port: 6432,
    healthPort: 18083,
    poolMode: "transaction" as const,
    maxClientConn: 100,
    defaultPoolSize: 4,
    reservePoolSize: 1,
    maxPreparedStatements: 200,
    serverConnectTimeout: 5,
    queryTimeout: 0,
    queryWaitTimeout: 120,
    clientIdleTimeout: 0,
    idleTransactionTimeout: 30,
  };
  expect(pgbouncerSettings.parse(settings)).toEqual(settings);
  const linked = accessDraft.parse({
    clusterId: id,
    name: "pg-pool",
    kind: "pgbouncer",
    target: "write",
    upstream: { kind: "access", accessPointId: id },
    settings,
  });
  expect(linked.kind).toBe("pgbouncer");
  expect(
    accessDraft.safeParse({
      clusterId: id,
      name: "pg-pool-external",
      kind: "pgbouncer",
      target: "write",
      upstream: { kind: "external", host: "lb.example.invalid", port: 15432 },
      settings,
    }).success,
  ).toBe(false);
  expect(
    accessDraft.safeParse({
      clusterId: id,
      name: "pg-pool-external",
      kind: "pgbouncer",
      target: "write",
      upstream: {
        kind: "external",
        host: "lb.example.invalid",
        port: 15432,
        roleAware: true,
      },
      settings,
    }).success,
  ).toBe(true);
  expect(
    accessDraft.safeParse({
      clusterId: id,
      name: "pg-pool-bad-ports",
      kind: "pgbouncer",
      target: "write",
      upstream: {
        kind: "external",
        host: "lb.example.invalid",
        port: 15432,
        roleAware: true,
      },
      settings: { ...settings, healthPort: 6432 },
    }).success,
  ).toBe(false);
  expect(
    accessChainDraft.safeParse({
      clusterId: id,
      name: "pg-app",
      haproxyPlacement: [id],
      poolPlacement: [id],
      haproxySettings: {
        port: 15432,
        healthPort: 18080,
        maxLagBytes: 0,
        fallbackPrimary: false,
      },
      poolSettings: settings,
    }).success,
  ).toBe(false);
  expect(
    accessChainDraft.safeParse({
      clusterId: id,
      name: "pg-app",
      haproxyPlacement: [id],
      poolPlacement: [id],
      haproxySettings: {
        port: 15432,
        healthPort: 18080,
        poolPort: 15432,
        maxLagBytes: 0,
        fallbackPrimary: false,
      },
      poolSettings: settings,
    }).success,
  ).toBe(false);
  expect(
    accessChainDraft.safeParse({
      clusterId: id,
      name: "pg-app",
      haproxyPlacement: [id],
      poolPlacement: [id],
      haproxySettings: {
        port: 15432,
        healthPort: 18080,
        poolPort: 15435,
        maxLagBytes: 0,
        fallbackPrimary: false,
      },
      poolSettings: settings,
    }).success,
  ).toBe(true);
});

it("rejects reserved database names and shared owner roles in PostgreSQL clusters", () => {
  const servers = [
    "1d8f7133-bd56-4689-bdf7-aa69a5a751b1",
    "1d8f7133-bd56-4689-bdf7-aa69a5a751b2",
    "1d8f7133-bd56-4689-bdf7-aa69a5a751b3",
  ];
  const desired = {
    engine: "pg" as const,
    name: "pg-lab",
    versionRef: "catalog:postgres-18.7" as const,
    placement: servers.map((serverId, index) => ({
      serverId,
      memberName: `pg-${index + 1}`,
      pgPort: 5432,
      patroniPort: 8008,
    })),
    consensus: servers.map((serverId, index) => ({
      serverId,
      name: `etcd-${index + 1}`,
      clientPort: 2379,
      peerPort: 2380,
    })),
    replication: {
      mode: "synchronous" as const,
      synchronousNodeCount: 1,
      strict: true,
      maximumLagOnFailoverBytes: 4096,
    },
    fencing: { watchdogMode: "auto" as const },
    resources: { memoryLimitMiB: 768, cpuLimit: 1.5, diskGiB: 10 },
    tls: { enabled: true as const },
    databases: [{ name: "ha_health", ownerRole: "app_owner" }],
  };
  expect(clusterDesired.safeParse(desired).success).toBe(false);
  expect(
    clusterDesired.safeParse({
      ...desired,
      databases: [
        { name: "lab_jobs", ownerRole: "app_owner" },
        { name: "lab_finance", ownerRole: "app_owner" },
      ],
    }).success,
  ).toBe(false);
  expect(
    clusterDesired.safeParse({
      ...desired,
      databases: [
        { name: "lab_jobs", ownerRole: "lab_jobs_owner" },
        { name: "lab_finance", ownerRole: "lab_finance_owner" },
      ],
    }).success,
  ).toBe(true);
});

it("validates manual LB exposures and declarative Cloudflare LB boundaries", () => {
  const tcp = {
    accessPointId: id,
    kind: "tcp_lb" as const,
    hostname: "db-lb.example.invalid",
    port: 25432,
    tlsMode: "passthrough" as const,
    health: {
      kind: "http-functional" as const,
      path: "/ready",
      intervalSeconds: 10,
    },
  };
  expect(manualLbDraft.parse(tcp)).toEqual(tcp);
  const dns = { ...tcp, kind: "dns_lb" as const };
  expect(manualLbDraft.parse(dns)).toEqual(dns);
  expect(
    manualLbDraft.safeParse({
      ...dns,
      provider: "cloudflare_manual",
      proxied: false,
      ttlSeconds: 60,
    }).success,
  ).toBe(false);
  expect(exposurePatch.safeParse({ baseGeneration: 1 }).success).toBe(true);
  expect(
    exposureVerifyRequest.safeParse({
      confirmBackendRemoval: true,
    }).success,
  ).toBe(false);
  expect(
    exposureVerifyRequest.safeParse({
      confirmBackendRemoval: true,
      operationId: id,
    }).success,
  ).toBe(true);
  expect(exposureKind.safeParse("tunnel").success).toBe(false);
  expect(
    serverUsageView.safeParse({
      serverId: id,
      capturedAt: instant,
      intervalMs: 1000,
      cpuPercent: 0.56,
      memoryPercent: 10.62,
      memoryUsedMiB: 870.1,
      memoryTotalMiB: 8192,
      rxBytesPerSec: 0,
      txBytesPerSec: 12.5,
    }).success,
  ).toBe(true);
  expect(
    serverUsageView.safeParse({
      serverId: id,
      capturedAt: instant,
      intervalMs: 1000,
      cpuPercent: 120,
      memoryPercent: 10,
      memoryUsedMiB: 1,
      memoryTotalMiB: 2,
      rxBytesPerSec: 0,
      txBytesPerSec: 0,
    }).success,
  ).toBe(false);
});
