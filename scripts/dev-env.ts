import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const dataDir = resolve(root, ".data/dev");
export const sqlitePath = resolve(dataDir, "ha-manager.sqlite");
export const envPath = resolve(dataDir, "env");
export const credentialsPath = resolve(dataDir, "credentials.txt");
export const lockPath = resolve(dataDir, "dev.lock");
export const backupDir = resolve(dataDir, "backups");
export const restoreDir = resolve(dataDir, "restores");

export const defaultPort = 3000;
export const defaultEmail = "dev@pontria.test";
export const defaultPassword = "pontria-dev-local";
export const defaultWorkspace = "Pontria Dev";
export const defaultAdminName = "Admin Dev";

export type DevEnv = {
  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
  HA_MASTER_KEY: string;
  HA_BOOTSTRAP_TOKEN: string;
  DATABASE_URL: string;
  PORT: string;
  HA_BACKUP_DIR: string;
  HA_RESTORE_DIR: string;
  HA_DEV_EMAIL: string;
  HA_DEV_PASSWORD: string;
  HA_DEV_WORKSPACE: string;
  HA_DEV_NAME: string;
};

function parseEnv(contents: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const raw of contents.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    values[line.slice(0, separator)] = line.slice(separator + 1);
  }
  return values;
}

function serializeEnv(values: DevEnv): string {
  return `${Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n")}\n`;
}

function originFor(port: number): string {
  return `http://127.0.0.1:${port}`;
}

export function resolvePort(): number {
  const raw = process.env.PORT?.trim();
  if (!raw) return defaultPort;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  return port;
}

export async function ensureDevLayout(): Promise<void> {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  await mkdir(backupDir, { recursive: true, mode: 0o700 });
  await mkdir(restoreDir, { recursive: true, mode: 0o700 });
}

export async function loadOrCreateDevEnv(port: number): Promise<DevEnv> {
  await ensureDevLayout();
  let stored: Record<string, string> = {};
  try {
    stored = parseEnv(await readFile(envPath, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const env: DevEnv = {
    BETTER_AUTH_URL: originFor(port),
    BETTER_AUTH_SECRET:
      stored.BETTER_AUTH_SECRET && stored.BETTER_AUTH_SECRET.length >= 32
        ? stored.BETTER_AUTH_SECRET
        : randomBytes(32).toString("base64"),
    HA_MASTER_KEY:
      stored.HA_MASTER_KEY && stored.HA_MASTER_KEY.length === 44
        ? stored.HA_MASTER_KEY
        : randomBytes(32).toString("base64"),
    HA_BOOTSTRAP_TOKEN:
      stored.HA_BOOTSTRAP_TOKEN && stored.HA_BOOTSTRAP_TOKEN.length >= 32
        ? stored.HA_BOOTSTRAP_TOKEN
        : randomBytes(32).toString("hex"),
    DATABASE_URL: `file:${sqlitePath}`,
    PORT: String(port),
    HA_BACKUP_DIR: backupDir,
    HA_RESTORE_DIR: restoreDir,
    HA_DEV_EMAIL: defaultEmail,
    HA_DEV_PASSWORD: defaultPassword,
    HA_DEV_WORKSPACE: stored.HA_DEV_WORKSPACE || defaultWorkspace,
    HA_DEV_NAME: stored.HA_DEV_NAME || defaultAdminName,
  };

  await writeFile(envPath, serializeEnv(env), { mode: 0o600 });
  await chmod(envPath, 0o600);
  await writeFile(
    credentialsPath,
    [
      `URL=${env.BETTER_AUTH_URL}`,
      `EMAIL=${env.HA_DEV_EMAIL}`,
      `PASSWORD=${env.HA_DEV_PASSWORD}`,
      `WORKSPACE=${env.HA_DEV_WORKSPACE}`,
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
  await chmod(credentialsPath, 0o600);
  return env;
}

export function applyDevEnv(env: DevEnv): void {
  for (const [key, value] of Object.entries(env)) {
    process.env[key] = value;
  }
  process.env.NEXT_TELEMETRY_DISABLED = "1";
}
