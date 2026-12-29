import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hostFingerprint } from "@ha-manager/ssh-executor/transport";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const composeFile = resolve(root, "infra/lab/dev/compose.yaml");
const dockerfile = resolve(root, "infra/control-plane/Dockerfile");
const dataDir = resolve(root, ".data/lab");
const envPath = resolve(dataDir, "env");
const credentialsPath = resolve(dataDir, "credentials.txt");

const origin = "http://127.0.0.1:31574";
const email = "dev@pontria.test";
const password = "pontria-dev-local";
const workspace = "Pontria Lab";
const adminName = "Admin Lab";
const cidr = "10.40.0.0/24";
const hosts = [
  {
    name: "vps-1",
    container: "pontria-lab-vps-1",
    address: "10.40.0.11",
    failureDomain: "zone-a",
  },
  {
    name: "vps-2",
    container: "pontria-lab-vps-2",
    address: "10.40.0.12",
    failureDomain: "zone-b",
  },
  {
    name: "vps-3",
    container: "pontria-lab-vps-3",
    address: "10.40.0.13",
    failureDomain: "zone-c",
  },
] as const;

type LabEnv = {
  HA_LAB_AUTH_SECRET: string;
  HA_LAB_MASTER_KEY: string;
  HA_LAB_BOOTSTRAP_TOKEN: string;
  HA_LAB_PANEL_IMAGE: string;
};

type ServerDto = {
  id: string;
  name: string;
  connection: { publicKey: string; verifiedAt: string | null } | null;
};

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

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

async function loadOrCreateLabEnv(): Promise<LabEnv> {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  let stored: Record<string, string> = {};
  try {
    stored = parseEnv(await readFile(envPath, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const env: LabEnv = {
    HA_LAB_AUTH_SECRET:
      stored.HA_LAB_AUTH_SECRET && stored.HA_LAB_AUTH_SECRET.length >= 32
        ? stored.HA_LAB_AUTH_SECRET
        : randomBytes(32).toString("base64"),
    HA_LAB_MASTER_KEY:
      stored.HA_LAB_MASTER_KEY && stored.HA_LAB_MASTER_KEY.length === 44
        ? stored.HA_LAB_MASTER_KEY
        : randomBytes(32).toString("base64"),
    HA_LAB_BOOTSTRAP_TOKEN:
      stored.HA_LAB_BOOTSTRAP_TOKEN &&
      stored.HA_LAB_BOOTSTRAP_TOKEN.length >= 32
        ? stored.HA_LAB_BOOTSTRAP_TOKEN
        : randomBytes(32).toString("hex"),
    HA_LAB_PANEL_IMAGE:
      process.env.HA_LAB_PANEL_IMAGE?.trim() ||
      stored.HA_LAB_PANEL_IMAGE ||
      "pontria:local",
  };
  await writeFile(
    envPath,
    `${Object.entries(env)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n")}\n`,
    { mode: 0o600 },
  );
  await chmod(envPath, 0o600);
  await writeFile(
    credentialsPath,
    [
      `URL=${origin}`,
      `EMAIL=${email}`,
      `PASSWORD=${password}`,
      `WORKSPACE=${workspace}`,
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
  await chmod(credentialsPath, 0o600);
  return env;
}

function run(
  command: string,
  args: string[],
  options: {
    env?: NodeJS.ProcessEnv;
    input?: string;
    allowFail?: boolean;
  } = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      cwd: root,
      env: options.env ?? process.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      const result = { code: code ?? 1, stdout, stderr };
      if (result.code !== 0 && !options.allowFail) {
        reject(
          new Error(
            `${command} ${args.join(" ")} failed (${result.code}): ${stderr || stdout}`,
          ),
        );
        return;
      }
      resolvePromise(result);
    });
    if (options.input) child.stdin.end(options.input);
    else child.stdin.end();
  });
}

async function docker(
  args: string[],
  options: { input?: string; allowFail?: boolean } = {},
) {
  return run("docker", args, options);
}

async function runInherit(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
) {
  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn(command, args, {
      cwd: root,
      env,
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`${command} ${args.join(" ")} failed (${code})`));
        return;
      }
      resolvePromise();
    });
  });
}

async function compose(args: string[], env: LabEnv) {
  await runInherit("docker", ["compose", "-f", composeFile, ...args], {
    ...process.env,
    ...env,
  });
}

