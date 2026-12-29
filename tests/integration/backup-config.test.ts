import { describe, expect, it } from "vitest";
import {
  backupRepoPath,
  backupRepoPathForContext,
  buildBackupKeysFile,
  buildLocalBackupScript,
  buildPgBackRestConfig,
  type ClusterContext,
} from "../../apps/worker/cluster-exec";

const id = "1d8f7133-bd56-4689-bdf7-aa69a5a751b0";

function context(overrides: Partial<ClusterContext["credentials"]> = {}) {
  return {
    id,
    workspaceId: id,
    desired: {
      engine: "pg",
      name: "pg-lab",
      versionRef: "catalog:postgres-18.7",
      placement: [
        {
          serverId: id,
          memberName: "pg-1",
          pgPort: 5433,
          patroniPort: 8009,
        },
      ],
      consensus: [
        {
          serverId: id,
          name: "etcd-1",
          clientPort: 2381,
          peerPort: 2382,
        },
      ],
      replication: {
        mode: "asynchronous",
        maximumLagOnFailoverBytes: 4096,
      },
      fencing: { watchdogMode: "auto" },
      resources: { memoryLimitMiB: 768, cpuLimit: 1.5, diskGiB: 10 },
      tls: { enabled: true },
      databases: [],
    },
    pki: { caCert: "", nodes: {} },
    credentials: {
      superuserPassword: "superuser-secret",
      replicationPassword: "replication-secret",
      restApiPassword: "restapi-secret",
      backupCipherPass: "legacy-backup-key",
      databases: [],
      health: {
        database: "ha_health",
        role: "ha_health",
        password: "health-secret",
      },
      ...overrides,
    },
    nodes: [],
    servers: new Map([[id, { address: "node-one" }]]),
    backupStorage: null,
    backupStorageError: null,
  } as ClusterContext;
}

describe("pgBackRest configuration and historical backup keys", () => {
  it("uses the placement PostgreSQL port instead of hardcoding 5432", () => {
    const config = buildPgBackRestConfig(context(), 5433);
    expect(config).toContain("pg1-port=5433");
    expect(config).toContain("repo1-path=/var/lib/pgbackrest");
    expect(config).toContain("repo1-cipher-pass=legacy-backup-key");
    expect(buildLocalBackupScript(context(), 5433)).toContain("-p 5433 ");
  });

  it("points new backups to the rotated repo path and preserves legacy keys", () => {
    const rotated = context({
      backupCipherPass: "new-backup-key",
      backupKeyId: "key-abc123",
      backupKeyHistory: [
        {
          keyId: "legacy",
          cipherPass: "legacy-backup-key",
          repoPath: "/var/lib/pgbackrest",
          retiredAt: "2026-12-25T08:00:00.000Z",
        },
      ],
    });
    const config = buildPgBackRestConfig(rotated, 5432);
    expect(config).toContain("repo1-cipher-pass=new-backup-key");
    expect(config).toContain("repo1-path=/var/lib/pgbackrest/keys/key-abc123");
    const keys = JSON.parse(buildBackupKeysFile(rotated)) as {
      schemaVersion: number;
      keys: Record<
        string,
        {
          cipherPass: string;
          repoPath: string;
          posixPath: string;
          s3Path: string;
        }
      >;
    };
    expect(keys.schemaVersion).toBe(1);
    expect(keys.keys.legacy?.cipherPass).toBe("legacy-backup-key");
    expect(keys.keys.legacy?.repoPath).toBe("/var/lib/pgbackrest");
    expect(keys.keys.legacy?.posixPath).toBe("/var/lib/pgbackrest");
    expect(keys.keys.legacy?.s3Path).toBe(`/clusters/${id}`);
    expect(keys.keys["key-abc123"]?.cipherPass).toBe("new-backup-key");
    expect(keys.keys["key-abc123"]?.repoPath).toBe(
      "/var/lib/pgbackrest/keys/key-abc123",
    );
    expect(keys.keys["key-abc123"]?.s3Path).toBe(
      `/clusters/${id}/keys/key-abc123`,
    );
    expect(backupRepoPath(id, "legacy", true)).toBe(`/clusters/${id}`);
    expect(backupRepoPath(id, "key-abc123", true)).toBe(
      `/clusters/${id}/keys/key-abc123`,
    );
    expect(() => backupRepoPath(id, "../escape", false)).toThrow();
  });

  it("builds pgBackRest S3 configuration from the workspace storage settings", () => {
    const s3Context = {
      ...context(),
      backupStorage: {
        endpoint: "backup-tls",
        bucket: "ha-s3-lab",
        region: "us-east-1",
        port: 5443,
        accessKey: "lab-access-key",
        secretKey: "lab-secret-key",
        caCert: "-----BEGIN CERTIFICATE-----\nlab\n-----END CERTIFICATE-----",
      },
    } as ClusterContext;
    const config = buildPgBackRestConfig(s3Context, 5433);
    expect(config).toContain("repo1-type=posix");
    expect(config).toContain("repo1-path=/var/lib/pgbackrest");
    expect(config).toContain("repo2-type=s3");
    expect(config).toContain("repo2-s3-endpoint=backup-tls");
    expect(config).toContain("repo2-storage-port=5443");
    expect(config).toContain("repo2-s3-key=lab-access-key");
    expect(config).toContain("repo2-s3-key-secret=lab-secret-key");
    expect(config).toContain("repo2-storage-ca-file=/run/ha/config/s3-ca.crt");
    expect(config).toContain(`repo2-path=/clusters/${id}`);
    expect(backupRepoPathForContext(s3Context)).toBe(`/clusters/${id}`);
    const keys = JSON.parse(buildBackupKeysFile(s3Context)) as {
      keys: Record<
        string,
        { repoPath: string; posixPath: string; s3Path: string }
      >;
    };
    expect(keys.keys.legacy?.repoPath).toBe(`/clusters/${id}`);
    expect(keys.keys.legacy?.posixPath).toBe("/var/lib/pgbackrest");
    expect(keys.keys.legacy?.s3Path).toBe(`/clusters/${id}`);
    expect(() =>
      buildPgBackRestConfig({
        ...s3Context,
        backupStorage: null,
        backupStorageError: "Incomplete backup S3 configuration.",
      }),
    ).toThrow("Incomplete backup S3 configuration.");
  });
});
