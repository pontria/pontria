import { describe, expect, it } from "vitest";
import { failureDomainWarning } from "../../apps/web/lib/cluster-shared";
import {
  quoteIdentifier,
  safeIdentifier,
  validateMigrationSql,
} from "../../apps/web/lib/pg-databases";
import {
  buildRedisClusterFiles,
  type RedisContext,
  redisFileMetadata,
} from "../../apps/worker/redis-exec";
import {
  clusterInternalCredentialsView,
  clusterRotateCredentialsRequest,
  pgDatabaseCreateRequest,
  pgMigrationRequest,
  pgRoleCreateRequest,
  redisAclCreateRequest,
  redisInternalCredentialsView,
  redisInternalCredentialTarget,
} from "../../packages/contracts/src/data-admin";
import { sshRequest } from "../../packages/ssh-executor/src/index";
import {
  addressInNetwork,
  serverDraft,
} from "../../packages/ssh-executor/src/transport";

describe("lifecycle defensive contracts", () => {
  it("rejects SQL injection and reserved identifiers in typed contracts", () => {
    expect(
      pgDatabaseCreateRequest.safeParse({
        name: "app; DROP TABLE x",
        ownerRole: "owner",
      }).success,
    ).toBe(false);
    expect(
      pgRoleCreateRequest.safeParse({
        username: "postgres",
        password: "correct-horse-battery",
      }).success,
    ).toBe(false);
    expect(
      pgMigrationRequest.safeParse({
        database: "app_orders",
        sql: "COPY x TO PROGRAM 'id'",
      }).success,
    ).toBe(true); // schema accepts text; SQL validator rejects it below
    expect(() => validateMigrationSql("COPY x TO PROGRAM 'id'")).toThrow();
    expect(() => validateMigrationSql("DROP TABLE x")).toThrow();
    expect(() => validateMigrationSql("\\! id")).toThrow();
    expect(() =>
      validateMigrationSql("CREATE TABLE x (id int); GRANT ALL ON x TO PUBLIC"),
    ).toThrow();
    expect(
      validateMigrationSql(
        "CREATE TABLE x (id int); INSERT INTO x VALUES (1);",
      ),
    ).toContain("CREATE TABLE");
    expect(() => safeIdentifier("bad-name")).toThrow();
    expect(quoteIdentifier("safe_role")).toBe('"safe_role"');
  });

  it("rejects reserved or malformed Redis ACL names/patterns", () => {
    expect(
      redisAclCreateRequest.safeParse({
        username: "default",
        policy: "read_write",
        keyPattern: "app:*",
      }).success,
    ).toBe(true); // reserved names are additionally refused by the worker/API
    expect(
      redisAclCreateRequest.safeParse({
        username: "bad user",
        policy: "read_write",
        keyPattern: "app:*",
      }).success,
    ).toBe(false);
    expect(
      redisAclCreateRequest.safeParse({
        username: "app",
        policy: "read_write",
        keyPattern: "*",
      }).success,
    ).toBe(false);
  });

  it("blocks metadata/broad addresses and invalid SSH drafts", () => {
    expect(
      serverDraft.safeParse({
        name: "bad",
        address: "169.254.169.254",
        port: 22,
        username: "labssh",
        route: "direct",
        cidr: "10.0.0.0/24",
        failureDomain: "zone-a",
        bastionId: null,
      }).success,
    ).toBe(true); // address syntax is accepted; network pinning happens in transport
    expect(addressInNetwork("169.254.169.254", "169.254.0.0/16")).toBe(false);
    expect(addressInNetwork("127.0.0.1", "127.0.0.0/8")).toBe(false);
    expect(addressInNetwork("10.2.3.4", "10.0.0.0/24")).toBe(false);
    expect(addressInNetwork("10.0.0.42", "10.0.0.0/24")).toBe(true);
    expect(
      serverDraft.safeParse({
        name: "bad",
        address: "127.0.0.1; rm -rf /",
        port: 22,
        username: "labssh",
        route: "direct",
        cidr: "10.0.0.0/24",
        failureDomain: "zone-a",
        bastionId: null,
      }).success,
    ).toBe(false);
    expect(
      serverDraft.safeParse({
        name: "bad",
        address: "node-one",
        port: 22,
        username: "root@bad",
        route: "direct",
        cidr: "10.0.0.0/24",
        failureDomain: "zone-a",
        bastionId: null,
      }).success,
    ).toBe(false);
  });

  it("treats failure domains as HA warnings rather than hard blockers", () => {
    expect(
      failureDomainWarning(["zone-a", "zone-b", "zone-c"], "data members"),
    ).toBeNull();
    expect(failureDomainWarning([null, null, null], "data members")).toContain(
      "physical distribution is not guaranteed",
    );
    expect(
      failureDomainWarning(["zone-a", null, "zone-c"], "data members"),
    ).toContain("partially guaranteed");
    expect(
      failureDomainWarning(["zone-a", "zone-a", "zone-b"], "etcd voters"),
    ).toContain("correlated failure");
  });

  it("restricts volume purge actions to typed, scoped volume names", () => {
    const context = {
      serverId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b0",
      requestId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b0",
      deadline: new Date(Date.now() + 30_000).toISOString(),
      operationId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b0",
      actionId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b0",
      expectedRevision: 1,
      configurationHash: `sha256:${"a".repeat(64)}`,
      clusterId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b0",
      memberName: "purge",
    };
    expect(
      sshRequest.safeParse({
        ...context,
        kind: "clusterPurgeVolumes",
        engine: "pg",
        volumes: ["ha-pg-1234567890ab-pg-1-pgdata"],
      }).success,
    ).toBe(true);
    expect(
      sshRequest.safeParse({
        ...context,
        kind: "clusterPurgeVolumes",
        engine: "pg",
        volumes: ["ha-pg-1234567890ab-pg-1-pgdata", "--volumes"],
      }).success,
    ).toBe(false);
    expect(
      sshRequest.safeParse({
        ...context,
        kind: "clusterPurgeVolumes",
        engine: "pg",
        volumes: [],
      }).success,
    ).toBe(false);
    expect(
      sshRequest.safeParse({
        ...context,
        kind: "clusterPurgeVolumes",
        engine: "pg",
        volumes: [
          "ha-pg-1234567890ab-pg-1-pgdata",
          "ha-pg-1234567890ab-pg-1-pgdata",
        ],
      }).success,
    ).toBe(false);
    expect(
      sshRequest.safeParse({
        ...context,
        kind: "clusterBackup",
        engine: "pg",
        memberName: "pg-1",
        backupId: context.actionId,
        effect: "pgRestore",
        backupLabel: "20261225-120000F",
        backupKeyId: "key-abc123",
      }).success,
    ).toBe(true);
    expect(
      sshRequest.safeParse({
        ...context,
        kind: "clusterBackup",
        engine: "pg",
        memberName: "pg-1",
        backupId: context.actionId,
        effect: "pgRestore",
        backupLabel: "20261225-120000F",
        backupKeyId: "../../etc/passwd",
      }).success,
    ).toBe(false);
  });

  it("keeps Redis credential targets, views and service-scoped applies typed", () => {
    expect(
      clusterRotateCredentialsRequest.safeParse({
        mode: "stage",
        confirmation: "redis-lab",
        targets: ["admin", "replica", "sentinel", "sentinel-node", "client"],
      }).success,
    ).toBe(true);
    expect(redisInternalCredentialTarget.safeParse("default").success).toBe(
      false,
    );
    expect(redisInternalCredentialTarget.safeParse("../admin").success).toBe(
      false,
    );
    expect(
      clusterRotateCredentialsRequest.safeParse({
        mode: "stage",
        confirmation: "redis-lab",
        targets: ["admin", "backup"],
      }).success,
    ).toBe(false);
    expect(
      clusterRotateCredentialsRequest.safeParse({
        mode: "stage",
        confirmation: "redis-lab",
        targets: ["admin", "admin"],
      }).success,
    ).toBe(false);
    expect(
      redisInternalCredentialsView.safeParse({
        pending: false,
        pendingTargets: null,
        pendingSince: null,
        adminPassword: "must-not-be-accepted",
      }).success,
    ).toBe(false);
    expect(
      clusterInternalCredentialsView.safeParse({
        pending: false,
        pendingTargets: null,
        pendingSince: null,
        backupKeyId: "legacy",
        backupKeyHistory: [],
        superuserPassword: "must-not-be-accepted",
      }).success,
    ).toBe(false);
    const context = {
      serverId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b0",
      requestId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b0",
      deadline: new Date(Date.now() + 30_000).toISOString(),
      operationId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b0",
      actionId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b0",
      expectedRevision: 1,
      configurationHash: `sha256:${"a".repeat(64)}`,
      clusterId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b0",
      memberName: "sentinel-1",
      engine: "redis",
      artifactId: "1d8f7133-bd56-4689-bdf7-aa69a5a751b0",
    };
    expect(
      sshRequest.safeParse({
        ...context,
        kind: "applyClusterNode",
        recreate: true,
        service: "sentinel",
      }).success,
    ).toBe(true);
    expect(
      sshRequest.safeParse({
        ...context,
        kind: "applyClusterNode",
        recreate: true,
        service: "redis; id",
      }).success,
    ).toBe(false);
    expect(
      sshRequest.safeParse({
        ...context,
        kind: "applyClusterNode",
        recreate: true,
        service: "patroni",
      }).success,
    ).toBe(false);
  });

  it("keeps Redis secrets out of compose arguments and ACL plaintext", () => {
    const id = "1d8f7133-bd56-4689-bdf7-aa69a5a751b0";
    const ctx = {
      id,
      workspaceId: id,
      desired: {
        engine: "redis",
        name: "redis-security",
        versionRef: "catalog:redis-8.4.10",
        masterSet: "redis-security-master",
        placement: [
          { serverId: id, memberName: "redis-security-m1", dataPort: 6379 },
        ],
        consensus: [
          { serverId: id, name: "redis-security-s1", sentinelPort: 26379 },
        ],
        initialPrimaryHint: "redis-security-m1",
        failover: { engine: "sentinel", quorum: 2 },
        persistence: { aof: true, appendfsync: "everysec", rdb: true },
        writeSafety: { minReplicasToWrite: 1, minReplicasMaxLagSeconds: 10 },
        resources: { maxmemoryMiB: 128, containerMemoryMiB: 256 },
        evictionPolicy: "noeviction",
        tls: { enabled: true },
        clientUser: "app_security",
      },
      pki: { caCert: "ca-cert", nodes: { [id]: { cert: "cert", key: "key" } } },
      credentials: {
        adminPassword: "admin-secret-value",
        replicaPassword: "replica-secret-value",
        sentinelPassword: "sentinel-secret-value",
        sentinelNodePassword: "sentinel-node-secret-value",
        clientUser: "app_security",
        clientPassword: "client-secret-value",
      },
      nodes: [],
      servers: new Map([[id, { address: "node-one", ip: "10.0.0.10" }]]),
      aclUsers: [],
    } as unknown as RedisContext;
    const files = buildRedisClusterFiles(ctx, id);
    const compose = files["compose.yml"] ?? "";
    for (const secret of [
      "admin-secret-value",
      "replica-secret-value",
      "sentinel-secret-value",
      "sentinel-node-secret-value",
      "client-secret-value",
    ]) {
      expect(compose).not.toContain(secret);
    }
    const acl = files["configs/users.acl"] ?? "";
    for (const secret of [
      "admin-secret-value",
      "replica-secret-value",
      "sentinel-secret-value",
      "client-secret-value",
    ]) {
      expect(acl).not.toContain(secret);
    }
    expect(files["configs/sentinel.conf"]).toContain(
      "sentinel-node-secret-value",
    );
    const metadata = redisFileMetadata(files);
    const modes = new Map(metadata.map((entry) => [entry.path, entry.mode]));
    expect(modes.get("configs/redis.conf")).toBe("0600");
    expect(modes.get("configs/users.acl")).toBe("0600");
    expect(modes.get("configs/sentinel.conf")).toBe("0600");
    expect(modes.get("pki/node.key")).toBe("0600");
    expect(modes.get("compose.yml")).toBe("0644");
  });
});
