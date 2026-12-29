import { type ChildProcess, spawn } from "node:child_process";
import { access, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { database } from "@ha-manager/db";
import {
  applyDevEnv,
  credentialsPath,
  dataDir,
  loadOrCreateDevEnv,
  lockPath,
  resolvePort,
  root,
  sqlitePath,
} from "./dev-env";
import { bootstrapAdmin, seedDemoData } from "./dev-seed";

const args = new Set(process.argv.slice(2));
const reset = args.has("--reset");
const setupOnly = args.has("--setup");
const seedOnly = args.has("--seed") || reset || setupOnly;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function isSupportedNode(version: string): boolean {
  const [major = 0, minor = 0, patch = 0] = version.split(".").map(Number);
  return major === 26 && (minor > 15 || (minor === 15 && patch >= 1));
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function assertPortFree(port: number): Promise<void> {
  await new Promise<void>((resolvePortCheck, reject) => {
    const server = createServer();
    server.once("error", () => {
      reject(new Error(`Port ${port} is already in use.`));
    });
    server.listen(port, "127.0.0.1", () => {
      server.close(() => resolvePortCheck());
    });
  });
}

async function readLockPid(): Promise<number | null> {
  try {
    const pid = Number((await readFile(lockPath, "utf8")).trim());
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function acquireLock(): Promise<void> {
  const existing = await readLockPid();
  if (existing && pidAlive(existing) && existing !== process.pid) {
    fail(
      `A development environment is already running (pid ${existing}). Stop it before retrying.`,
    );
  }
  await writeFile(lockPath, `${process.pid}\n`, { mode: 0o600 });
}

async function releaseLock(): Promise<void> {
  const existing = await readLockPid();
  if (existing === process.pid) await unlink(lockPath).catch(() => undefined);
}

async function run(
  command: string,
  commandArgs: string[],
  cwd = root,
): Promise<void> {
  await new Promise<void>((resolveRun, reject) => {
    const child = spawn(command, commandArgs, {
      cwd,
      env: process.env,
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolveRun();
      else reject(new Error(`${command} ${commandArgs.join(" ")} failed.`));
    });
  });
}

async function prepareDatabase(
  resetDatabase: boolean,
  generateAlways: boolean,
): Promise<void> {
  if (
    generateAlways ||
    !(await fileExists(resolve(root, "packages/db/src/generated/client.ts")))
  ) {
    await run("pnpm", ["db:generate"]);
  }
  if (resetDatabase) {
    await rm(sqlitePath, { force: true });
    await rm(`${sqlitePath}-shm`, { force: true });
    await rm(`${sqlitePath}-wal`, { force: true });
  }
  await run("pnpm", ["--filter", "@ha-manager/db", "db:migrate"]);
}

async function waitFor(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      /* process still starting */
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

function spawnLogged(
  command: string,
  commandArgs: string[],
  cwd: string,
): ChildProcess {
  return spawn(command, commandArgs, {
    cwd,
    env: process.env,
    stdio: "inherit",
  });
}

async function main(): Promise<void> {
  if (!isSupportedNode(process.versions.node)) {
    fail(
      `Node 26.15.1 is required (see .nvmrc). Current version: ${process.versions.node}.`,
    );
  }

  const port = resolvePort();
  const env = await loadOrCreateDevEnv(port);
  applyDevEnv(env);

  if (seedOnly) {
    const running = await readLockPid();
    if (running && pidAlive(running) && running !== process.pid) {
      fail(
        `Stop pnpm dev first (pid ${running}) before resetting or reseeding.`,
      );
    }
  }

  await prepareDatabase(reset, setupOnly);
  await bootstrapAdmin(env);
  const seedResult = await seedDemoData();
  await (await database()).$disconnect();

  if (seedOnly) {
    console.log(
      [
        setupOnly
          ? "Development environment ready."
          : reset
            ? "Development database reset and seeded."
            : seedResult === "seeded"
              ? "Demo dataset created."
              : "Demo dataset already present, nothing written.",
        `URL          ${env.BETTER_AUTH_URL}`,
        `Account      ${env.HA_DEV_EMAIL}`,
        `Password ${env.HA_DEV_PASSWORD}`,
        `Data         ${dataDir}`,
        setupOnly ? "Start with: pnpm dev" : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
    return;
  }

  await assertPortFree(port);
  await acquireLock();

  const children: ChildProcess[] = [];
  let stopping = false;
  const shutdown = (code: number) => {
    if (stopping) return;
    stopping = true;
    process.exitCode = code;
    for (const child of children) child.kill("SIGTERM");
    setTimeout(() => {
      for (const child of children) child.kill("SIGKILL");
    }, 7000).unref();
    void releaseLock();
  };

  const worker = spawnLogged(
    "node",
    ["--import", "tsx", "apps/worker/main.ts"],
    root,
  );
  const web = spawnLogged(
    "pnpm",
    [
      "--filter",
      "@ha-manager/web",
      "exec",
      "next",
      "dev",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(port),
    ],
    root,
  );
  children.push(worker, web);

  for (const child of children) {
    child.on("error", () => shutdown(1));
    child.on("exit", (code) => {
      if (!stopping) shutdown(code === 0 ? 1 : (code ?? 1));
    });
  }
  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));

  try {
    await waitFor(`http://127.0.0.1:${port}/api/v1/health/live`, 60_000);
    await waitFor(`http://127.0.0.1:${port}/api/v1/health/ready`, 30_000);
  } catch (error) {
    shutdown(1);
    throw error;
  }

  console.log(
    [
      "",
      "Pontria — development environment",
      `URL          ${env.BETTER_AUTH_URL}`,
      `Account      ${env.HA_DEV_EMAIL}`,
      `Password ${env.HA_DEV_PASSWORD}`,
      `Secrets      ${credentialsPath}`,
      `Data         ${sqlitePath}`,
      seedResult === "seeded"
        ? "Seed         demo dataset created"
        : "Seed         existing data kept",
      "Seeded hosts are fictional and remain unverified to keep observations stable.",
      "Reset: pnpm dev:reset then pnpm dev",
      "",
    ].join("\n"),
  );

  await new Promise(() => undefined);
}

main().catch(async (error: unknown) => {
  await releaseLock();
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
