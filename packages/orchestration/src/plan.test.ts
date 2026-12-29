import { readFileSync } from "node:fs";
import { accessScaleExample } from "@ha-manager/contracts";
import { describe, expect, it } from "vitest";
import {
  accessTopologyPlan,
  buildComposeArtifact,
  clusterApplyPlan,
  clusterConfigPlan,
  clusterReloadPlan,
  clusterRestartPlan,
  clusterSwitchoverPlan,
  configurationHash,
  serviceApplyPlan,
  serviceRemovePlan,
  validateAccessGraph,
  validateStepGraph,
} from "../src/index.js";

const id = "1d8f7133-bd56-4689-bdf7-aa69a5a751b0";
const serverId = "2d8f7133-bd56-4689-bdf7-aa69a5a751b0";
const desired = {
  kind: "stateless" as const,
  name: "web-lab",
  serverId,
  image: "ha-manager-lab-stateless:1",
  containerPort: 8080,
  publishPort: 18080,
  bindIp: "127.0.0.1" as const,
  volume: { name: "data", mountPath: "/data" },
  env: [],
  secrets: [],
  pullPolicy: "never" as const,
  template: null,
};

describe("planning", () => {
  it("builds an immutable hash and stable DAG for stateless service plans", () => {
    const plan = serviceApplyPlan({
      intent: {
        kind: "service.apply",
        resourceId: id,
        baseGeneration: 1,
        desired,
      },
      existingName: null,
    });
    const reordered = serviceApplyPlan({
      intent: {
        kind: "service.apply",
        resourceId: id,
        baseGeneration: 1,
        desired: {
          volume: { mountPath: "/data", name: "data" },
          bindIp: "127.0.0.1",
          publishPort: 18080,
          containerPort: 8080,
          image: "ha-manager-lab-stateless:1",
          serverId,
          name: "web-lab",
          kind: "stateless",
          env: [],
          secrets: [],
          pullPolicy: "never",
          template: null,
        },
      },
      existingName: null,
    });
    expect(plan.desiredSpecHash).toBe(reordered.desiredSpecHash);
    expect(plan.desiredSpecHash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(configurationHash(desired)).not.toBe(
      configurationHash({ ...desired, publishPort: 18081 }),
    );
    expect(plan.steps.map((step) => step.actionKind)).toEqual([
      "stageConfig",
      "validateConfig",
      "applyService",
      "inspectService",
    ]);
    expect(() => validateStepGraph(plan.steps)).not.toThrow();
    expect(() =>
      validateStepGraph([
        { id: "a", dependsOn: ["b"], actionKind: "x", safetyClass: "read" },
        { id: "b", dependsOn: ["a"], actionKind: "y", safetyClass: "read" },
      ]),
    ).toThrow();
  });

  it("generates fixed compose configuration without user-provided compose text", () => {
    const artifact = buildComposeArtifact({
      serviceId: id,
      name: "web-lab",
      desired,
    });
    expect(artifact).toContain('image: "ha-manager-lab-stateless:1"');
    expect(artifact).toContain('pull_policy: "never"');
    expect(artifact).toContain('"127.0.0.1:18080:8080"');
    expect(artifact).toContain('"data:/data"');
    expect(artifact).toContain('name: "ha-1d8f7133bd56-data"');
  });

  it("renders template variables, escaped values and secret placeholders only", () => {
    const secretId = "3d8f7133-bd56-4689-bdf7-aa69a5a751b0";
    const templateDesired = {
      ...desired,
      image:
        "dpage/pgadmin4:9.20.0@sha256:be5b963a2c81bef2aef121e88d0258842b9594f096d83eb95ab6b11f071e1077",
      containerPort: 80,
      publishPort: 5050,
      name: "pgadmin",
      env: [
        { key: "PGADMIN_DEFAULT_EMAIL", value: "ops@example.com" },
        { key: "PGADMIN_CONFIG_TEST", value: "pa$$word" },
      ],
      secrets: [{ key: "PGADMIN_DEFAULT_PASSWORD", secretId }],
      pullPolicy: "missing" as const,
      template: { id: "pgadmin4", version: 1 },
    };
    const plan = serviceApplyPlan({
      intent: {
        kind: "service.apply",
        resourceId: id,
        baseGeneration: 1,
        desired: templateDesired,
      },
      existingName: null,
    });
    expect(plan.risks.join(" ")).toContain("Secrets are encrypted");
    expect(plan.risks.join(" ")).toContain("downloads");
    const artifact = buildComposeArtifact({
      serviceId: id,
      name: "pgadmin",
      desired: templateDesired,
    });
    expect(artifact).toContain('pull_policy: "missing"');
    expect(artifact).toContain('PGADMIN_DEFAULT_EMAIL: "ops@example.com"');
    expect(artifact).toContain('PGADMIN_CONFIG_TEST: "pa$$$$word"');
    expect(artifact).toContain(
      `PGADMIN_DEFAULT_PASSWORD: "__HA_SECRET_${secretId}__"`,
    );
    expect(artifact).not.toContain("supersecret");
  });

  it("retains volumes on remove plans", () => {
    const plan = serviceRemovePlan({
      intent: { kind: "service.remove", resourceId: id, baseGeneration: 2 },
      existingName: "web-lab",
    });
    expect(plan.topologyDiff.removedAfterDrain).toEqual(["web-lab"]);
    expect(plan.steps.map((step) => step.actionKind)).toEqual([
      "drainService",
      "releasePort",
    ]);
    expect(plan.risks.join(" ")).toContain("volumes are kept");
  });

  it("builds ordered PostgreSQL cluster, switchover and restart plans", () => {
    const servers = [0, 1, 2].map(
      (index) => `00000000-0000-4000-8000-00000000000${index + 1}`,
    );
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
      databases: [{ name: "lab_jobs", ownerRole: "lab_jobs_owner" }],
    };
    const plan = clusterApplyPlan({
      intent: {
        kind: "cluster.apply",
        resourceId: id,
        baseGeneration: 1,
        desired,
      },
      existingName: null,
    });
    expect(plan.resourceKind).toBe("cluster");
    expect(plan.steps.length).toBe(11);
    expect(plan.steps.map((step) => step.id)).toEqual([
      `stage:${servers[0]}`,
      `validate:${servers[0]}`,
      `stage:${servers[1]}`,
      `validate:${servers[1]}`,
      `stage:${servers[2]}`,
      `validate:${servers[2]}`,
      `apply:${servers[0]}`,
      `apply:${servers[1]}`,
      `apply:${servers[2]}`,
      "observe:cluster",
      "provision:databases",
    ]);
    expect(plan.risks.join(" ")).toContain("Strict durability");
    expect(() => validateStepGraph(plan.steps)).not.toThrow();
    const switchPlan = clusterSwitchoverPlan({
      intent: {
        kind: "cluster.switchover",
        resourceId: id,
        baseGeneration: 2,
        desired: { targetMember: "pg-two" },
      },
      leaderName: "pg-one",
    });
    expect(switchPlan.steps[0]?.actionKind).toBe("clusterSwitchover");
    expect(switchPlan.risks.join(" ")).toContain("pg-one");
    const restartPlan = clusterRestartPlan({
      intent: {
        kind: "cluster.restart",
        resourceId: id,
        baseGeneration: 2,
        desired: { targetMember: "pg-one" },
      },
      leaderName: "pg-one",
    });
    expect(restartPlan.risks.join(" ")).toContain("primary");
  });

  it("builds Redis Sentinel plans with async warnings and no SQL provisioning", () => {
    const servers = [0, 1, 2].map(
      (index) => `00000000-0000-4000-8000-00000000000${index + 1}`,
    );
    const plan = clusterApplyPlan({
      intent: {
        kind: "cluster.apply",
        resourceId: id,
        baseGeneration: 1,
        desired: {
          engine: "redis",
          name: "redis-jobs",
          versionRef: "catalog:redis-8.4.10",
          masterSet: "redis-jobs-master",
          placement: servers.map((serverId, index) => ({
            serverId,
            memberName: `redis-${index + 1}`,
            dataPort: 6379,
          })),
          consensus: servers.map((serverId, index) => ({
            serverId,
            name: `sentinel-${index + 1}`,
            sentinelPort: 26379,
          })),
          initialPrimaryHint: "redis-1",
          failover: { engine: "sentinel", quorum: 2 },
          persistence: { aof: true, appendfsync: "everysec", rdb: true },
          writeSafety: { minReplicasToWrite: 1, minReplicasMaxLagSeconds: 10 },
          resources: { maxmemoryMiB: 256, containerMemoryMiB: 512 },
          evictionPolicy: "noeviction",
          tls: { enabled: true },
          clientUser: "app_jobs",
        },
      },
      existingName: null,
    });
    expect(plan.resourceKind).toBe("cluster");
    expect(plan.steps.length).toBe(10);
    expect(
      plan.steps.some((step) => step.actionKind === "clusterProvision"),
    ).toBe(false);
    expect(plan.risks.join(" ")).toContain("asynchronous");
    expect(plan.risks.join(" ")).toContain("noeviction");
    expect(() => validateStepGraph(plan.steps)).not.toThrow();
  });

  it("plans cluster configuration changes and reloads with restart warnings", () => {
    const servers = [0, 1, 2].map(
      (index) => `00000000-0000-4000-8000-00000000000${index + 1}`,
    );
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
        mode: "asynchronous" as const,
        maximumLagOnFailoverBytes: 4096,
      },
      fencing: { watchdogMode: "auto" as const },
      resources: { memoryLimitMiB: 768, cpuLimit: 1.5, diskGiB: 10 },
      tls: { enabled: true as const },
      databases: [],
      tuning: {
        dcs: { loop_wait: 15 },
        postgresql: {
          parameters: { work_mem: "8MB", max_connections: 120 },
        },
      },
    };
    const plan = clusterConfigPlan({
      intent: {
        kind: "cluster.config",
        resourceId: id,
        baseGeneration: 2,
        desired,
      },
      previousTuning: { dcs: { loop_wait: 10 } },
    });
    expect(plan.steps.map((step) => step.actionKind)).toEqual([
      "clusterConfig",
      "clusterObserve",
    ]);
    expect(plan.desiredSpecHash).toBe(configurationHash(desired));
    expect(plan.risks.join(" ")).toContain("max_connections");
    expect(plan.risks.join(" ")).not.toContain(
      "Settings requiring a PostgreSQL restart: work_mem",
    );
    const unchangedRestart = clusterConfigPlan({
      intent: {
        kind: "cluster.config",
        resourceId: id,
        baseGeneration: 2,
        desired,
      },
      previousTuning: {
        dcs: { loop_wait: 10 },
        postgresql: { parameters: { max_connections: 120 } },
      },
    });
    expect(unchangedRestart.risks.join(" ")).not.toContain("max_connections");
    const reload = clusterReloadPlan({
      intent: {
        kind: "cluster.reload",
        resourceId: id,
        baseGeneration: 2,
        desired: {},
      },
    });
    expect(reload.steps.map((step) => step.actionKind)).toEqual([
      "clusterReload",
      "clusterObserve",
    ]);
    expect(reload.risks.join(" ")).toContain("SIGHUP");
    expect(() => validateStepGraph(plan.steps)).not.toThrow();
    expect(() => validateStepGraph(reload.steps)).not.toThrow();
  });

  it("keeps access-only fixture scopes free of data writes", () => {
    const fixture = accessScaleExample.parse(
      JSON.parse(
        readFileSync(
          new URL(
            "../../../tests/integration/fixtures/access-scale-plan.json",
            import.meta.url,
          ),
          "utf8",
        ),
      ),
    );
    const steps = accessTopologyPlan({
      desired: fixture.desired,
      placement: [serverId],
      current: [{ serverId: id, address: "old-proxy" }],
      replacements: [serverId],
      labels: new Map(),
      blockingChecks: [],
      risks: [],
    }).steps;
    expect(
      steps.find((step) => step.actionKind === "drainAccessReplica")?.dependsOn,
    ).toEqual([`verify:${serverId}`]);
    expect(
      steps.find((step) => step.actionKind === "verifyAccessReplica")
        ?.dependsOn,
    ).toEqual([`configure:${serverId}`]);
    expect(fixture.kind).toBe("access.scale");
    expect(
      steps.every(
        (step) => !/applyService|drainService|volume/.test(step.actionKind),
      ),
    ).toBe(true);
  });
});

it("rejects a cycle or missing upstream in the access graph", () => {
  const root = { id, upstreamId: null };
  const dependent = { id: serverId, upstreamId: id };
  expect(() => validateAccessGraph([root, dependent])).not.toThrow();
  expect(() =>
    validateAccessGraph([{ ...root, upstreamId: serverId }, dependent]),
  ).toThrow();
  expect(() => validateAccessGraph([dependent])).toThrow();
});
