import { execFile } from "node:child_process";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  type BackupS3Config,
  type database,
  masterKey,
  type Prisma,
  resolveBackupStorage,
  resolveSecret,
} from "@ha-manager/db";
import { executeClusterSshRequest } from "./executor";
import { redisAdminCommand } from "./redis";
import { loadRedisContext } from "./redis-exec";
import {
  artifactObjectKey,
  deleteS3Object,
  getS3Object,
  putS3Object,
  s3StorageFingerprint,
} from "./s3-storage";

type Db = Awaited<ReturnType<typeof database>>;
const run = promisify(execFile);
const backupDir = process.env.HA_BACKUP_DIR ?? "/data/backups";
const restoreDir = process.env.HA_RESTORE_DIR ?? "/data/restores";

function sha256(value: Uint8Array | string) {
  return createHash("sha256").update(value).digest("hex");
}

function fakeHash(id: string) {
  return `sha256:${createHash("sha256").update(id).digest("hex")}`;
}

function artifactKey(workspaceId: string, runId: string) {
  return createHmac("sha256", masterKey())
    .update(`ha-backup-v1:${workspaceId}:${runId}`)
    .digest();
}

function envelope(
  plaintext: Buffer,
  runId: string,
  workspaceId: string,
  key: Buffer,
) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(
    Buffer.from(JSON.stringify([workspaceId, runId, "backup-key", 1])),
  );
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    version: 1,
    algorithm: "aes-256-gcm",
    workspaceId,
    runId,
    keyId: "master-key-hkdf",
    keyVersion: 1,
    nonce: nonce.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    plaintextSha256: sha256(plaintext),
    sizeBytes: plaintext.length,
  };
}

function decryptEnvelope(
  artifact: {
    workspaceId: string;
    runId: string;
    nonce: string;
    ciphertext: string;
    authTag: string;
  },
  key: Buffer,
) {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(artifact.nonce, "base64"),
  );
  decipher.setAAD(
    Buffer.from(
      JSON.stringify([artifact.workspaceId, artifact.runId, "backup-key", 1]),
    ),
  );
  decipher.setAuthTag(Buffer.from(artifact.authTag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(artifact.ciphertext, "base64")),
    decipher.final(),
  ]);
}

type BackupDestination = "local" | "s3" | "both";

type ArtifactRefEntry = {
  artifactRef: string;
  repository: "posix" | "s3-tls";
  storageFingerprint?: string;
};

function parseDestination(value: string): BackupDestination {
  if (value === "local" || value === "s3" || value === "both") return value;
  throw new Error("Invalid backup destination.");
}

function artifactEntries(
  manifest: Record<string, unknown> | null,
  artifactRef: string | null,
) {
  const destinations = manifest?.destinations;
  if (
    destinations &&
    typeof destinations === "object" &&
    !Array.isArray(destinations)
  ) {
    const entries: ArtifactRefEntry[] = [];
    for (const value of Object.values(
      destinations as Record<string, unknown>,
    )) {
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const entry = value as Record<string, unknown>;
      const ref = entry.artifactRef;
      if (typeof ref !== "string") continue;
      if (!ref.startsWith("backup:") && !ref.startsWith("s3:")) continue;
      entries.push({
        artifactRef: ref,
        repository: ref.startsWith("s3:") ? "s3-tls" : "posix",
        ...(typeof entry.storageFingerprint === "string"
          ? { storageFingerprint: entry.storageFingerprint }
          : {}),
      });
    }
    if (entries.length > 0) return entries;
  }
  if (!artifactRef) return [];
  if (!artifactRef.startsWith("backup:") && !artifactRef.startsWith("s3:"))
    return [];
  return [
    {
      artifactRef,
      repository: artifactRef.startsWith("s3:")
        ? ("s3-tls" as const)
        : ("posix" as const),
      ...(typeof manifest?.storageFingerprint === "string"
        ? { storageFingerprint: manifest.storageFingerprint }
        : {}),
    },
  ];
}

