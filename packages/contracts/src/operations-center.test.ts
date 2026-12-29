import { describe, expect, it } from "vitest";
import { backupStorageUpdate } from "./backup-storage";
import { importObservationView } from "./imports";
import {
  alertSnoozeRequest,
  alertView,
  backupNowRequest,
  backupPolicyPatch,
} from "./operations-center";

const clusterId = "1d8f7133-bd56-4689-bdf7-aa69a5a751b0";
const serverId = "2e9f7133-bd56-4689-bdf7-aa69a5a751b1";

describe("operations center contracts", () => {
  it("validates partial backup policy updates and timezone-aware schedules", () => {
    expect(backupPolicyPatch.safeParse({ enabled: false }).success).toBe(true);
    expect(
      backupPolicyPatch.safeParse({
        name: "pg-nightly-fr",
        schedule: "daily",
        timeOfDay: "03:30",
        timezone: "Europe/Paris",
        retentionCount: 5,
        destination: "both",
      }).success,
    ).toBe(true);
    expect(
      backupPolicyPatch.safeParse({ destination: "invalid" }).success,
    ).toBe(false);
    expect(
      backupPolicyPatch.safeParse({ timezone: "Invalid/Zone" }).success,
    ).toBe(false);
    expect(backupPolicyPatch.safeParse({ timeOfDay: "25:00" }).success).toBe(
      false,
    );
    expect(backupPolicyPatch.safeParse({}).success).toBe(false);
    expect(backupPolicyPatch.safeParse({ clusterId }).success).toBe(false);
  });

  it("supports on-demand backups by policy or by typed cluster", () => {
    expect(backupNowRequest.safeParse({ policyId: clusterId }).success).toBe(
      true,
    );
    expect(
      backupNowRequest.safeParse({
        kind: "pg_full",
        clusterId,
        destination: "s3",
      }).success,
    ).toBe(true);
    expect(backupNowRequest.safeParse({ kind: "cp_sqlite" }).success).toBe(
      true,
    );
    expect(backupNowRequest.safeParse({ kind: "pg_full" }).success).toBe(false);
    expect(
      backupNowRequest.safeParse({ kind: "cp_sqlite", clusterId }).success,
    ).toBe(false);
    expect(backupNowRequest.safeParse({}).success).toBe(false);
  });

  it("validates alert snooze durations and the snoozedUntil field", () => {
    expect(alertSnoozeRequest.safeParse({ minutes: 60 }).success).toBe(true);
    expect(alertSnoozeRequest.safeParse({ minutes: 5 }).success).toBe(true);
    expect(alertSnoozeRequest.safeParse({ minutes: 10_080 }).success).toBe(
      true,
    );
    expect(alertSnoozeRequest.safeParse({ minutes: 4 }).success).toBe(false);
    expect(alertSnoozeRequest.safeParse({ minutes: 10_081 }).success).toBe(
      false,
    );
    const now = new Date().toISOString();
    expect(
      alertView.safeParse({
        id: clusterId,
        dedupKey: "backup_failed:cluster",
        resourceKind: "backupPolicy",
        resourceId: clusterId,
        rule: "backup_failed",
        severity: "critical",
        status: "acknowledged",
        message: "Last backup failed.",
        evidence: { runId: clusterId, thresholdSeconds: 20 },
        firstSeenAt: now,
        lastSeenAt: now,
        acknowledgedAt: now,
        snoozedUntil: now,
        resolvedAt: null,
      }).success,
    ).toBe(true);
  });

  it("validates backup storage S3 configuration from the interface", () => {
    const valid = {
      endpoint: "s3.backup.example",
      bucket: "pontria-backups",
      region: "eu-west-3",
      port: 443,
      accessKey: "access-key",
      secretKey: "secret-key",
      caCert: null,
    };
    expect(backupStorageUpdate.safeParse(valid).success).toBe(true);
    expect(
      backupStorageUpdate.safeParse({ ...valid, secretKey: null }).success,
    ).toBe(true);
    expect(
      backupStorageUpdate.safeParse({
        ...valid,
        endpoint: "https://s3.backup.example/path",
      }).success,
    ).toBe(false);
    expect(
      backupStorageUpdate.safeParse({ ...valid, bucket: "Bad_Bucket" }).success,
    ).toBe(false);
    expect(backupStorageUpdate.safeParse({ ...valid, port: 0 }).success).toBe(
      false,
    );
    expect(
      backupStorageUpdate.safeParse({ ...valid, caCert: "not a PEM" }).success,
    ).toBe(false);
    expect(
      backupStorageUpdate.safeParse({ ...valid, endpoint: "" }).success,
    ).toBe(false);
  });

  it("keeps read-only import observations unmanaged with explicit warnings", () => {
    const report = {
      serverId,
      observedAt: "2026-12-27T10:00:00.000Z",
      readOnly: true as const,
      lifecycle: "unmanaged" as const,
      network: {
        address: "10.20.0.11",
        cidr: "10.20.0.0/24",
        accessHealth: "ok" as const,
      },
      observationHealth: {
        fresh: true,
        code: null,
        checkedAt: "2026-12-27T09:59:00.000Z",
      },
      resources: [
        {
          externalId: "legacy-postgres",
          kind: "postgresql" as const,
          name: "legacy-postgres",
          image: "postgres:17",
          state: "running",
          ownership: "external" as const,
          lifecycle: "unmanaged" as const,
        },
      ],
      volumes: [
        {
          externalId: "legacy-data",
          name: "legacy-data",
          ownership: "external" as const,
          lifecycle: "unmanaged" as const,
        },
      ],
      conflicts: [],
      warnings: ["1 observed container is not running."],
      applySupported: false as const,
    };
    expect(importObservationView.parse(report)).toEqual(report);
    expect(
      importObservationView.safeParse({ ...report, readOnly: false }).success,
    ).toBe(false);
    expect(
      importObservationView.safeParse({ ...report, applySupported: true })
        .success,
    ).toBe(false);
  });
});