async function buildPanel(env: LabEnv) {
  console.log(`Building panel image ${env.HA_LAB_PANEL_IMAGE}…`);
  await runInherit("docker", [
    "build",
    "-f",
    dockerfile,
    "-t",
    env.HA_LAB_PANEL_IMAGE,
    ".",
  ]);
}

async function eventually<T>(
  label: string,
  timeoutMs: number,
  probe: () => Promise<T | null | undefined | false>,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 500));
  }
  fail(
    `Timeout waiting for ${label}${lastError instanceof Error ? `: ${lastError.message}` : ""}`,
  );
}

async function waitForHosts() {
  for (const host of hosts) {
    await eventually(`${host.container} Docker`, 90_000, async () => {
      const result = await docker(
        [
          "exec",
          host.container,
          "docker",
          "--host",
          "unix:///var/run/docker.sock",
          "version",
          "--format",
          "{{.Server.Version}}",
        ],
        { allowFail: true },
      );
      return result.code === 0 && result.stdout.trim()
        ? result.stdout.trim()
        : null;
    });
    await eventually(`${host.container} SSH host key`, 30_000, async () => {
      const result = await docker(
        [
          "exec",
          host.container,
          "test",
          "-f",
          "/var/lib/ha-lab/ssh_host_ed25519_key.pub",
        ],
        { allowFail: true },
      );
      return result.code === 0;
    });
  }
}

async function waitForPanel() {
  await eventually("lab panel readiness", 90_000, async () => {
    const response = await fetch(`${origin}/api/v1/health/ready`);
    if (!response.ok) return null;
    const body = (await response.json()) as { status?: string };
    return body.status === "ready" ? body : null;
  });
}

class PanelClient {
  private cookie = "";