async function storeEncrypted(
  _db: Db,
  runId: string,
  workspaceId: string,
  plaintext: Buffer,
  destination: BackupDestination,
  storage: BackupS3Config | null,
) {
  const key = artifactKey(workspaceId, runId);
  const artifact = envelope(plaintext, runId, workspaceId, key);
  key.fill(0);
  const filename = `${runId}.backup.json`;
  const payload = JSON.stringify(artifact);
  const destinations: Record<string, ArtifactRefEntry> = {};
  let artifactRef = "";
  if (destination === "local" || destination === "both") {
    await mkdir(backupDir, { recursive: true, mode: 0o700 });
    await writeFile(join(backupDir, filename), payload, { mode: 0o600 });
    destinations.local = {
      artifactRef: `backup:${filename}`,
      repository: "posix",
    };
    artifactRef = destinations.local.artifactRef;
  }
  if (destination === "s3" || destination === "both") {
    if (!storage)
      throw new Error(
        "S3 configuration missing for this backup. Configure it in Settings.",
      );
    const objectKey = artifactObjectKey(workspaceId, runId);
    await putS3Object(storage, objectKey, Buffer.from(payload, "utf8"));
    destinations.s3 = {
      artifactRef: `s3:${objectKey}`,
      repository: "s3-tls",
      storageFingerprint: s3StorageFingerprint(storage),
    };
    if (!artifactRef) artifactRef = destinations.s3.artifactRef;
  }
  const repository =
    destination === "both" ? "both" : destination === "s3" ? "s3-tls" : "posix";
  const manifest = {
    format: "ha-manager-backup-v1",
    algorithm: artifact.algorithm,
    encrypted: true,
    keyId: artifact.keyId,
    keyVersion: artifact.keyVersion,
    plaintextSha256: artifact.plaintextSha256,
    repository,
    ...(destinations.s3?.storageFingerprint
      ? { storageFingerprint: destinations.s3.storageFingerprint }
      : {}),
    destinations,
  };
  return {
    artifactRef,
    checksum: artifact.plaintextSha256,
    sizeBytes: artifact.sizeBytes,
    manifest,
  };
}

async function readArtifactRef(
  entry: ArtifactRefEntry,
  storage: BackupS3Config | null,
) {
  if (entry.artifactRef.startsWith("backup:")) {
    const file = join(backupDir, entry.artifactRef.slice("backup:".length));
    return readFile(file, "utf8");
  }
  if (!storage)
    throw new Error("Backup S3 configuration missing to read this artifact.");
  if (
    entry.storageFingerprint &&
    entry.storageFingerprint !== s3StorageFingerprint(storage)
  )
    throw new Error(
      "This artifact resides in a different S3 repository than the active one. Restore the previous storage configuration to restore it.",
    );
  return (
    await getS3Object(storage, entry.artifactRef.slice("s3:".length))
  ).toString("utf8");
}

async function decryptArtifact(
  _db: Db,
  workspaceId: string,
  backupRun: {
    id: string;
    artifactRef: string | null;
    checksum: string | null;
    manifest: unknown;
  },
  destination: string,
  storage: BackupS3Config | null,
) {
  const manifest = backupRun.manifest as Record<string, unknown> | null;
  if (manifest?.pruned === true)
    throw new Error("Backup artifact purged by retention.");
  const entries = artifactEntries(manifest, backupRun.artifactRef);
  if (entries.length === 0) throw new Error("Invalid backup artifact.");
  let raw: string | null = null;
  let lastError: unknown = null;
  for (const entry of entries) {
    try {
      raw = await readArtifactRef(entry, storage);
      break;
    } catch (error) {
      lastError = error;
    }
  }
  if (raw === null) {
    if (lastError instanceof Error) throw lastError;
    throw new Error("Backup artifact not found.");
  }
  const artifact = JSON.parse(raw) as {
    workspaceId: string;
    runId: string;
    nonce: string;
    ciphertext: string;
    authTag: string;
    plaintextSha256: string;
  };
  if (artifact.runId !== backupRun.id || artifact.workspaceId !== workspaceId)
    throw new Error("Backup artifact tampered.");
  const key = artifactKey(workspaceId, backupRun.id);
  try {
    const plaintext = decryptEnvelope(artifact, key);
    const digest = sha256(plaintext);
    if (digest !== artifact.plaintextSha256 || digest !== backupRun.checksum)
      throw new Error("Inconsistent backup checksum.");
    await writeFile(destination, plaintext, { mode: 0o600 });
    plaintext.fill(0);
    return digest;
  } finally {
    key.fill(0);
  }
}

