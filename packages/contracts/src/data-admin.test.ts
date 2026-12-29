import { describe, expect, it } from "vitest";
import {
  clusterInternalCredentialsView,
  clusterReplaceConsensusRequest,
  clusterRetireRequest,
  clusterRotateCredentialsRequest,
  dataTaskView,
  pgChangeOwnerRequest,
  pgDatabaseCreateRequest,
  pgGrantUpdateRequest,
  pgRoleCreateRequest,
  pgSecretRotateRequest,
  redisAclCreateRequest,
  redisInternalCredentialsView,
  volumePurgeApproveRequest,
  volumePurgeCreateRequest,
  volumePurgeRequestView,
} from "./data-admin";
import { backupPolicyDraft } from "./operations-center";

describe("operations contracts", () => {
  const clusterId = "1d8f7133-bd56-4689-bdf7-aa69a5a751b0";
  it("accepts timezone-aware backup policies and rejects invalid zones or kinds", () => {
    expect(
      backupPolicyDraft.safeParse({
        name: "pg-nightly",
        clusterId,
        kind: "pg_full",
        schedule: "daily",
        timeOfDay: "02:30",
        timezone: "Europe/Paris",
        retentionCount: 3,
        enabled: true,
      }).success,
    ).toBe(true);
    expect(
      backupPolicyDraft.safeParse({
        name: "pg-nightly",
        clusterId,
        kind: "pg_full",
        schedule: "daily",
        timeOfDay: "02:30",
        timezone: "Invalid/Zone",
        retentionCount: 3,
        enabled: true,
      }).success,
    ).toBe(false);
    expect(
      backupPolicyDraft.safeParse({
        name: "cp-nightly",
        clusterId,
        kind: "cp_sqlite",
        schedule: "daily",
        timeOfDay: "02:30",
        timezone: "UTC",
        retentionCount: 3,
        enabled: true,
      }).success,
    ).toBe(false);
  });

  it("validates typed database/role requests without free-form SQL", () => {
    expect(
      pgDatabaseCreateRequest.safeParse({
        name: "app_orders",
        ownerRole: "app_orders_owner",
      }).success,
    ).toBe(true);
    expect(
      pgDatabaseCreateRequest.safeParse({
        name: "app_orders",
        ownerRole: "postgres",
      }).success,
    ).toBe(true);
    expect(
      pgDatabaseCreateRequest.safeParse({
        name: "app_orders",
      }).success,
    ).toBe(true);
    expect(
      pgDatabaseCreateRequest.safeParse({
        name: "postgres",
        ownerRole: "app_owner",
      }).success,
    ).toBe(false);
    expect(
      pgRoleCreateRequest.safeParse({
        username: "app_reader",
        password: "correct-horse-battery",
      }).success,
    ).toBe(true);
    expect(
      pgRoleCreateRequest.safeParse({ username: "postgres" }).success,
    ).toBe(false);
    expect(
      pgGrantUpdateRequest.safeParse({
        roleId: clusterId,
        grants: ["connect", "read"],
      }).success,
    ).toBe(true);
    expect(
      pgGrantUpdateRequest.safeParse({
        roleId: clusterId,
        grants: ["read"],
      }).success,
    ).toBe(false);
    expect(
      pgGrantUpdateRequest.safeParse({
        roleId: clusterId,
        grants: ["connect", "connect"],
      }).success,
    ).toBe(false);
    expect(
      pgChangeOwnerRequest.safeParse({
        ownerRole: "postgres",
        transferObjects: false,
      }).success,
    ).toBe(true);
    expect(pgSecretRotateRequest.safeParse({ mode: "apply" }).success).toBe(
      true,
    );
  });

  it("validates Redis ACL typed policies and key patterns", () => {
    expect(
      redisAclCreateRequest.safeParse({
        username: "app_reader",
        policy: "read_only",
        keyPattern: "app:*",
      }).success,
    ).toBe(true);
    expect(
      redisAclCreateRequest.safeParse({
        username: "app reader",
        policy: "read_only",
        keyPattern: "app:*",
      }).success,
    ).toBe(false);
    expect(
      redisAclCreateRequest.safeParse({
        username: "app_reader",
        policy: "read_only",
        keyPattern: "*",
      }).success,
    ).toBe(false);
    expect(
      redisAclCreateRequest.safeParse({
        username: "app_reader",
        policy: "admin",
        keyPattern: "app:*",
      }).success,
    ).toBe(false);
  });

  it("validates task views and consensus replacement / purge requests", () => {
    expect(
      dataTaskView.safeParse({
        id: clusterId,
        clusterId,
        kind: "redis_acl_rotate",
        status: "succeeded",
        result: { verified: true },
        error: null,
        startedAt: "2026-12-25T08:00:00.000Z",
        finishedAt: "2026-12-25T08:00:01.000Z",
        createdAt: "2026-12-25T08:00:00.000Z",
      }).success,
    ).toBe(true);
    expect(
      dataTaskView.safeParse({
        id: clusterId,
        clusterId,
        kind: "cluster_replace_consensus",
        status: "succeeded",
        result: null,
        error: null,
        startedAt: null,
        finishedAt: null,
        createdAt: "2026-12-25T08:00:00.000Z",
      }).success,
    ).toBe(true);
    expect(
      clusterReplaceConsensusRequest.safeParse({
        memberName: "etcd-2",
        replacementServerId: clusterId,
        confirmation: "pg-lab",
        reason: "failed voter",
      }).success,
    ).toBe(true);
    expect(
      clusterReplaceConsensusRequest.safeParse({
        memberName: "etcd; rm -rf",
        replacementServerId: clusterId,
        confirmation: "pg-lab",
      }).success,
    ).toBe(false);
    expect(
      clusterReplaceConsensusRequest.safeParse({
        memberName: "etcd-2",
        replacementServerId: clusterId,
        confirmation: "pg-lab",
        command: "id",
      }).success,
    ).toBe(false);
    expect(
      clusterRetireRequest.safeParse({
        confirmation: "pg-lab",
        deleteVolumes: true,
      }).success,
    ).toBe(true);
    expect(
      volumePurgeCreateRequest.safeParse({
        confirmation: "redis-lab",
        password: "correct-horse-battery",
        reason: "disposable lab cleanup",
      }).success,
    ).toBe(true);
    expect(
      clusterRetireRequest.safeParse({
        confirmation: "pg-lab",
        deleteVolumes: true,
      }).success,
    ).toBe(true);
    expect(
      volumePurgeCreateRequest.safeParse({
        confirmation: "redis-lab",
        password: "short",
      }).success,
    ).toBe(false);
    expect(
      volumePurgeApproveRequest.safeParse({
        confirmation: "redis-lab",
        password: "correct-horse-battery",
        approvedBy: clusterId,
      }).success,
    ).toBe(false);
    expect(
      clusterRotateCredentialsRequest.safeParse({
        mode: "stage",
        confirmation: "pg-lab",
        targets: ["superuser", "backup"],
      }).success,
    ).toBe(true);
    expect(
      clusterRotateCredentialsRequest.safeParse({
        mode: "apply",
        confirmation: "pg-lab",
        targets: ["superuser"],
      }).success,
    ).toBe(false);
    expect(
      clusterRotateCredentialsRequest.safeParse({
        mode: "stage",
        confirmation: "pg-lab",
        targets: ["superuser", "superuser"],
      }).success,
    ).toBe(false);
    expect(
      clusterInternalCredentialsView.safeParse({
        pending: false,
        pendingTargets: null,
        pendingSince: null,
        backupKeyId: "legacy",
        backupKeyHistory: [
          {
            keyId: "key-abc123",
            retiredAt: "2026-12-25T08:00:00.000Z",
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      clusterRotateCredentialsRequest.safeParse({
        mode: "stage",
        confirmation: "redis-lab",
        targets: ["admin", "replica", "sentinel-node", "client"],
      }).success,
    ).toBe(true);
    expect(
      clusterRotateCredentialsRequest.safeParse({
        mode: "stage",
        confirmation: "redis-lab",
        targets: ["admin", "admin"],
      }).success,
    ).toBe(false);
    expect(
      redisInternalCredentialsView.safeParse({
        pending: true,
        pendingTargets: ["admin", "sentinel-node"],
        pendingSince: "2026-12-25T08:00:00.000Z",
      }).success,
    ).toBe(true);
    expect(
      volumePurgeRequestView.safeParse({
        id: clusterId,
        clusterId,
        status: "pending_approval",
        reason: null,
        backupRunId: clusterId,
        volumes: [
          {
            serverId: clusterId,
            serverName: "node-one",
            name: "ha-rd-abc-redis-m1-data",
            lifecycle: "retain",
          },
        ],
        requestedBy: clusterId,
        approvals: [],
        approvalCount: 0,
        taskId: null,
        result: null,
        expiresAt: "2026-12-25T09:00:00.000Z",
        createdAt: "2026-12-25T08:00:00.000Z",
        updatedAt: "2026-12-25T08:00:00.000Z",
      }).success,
    ).toBe(true);
  });
});