  async call<T>(
    path: string,
    options: {
      method?: string;
      body?: unknown;
      expected?: number | number[];
    } = {},
  ): Promise<T> {
    const method =
      options.method ?? (options.body === undefined ? "GET" : "POST");
    const headers: Record<string, string> = { Origin: origin };
    if (this.cookie) headers.Cookie = this.cookie;
    if (options.body !== undefined)
      headers["Content-Type"] = "application/json";
    const response = await fetch(`${origin}/api/v1${path}`, {
      method,
      headers,
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
    const setCookie = response.headers.getSetCookie?.() ?? [];
    if (setCookie.length > 0) {
      this.cookie = setCookie.map((entry) => entry.split(";")[0]).join("; ");
    }
    const expected = options.expected ?? (method === "GET" ? 200 : 200);
    const allowed = Array.isArray(expected) ? expected : [expected];
    const payload = (await response.json().catch(() => null)) as T & {
      code?: string;
      message?: string;
    };
    if (!allowed.includes(response.status)) {
      fail(
        `${method} ${path}: expected ${allowed.join("/")}, got ${response.status} (${payload?.code ?? ""} ${payload?.message ?? ""})`,
      );
    }
    return payload;
  }
}

async function hostIdentity(container: string) {
  const raw = (
    await docker([
      "exec",
      container,
      "cat",
      "/var/lib/ha-lab/ssh_host_ed25519_key.pub",
    ])
  ).stdout
    .trim()
    .split(/\s+/);
  const hostKey = `${raw[0]} ${raw[1]}`;
  return { hostKey, fingerprint: hostFingerprint(hostKey) };
}

async function authorize(container: string, publicKey: string) {
  await docker(
    [
      "exec",
      "-i",
      container,
      "/bin/sh",
      "-c",
      "cat > /home/labssh/.ssh/authorized_keys && chown labssh:labssh /home/labssh/.ssh/authorized_keys && chmod 0600 /home/labssh/.ssh/authorized_keys",
    ],
    { input: `${publicKey}\n` },
  );
}

async function ensureSession(client: PanelClient, env: LabEnv) {
  const setup = await client.call<{ initialized: boolean }>("/setup");
  if (!setup.initialized) {
    await client.call("/setup", {
      expected: 201,
      body: {
        token: env.HA_LAB_BOOTSTRAP_TOKEN,
        workspaceName: workspace,
        name: adminName,
        email,
        password,
      },
    });
  }
  await client.call("/auth/sign-in/email", {
    body: { email, password },
  });
}

async function listServers(client: PanelClient): Promise<ServerDto[]> {
  const page = await client.call<{ items: ServerDto[] }>("/servers");
  return page.items;
}

async function waitDiagnostic(
  client: PanelClient,
  serverId: string,
  jobId: string,
) {
  return eventually(`diagnostic ${serverId}`, 60_000, async () => {
    const job = await client.call<{
      state: string;
      outcome: {
        ssh?: string;
        sftp?: string;
        facts?: { docker?: string };
      } | null;
    }>(`/servers/${serverId}/diagnostics/${jobId}`);
    return job.state === "finished" || job.state === "interrupted" ? job : null;
  });
}

async function registerHosts(env: LabEnv) {
  const client = new PanelClient();
  await ensureSession(client, env);
  const existing = await listServers(client);
  for (const host of hosts) {
    let server = existing.find((item) => item.name === host.name);
    if (!server) {
      server = await client.call<ServerDto>("/servers", {
        expected: 201,
        body: {
          name: host.name,
          address: host.address,
          port: 22,
          username: "labssh",
          route: "direct",
          cidr,
          failureDomain: host.failureDomain,
          bastionId: null,
        },
      });
    }
    if (!server.connection?.publicKey) {
      fail(`${host.name} has no panel SSH key.`);
    }
    await authorize(host.container, server.connection.publicKey);
    const identity = await hostIdentity(host.container);
    await client.call(`/servers/${server.id}/verify-host-key`, {
      body: identity,
    });
    const job = await client.call<{ id: string }>(
      `/servers/${server.id}/test-connection`,
      { expected: 202, body: {} },
    );
    const diagnostic = await waitDiagnostic(client, server.id, job.id);
    const outcome = diagnostic.outcome;
    if (
      diagnostic.state !== "finished" ||
      outcome?.ssh !== "connected" ||
      outcome.sftp !== "verified" ||
      outcome.facts?.docker !== "available"
    ) {
      fail(`${host.name} diagnostic failed: ${JSON.stringify(diagnostic)}`);
    }
    console.log(
      `${host.name} ${host.address} ssh=${outcome.ssh} sftp=${outcome.sftp} docker=${outcome.facts.docker}`,
    );
  }
}

async function printStatus() {
  const ps = await docker(
    [
      "ps",
      "-a",
      "--filter",
      "name=pontria-lab-",
      "--format",
      "{{.Names}}\t{{.Status}}\t{{.Ports}}",
    ],
    { allowFail: true },
  );
  process.stdout.write(ps.stdout || "No pontria-lab containers.\n");
  try {
    const live = await fetch(`${origin}/api/v1/health/live`);
    const ready = await fetch(`${origin}/api/v1/health/ready`);
    console.log(`panel live=${live.status} ready=${ready.status} ${origin}`);
  } catch {
    console.log(`panel unreachable ${origin}`);
  }
}

async function build() {
  const env = await loadOrCreateLabEnv();
  await buildPanel(env);
  console.log(`Panel image ${env.HA_LAB_PANEL_IMAGE}`);
}

async function up() {
  const env = await loadOrCreateLabEnv();
  await buildPanel(env);
  console.log("Building lab hosts and starting the persistent Compose stack…");
  await compose(["up", "-d", "--build"], env);
  await waitForHosts();
  await waitForPanel();
  await registerHosts(env);
  console.log(`Lab panel ${origin}`);
  console.log(`Login ${email} / ${password}`);
  console.log(
    "pnpm dev on :3000 stays independent; its worker cannot reach 10.40.0.0/24 from macOS.",
  );
}

async function down() {
  const env = await loadOrCreateLabEnv();
  await compose(["stop"], env);
  console.log("Lab containers stopped. Volumes pontria-lab_* are kept.");
}

async function register() {
  const env = await loadOrCreateLabEnv();
  await waitForHosts();
  await waitForPanel();
  await registerHosts(env);
}

const command = process.argv[2] ?? "up";
const commands: Record<string, () => Promise<void>> = {
  build,
  up,
  down,
  status: printStatus,
  register,
};

const selected = commands[command];
if (!selected) {
  fail("Usage: tsx scripts/lab.ts <build|up|down|status|register>");
}

selected().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});