async function pruneEnvelopeHistory(
  db: Db,
  run: {
    id: string;
    workspaceId: string;
    policyId: string | null;
    kind: string;
  },
  storage: BackupS3Config | null,
) {
  if (!run.policyId) return;
  const policy = await db.backupPolicy.findUnique({
    where: { id: run.policyId },
    select: { retentionCount: true },
  });
  if (!policy) return;
  const older = await db.backupRun.findMany({
    where: {
      workspaceId: run.workspaceId,
      policyId: run.policyId,
      kind: run.kind,
      status: "verified",
      id: { not: run.id },
      OR: [
        { artifactRef: { startsWith: "backup:" } },
        { artifactRef: { startsWith: "s3:" } },
      ],
    },
    orderBy: { finishedAt: "desc" },
    skip: Math.max(0, policy.retentionCount - 1),
  });
  for (const entry of older) {
    const manifest = (entry.manifest ?? {}) as Record<string, unknown>;
    if (manifest.pruned === true) continue;
    const entries = artifactEntries(manifest, entry.artifactRef);
    if (entries.length === 0) continue;
    let deletable = true;
    for (const ref of entries) {
      if (ref.artifactRef.startsWith("backup:")) {
        const file = join(backupDir, ref.artifactRef.slice("backup:".length));
        await rm(file, { force: true });
      } else if (ref.artifactRef.startsWith("s3:")) {
        if (!storage) {
          deletable = false;
          break;
        }
        if (
          ref.storageFingerprint &&
          ref.storageFingerprint !== s3StorageFingerprint(storage)
        ) {
          deletable = false;
          break;
        }
        await deleteS3Object(storage, ref.artifactRef.slice("s3:".length));
      } else {
        deletable = false;
        break;
      }
    }
    if (!deletable) continue;
    await db.backupRun.update({
      where: { id: entry.id },
      data: {
        manifest: {
          ...manifest,
          pruned: true,
          prunedAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      },
    });
  }
}

async function failRun(
  db: Db,
  kind: "backup" | "restore",
  id: string,
  message: string,
) {
  const now = new Date();
  if (kind === "backup")
    await db.backupRun.update({
      where: { id },
      data: { status: "failed", finishedAt: now, error: message },
    });
  else
    await db.restoreRun.update({
      where: { id },
      data: { status: "failed", finishedAt: now, error: message },
    });
}

async function activeBackupKeyId(
  db: Db,
  workspaceId: string,
  credentialsSecretId: string | null,
) {
  if (!credentialsSecretId) return "legacy";
  const raw = await resolveSecret(workspaceId, credentialsSecretId);
  if (!raw) return "legacy";
  try {
    const parsed = JSON.parse(raw.toString("utf8")) as {
      backupKeyId?: unknown;
    };
    return typeof parsed.backupKeyId === "string" &&
      /^(legacy|key-[a-z0-9_-]{1,48})$/.test(parsed.backupKeyId)
      ? parsed.backupKeyId
      : "legacy";
  } catch {
    return "legacy";
  } finally {
    raw.fill(0);
  }
}

async function runPgBackup(
  db: Db,
  cluster: {
    id: string;
    generation: number;
    engine: string;
    credentialsSecretId: string | null;
  },
  primary: { serverId: string; stableMemberName: string | null },
  id: string,
  repository: "posix" | "s3",
  retentionCount?: number,
) {
  if (!primary.stableMemberName)
    throw new Error("Invalid PostgreSQL primary member.");
  const result = await executeClusterSshRequest(db, primary.serverId, {
    serverId: primary.serverId,
    requestId: randomUUID(),
    deadline: new Date(Date.now() + 245_000).toISOString(),
    kind: "clusterBackup",
    engine: "pg",
    operationId: id,
    actionId: randomUUID(),
    expectedRevision: cluster.generation,
    configurationHash: fakeHash(id),
    clusterId: cluster.id,
    memberName: primary.stableMemberName,
    backupId: id,
    effect: "pgBackup",
    repository,
    ...(retentionCount ? { retentionCount } : {}),
  });
  if (result.state !== "confirmed")
    throw new Error(
      result.state === "failed"
        ? `pgBackRest failed (${result.code}${result.details?.reason ? `:${result.details.reason}` : ""}).`
        : "Uncertain pgBackRest result.",
    );
  const label = String(result.proof.details?.label ?? "");
  if (!label) throw new Error("pgBackRest label missing.");
  return {
    label,
    checksum: String(result.proof.details?.checksum ?? ""),
    size: Number(result.proof.details?.size ?? 0),
    start: Number(result.proof.details?.start ?? 0),
    stop: Number(result.proof.details?.stop ?? 0),
  };
}

async function processBackup(db: Db, id: string) {
  const runRow = await db.backupRun.findUnique({ where: { id } });
  if (!runRow || runRow.status !== "queued") return false;
  const claimed = await db.backupRun.updateMany({
    where: { id, status: "queued" },
    data: { status: "running", startedAt: new Date() },
  });
  if (!claimed.count) return false;
  try {
    const destination = parseDestination(runRow.destination);
    const storageState = await resolveBackupStorage(db, runRow.workspaceId);
    if (destination !== "local" && storageState.error)
      throw new Error(`Invalid backup S3 configuration: ${storageState.error}`);
    const storage = storageState.config;
    if (destination !== "local" && !storage)
      throw new Error(
        "S3 configuration missing for this backup. Configure it in Settings.",
      );
    if (runRow.kind === "cp_sqlite") {
      await mkdir(backupDir, { recursive: true, mode: 0o700 });
      const temp = join(backupDir, `cp-${id}.tmp.sqlite`);
      await rm(temp, { force: true });
      await run("node", ["infra/control-plane/backup.mjs", temp]);
      const plaintext = await readFile(temp);
      await rm(temp, { force: true });
      const stored = await storeEncrypted(
        db,
        runRow.id,
        runRow.workspaceId,
        plaintext,
        destination,
        storage,
      );
      plaintext.fill(0);
      await db.backupRun.update({
        where: { id },
        data: {
          status: "verified",
          finishedAt: new Date(),
          artifactRef: stored.artifactRef,
          checksum: stored.checksum,
          sizeBytes: stored.sizeBytes,
          manifest: stored.manifest,
        },
      });
      await pruneEnvelopeHistory(db, runRow, storage);
      return true;
    }
    if (!runRow.clusterId) throw new Error("Backup cluster missing.");
    const cluster = await db.cluster.findUnique({
      where: { id: runRow.clusterId },
      include: { members: true },
    });
    if (!cluster) throw new Error("Cluster not found.");
    const primary = cluster.members.find(
      (member) => member.actualRole === "primary",
    );
    if (!primary) throw new Error("Primary not found for backup.");
    if (runRow.kind === "pg_full") {
      if (cluster.engine !== "pg") throw new Error("Incompatible backup type.");
      const policy = runRow.policyId
        ? await db.backupPolicy.findUnique({
            where: { id: runRow.policyId },
            select: { retentionCount: true },
          })
        : null;
      const repositories: ("posix" | "s3")[] =
        destination === "both"
          ? ["posix", "s3"]
          : destination === "s3"
            ? ["s3"]
            : ["posix"];
      const backups: Record<
        string,
        {
          label: string;
          checksum: string;
          size: number;
          start: number;
          stop: number;
        }
      > = {};
      for (const repository of repositories) {
        backups[repository] = await runPgBackup(
          db,
          cluster,
          primary,
          id,
          repository,
          policy?.retentionCount,
        );
      }
      const primaryRepository = repositories[0];
      const primaryBackup = primaryRepository
        ? backups[primaryRepository]
        : undefined;
      if (!primaryBackup) throw new Error("pgBackRest backup missing.");
      const backupKeyId = await activeBackupKeyId(
        db,
        runRow.workspaceId,
        cluster.credentialsSecretId,
      );
      const starts = Object.values(backups)
        .map((entry) => entry.start)
        .filter((value) => value > 0);
      const stops = Object.values(backups)
        .map((entry) => entry.stop)
        .filter((value) => value > 0);
      const fingerprint = storage ? s3StorageFingerprint(storage) : null;
      await db.backupRun.update({
        where: { id },
        data: {
          status: "verified",
          finishedAt: new Date(),
          artifactRef: `pgbackrest:${cluster.id}:${primaryBackup.label}`,
          checksum: primaryBackup.checksum,
          sizeBytes: Object.values(backups).reduce(
            (total, entry) => total + entry.size,
            0,
          ),
          manifest: {
            format: "pgbackrest-full+wal",
            backupLabel: primaryBackup.label,
            stanza: `ha-pg-${cluster.id.replaceAll("-", "").slice(0, 12)}`,
            verified: true,
            repository:
              destination === "both"
                ? "both"
                : destination === "s3"
                  ? "s3-tls"
                  : "posix",
            ...(fingerprint ? { storageFingerprint: fingerprint } : {}),
            backupKeyId,
            backupStartTime:
              starts.length > 0
                ? new Date(Math.min(...starts) * 1000).toISOString()
                : null,
            backupStopTime:
              stops.length > 0
                ? new Date(Math.max(...stops) * 1000).toISOString()
                : null,
            pitr: true,
            repositories: Object.fromEntries(
              Object.entries(backups).map(([repository, entry]) => [
                repository,
                {
                  label: entry.label,
                  checksum: entry.checksum,
                  size: entry.size,
                  start: entry.start,
                  stop: entry.stop,
                  ...(repository === "s3" && fingerprint
                    ? { storageFingerprint: fingerprint }
                    : {}),
                },
              ]),
            ),
          },
        },
      });
      return true;
    }
    if (runRow.kind === "redis_rdb") {
      if (cluster.engine !== "redis")
        throw new Error("Incompatible backup type.");
      const context = await loadRedisContext(db, cluster.id);
      if (!context) throw new Error("Redis context unavailable.");
      const node = context.nodes.find(
        (entry) => entry.memberName === primary.stableMemberName,
      );
      if (!node?.dataPort) throw new Error("Redis primary node not found.");
      await redisAdminCommand(node, context.pki, context.credentials, ["SAVE"]);
      const result = await executeClusterSshRequest(db, primary.serverId, {
        serverId: primary.serverId,
        requestId: randomUUID(),
        deadline: new Date(Date.now() + 65_000).toISOString(),
        kind: "clusterBackup",
        engine: "redis",
        operationId: id,
        actionId: randomUUID(),
        expectedRevision: cluster.generation,
        configurationHash: fakeHash(id),
        clusterId: cluster.id,
        memberName: primary.stableMemberName,
        backupId: id,
        effect: "redisSnapshot",
      });
      if (result.state !== "confirmed")
        throw new Error(
          result.state === "failed"
            ? `Redis RDB capture failed (${result.code}${result.details?.reason ? `:${result.details.reason}` : ""}).`
            : "Redis RDB capture failed.",
        );
      const rawFile = String(result.proof.details?.local_file ?? "");
      if (!rawFile) throw new Error("Local RDB file missing.");
      const plaintext = await readFile(rawFile);
      const digest = String(
        result.proof.details?.checksum ?? sha256(plaintext),
      );
      if (sha256(plaintext) !== digest)
        throw new Error("Inconsistent RDB checksum.");
      const stored = await storeEncrypted(
        db,
        id,
        runRow.workspaceId,
        plaintext,
        destination,
        storage,
      );
      plaintext.fill(0);
      await rm(rawFile, { force: true });
      await db.backupRun.update({
        where: { id },
        data: {
          status: "verified",
          finishedAt: new Date(),
          artifactRef: stored.artifactRef,
          checksum: stored.checksum,
          sizeBytes: stored.sizeBytes,
          manifest: {
            ...stored.manifest,
            kind: "redis_rdb",
            sourceMember: primary.stableMemberName,
            rdbSha256: digest,
            pitr: false,
            rpoNote: "Latest RDB snapshot; no Redis PITR.",
          },
        },
      });
      await pruneEnvelopeHistory(db, runRow, storage);
      return true;
    }
    throw new Error("Unsupported backup type.");
  } catch (error) {
    await failRun(
      db,
      "backup",
      id,
      error instanceof Error ? error.message.slice(0, 240) : "Backup error.",
    );
    return true;
  }
}

async function processRestore(db: Db, id: string) {
  const restore = await db.restoreRun.findUnique({ where: { id } });
  if (!restore || restore.status !== "queued") return false;
  const claimed = await db.restoreRun.updateMany({
    where: { id, status: "queued" },
    data: { status: "running", startedAt: new Date() },
  });
  if (!claimed.count) return false;
  try {
    const backup = await db.backupRun.findUnique({
      where: { id: restore.backupRunId },
    });
    if (!backup || backup.status !== "verified")
      throw new Error("Verified backup required.");
    const storageState = await resolveBackupStorage(db, restore.workspaceId);
    const storage = storageState.config;
    if (backup.kind === "pg_full") {
      if (!backup.clusterId)
        throw new Error("Backup cluster missing for restore.");
      const cluster = await db.cluster.findUnique({
        where: { id: backup.clusterId },
        include: { members: true },
      });
      const primary = cluster?.members.find(
        (member) => member.actualRole === "primary",
      );
      const manifest = backup.manifest as Record<string, unknown> | null;
      let label = zString(manifest?.backupLabel);
      const manifestKeyId = zString(manifest?.backupKeyId);
      const backupKeyId =
        manifestKeyId && /^(legacy|key-[a-z0-9_-]{1,48})$/.test(manifestKeyId)
          ? manifestKeyId
          : "legacy";
      const repositoriesValue = manifest?.repositories;
      const repositories =
        repositoriesValue &&
        typeof repositoriesValue === "object" &&
        !Array.isArray(repositoriesValue)
          ? (repositoriesValue as Record<string, unknown>)
          : null;
      let restoreRepository: "posix" | "s3" = "posix";
      if (repositories) {
        const posixEntry =
          repositories.posix &&
          typeof repositories.posix === "object" &&
          !Array.isArray(repositories.posix)
            ? (repositories.posix as Record<string, unknown>)
            : null;
        const s3Entry =
          repositories.s3 &&
          typeof repositories.s3 === "object" &&
          !Array.isArray(repositories.s3)
            ? (repositories.s3 as Record<string, unknown>)
            : null;
        const recordedFingerprint =
          zString(s3Entry?.storageFingerprint) ??
          zString(manifest?.storageFingerprint);
        const s3Available = Boolean(
          s3Entry &&
            storage &&
            !storageState.error &&
            (!recordedFingerprint ||
              recordedFingerprint === s3StorageFingerprint(storage)),
        );
        if (s3Available && s3Entry) {
          restoreRepository = "s3";
          label = zString(s3Entry.label) ?? label;
        } else if (posixEntry) {
          restoreRepository = "posix";
          label = zString(posixEntry.label) ?? label;
        } else if (s3Entry) {
          if (storageState.error)
            throw new Error(
              `Invalid backup S3 configuration: ${storageState.error}`,
            );
          if (!storage)
            throw new Error(
              "S3 configuration missing to restore this S3 backup.",
            );
          if (
            recordedFingerprint &&
            storage &&
            recordedFingerprint !== s3StorageFingerprint(storage)
          )
            throw new Error(
              "This backup resides in a different S3 repository than the active one. Restore the previous storage configuration to restore it.",
            );
        }
      } else {
        const backupRepository = zString(manifest?.repository);
        if (backupRepository === "s3-tls" || backupRepository === "s3") {
          if (storageState.error)
            throw new Error(
              `Invalid backup S3 configuration: ${storageState.error}`,
            );
          if (!storage)
            throw new Error(
              "S3 configuration missing to restore this S3 backup.",
            );
          const recordedFingerprint = zString(manifest?.storageFingerprint);
          if (
            recordedFingerprint &&
            recordedFingerprint !== s3StorageFingerprint(storage)
          )
            throw new Error(
              "This backup resides in a different S3 repository than the active one. Restore the previous storage configuration to restore it.",
            );
          restoreRepository = "s3";
        }
      }
      if (!cluster || !primary || !label)
        throw new Error("pgBackRest source not found.");
      const result = await executeClusterSshRequest(db, primary.serverId, {
        serverId: primary.serverId,
        requestId: randomUUID(),
        deadline: new Date(Date.now() + 245_000).toISOString(),
        kind: "clusterBackup",
        engine: "pg",
        operationId: id,
        actionId: randomUUID(),
        expectedRevision: cluster.generation,
        configurationHash: fakeHash(id),
        clusterId: cluster.id,
        memberName: primary.stableMemberName,
        backupId: id,
        effect: "pgRestore",
        repository: restoreRepository,
        backupLabel: label,
        backupKeyId,
        ...(restore.targetTime
          ? { targetTime: restore.targetTime.toISOString() }
          : {}),
      });
      if (result.state !== "confirmed")
        throw new Error(
          result.state === "failed"
            ? `Isolated pgBackRest restore failed (${result.code}${result.details?.reason ? `:${result.details.reason}` : ""}).`
            : "Isolated pgBackRest restore failed.",
        );
      await db.restoreRun.update({
        where: { id },
        data: {
          status: "succeeded",
          finishedAt: new Date(),
          result: {
            isolated: true,
            container: String(result.proof.details?.container ?? ""),
            port: Number(result.proof.details?.port ?? 55432),
            databases: Number(result.proof.details?.databases ?? 0),
            pgVersion: String(result.proof.details?.pgversion ?? ""),
            targetTime: restore.targetTime?.toISOString() ?? null,
          },
        },
      });
      return true;
    }
    if (backup.kind === "cp_sqlite") {
      await mkdir(restoreDir, { recursive: true, mode: 0o700 });
      const directory = join(restoreDir, id);
      await mkdir(directory, { mode: 0o700 });
      const filename = "ha-manager.sqlite";
      const destination = join(directory, filename);
      const digest = await decryptArtifact(
        db,
        restore.workspaceId,
        backup,
        destination,
        storage,
      );
      const verification = await run("node", [
        "-e",
        "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(process.argv[1],{readOnly:true});const r=db.prepare('PRAGMA integrity_check').all();const ok=r.length===1&&Object.values(r[0])[0]==='ok';const count=(t)=>db.prepare('select count(*) as c from '+t).get().c;const out={integrity:ok,workspaces:count('Workspace'),users:count('User'),secrets:count('Secret'),servers:count('Server'),clusters:count('Cluster')};db.close();console.log(JSON.stringify(out));if(!ok||out.workspaces<1||out.secrets<1)process.exit(1);",
        destination,
      ]);
      const counts = JSON.parse(
        verification.stdout.trim().split("\n").at(-1) ?? "{}",
      ) as Record<string, number | boolean>;
      await db.restoreRun.update({
        where: { id },
        data: {
          status: "succeeded",
          finishedAt: new Date(),
          result: {
            isolated: true,
            artifactPath: `/data/restores/${id}/${filename}`,
            checksum: digest,
            kind: backup.kind,
            verification: counts,
            keyRecoveryRequired: true,
          },
        },
      });
      return true;
    }
    if (backup.kind === "redis_rdb") {
      if (!backup.clusterId)
        throw new Error("Backup cluster missing for Redis restore.");
      const cluster = await db.cluster.findUnique({
        where: { id: backup.clusterId },
        include: { members: true },
      });
      const member =
        cluster?.members.find((entry) => entry.actualRole === "primary") ??
        cluster?.members[0];
      if (!cluster || !member?.stableMemberName)
        throw new Error("Target Redis node not found.");
      await mkdir(restoreDir, { recursive: true, mode: 0o700 });
      const directory = join(restoreDir, id);
      await mkdir(directory, { mode: 0o700 });
      const filename = "dump.rdb";
      const destination = join(directory, filename);
      const digest = await decryptArtifact(
        db,
        restore.workspaceId,
        backup,
        destination,
        storage,
      );
      const header = await readFile(destination);
      if (header.subarray(0, 5).toString("utf8") !== "REDIS")
        throw new Error("Invalid Redis RDB header.");
      const result = await executeClusterSshRequest(
        db,
        member.serverId,
        {
          serverId: member.serverId,
          requestId: randomUUID(),
          deadline: new Date(Date.now() + 95_000).toISOString(),
          kind: "clusterBackup",
          engine: "redis",
          operationId: id,
          actionId: randomUUID(),
          expectedRevision: cluster.generation,
          configurationHash: fakeHash(id),
          clusterId: cluster.id,
          memberName: member.stableMemberName,
          backupId: id,
          effect: "redisRestore",
        },
        { restoreFile: destination },
      );
      if (result.state !== "confirmed")
        throw new Error(
          result.state === "failed"
            ? `Isolated Redis restore failed (${result.code}${result.details?.reason ? `:${result.details.reason}` : ""}).`
            : "Isolated Redis restore failed.",
        );
      await db.restoreRun.update({
        where: { id },
        data: {
          status: "succeeded",
          finishedAt: new Date(),
          result: {
            isolated: true,
            artifactPath: `/data/restores/${id}/${filename}`,
            checksum: digest,
            kind: backup.kind,
            container: String(result.proof.details?.container ?? ""),
            dbsize: Number(result.proof.details?.dbsize ?? 0),
            ttlCount: Number(result.proof.details?.ttlcount ?? 0),
            hostServerId: member.serverId,
            pitr: false,
          },
        },
      });
      return true;
    }
    throw new Error("Restore not supported.");
  } catch (error) {
    await failRun(
      db,
      "restore",
      id,
      error instanceof Error ? error.message.slice(0, 240) : "Restore error.",
    );
    return true;
  }
}

function zString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export async function processNextBackup(db: Db) {
  const queued = await db.backupRun.findFirst({
    where: { status: "queued" },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (queued) return processBackup(db, queued.id);
  const restore = await db.restoreRun.findFirst({
    where: { status: "queued" },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (restore) return processRestore(db, restore.id);
  return false;
}

function zonedParts(value: Date, timezone: string) {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const parts = formatter.formatToParts(value);
    const read = (type: string) =>
      parts.find((part) => part.type === type)?.value ?? "";
    return {
      date: `${read("year")}-${read("month")}-${read("day")}`,
      minutes: Number(read("hour")) * 60 + Number(read("minute")),
    };
  } catch {
    return {
      date: value.toISOString().slice(0, 10),
      minutes: value.getUTCHours() * 60 + value.getUTCMinutes(),
    };
  }
}

export function backupPolicyDue(
  policy: {
    schedule: string;
    timeOfDay: string;
    timezone: string;
    lastRunAt: Date | null;
  },
  now: Date,
) {
  if (policy.schedule === "manual") return false;
  if (policy.schedule === "hourly")
    return (
      !policy.lastRunAt ||
      now.getTime() - policy.lastRunAt.getTime() >= 3_600_000
    );
  if (policy.schedule !== "daily") return false;
  const [hour, minute] = policy.timeOfDay.split(":").map(Number);
  const targetMinutes = (hour || 0) * 60 + (minute || 0);
  const local = zonedParts(now, policy.timezone);
  if (local.minutes < targetMinutes) return false;
  if (!policy.lastRunAt) return true;
  return zonedParts(policy.lastRunAt, policy.timezone).date !== local.date;
}

export async function scheduleBackupPolicies(db: Db) {
  const policies = await db.backupPolicy.findMany({
    where: { enabled: true, schedule: { in: ["hourly", "daily"] } },
  });
  const now = new Date();
  for (const policy of policies) {
    if (!backupPolicyDue(policy, now)) continue;
    const active = await db.backupRun.count({
      where: {
        policyId: policy.id,
        status: { in: ["queued", "running"] },
      },
    });
    if (active > 0) continue;
    await db.$transaction(async (tx) => {
      const changed = await tx.backupPolicy.updateMany({
        where: { id: policy.id, lastRunAt: policy.lastRunAt },
        data: { lastRunAt: now },
      });
      if (!changed.count) return;
      await tx.backupRun.create({
        data: {
          workspaceId: policy.workspaceId,
          policyId: policy.id,
          clusterId: policy.clusterId,
          kind: policy.kind,
          destination: policy.destination,
          status: "queued",
        },
      });
    });
  }
}
