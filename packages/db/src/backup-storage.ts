import type { PrismaClient } from "./generated/client";
import { resolveSecret } from "./vault";

const endpointPattern = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;
const bucketPattern = /^(?=.{1,63}$)[a-z0-9][a-z0-9.-]*[a-z0-9]$/i;

export type BackupS3Config = {
  endpoint: string;
  bucket: string;
  region: string;
  port: number;
  accessKey: string;
  secretKey: string;
  caCert: string;
};

export type WorkspaceBackupStorage = {
  row: {
    endpoint: string | null;
    bucket: string | null;
    region: string;
    port: number;
    accessKey: string | null;
    secretId: string | null;
    caCert: string | null;
    updatedAt: Date;
  } | null;
  config: BackupS3Config | null;
  error: string | null;
};

export async function resolveBackupStorage(
  db: PrismaClient,
  workspaceId: string,
): Promise<WorkspaceBackupStorage> {
  const row = await db.backupStorage.findUnique({ where: { workspaceId } });
  if (!row)
    return {
      row: null,
      config: null,
      error: null,
    };
  const endpoint = row.endpoint?.trim();
  const bucket = row.bucket?.trim();
  const accessKey = row.accessKey?.trim();
  if (!endpoint || !bucket || !accessKey || !row.secretId)
    return {
      row,
      config: null,
      error: "Incomplete backup S3 configuration.",
    };
  if (!endpointPattern.test(endpoint) || !bucketPattern.test(bucket))
    return {
      row,
      config: null,
      error: "Invalid backup S3 configuration.",
    };
  if (!Number.isInteger(row.port) || row.port < 1 || row.port > 65535)
    return {
      row,
      config: null,
      error: "Invalid backup S3 port.",
    };
  let raw: Buffer | null = null;
  try {
    raw = await resolveSecret(workspaceId, row.secretId);
    if (!raw)
      return {
        row,
        config: null,
        error: "Backup S3 secret key not found.",
      };
    const secretKey = raw.toString("utf8");
    if (!secretKey)
      return {
        row,
        config: null,
        error: "Backup S3 secret key is empty.",
      };
    return {
      row,
      config: {
        endpoint,
        bucket,
        region: row.region?.trim() || "us-east-1",
        port: row.port,
        accessKey,
        secretKey,
        caCert: row.caCert?.trim() ?? "",
      },
      error: null,
    };
  } catch (error) {
    return {
      row,
      config: null,
      error:
        error instanceof Error
          ? error.message
          : "Unreadable backup S3 secret key.",
    };
  } finally {
    raw?.fill(0);
  }
}
