import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { constants, existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  open,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { BlockList, isIP } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type {
  HostUsageResult,
  HostUsageSample,
  ImportObservationResult,
  SSHRequest,
  SSHResult,
} from "./index";

const login = z.string().regex(/^[a-z_][a-z0-9_-]{0,31}$/i);
const address = z
  .string()
  .max(253)
  .refine(
    (value) =>
      isIP(value) !== 0 || /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(value),
  );
const cidr = z.union([z.cidrv4(), z.cidrv6()]);
const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;
const optionalCidr = z.preprocess(emptyToUndefined, cidr.optional());
const optionalFailureDomain = z.preprocess(
  emptyToUndefined,
  z.string().trim().min(1).max(100).nullable().optional(),
);
export const sshHostKey = z
  .string()
  .max(120)
  .refine((key) => {
    const [algorithm, body, extra] = key.split(" ");
    if (algorithm !== "ssh-ed25519" || !body || extra !== undefined)
      return false;
    const keyBytes = Buffer.from(body, "base64");
    return (
      keyBytes.length === 51 &&
      keyBytes.toString("base64") === body &&
      keyBytes.readUInt32BE(0) === 11 &&
      keyBytes.subarray(4, 15).toString() === algorithm &&
      keyBytes.readUInt32BE(15) === 32
    );
  }, "Invalid Ed25519 host key");

export const serverDraft = z
  .strictObject({
    name: z.string().trim().min(1).max(100),
    address,
    port: z.int().min(1).max(65535),
    username: login,
    route: z.enum(["direct", "private", "bastion"]),
    cidr: optionalCidr,
    failureDomain: optionalFailureDomain,
    bastionId: z.uuid().nullable(),
  })
  .refine((value) => (value.route === "bastion") === Boolean(value.bastionId), {
    path: ["bastionId"],
    message: "Bastion is required only for the via-bastion route.",
  });

export function hostFingerprint(key: string) {
  const material = sshHostKey.parse(key).slice("ssh-ed25519 ".length);
  return `SHA256:${createHash("sha256").update(Buffer.from(material, "base64")).digest("base64").replace(/=+$/, "")}`;
}

export type DiagnosticCode =
  | "E_SSH_HOST_KEY_UNKNOWN"
  | "E_SSH_HOST_KEY_CHANGED"
  | "E_SSH_AUTH"
  | "E_SSH_PERMISSION"
  | "E_SSH_UNREACHABLE"
  | "E_SSH_ROUTE"
  | "E_SSH_DISABLED"
  | "E_SSH_AUTH_STILL_VALID"
  | "E_SSH_BASTION_AUTH"
  | "E_SSH_KEY_REVOKED"
  | "E_SFTP"
  | "E_REMOTE_UNKNOWN";

export type HostFacts = {
  os: string;
  architecture: string;
  cpuCount: number | null;
  memoryMiB: number | null;
  availableDiskMiB: number | null;
  addresses: string[];
  listeningPorts: number[];
  networkReported: boolean;
  portsReported: boolean;
  docker: "available" | "missing" | "inaccessible" | "unknown";
  dockerVersion: string | null;
  composeVersion: string | null;
  externalContainers: string[];
};

export type Diagnostic = {
  ssh: "connected" | "failed" | "unknown";
  sftp: "verified" | "failed" | "unknown";
  code: DiagnosticCode | null;
  facts: HostFacts | null;
  checkedAt: string;
  revocationConfirmed?: true;
  discoveredHostKey?: string;
  discoveredHostFingerprint?: string;
  bootstrap?:
    | "ready"
    | "installed"
    | "root_required"
    | "unsupported"
    | "failed";
  bootstrapDetail?: string;
};

export type Target = {
  address: string;
  cidr: string;
  port: number;
  username: string;
  hostKey: string;
  privateKey: Buffer;
};

export type ConnectTarget = Omit<Target, "hostKey">;
type HostEndpoint = Omit<Target, "hostKey"> & { hostKey?: string };

type Result = {
  exit: number | null;
  stdout: string;
  stderr: string;
  interrupted: boolean;
};

function command(
  bin: string,
  args: string[],
  input: string,
  deadline: number,
  signal?: AbortSignal,
): Promise<Result> {
  return new Promise((resolve) => {
    if (deadline <= Date.now() || signal?.aborted) {
      resolve({ exit: null, stdout: "", stderr: "", interrupted: true });
      return;
    }
    const child = spawn(bin, args, {
      detached: true,
      env: {
        PATH: "/usr/bin:/bin:/usr/local/bin",
        LC_ALL: "C",
        NODE_ENV: "production",
      },
      stdio: "pipe",
    });
    let stdout = "";
    let stderr = "";
    let interrupted = false;
    function stop() {
      interrupted = true;
      if (child.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          /* already stopped */
        }
      }
    }
    const timer = setTimeout(stop, deadline - Date.now());
    const onAbort = () => stop();
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) stop();
    child.stdout.setEncoding("utf8").on("data", (value: string) => {
      stdout += value;
      if (stdout.length > 32_768) stop();
    });
    child.stderr.setEncoding("utf8").on("data", (value: string) => {
      stderr += value;
      if (stderr.length > 8_192) stop();
    });
    child.stdin.on("error", () => {
      /* child may reject before reading stdin */
    });
    child.on("error", () => {
      interrupted = true;
    });
    child.on("close", (exit) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve({ exit, stdout, stderr, interrupted });
    });
    child.stdin.end(input);
  });
}

async function inMemory<T>(use: (directory: string) => Promise<T>): Promise<T> {
  // The Linux Control Plane provides /dev/shm as a bounded tmpfs.
  // Host-side development on macOS falls back to the process temp directory.
  const directory = await mkdtemp(
    join(existsSync("/dev/shm") ? "/dev/shm" : tmpdir(), "ha-ssh-"),
  );
  try {
    return await use(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function generateIdentity(): Promise<{
  privateKey: Buffer;
  publicKey: string;
}> {
  return inMemory(async (directory) => {
    const file = join(directory, "identity");
    const result = await command(
      "ssh-keygen",
      ["-q", "-t", "ed25519", "-C", "ha-manager", "-N", "", "-f", file],
      "",
      Date.now() + 5000,
    );
    if (result.exit !== 0) throw new Error("SSH identity generation failed");
    const publicKey = (await readFile(`${file}.pub`, "utf8")).trim();
    sshHostKey.parse(publicKey.split(" ").slice(0, 2).join(" "));
    return { privateKey: await readFile(file), publicKey };
  });
}

const prohibited = { ipv4: new BlockList(), ipv6: new BlockList() };
for (const [ip, prefix] of [
  ["0.0.0.0", 8],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
  ["::", 128],
  ["::1", 128],
  ["fe80::", 10],
  ["ff00::", 8],
  ["::ffff:0:0", 96],
] as const) {
  const family = isIP(ip) === 6 ? "ipv6" : "ipv4";
  prohibited[family].addSubnet(ip, prefix, family);
}

export function addressInNetwork(ip: string, network: string): boolean {
  const [base, prefix] = cidr.parse(network).split("/");
  if (!base || !prefix || !isIP(ip) || isIP(base) !== isIP(ip)) return false;
  const family = isIP(ip) === 6 ? "ipv6" : "ipv4";
  const allowed = new BlockList();
  allowed.addSubnet(base, Number(prefix), family);
  return allowed.check(ip, family) && !prohibited[family].check(ip, family);
}

async function pinnedAddress(
  target: Pick<Target, "address" | "cidr">,
): Promise<string | null> {
  const value = address.parse(target.address);
  if (isIP(value)) return addressInNetwork(value, target.cidr) ? value : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          Object.assign(new Error("DNS resolution timed out"), {
            code: "EAI_AGAIN",
          }),
        ),
      4000,
    );
  });
  const answers = await Promise.race([
    lookup(value, { all: true }),
    timeout,
  ]).finally(() => clearTimeout(timer));
  return (
    answers.find(({ address }) => addressInNetwork(address, target.cidr))
      ?.address ?? null
  );
}

const hostScript = `LC_ALL=C; export LC_ALL
printf 'OS='; sed -n 's/^PRETTY_NAME=//p' /etc/os-release | head -n 1
printf 'ARCH='; uname -m
printf 'CPU='; getconf _NPROCESSORS_ONLN
printf 'RAM='; awk '/^MemTotal:/ {print int($2/1024); exit}' /proc/meminfo
printf 'DISK='; df -Pk / | awk 'NR==2 {print int($4/1024)}'
if command -v ip >/dev/null 2>&1; then
  printf 'NETWORK=reported\\n'
  ip -o address show | awk '{print "ADDR=" $4}'
fi
if command -v ss >/dev/null 2>&1; then
  printf 'PORTS=reported\\n'
  ss -H -lntu | awk '{print "LISTEN=" $5}'
fi
if command -v docker >/dev/null 2>&1; then
  if version=$(docker --host unix:///var/run/docker.sock version --format '{{.Server.Version}}' 2>/dev/null) && [ -n "$version" ]; then
    printf 'DOCKER=available\\nVERSION=%s\\n' "$version"
    docker --host unix:///var/run/docker.sock ps --format '{{.Names}}' 2>/dev/null | head -n 64 | sed 's/^/CONTAINER=/'
  else
    printf 'DOCKER=inaccessible\\n'
  fi
  compose=$(docker --host unix:///var/run/docker.sock compose version --short 2>/dev/null) && printf 'COMPOSE=%s\\n' "$compose"
else
  printf 'DOCKER=missing\\n'
fi
printf 'DONE=facts\\n'
`;

function factsFrom(stdout: string): HostFacts | null {
  const values = new Map<string, string[]>();
  for (const line of stdout.split("\n")) {
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator);
    const value = [...line.slice(separator + 1).trim()]
      .filter((character) => character >= " " && character !== "\u007f")
      .join("")
      .slice(0, 160);
    values.set(key, [...(values.get(key) ?? []), value]);
  }
  const one = (key: string) => values.get(key)?.at(0);
  if (one("DONE") !== "facts") return null;
  const number = (key: string) => {
    const value = one(key);
    return value && /^\d+$/.test(value) && Number.isSafeInteger(Number(value))
      ? Number(value)
      : null;
  };
  const docker = one("DOCKER");
  return {
    os: one("OS")?.replace(/^"|"$/g, "") || "Linux",
    architecture: one("ARCH") || "unknown",
    cpuCount: number("CPU"),
    memoryMiB: number("RAM"),
    availableDiskMiB: number("DISK"),
    addresses: (values.get("ADDR") ?? []).filter(
      (value) => cidr.safeParse(value).success,
    ),
    listeningPorts: [
      ...new Set(
        (values.get("LISTEN") ?? [])
          .map((value) => Number(value.split(":").at(-1)))
          .filter(
            (port) => Number.isInteger(port) && port > 0 && port <= 65535,
          ),
      ),
    ].sort((a, b) => a - b),
    networkReported: one("NETWORK") === "reported",
    portsReported: one("PORTS") === "reported",
    docker:
      docker === "available" ||
      docker === "inaccessible" ||
      docker === "missing"
        ? docker
        : "unknown",
    dockerVersion: one("VERSION") || null,
    composeVersion: one("COMPOSE") || null,
    externalContainers: (values.get("CONTAINER") ?? []).filter((name) =>
      /^[a-z0-9][a-z0-9_.-]*$/i.test(name),
    ),
  };
}

function sshFailure(
  result: Result,
  target?: { username: string; ip: string },
): DiagnosticCode {
  if (result.interrupted) return "E_REMOTE_UNKNOWN";
  if (
    /REMOTE HOST IDENTIFICATION HAS CHANGED|Host key verification failed|host key is known.*strict checking/i.test(
      result.stderr,
    )
  )
    return "E_SSH_HOST_KEY_CHANGED";
  if (
    /Permission denied \(publickey|Too many authentication failures/i.test(
      result.stderr,
    )
  ) {
    if (
      !target ||
      result.stderr
        .split("\n")
        .some((line) =>
          line.startsWith(`${target.username}@${target.ip}: Permission denied`),
        )
    )
      return "E_SSH_AUTH";
    return "E_SSH_BASTION_AUTH";
  }
  if (
    /administratively prohibited|Permission denied|exec request failed/i.test(
      result.stderr,
    )
  )
    return "E_SSH_PERMISSION";
  if (
    /connection (?:closed|reset|timed out)|broken pipe/i.test(
      result.stdout + result.stderr,
    ) ||
    result.exit === 255
  )
    return "E_SSH_UNREACHABLE";
  if (result.exit !== null && result.exit !== 0) return "E_SSH_PERMISSION";
  return "E_REMOTE_UNKNOWN";
}

export function failedDiagnostic(code: DiagnosticCode): Diagnostic {
  return {
    ssh: code === "E_REMOTE_UNKNOWN" ? "unknown" : "failed",
    sftp: "unknown",
    code,
    facts: null,
    checkedAt: new Date().toISOString(),
  };
}

async function createConfig(
  directory: string,
  target: HostEndpoint,
  ip: string,
  bastion?: Target,
  jumpIp?: string,
) {
  const known = join(directory, "known_hosts");
  const filename = join(directory, "config");
  async function host(alias: string, endpoint: HostEndpoint, pinned: string) {
    const identity = join(directory, `${alias}_key`);
    await writeFile(identity, endpoint.privateKey, { mode: 0o600, flag: "wx" });
    return `Host ${alias}
 HostName ${pinned}
 Port ${z.int().min(1).max(65535).parse(endpoint.port)}
 User ${login.parse(endpoint.username)}
 HostKeyAlias ha-${alias}
 IdentityFile ${identity}
`;
  }
  const jump = bastion && jumpIp ? await host("jump", bastion, jumpIp) : "";
  await writeFile(
    known,
    `${target.hostKey ? `ha-target ${sshHostKey.parse(target.hostKey)}\n` : ""}${bastion ? `ha-jump ${sshHostKey.parse(bastion.hostKey)}\n` : ""}`,
    { mode: 0o600 },
  );
  await writeFile(
    filename,
    `${await host("target", target, ip)}${jump ? " ProxyJump jump\n" : ""}${jump}Host *
 UserKnownHostsFile ${known}
 GlobalKnownHostsFile /dev/null
 HashKnownHosts no
 BatchMode yes
 StrictHostKeyChecking ${target.hostKey ? "yes" : "accept-new"}
 HostKeyAlgorithms ssh-ed25519
 IdentitiesOnly yes
 IdentityAgent none
 ForwardAgent no
 ClearAllForwardings yes
 ForwardX11 no
 RequestTTY no
 UpdateHostKeys no
 PermitLocalCommand no
 ConnectTimeout 4
 ConnectionAttempts 1
 ServerAliveInterval 3
 ServerAliveCountMax 1
`,
    { mode: 0o600, flag: "wx" },
  );
  return filename;
}

async function readDiscoveredHostKey(directory: string) {
  try {
    const content = await readFile(join(directory, "known_hosts"), "utf8");
    for (const line of content.split("\n")) {
      if (!line.startsWith("ha-target ")) continue;
      const [, algorithm, body] = line.trim().split(/\s+/);
      if (!algorithm || !body) continue;
      const parsed = sshHostKey.safeParse(`${algorithm} ${body}`);
      if (parsed.success) return parsed.data;
    }
  } catch {
    /* No host key was recorded during the handshake. */
  }
  return null;
}

const bootstrapScript = `LC_ALL=C; export LC_ALL
if command -v docker >/dev/null 2>&1 && docker --host unix:///var/run/docker.sock version >/dev/null 2>&1 && docker --host unix:///var/run/docker.sock compose version >/dev/null 2>&1; then
  printf 'BOOTSTRAP=ready\\nDONE=bootstrap\\n'
  exit 0
fi
if [ "$(id -u)" -eq 0 ]; then
  SUDO=""
elif command -v sudo >/dev/null 2>&1 && sudo -n true >/dev/null 2>&1; then
  SUDO="sudo -n"
else
  printf 'BOOTSTRAP=root_required\\nDONE=bootstrap\\n'
  exit 0
fi
if command -v apt-get >/dev/null 2>&1; then
  if ! $SUDO env DEBIAN_FRONTEND=noninteractive apt-get update -y >/dev/null 2>&1; then
    printf 'BOOTSTRAP=failed\\nDETAIL=apt_update\\nDONE=bootstrap\\n'
    exit 0
  fi
  if ! $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io >/dev/null 2>&1; then
    printf 'BOOTSTRAP=failed\\nDETAIL=docker_package\\nDONE=bootstrap\\n'
    exit 0
  fi
  if ! $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y docker-compose-v2 >/dev/null 2>&1; then
    if ! $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y docker-compose >/dev/null 2>&1; then
      printf 'BOOTSTRAP=failed\\nDETAIL=compose_package\\nDONE=bootstrap\\n'
      exit 0
    fi
  fi
  $SUDO systemctl enable --now docker >/dev/null 2>&1 || $SUDO service docker start >/dev/null 2>&1 || true
  CURRENT_USER=$(id -un)
  if [ -n "$CURRENT_USER" ] && [ "$CURRENT_USER" != "root" ]; then
    $SUDO usermod -aG docker "$CURRENT_USER" >/dev/null 2>&1 || true
  fi
  printf 'BOOTSTRAP=installed\\nDONE=bootstrap\\n'
  exit 0
fi
if command -v dnf >/dev/null 2>&1 || command -v yum >/dev/null 2>&1; then
  PACKAGE_MANAGER=dnf
  command -v dnf >/dev/null 2>&1 || PACKAGE_MANAGER=yum
  if ! $SUDO $PACKAGE_MANAGER install -y docker docker-compose-plugin >/dev/null 2>&1; then
    printf 'BOOTSTRAP=failed\\nDETAIL=docker_package\\nDONE=bootstrap\\n'
    exit 0
  fi
  $SUDO systemctl enable --now docker >/dev/null 2>&1 || true
  CURRENT_USER=$(id -un)
  if [ -n "$CURRENT_USER" ] && [ "$CURRENT_USER" != "root" ]; then
    $SUDO usermod -aG docker "$CURRENT_USER" >/dev/null 2>&1 || true
  fi
  printf 'BOOTSTRAP=installed\\nDONE=bootstrap\\n'
  exit 0
fi
printf 'BOOTSTRAP=unsupported\\nDETAIL=package_manager\\nDONE=bootstrap\\n'
`;

export async function bootstrapHost(
  target: Target,
  bastion?: Target,
): Promise<Pick<Diagnostic, "bootstrap" | "bootstrapDetail">> {
  try {
    const [ip, jumpIp] = await Promise.all([
      pinnedAddress(target),
      bastion ? pinnedAddress(bastion) : undefined,
    ]);
    if (!ip || (bastion && !jumpIp))
      return { bootstrap: "failed", bootstrapDetail: "route" };
    return await inMemory(async (directory) => {
      const config = await createConfig(
        directory,
        target,
        ip,
        bastion,
        jumpIp ?? undefined,
      );
      const result = await command(
        "ssh",
        ["-F", config, "-T", "target", "/bin/sh -s"],
        bootstrapScript,
        Date.now() + 180_000,
      );
      if (result.exit !== 0 || result.interrupted)
        return { bootstrap: "failed", bootstrapDetail: "ssh" };
      const values = new Map<string, string>();
      for (const line of result.stdout.split("\n")) {
        const separator = line.indexOf("=");
        if (separator > 0)
          values.set(
            line.slice(0, separator),
            line.slice(separator + 1).trim(),
          );
      }
      if (values.get("DONE") !== "bootstrap")
        return { bootstrap: "failed", bootstrapDetail: "incomplete" };
      const state = values.get("BOOTSTRAP");
      const detail = values.get("DETAIL");
      if (
        state === "ready" ||
        state === "installed" ||
        state === "root_required" ||
        state === "unsupported" ||
        state === "failed"
      )
        return {
          bootstrap: state,
          ...(detail && /^[a-z0-9_]{1,40}$/.test(detail)
            ? { bootstrapDetail: detail }
            : {}),
        };
      return { bootstrap: "failed", bootstrapDetail: "unknown" };
    });
  } catch {
    return { bootstrap: "failed", bootstrapDetail: "transport" };
  }
}

async function inspectHostWithDiscovery(
  target: HostEndpoint,
  bastion?: Target,
): Promise<Diagnostic> {
  const deadline = Date.now() + 12_000;
  try {
    const [ip, jumpIp] = await Promise.all([
      pinnedAddress(target),
      bastion ? pinnedAddress(bastion) : undefined,
    ]);
    if (!ip || (bastion && !jumpIp)) return failedDiagnostic("E_SSH_ROUTE");
    return await inMemory(async (directory) => {
      const config = await createConfig(
        directory,
        target,
        ip,
        bastion,
        jumpIp ?? undefined,
      );
      const shell = await command(
        "ssh",
        ["-F", config, "-T", "target", "/bin/sh -s"],
        hostScript,
        deadline,
      );
      if (shell.exit !== 0 || shell.interrupted)
        return failedDiagnostic(
          sshFailure(
            shell,
            bastion ? { username: target.username, ip } : undefined,
          ),
        );
      const discoveredHostKey = target.hostKey
        ? null
        : await readDiscoveredHostKey(directory);
      if (!target.hostKey && !discoveredHostKey)
        return failedDiagnostic("E_SSH_HOST_KEY_UNKNOWN");
      const discovery = discoveredHostKey
        ? {
            discoveredHostKey,
            discoveredHostFingerprint: hostFingerprint(discoveredHostKey),
          }
        : {};
      const facts = factsFrom(shell.stdout);
      const destination = join(directory, "os-release");
      const transfer = await command(
        "sftp",
        ["-F", config, "-q", "-b", "-", "target"],
        `get /etc/os-release ${destination}\n`,
        deadline,
      );
      if (transfer.exit !== 0 || transfer.interrupted) {
        const code = sshFailure(transfer);
        // A transport loss during the transfer invalidates the connected observation.
        if (
          transfer.interrupted ||
          code === "E_SSH_UNREACHABLE" ||
          code === "E_SSH_HOST_KEY_CHANGED" ||
          code === "E_REMOTE_UNKNOWN"
        )
          return {
            ...failedDiagnostic(
              transfer.interrupted ? "E_REMOTE_UNKNOWN" : code,
            ),
            sftp: "failed",
          };
        return {
          ssh: "connected",
          sftp: "failed",
          code: "E_SFTP",
          facts,
          checkedAt: new Date().toISOString(),
          ...discovery,
        };
      }
      const file = await open(
        destination,
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
      try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.size < 1 || stat.size > 16_384) {
          return {
            ssh: "connected",
            sftp: "failed",
            code: "E_SFTP",
            facts,
            checkedAt: new Date().toISOString(),
            ...discovery,
          };
        }
      } finally {
        await file.close();
      }
      return {
        ssh: "connected",
        sftp: "verified",
        code: facts ? null : "E_REMOTE_UNKNOWN",
        facts,
        checkedAt: new Date().toISOString(),
        ...discovery,
      };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      ["ENOTFOUND", "EAI_AGAIN"].includes(String(error.code))
    )
      return failedDiagnostic("E_SSH_UNREACHABLE");
    return failedDiagnostic("E_REMOTE_UNKNOWN");
  }
}

export async function inspectHost(
  target: Target,
  bastion?: Target,
): Promise<Diagnostic> {
  return inspectHostWithDiscovery(target, bastion);
}

export async function connectHost(
  target: ConnectTarget,
  bastion?: Target,
): Promise<Diagnostic> {
  return inspectHostWithDiscovery(target, bastion);
}

type ServiceRequest = Extract<
  SSHRequest,
  {
    kind:
      | "stageConfig"
      | "validateConfig"
      | "applyService"
      | "reloadService"
      | "drainService"
      | "servicePurgeVolumes"
      | "inspectService"
      | "inspectOutcome";
  }
>;
type ServiceFailureCode = Extract<SSHResult, { state: "failed" }>["code"];

const uuidValue = z.uuid();
const hashValue = z.string().regex(/^sha256:[a-f0-9]{64}$/);

function markerLines(stdout: string): Map<string, string> {
  const markers = new Map<string, string>();
  for (const line of stdout.split("\n")) {
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator);
    const value = [...line.slice(separator + 1).trim()]
      .filter((character) => character >= " " && character !== "\u007f")
      .join("")
      .slice(0, 160);
    if (/^[A-Za-z0-9_]+$/.test(key)) markers.set(key, value);
  }
  return markers;
}

function mapFailureCode(code: DiagnosticCode): ServiceFailureCode {
  if (code === "E_SSH_HOST_KEY_UNKNOWN") return "E_SSH_HOST_KEY_UNKNOWN";
  if (code === "E_SSH_HOST_KEY_CHANGED") return "E_SSH_HOST_KEY_CHANGED";
  if (code === "E_SSH_AUTH") return "E_SSH_AUTH";
  if (code === "E_SSH_PERMISSION") return "E_SSH_PERMISSION";
  if (code === "E_SSH_UNREACHABLE" || code === "E_SSH_ROUTE")
    return "E_SSH_UNREACHABLE";
  return "E_REMOTE_UNKNOWN";
}

function serviceIds(request: ServiceRequest) {
  const service = uuidValue.safeParse(request.serviceId);
  const action =
    "actionId" in request ? uuidValue.safeParse(request.actionId) : null;
  const hash =
    "configurationHash" in request
      ? hashValue.safeParse(request.configurationHash)
      : null;
  const artifact =
    "artifactId" in request ? uuidValue.safeParse(request.artifactId) : null;
  const revision =
    "expectedRevision" in request ? request.expectedRevision : undefined;
  if (
    !service.success ||
    (action && !action.success) ||
    (hash && !hash.success) ||
    (artifact && !artifact.success) ||
    (revision !== undefined && (!Number.isInteger(revision) || revision < 1))
  )
    return null;
  return {
    serviceId: service.data,
    actionId: action?.data,
    hash: hash?.data,
    specHex: hash?.data?.slice("sha256:".length),
    revision,
    artifactId: artifact?.data,
  };
}

function baseConfirmed(
  request: ServiceRequest,
  start: number,
  details?: Record<string, string | number | boolean>,
): SSHResult {
  return {
    state: "confirmed",
    durationMs: Date.now() - start,
    proof: {
      observedAt: new Date().toISOString(),
      evidenceId: "actionId" in request ? request.actionId : request.requestId,
      ...("expectedRevision" in request
        ? { observedRevision: request.expectedRevision }
        : {}),
      ...("configurationHash" in request
        ? { observedConfigurationHash: request.configurationHash }
        : {}),
      ...(details ? { details } : {}),
    },
  };
}

function baseFailed(
  code: ServiceFailureCode,
  start: number,
  details?: Record<string, string | number | boolean>,
): SSHResult {
  return {
    state: "failed",
    durationMs: Date.now() - start,
    code,
    ...(details ? { details } : {}),
  };
}

function baseUnknown(
  start: number,
  details?: Record<string, string | number | boolean>,
): SSHResult {
  return {
    state: "unknown",
    durationMs: Date.now() - start,
    code: "E_REMOTE_UNKNOWN",
    ...(details ? { details } : {}),
  };
}

function failureFrom(
  result: Result,
  start: number,
  mutation: boolean,
  markers?: Map<string, string>,
): SSHResult {
  const reason = markers?.get("REASON");
  const details =
    reason && /^[a-z0-9_]{1,64}$/.test(reason) ? { reason } : undefined;
  if (result.interrupted || result.exit === null || result.exit === 255) {
    const failure = sshFailure(result);
    if (mutation && mapFailureCode(failure) === "E_SSH_UNREACHABLE")
      return baseUnknown(start, details);
    if (result.interrupted)
      return mutation
        ? baseUnknown(start, details)
        : baseFailed("E_SSH_UNREACHABLE", start, details);
    return baseFailed(mapFailureCode(failure), start, details);
  }
  if (result.exit === 64) return baseFailed("E_DRIFT", start, details);
  if (result.exit === 65) return baseFailed("E_UNSUPPORTED", start, details);
  if (result.exit === 66) return baseFailed("E_NOT_FOUND", start, details);
  if (result.exit === 67) return baseFailed("E_CONFLICT", start, details);
  if (result.exit === 68) return baseUnknown(start, details);
  const failure = mapFailureCode(sshFailure(result));
  if (
    mutation &&
    (failure === "E_SSH_UNREACHABLE" || failure === "E_REMOTE_UNKNOWN")
  )
    return baseUnknown(start, details);
  return baseFailed(failure, start, details);
}

async function withServiceSession(
  target: Target,
  bastion: Target | undefined,
  request: { deadline: string },
  timeoutMs: number,
  use: (session: {
    config: string;
    directory: string;
    deadline: number;
    start: number;
  }) => Promise<SSHResult>,
): Promise<SSHResult> {
  const start = Date.now();
  const deadline = Math.min(
    Date.parse(request.deadline) || Date.now() + timeoutMs,
    Date.now() + timeoutMs,
  );
  try {
    const [ip, jumpIp] = await Promise.all([
      pinnedAddress(target),
      bastion ? pinnedAddress(bastion) : undefined,
    ]);
    if (!ip || (bastion && !jumpIp))
      return baseFailed("E_SSH_UNREACHABLE", start);
    return await inMemory(async (directory) => {
      const config = await createConfig(
        directory,
        target,
        ip,
        bastion,
        jumpIp ?? undefined,
      );
      return use({ directory, config, deadline, start });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      ["ENOTFOUND", "EAI_AGAIN"].includes(String(error.code))
    )
      return baseFailed("E_SSH_UNREACHABLE", start);
    return baseUnknown(start);
  }
}

const remoteDocker = () => `docker --host unix:///var/run/docker.sock`;
const remoteProject = (serviceId: string) =>
  `ha-svc-${serviceId.replaceAll("-", "").slice(0, 12)}`;

async function runShell(
  config: string,
  script: string,
  deadline: number,
  signal?: AbortSignal,
): Promise<Result> {
  return command(
    "ssh",
    ["-F", config, "-T", "target", "/bin/sh -s"],
    script,
    deadline,
    signal,
  );
}

async function stageServiceConfig(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "stageConfig" }>,
  artifact: string,
): Promise<SSHResult> {
  const ids = serviceIds(request);
  if (!ids?.actionId || !ids.specHex || !ids.artifactId)
    return baseFailed("E_INVALID_REQUEST", Date.now());
  if (Buffer.byteLength(artifact) > 65_536)
    return baseFailed("E_INVALID_REQUEST", Date.now());
  return withServiceSession(
    target,
    bastion,
    request,
    25_000,
    async (session) => {
      const { config, directory, deadline, start } = session;
      const local = join(directory, "artifact.yml");
      await writeFile(local, artifact, { mode: 0o600, flag: "wx" });
      const remoteDir = `.ha-manager/services/${ids.serviceId}/artifacts/${ids.artifactId}`;
      const prep = await runShell(
        config,
        `set -eu\numask 077\nmkdir -p "$HOME/${remoteDir}" "$HOME/.ha-manager/tmp"\nprintf 'DONE=prep\\n'\n`,
        deadline,
      );
      if (prep.interrupted || prep.exit !== 0)
        return failureFrom(prep, start, false, markerLines(prep.stdout));
      const transfer = await command(
        "sftp",
        ["-F", config, "-q", "-b", "-", "target"],
        `put "${local}" "${remoteDir}/compose.yml.tmp"\nchmod 600 "${remoteDir}/compose.yml.tmp"\n`,
        deadline,
      );
      if (transfer.interrupted || transfer.exit !== 0)
        return failureFrom(transfer, start, false);
      const finalize = await runShell(
        config,
        `set -eu
umask 077
dir="$HOME/${remoteDir}"
file="$dir/compose.yml"
if [ ! -f "$dir/compose.yml.tmp" ]; then echo REASON=missing; exit 66; fi
mv -f "$dir/compose.yml.tmp" "$file"
chmod 600 "$file"
actual=$(sha256sum "$file" | awk '{print $1}')
printf '%s\n' "$actual" > "$dir/compose.yml.sha256"
printf 'HASH=%s\\nDONE=stage\\n' "$actual"
`,
        deadline,
      );
      const markers = markerLines(finalize.stdout);
      if (
        finalize.exit === 0 &&
        !finalize.interrupted &&
        markers.get("DONE") === "stage"
      )
        return baseConfirmed(request, start, { staged: true });
      return failureFrom(finalize, start, false, markers);
    },
  );
}

async function validateServiceConfig(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "validateConfig" }>,
): Promise<SSHResult> {
  const ids = serviceIds(request);
  if (!ids?.actionId || !ids.specHex)
    return baseFailed("E_INVALID_REQUEST", Date.now());
  return withServiceSession(
    target,
    bastion,
    request,
    20_000,
    async (session) => {
      const { config, deadline, start } = session;
      const project = remoteProject(ids.serviceId);
      const script = `set -eu
file="$HOME/.ha-manager/services/${ids.serviceId}/artifacts/${ids.artifactId}/compose.yml"
if [ ! -f "$file" ]; then echo REASON=missing; exit 66; fi
actual=$(sha256sum "$file" | awk '{print $1}')
if [ ! -f "$file.sha256" ] || [ "$actual" != "$(cat "$file.sha256")" ]; then echo REASON=hash_mismatch; exit 64; fi
if ! ${remoteDocker()} compose -p "${project}" -f "$file" config --quiet 2>/dev/null; then echo REASON=compose_invalid; exit 65; fi
printf 'DONE=validate\\n'
`;
      const result = await runShell(config, script, deadline);
      const markers = markerLines(result.stdout);
      if (
        result.exit === 0 &&
        !result.interrupted &&
        markers.get("DONE") === "validate"
      )
        return baseConfirmed(request, start, { validated: true });
      return failureFrom(result, start, false, markers);
    },
  );
}

async function applyServiceConfig(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "applyService" }>,
): Promise<SSHResult> {
  const ids = serviceIds(request);
  if (!ids?.actionId || !ids.specHex || !ids.revision)
    return baseFailed("E_INVALID_REQUEST", Date.now());
  return withServiceSession(
    target,
    bastion,
    request,
    45_000,
    async (session) => {
      const { config, deadline, start } = session;
      const project = remoteProject(ids.serviceId);
      const script = `set -eu
umask 077
root="$HOME/.ha-manager"
dir="$root/services/${ids.serviceId}"
staged="$dir/artifacts/${ids.artifactId}/compose.yml"
final="$dir/compose.yml"
receipt="$dir/receipts/${ids.actionId}.json"
mkdir -p "$dir/receipts" "$root/locks" "$root/tmp"
exec 9>"$root/locks/${ids.serviceId}.lock"
if ! flock -w 15 9; then echo REASON=lock_timeout; exit 67; fi
if [ ! -f "$staged" ]; then echo REASON=missing_stage; exit 66; fi
actual=$(sha256sum "$staged" | awk '{print $1}')
if [ ! -f "$staged.sha256" ] || [ "$actual" != "$(cat "$staged.sha256")" ]; then echo REASON=hash_mismatch; exit 64; fi
specFull="${ids.hash}"
if [ -f "$receipt" ] && grep -Fq "\\"actionId\\":\\"${ids.actionId}\\"" "$receipt" && grep -Fq "\\"specHash\\":\\"$specFull\\"" "$receipt"; then
  running=$(${remoteDocker()} ps -q --filter "label=com.docker.compose.project=${project}" --filter "label=com.docker.compose.service=app" --filter "status=running" | sed '/^$/d' | wc -l)
  if [ "$running" -eq 1 ]; then echo "ALREADY_APPLIED=1"; echo "DONE=apply"; exit 0; fi
fi
genfile="$dir/applied-generation"
if [ -f "$genfile" ]; then
  prev=$(cat "$genfile")
  if [ "$prev" -gt "${ids.revision}" ]; then echo REASON=stale_generation; exit 64; fi
fi
cp "$staged" "$final.tmp"
chmod 600 "$final.tmp"
mv -f "$final.tmp" "$final"
if ! ${remoteDocker()} compose -p "${project}" -f "$final" up -d --remove-orphans >/dev/null 2>"$dir/compose.err"; then echo REASON=compose_apply; exit 65; fi
rm -f "$dir/compose.err"
containers=$(${remoteDocker()} ps -q --filter "label=com.docker.compose.project=${project}" --filter "label=com.docker.compose.service=app" --filter "status=running")
count=$(printf '%s\\n' "$containers" | sed '/^$/d' | wc -l)
if [ "$count" -ne 1 ]; then echo "REASON=container_count_$count"; exit 65; fi
cid=$(printf '%s\\n' "$containers" | sed '/^$/d' | head -n 1)
printf '{"actionId":"%s","specHash":"%s","generation":%s,"project":"%s","container":"%s"}\\n' "${ids.actionId}" "$specFull" "${ids.revision}" "${project}" "$cid" > "$receipt.tmp"
mv -f "$receipt.tmp" "$receipt"
printf '%s\\n' "${ids.revision}" > "$genfile.tmp"
mv -f "$genfile.tmp" "$genfile"
printf 'CONTAINER=%s\\nDONE=apply\\n' "$cid"
`;
      const result = await runShell(config, script, deadline);
      const markers = markerLines(result.stdout);
      if (
        result.exit === 0 &&
        !result.interrupted &&
        markers.get("DONE") === "apply"
      )
        return baseConfirmed(request, start, {
          container: markers.get("CONTAINER") ?? "existing",
          alreadyApplied: markers.get("ALREADY_APPLIED") === "1",
        });
      return failureFrom(result, start, true, markers);
    },
  );
}

async function reloadServiceConfig(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "reloadService" }>,
): Promise<SSHResult> {
  const ids = serviceIds(request);
  if (!ids?.actionId || !ids.specHex || !ids.revision)
    return baseFailed("E_INVALID_REQUEST", Date.now());
  return withServiceSession(
    target,
    bastion,
    request,
    45_000,
    async (session) => {
      const { config, deadline, start } = session;
      const project = remoteProject(ids.serviceId);
      const script = `set -eu
umask 077
root="$HOME/.ha-manager"
dir="$root/services/${ids.serviceId}"
final="$dir/compose.yml"
mkdir -p "$root/locks"
exec 9>"$root/locks/${ids.serviceId}.lock"
if ! flock -w 15 9; then echo REASON=lock_timeout; exit 67; fi
if [ ! -f "$final" ]; then echo REASON=missing_config; exit 66; fi
if ! ${remoteDocker()} compose -p "${project}" -f "$final" up -d --remove-orphans >/dev/null 2>&1; then echo REASON=compose_apply; exit 65; fi
running=$(${remoteDocker()} ps -q --filter "label=com.docker.compose.project=${project}" --filter "label=com.docker.compose.service=app" --filter "status=running" | sed '/^$/d' | wc -l)
if [ "$running" -ne 1 ]; then echo "REASON=container_count_$running"; exit 65; fi
printf 'DONE=reload\\n'
`;
      const result = await runShell(config, script, deadline);
      const markers = markerLines(result.stdout);
      if (
        result.exit === 0 &&
        !result.interrupted &&
        markers.get("DONE") === "reload"
      )
        return baseConfirmed(request, start, { reloaded: true });
      return failureFrom(result, start, true, markers);
    },
  );
}

async function runServicePurgeVolumes(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "servicePurgeVolumes" }>,
): Promise<SSHResult> {
  const ids = serviceIds(request);
  if (!ids?.actionId || !ids.specHex)
    return baseFailed("E_INVALID_REQUEST", Date.now());
  const shortId = ids.serviceId.replaceAll("-", "").slice(0, 12);
  const project = remoteProject(ids.serviceId);
  const prefix = `ha-${shortId}-`;
  if (
    request.volumes.length === 0 ||
    request.volumes.some((name) => !name.startsWith(prefix))
  )
    return baseFailed("E_INVALID_REQUEST", Date.now());
  const listed = request.volumes.map((name) => `'${name}'`).join(" ");
  return withServiceSession(
    target,
    bastion,
    request,
    35_000,
    async (session) => {
      const { config, deadline, start } = session;
      const script = `set -eu
umask 077
root="$HOME/.ha-manager"
mkdir -p "$root/locks"
exec 9>"$root/locks/${ids.serviceId}.lock"
if ! flock -w 15 9; then echo REASON=lock_timeout; exit 67; fi
project="${project}"
containers=$(${remoteDocker()} ps -aq --filter "label=com.docker.compose.project=${project}" 2>/dev/null || true)
if [ -n "$containers" ]; then echo REASON=containers_present; exit 65; fi
removed=0
missing=0
for volume in ${listed}; do
  case "$volume" in
    "${prefix}"*) ;;
    *) echo REASON=volume_scope; exit 64 ;;
  esac
  if ${remoteDocker()} volume inspect "$volume" >/dev/null 2>&1; then
    if ! ${remoteDocker()} volume rm "$volume" >/dev/null 2>&1; then echo REASON=volume_remove; exit 68; fi
    removed=$((removed + 1))
  else
    missing=$((missing + 1))
  fi
done
printf 'REMOVED=%s\\nMISSING=%s\\nDONE=servicePurgeVolumes\\n' "$removed" "$missing"
`;
      const result = await runShell(config, script, deadline);
      const markers = markerLines(result.stdout);
      if (
        result.exit === 0 &&
        !result.interrupted &&
        markers.get("DONE") === "servicePurgeVolumes"
      )
        return baseConfirmed(request, start, {
          removed: Number(markers.get("REMOVED") ?? "0"),
          missing: Number(markers.get("MISSING") ?? "0"),
        });
      return failureFrom(result, start, true, markers);
    },
  );
}

async function drainServiceConfig(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "drainService" }>,
): Promise<SSHResult> {
  const ids = serviceIds(request);
  if (!ids?.actionId) return baseFailed("E_INVALID_REQUEST", Date.now());
  return withServiceSession(
    target,
    bastion,
    request,
    45_000,
    async (session) => {
      const { config, deadline, start } = session;
      const project = remoteProject(ids.serviceId);
      const script = `set -eu
umask 077
root="$HOME/.ha-manager"
dir="$root/services/${ids.serviceId}"
final="$dir/compose.yml"
mkdir -p "$dir" "$root/locks"
exec 9>"$root/locks/${ids.serviceId}.lock"
if ! flock -w 15 9; then echo REASON=lock_timeout; exit 67; fi
if [ -f "$final" ]; then
  if ! ${remoteDocker()} compose -p "${project}" -f "$final" down --timeout 10 >/dev/null 2>"$dir/drain.err"; then echo REASON=compose_down; exit 65; fi
  rm -f "$dir/drain.err"
fi
remaining=$(${remoteDocker()} ps -aq --filter "label=com.docker.compose.project=${project}" | sed '/^$/d' | wc -l)
if [ "$remaining" -ne 0 ]; then echo "REASON=container_remains_$remaining"; exit 65; fi
printf '{"actionId":"%s","state":"drained"}\\n' "${ids.actionId}" > "$dir/drained.tmp"
mv -f "$dir/drained.tmp" "$dir/drained.json"
printf 'DONE=drain\\n'
`;
      const result = await runShell(config, script, deadline);
      const markers = markerLines(result.stdout);
      if (
        result.exit === 0 &&
        !result.interrupted &&
        markers.get("DONE") === "drain"
      )
        return baseConfirmed(request, start, {
          drained: true,
          volumesRetained: true,
        });
      return failureFrom(result, start, true, markers);
    },
  );
}

async function inspectServiceConfig(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "inspectService" }>,
): Promise<SSHResult> {
  const ids = serviceIds(request);
  if (!ids) return baseFailed("E_INVALID_REQUEST", Date.now());
  return withServiceSession(
    target,
    bastion,
    request,
    15_000,
    async (session) => {
      const { config, deadline, start } = session;
      const project = remoteProject(ids.serviceId);
      const script = `set -eu
project="${project}"
containers=$(${remoteDocker()} ps -q --filter "label=com.docker.compose.project=$project" --filter "label=com.docker.compose.service=app" --filter "status=running" 2>/dev/null || true)
count=$(printf '%s\\n' "$containers" | sed '/^$/d' | wc -l)
if [ "$count" -ne 1 ]; then echo "REASON=container_count_$count"; exit 65; fi
cid=$(printf '%s\\n' "$containers" | sed '/^$/d' | head -n 1)
running=$(${remoteDocker()} inspect --format '{{.State.Running}}' "$cid" 2>/dev/null || echo false)
if [ "$running" != "true" ]; then echo REASON=not_running; exit 65; fi
gen=""
if [ -f "$HOME/.ha-manager/services/${ids.serviceId}/applied-generation" ]; then gen=$(cat "$HOME/.ha-manager/services/${ids.serviceId}/applied-generation"); fi
printf 'CONTAINER=%s\\nGENERATION=%s\\nDONE=inspect\\n' "$cid" "$gen"
`;
      const result = await runShell(config, script, deadline);
      const markers = markerLines(result.stdout);
      if (
        result.exit === 0 &&
        !result.interrupted &&
        markers.get("DONE") === "inspect"
      ) {
        const generation = markers.get("GENERATION");
        return baseConfirmed(request, start, {
          container: markers.get("CONTAINER") ?? "unknown",
          running: true,
          ...(generation && /^\d+$/.test(generation)
            ? { generation: Number(generation) }
            : {}),
        });
      }
      return failureFrom(result, start, false, markers);
    },
  );
}

async function inspectServiceOutcome(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "inspectOutcome" }>,
): Promise<SSHResult> {
  const ids = serviceIds(request);
  if (!ids?.actionId || !ids.hash)
    return baseFailed("E_INVALID_REQUEST", Date.now());
  return withServiceSession(
    target,
    bastion,
    request,
    15_000,
    async (session) => {
      const { config, deadline, start } = session;
      const project = remoteProject(ids.serviceId);
      const script = `set -eu
root="$HOME/.ha-manager"
dir="$root/services/${ids.serviceId}"
receipt="$dir/receipts/${ids.actionId}.json"
project="${project}"
running=$(${remoteDocker()} ps -q --filter "label=com.docker.compose.project=$project" --filter "label=com.docker.compose.service=app" --filter "status=running" 2>/dev/null || true)
runningCount=$(printf '%s\\n' "$running" | sed '/^$/d' | wc -l)
all=$(${remoteDocker()} ps -aq --filter "label=com.docker.compose.project=$project" 2>/dev/null || true)
allCount=$(printf '%s\\n' "$all" | sed '/^$/d' | wc -l)
if [ -f "$receipt" ] && grep -Fq "\\"actionId\\":\\"${ids.actionId}\\"" "$receipt" && grep -Fq "\\"specHash\\":\\"${ids.hash}\\"" "$receipt"; then
  if [ "$runningCount" -eq 1 ]; then cid=$(printf '%s\\n' "$running" | sed '/^$/d' | head -n 1); printf 'OUTCOME=confirmed\\nCONTAINER=%s\\nDONE=inspectOutcome\\n' "$cid"; exit 0; fi
  echo OUTCOME=mismatch; echo REASON=receipt_without_running; exit 68
fi
if [ "$allCount" -eq 0 ]; then echo OUTCOME=absent; echo REASON=absent; exit 64; fi
echo OUTCOME=mismatch; echo REASON=unreceipted_container; exit 68
`;
      const result = await runShell(config, script, deadline);
      const markers = markerLines(result.stdout);
      if (
        result.exit === 0 &&
        !result.interrupted &&
        markers.get("DONE") === "inspectOutcome"
      )
        return baseConfirmed(request, start, {
          container: markers.get("CONTAINER") ?? "unknown",
          recovered: true,
        });
      if (result.exit === 64 && markers.get("OUTCOME") === "absent")
        return baseFailed("E_DRIFT", start, { reason: "absent" });
      if (result.exit === 68 && markers.get("OUTCOME") === "mismatch")
        return baseUnknown(start, { reason: "outcome_mismatch" });
      return failureFrom(result, start, false, markers);
    },
  );
}

export async function runServiceRequest(
  target: Target,
  bastion: Target | undefined,
  request: ServiceRequest,
  artifact?: string,
): Promise<SSHResult> {
  switch (request.kind) {
    case "stageConfig":
      return stageServiceConfig(target, bastion, request, artifact ?? "");
    case "validateConfig":
      return validateServiceConfig(target, bastion, request);
    case "applyService":
      return applyServiceConfig(target, bastion, request);
    case "reloadService":
      return reloadServiceConfig(target, bastion, request);
    case "drainService":
      return drainServiceConfig(target, bastion, request);
    case "servicePurgeVolumes":
      return runServicePurgeVolumes(target, bastion, request);
    case "inspectService":
      return inspectServiceConfig(target, bastion, request);
    case "inspectOutcome":
      return inspectServiceOutcome(target, bastion, request);
  }
}

type ClusterRequest = Extract<
  SSHRequest,
  {
    kind:
      | "stageAccessFiles"
      | "accessProxy"
      | "accessPool"
      | "stageClusterFiles"
      | "validateClusterNode"
      | "applyClusterNode"
      | "inspectClusterNode"
      | "inspectClusterOutcome"
      | "clusterSql"
      | "clusterBackup"
      | "clusterPurgeVolumes";
  }
>;

const clusterShort = (clusterId: string, engine: "pg" | "redis") =>
  `${engine === "redis" ? "ha-rd" : "ha-pg"}-${clusterId.replaceAll("-", "").slice(0, 12)}`;

const clusterNodeKey = z.string().regex(/^[a-z][a-z0-9_-]{0,62}$/);

function clusterNodeNamespace(
  clusterId: string,
  engine: "pg" | "redis",
  request: {
    nodeScoped?: boolean | undefined;
    memberName?: string | undefined;
  },
) {
  const base = clusterShort(clusterId, engine);
  if (!request.nodeScoped)
    return {
      project: base,
      root: `$HOME/.ha-manager/clusters/${clusterId}`,
      scoped: false as const,
      memberName: undefined,
    };
  const memberName = clusterNodeKey.safeParse(request.memberName);
  if (!memberName.success) return null;
  return {
    project: `${base}-${memberName.data}`,
    root: `$HOME/.ha-manager/clusters/${clusterId}/nodes/${memberName.data}`,
    scoped: true as const,
    memberName: memberName.data,
  };
}

function clusterConfirmed(
  request: ClusterRequest,
  start: number,
  details?: Record<string, string | number | boolean>,
): SSHResult {
  return {
    state: "confirmed",
    durationMs: Date.now() - start,
    proof: {
      observedAt: new Date().toISOString(),
      evidenceId: "actionId" in request ? request.actionId : request.requestId,
      ...("expectedRevision" in request
        ? { observedRevision: request.expectedRevision }
        : {}),
      ...("configurationHash" in request
        ? { observedConfigurationHash: request.configurationHash }
        : {}),
      ...(details ? { details } : {}),
    },
  };
}

async function stageClusterFiles(
  target: Target,
  bastion: Target | undefined,
  request: Extract<
    SSHRequest,
    { kind: "stageClusterFiles" | "stageAccessFiles" }
  >,
  files: Record<string, string | Buffer>,
): Promise<SSHResult> {
  const isAccess = request.kind === "stageAccessFiles";
  const cluster = uuidValue.safeParse(
    isAccess ? request.accessId : request.clusterId,
  );
  const artifact = uuidValue.safeParse(request.artifactId);
  const action = uuidValue.safeParse(request.actionId);
  if (!cluster.success || !artifact.success || !action.success)
    return baseFailed("E_INVALID_REQUEST", Date.now());
  const allowed = new Set(
    isAccess
      ? [
          "compose.yml",
          "configs/haproxy.cfg",
          "configs/pgbouncer.ini",
          "configs/userlist.txt",
          "configs/pgpass",
          "health/health.sh",
          "pki/ca.crt",
          "pki/frontend.pem",
          "pki/frontend-ca.crt",
          "pki/frontend.crt",
          "pki/frontend.key",
        ]
      : [
          "compose.yml",
          "configs/patroni.yml",
          "configs/pgbackrest.conf",
          "configs/pgbackrest-keys.json",
          "configs/local-backup.sh",
          "configs/s3-ca.crt",
          "configs/redis.conf",
          "configs/users.acl",
          "configs/sentinel.conf",
          "pki/ca.crt",
          "pki/node.crt",
          "pki/node.key",
        ],
  );
  const contents: {
    path: string;
    content: Buffer;
    sha256: string;
    mode: string;
  }[] = [];
  for (const meta of request.files) {
    if (!allowed.has(meta.path))
      return baseFailed("E_INVALID_REQUEST", Date.now());
    const value = files[meta.path];
    if (value === undefined) return baseFailed("E_INVALID_REQUEST", Date.now());
    const content = Buffer.isBuffer(value) ? value : Buffer.from(value, "utf8");
    if (content.length > 131_072)
      return baseFailed("E_INVALID_REQUEST", Date.now());
    const digest = createHash("sha256").update(content).digest("hex");
    if (digest !== meta.sha256)
      return baseFailed("E_DRIFT", Date.now(), { reason: "artifact_hash" });
    contents.push({
      path: meta.path,
      content,
      sha256: digest,
      mode: meta.mode,
    });
  }
  if (contents.length !== request.files.length)
    return baseFailed("E_INVALID_REQUEST", Date.now());
  const clusterRequest = request.kind === "stageClusterFiles" ? request : null;
  const namespace = clusterRequest
    ? clusterNodeNamespace(cluster.data, clusterRequest.engine, clusterRequest)
    : null;
  if (clusterRequest && !namespace)
    return baseFailed("E_INVALID_REQUEST", Date.now());
  const remote =
    clusterRequest && namespace?.scoped
      ? `.ha-manager/clusters/${cluster.data}/nodes/${namespace.memberName}/artifacts/${artifact.data}`
      : `.ha-manager/${isAccess ? "access" : "clusters"}/${cluster.data}/artifacts/${artifact.data}`;
  return withServiceSession(
    target,
    bastion,
    request,
    25_000,
    async (session) => {
      const { config, directory, deadline, start } = session;
      for (const entry of contents) {
        const local = join(directory, entry.path);
        await mkdir(join(directory, entry.path, ".."), { recursive: true });
        await writeFile(local, entry.content, { mode: 0o600, flag: "wx" });
      }
      const prep = await runShell(
        config,
        `set -eu
umask 077
dir="$HOME/${remote}"
mkdir -p "$dir" "$dir/configs" "$dir/health" "$dir/pki"
printf 'DONE=prep\\n'
`,
        deadline,
      );
      if (prep.interrupted || prep.exit !== 0)
        return failureFrom(prep, start, false, markerLines(prep.stdout));
      const batch = contents
        .map(
          (entry) =>
            `put "${join(directory, entry.path)}" "${remote}/${entry.path}.tmp"\n`,
        )
        .join("");
      const transfer = await command(
        "sftp",
        ["-F", config, "-q", "-b", "-", "target"],
        batch,
        deadline,
      );
      if (transfer.interrupted || transfer.exit !== 0)
        return failureFrom(transfer, start, false);
      const lines = contents
        .map((entry) => {
          const full = `$HOME/${remote}/${entry.path}`;
          return `if [ ! -f "${full}.tmp" ]; then echo REASON=missing_upload; exit 66; fi
mv -f "${full}.tmp" "${full}"
chmod ${entry.mode} "${full}"
actual=$(sha256sum "${full}" | awk '{print $1}')
if [ "$actual" != "${entry.sha256}" ]; then echo REASON=hash_mismatch; exit 64; fi
printf '%s  %s\\n' "$actual" "${entry.path}" >> "$HOME/${remote}/.manifest.tmp"
`;
        })
        .join("");
      const finalize = await runShell(
        config,
        `set -eu
umask 077
dir="$HOME/${remote}"
: > "$dir/.manifest.tmp"
${lines}mv -f "$dir/.manifest.tmp" "$dir/.manifest"
printf 'DONE=stageCluster\\n'
`,
        deadline,
      );
      const markers = markerLines(finalize.stdout);
      if (
        finalize.exit === 0 &&
        !finalize.interrupted &&
        markers.get("DONE") === "stageCluster"
      )
        return clusterConfirmed(request, start, { files: contents.length });
      return failureFrom(finalize, start, false, markers);
    },
  );
}

async function validateClusterNode(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "validateClusterNode" }>,
): Promise<SSHResult> {
  const cluster = uuidValue.safeParse(request.clusterId);
  const artifact = uuidValue.safeParse(request.artifactId);
  if (!cluster.success || !artifact.success)
    return baseFailed("E_INVALID_REQUEST", Date.now());
  return withServiceSession(
    target,
    bastion,
    request,
    20_000,
    async (session) => {
      const { config, deadline, start } = session;
      const namespace = clusterNodeNamespace(
        cluster.data,
        request.engine,
        request,
      );
      if (!namespace) return baseFailed("E_INVALID_REQUEST", Date.now());
      const project = namespace.project;
      const script = `set -eu
dir="${namespace.root}/artifacts/${artifact.data}"
if [ ! -f "$dir/.manifest" ] || [ ! -f "$dir/compose.yml" ]; then echo REASON=missing; exit 66; fi
while read -r hash path; do
  [ -n "$hash" ] || continue
  if [ ! -f "$dir/$path" ]; then echo REASON=missing_file; exit 66; fi
  actual=$(sha256sum "$dir/$path" | awk '{print $1}')
  if [ "$actual" != "$hash" ]; then echo REASON=hash_mismatch; exit 64; fi
done < "$dir/.manifest"
if ! ${remoteDocker()} compose -p "${project}" -f "$dir/compose.yml" config --quiet 2>/dev/null; then echo REASON=compose_invalid; exit 65; fi
printf 'DONE=validateCluster\\n'
`;
      const result = await runShell(config, script, deadline);
      const markers = markerLines(result.stdout);
      if (
        result.exit === 0 &&
        !result.interrupted &&
        markers.get("DONE") === "validateCluster"
      )
        return clusterConfirmed(request, start, { validated: true });
      return failureFrom(result, start, false, markers);
    },
  );
}

async function applyClusterNode(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "applyClusterNode" }>,
): Promise<SSHResult> {
  const cluster = uuidValue.safeParse(request.clusterId);
  const artifact = uuidValue.safeParse(request.artifactId);
  const action = uuidValue.safeParse(request.actionId);
  const hash = hashValue.safeParse(request.configurationHash);
  if (
    !cluster.success ||
    !artifact.success ||
    !action.success ||
    !hash.success ||
    !Number.isInteger(request.expectedRevision) ||
    request.expectedRevision < 1
  )
    return baseFailed("E_INVALID_REQUEST", Date.now());
  return withServiceSession(
    target,
    bastion,
    request,
    300_000,
    async (session) => {
      const { config, deadline, start } = session;
      const namespace = clusterNodeNamespace(
        cluster.data,
        request.engine,
        request,
      );
      if (!namespace) return baseFailed("E_INVALID_REQUEST", Date.now());
      const project = namespace.project;
      const script = `set -eu
umask 077
root="${namespace.root}"
dir="$root/artifacts/${artifact.data}"
final="$root/final"
receipts="$root/receipts"
receipt="$receipts/${action.data}.json"
mkdir -p "$receipts" "$final"
exec 9>"$root/lock"
if ! flock -w 20 9; then echo REASON=lock_timeout; exit 67; fi
if [ ! -f "$dir/.manifest" ] || [ ! -f "$dir/compose.yml" ]; then echo REASON=missing; exit 66; fi
while read -r hash path; do
  [ -n "$hash" ] || continue
  if [ ! -f "$dir/$path" ]; then echo REASON=missing_file; exit 66; fi
  actual=$(sha256sum "$dir/$path" | awk '{print $1}')
  if [ "$actual" != "$hash" ]; then echo REASON=hash_mismatch; exit 64; fi
done < "$dir/.manifest"
specFull="${hash.data}"
if [ -f "$receipt" ] && grep -Fq "\\"actionId\\":\\"${action.data}\\"" "$receipt" && grep -Fq "\\"specHash\\":\\"$specFull\\"" "$receipt"; then
  expected=$(cat "$root/expected-containers" 2>/dev/null || echo 2)
  running=$(${remoteDocker()} ps -q --filter "label=com.docker.compose.project=${project}" --filter "status=running" | sed '/^$/d' | wc -l)
  if [ "$running" -eq "$expected" ]; then echo "ALREADY_APPLIED=1"; echo "DONE=applyCluster"; exit 0; fi
fi
genfile="$root/applied-generation"
if [ -f "$genfile" ]; then
  prev=$(cat "$genfile")
  if [ "$prev" -gt "${request.expectedRevision}" ]; then echo REASON=stale_generation; exit 64; fi
fi
cp -a "$dir/." "$final/"
if [ "${request.configOnly ? "1" : "0"}" = "1" ]; then
  container=$(${remoteDocker()} ps -q --filter "label=com.docker.compose.project=${project}" --filter "label=com.docker.compose.service=patroni" | head -n 1 | tr -d '\\r')
  if [ -z "$container" ]; then echo REASON=container_missing; exit 65; fi
  if ! ${remoteDocker()} exec --user 0 "$container" /bin/sh -lc 'set -eu; cp -a /ha/config/. /run/ha/config/; chown -R postgres:postgres /run/ha/config; chmod 600 /run/ha/config/patroni.yml /run/ha/config/pgbackrest.conf /run/ha/config/pgbackrest-keys.json; chmod 700 /run/ha/config/local-backup.sh; [ ! -f /run/ha/config/s3-ca.crt ] || chmod 644 /run/ha/config/s3-ca.crt' >/dev/null 2>"$root/config-sync.err"; then echo REASON=config_sync; exit 65; fi
  rm -f "$root/config-sync.err"
else
  if ! ${remoteDocker()} compose -p "${project}" -f "$final/compose.yml" up -d ${request.service ? `${request.recreate ? "--force-recreate " : ""}--no-deps ${request.service}` : `--remove-orphans${request.recreate ? " --force-recreate" : ""}`} >/dev/null 2>"$root/compose.err"; then echo REASON=compose_apply; exit 65; fi
  rm -f "$root/compose.err"
fi
expected=$(${remoteDocker()} compose -p "${project}" -f "$final/compose.yml" config --services | sed '/^$/d' | wc -l)
running=$(${remoteDocker()} ps -q --filter "label=com.docker.compose.project=${project}" --filter "status=running" | sed '/^$/d' | wc -l)
if [ "$expected" -lt 1 ] || [ "$running" -ne "$expected" ]; then echo "REASON=container_count_$running"; exit 65; fi
printf '%s\\n' "$expected" > "$root/expected-containers"
printf '{"actionId":"%s","specHash":"%s","generation":%s,"project":"%s","containers":%s}\\n' "${action.data}" "$specFull" "${request.expectedRevision}" "${project}" "$running" > "$receipt.tmp"
mv -f "$receipt.tmp" "$receipt"
printf '%s\\n' "${request.expectedRevision}" > "$genfile.tmp"
mv -f "$genfile.tmp" "$genfile"
printf 'CONTAINERS=%s\\nEXPECTED=%s\\nDONE=applyCluster\\n' "$running" "$expected"
`;
      const result = await runShell(config, script, deadline);
      const markers = markerLines(result.stdout);
      if (
        result.exit === 0 &&
        !result.interrupted &&
        markers.get("DONE") === "applyCluster"
      )
        return clusterConfirmed(request, start, {
          containers: Number(markers.get("CONTAINERS") ?? "0"),
          alreadyApplied: markers.get("ALREADY_APPLIED") === "1",
        });
      return failureFrom(result, start, true, markers);
    },
  );
}

async function inspectClusterNode(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "inspectClusterNode" }>,
): Promise<SSHResult> {
  const cluster = uuidValue.safeParse(request.clusterId);
  if (!cluster.success) return baseFailed("E_INVALID_REQUEST", Date.now());
  return withServiceSession(
    target,
    bastion,
    request,
    20_000,
    async (session) => {
      const { config, deadline, start } = session;
      const namespace = clusterNodeNamespace(
        cluster.data,
        request.engine,
        request,
      );
      if (!namespace) return baseFailed("E_INVALID_REQUEST", Date.now());
      const project = namespace.project;
      const script = `set -eu
root="${namespace.root}"
final="$root/final"
if [ ! -f "$final/compose.yml" ]; then echo REASON=missing_config; exit 66; fi
expected=$(${remoteDocker()} compose -p "${project}" -f "$final/compose.yml" config --services | sed '/^$/d' | wc -l)
running=$(${remoteDocker()} ps -q --filter "label=com.docker.compose.project=${project}" --filter "status=running" | sed '/^$/d' | wc -l)
if [ "$expected" -lt 1 ] || [ "$running" -ne "$expected" ]; then echo "REASON=container_count_$running"; exit 65; fi
gen=$(cat "$root/applied-generation" 2>/dev/null || echo 0)
printf 'CONTAINERS=%s\\nEXPECTED=%s\\nGENERATION=%s\\nDONE=inspectCluster\\n' "$running" "$expected" "$gen"
`;
      const result = await runShell(config, script, deadline);
      const markers = markerLines(result.stdout);
      if (
        result.exit === 0 &&
        !result.interrupted &&
        markers.get("DONE") === "inspectCluster"
      )
        return clusterConfirmed(request, start, {
          containers: Number(markers.get("CONTAINERS") ?? "0"),
          expected: Number(markers.get("EXPECTED") ?? "0"),
          running: true,
        });
      return failureFrom(result, start, false, markers);
    },
  );
}

async function inspectClusterOutcome(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "inspectClusterOutcome" }>,
): Promise<SSHResult> {
  const cluster = uuidValue.safeParse(request.clusterId);
  const action = uuidValue.safeParse(request.actionId);
  const hash = hashValue.safeParse(request.configurationHash);
  if (!cluster.success || !action.success || !hash.success)
    return baseFailed("E_INVALID_REQUEST", Date.now());
  return withServiceSession(
    target,
    bastion,
    request,
    20_000,
    async (session) => {
      const { config, deadline, start } = session;
      const namespace = clusterNodeNamespace(
        cluster.data,
        request.engine,
        request,
      );
      if (!namespace) return baseFailed("E_INVALID_REQUEST", Date.now());
      const project = namespace.project;
      const script = `set -eu
root="${namespace.root}"
receipt="$root/receipts/${action.data}.json"
project="${project}"
running=$(${remoteDocker()} ps -q --filter "label=com.docker.compose.project=$project" --filter "status=running" 2>/dev/null || true)
runningCount=$(printf '%s\\n' "$running" | sed '/^$/d' | wc -l)
all=$(${remoteDocker()} ps -aq --filter "label=com.docker.compose.project=$project" 2>/dev/null || true)
allCount=$(printf '%s\\n' "$all" | sed '/^$/d' | wc -l)
if [ -f "$receipt" ] && grep -Fq "\\"actionId\\":\\"${action.data}\\"" "$receipt" && grep -Fq "\\"specHash\\":\\"${hash.data}\\"" "$receipt"; then
  expected=$(cat "$root/expected-containers" 2>/dev/null || echo 2)
  if [ "$runningCount" -eq "$expected" ]; then printf 'OUTCOME=confirmed\\nCONTAINERS=%s\\nDONE=inspectClusterOutcome\\n' "$runningCount"; exit 0; fi
  echo OUTCOME=mismatch; echo REASON=receipt_without_running; exit 68
fi
if [ "$allCount" -eq 0 ]; then echo OUTCOME=absent; echo REASON=absent; exit 64; fi
echo OUTCOME=mismatch; echo REASON=unreceipted_container; exit 68
`;
      const result = await runShell(config, script, deadline);
      const markers = markerLines(result.stdout);
      if (
        result.exit === 0 &&
        !result.interrupted &&
        markers.get("DONE") === "inspectClusterOutcome"
      )
        return clusterConfirmed(request, start, {
          containers: Number(markers.get("CONTAINERS") ?? "0"),
          recovered: true,
        });
      if (result.exit === 64 && markers.get("OUTCOME") === "absent")
        return baseFailed("E_DRIFT", start, { reason: "absent" });
      if (result.exit === 68 && markers.get("OUTCOME") === "mismatch")
        return baseUnknown(start, { reason: "outcome_mismatch" });
      return failureFrom(result, start, false, markers);
    },
  );
}

async function runClusterSql(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "clusterSql" }>,
  sql: string,
  port = 5432,
): Promise<SSHResult> {
  const cluster = uuidValue.safeParse(request.clusterId);
  if (!cluster.success || Buffer.byteLength(sql) > 131_072)
    return baseFailed("E_INVALID_REQUEST", Date.now());
  return withServiceSession(
    target,
    bastion,
    request,
    30_000,
    async (session) => {
      const { config, deadline, start } = session;
      const namespace = clusterNodeNamespace(
        cluster.data,
        request.engine,
        request,
      );
      if (!namespace) return baseFailed("E_INVALID_REQUEST", Date.now());
      const container = `${namespace.project}-patroni`;
      const database = request.database ?? "postgres";
      const commandLine = `docker --host unix:///var/run/docker.sock exec -i ${container} /usr/lib/postgresql/18/bin/psql -p ${Number.isInteger(port) ? port : 5432} -U postgres -d ${database} -X -v ON_ERROR_STOP=1 -q`;
      const result = await command(
        "ssh",
        ["-F", config, "-T", "target", commandLine],
        sql,
        deadline,
      );
      const markers = markerLines(result.stdout);
      if (result.exit === 0 && !result.interrupted)
        return clusterConfirmed(request, start, { sqlApplied: true });
      const failure = failureFrom(result, start, true, markers);
      if (failure.state === "unknown")
        return baseUnknown(start, { reason: "sql_uncertain" });
      return baseFailed("E_UNSUPPORTED", start, { reason: "sql_failed" });
    },
  );
}

async function runClusterBackup(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "clusterBackup" }>,
  options?: { restoreFile?: string },
): Promise<SSHResult> {
  const cluster = uuidValue.safeParse(request.clusterId);
  const action = uuidValue.safeParse(request.actionId);
  const backup = uuidValue.safeParse(request.backupId);
  if (!cluster.success || !action.success || !backup.success)
    return baseFailed("E_INVALID_REQUEST", Date.now());
  const restoreRoot = process.env.HA_RESTORE_DIR ?? "/data/restores";
  if (
    request.effect === "redisRestore" &&
    (!options?.restoreFile ||
      !options.restoreFile.startsWith(`${restoreRoot}/`))
  )
    return baseFailed("E_INVALID_REQUEST", Date.now());
  const project = clusterShort(cluster.data, request.engine);
  const restoreKeyId = request.backupKeyId ?? "legacy";
  if (!/^(legacy|key-[a-z0-9_-]{1,48})$/.test(restoreKeyId))
    return baseFailed("E_INVALID_REQUEST", Date.now());
  if (!/^[a-z][a-z0-9_-]{0,62}$/.test(request.memberName))
    return baseFailed("E_INVALID_REQUEST", Date.now());
  const namespace = clusterNodeNamespace(cluster.data, request.engine, request);
  if (!namespace) return baseFailed("E_INVALID_REQUEST", Date.now());
  const composeProject = namespace.project;
  const finalRoot = `${namespace.root}/final`;
  const backupVolume = `${project}-${request.memberName}-pgbackrest`;
  const backupImage = patroniImage;
  const mutation =
    request.effect === "initStanza" ||
    request.effect === "pgBackup" ||
    request.effect === "pgRestore" ||
    request.effect === "redisSnapshot" ||
    request.effect === "redisRestore" ||
    request.effect === "retire";
  const timeout =
    request.effect === "pgBackup" || request.effect === "pgRestore"
      ? 240_000
      : request.effect === "redisSnapshot"
        ? 60_000
        : request.effect === "redisRestore"
          ? 90_000
          : request.effect === "retire"
            ? 60_000
            : 45_000;
  let localFile: string | null = null;
  if (request.effect === "redisSnapshot") {
    const directory = process.env.HA_BACKUP_DIR ?? "/data/backups";
    await mkdir(directory, { recursive: true, mode: 0o700 });
    localFile = join(directory, `raw-${backup.data}.rdb`);
  }
  const label = JSON.stringify(request.backupLabel ?? "");
  const targetTime = JSON.stringify(
    request.targetTime
      ? new Date(request.targetTime)
          .toISOString()
          .replace("T", " ")
          .replace("Z", "+00")
      : "",
  );
  const retention = Number.isInteger(request.retentionCount)
    ? request.retentionCount
    : 2;
  const repoIndex = request.repository === "s3" ? 2 : 1;
  const repoOption = `--repo=${repoIndex}`;
  const retentionOption = `--repo${repoIndex}-retention-full=${retention}`;
  const script =
    request.effect === "initStanza"
      ? `set -eu
umask 077
container="${composeProject}-patroni"
attempt=0
until ${remoteDocker()} exec --user postgres "$container" pgbackrest --stanza="${project}" --config=/run/ha/config/pgbackrest.conf stanza-create >/dev/null 2>&1; do
  if ${remoteDocker()} exec --user postgres "$container" pgbackrest --stanza="${project}" --config=/run/ha/config/pgbackrest.conf info >/dev/null 2>&1; then break; fi
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 5 ]; then echo REASON=stanza_create; exit 65; fi
  sleep 1
done
echo DONE=clusterBackup
`
      : request.effect === "pgBackup"
        ? `set -eu
umask 077
container="${composeProject}-patroni"
if ! ${remoteDocker()} exec --user postgres "$container" pgbackrest --stanza="${project}" --config=/run/ha/config/pgbackrest.conf ${repoOption} --type=full ${retentionOption} backup >"$HOME/.ha-manager/backup.err" 2>&1; then
  echo REASON=pgbackrest_backup; exit 65
fi
if ! ${remoteDocker()} exec --user postgres "$container" pgbackrest --stanza="${project}" --config=/run/ha/config/pgbackrest.conf ${repoOption} verify >/dev/null 2>&1; then
  echo REASON=pgbackrest_verify; exit 65
fi
if ! info=$(${remoteDocker()} exec --user postgres "$container" pgbackrest --stanza="${project}" --config=/run/ha/config/pgbackrest.conf ${repoOption} --output=json info 2>/dev/null); then
  echo REASON=pgbackrest_info; exit 65
fi
parsed=$(printf '%s' "$info" | ${remoteDocker()} exec -i --user postgres "$container" python3 -c 'import json,sys,hashlib
raw=sys.stdin.buffer.read()
data=json.loads(raw)
backups=data[0].get("backup") or []
if not backups: raise SystemExit(1)
last=backups[-1]
ts=last.get("timestamp") or {}
print("LABEL="+str(last.get("label","")))
print("CHECKSUM="+hashlib.sha256(raw).hexdigest())
print("SIZE="+str(int((last.get("info") or {}).get("size") or 0)))
print("STOP="+str(int(ts.get("stop") or 0)))
print("START="+str(int(ts.get("start") or 0)))')
printf '%s\\n' "$parsed"
echo DONE=clusterBackup
`
        : request.effect === "retire"
          ? `set -eu
umask 077
root="${finalRoot}"
if [ -f "$root/compose.yml" ]; then
  ${remoteDocker()} compose -p "${composeProject}" -f "$root/compose.yml" down --remove-orphans >/dev/null 2>&1 || true
fi
printf 'DONE=clusterBackup\n'
`
          : request.effect === "redisSnapshot"
            ? `set -eu
umask 077
root="$HOME/.ha-manager/backups/redis/${backup.data}"
container="${composeProject}-redis"
if ! mkdir -p "$root" 2>/dev/null; then
  echo REASON=redis_snapshot_mkdir; exit 65
fi
if ! ${remoteDocker()} cp "$container:/data/dump.rdb" "$root/dump.rdb" >/dev/null 2>&1; then
  echo REASON=redis_rdb_missing; exit 65
fi
if ! chmod 600 "$root/dump.rdb" 2>/dev/null; then echo REASON=redis_rdb_chmod; exit 65; fi
if ! checksum=$(sha256sum "$root/dump.rdb" 2>/dev/null | awk '{print $1}'); then echo REASON=redis_rdb_checksum; exit 65; fi
if ! size=$(stat -c %s "$root/dump.rdb" 2>/dev/null); then echo REASON=redis_rdb_stat; exit 65; fi
printf 'CHECKSUM=%s\\nSIZE=%s\\nDONE=clusterBackup\\n' "$checksum" "$size"
`
            : request.effect === "redisRestore"
              ? `set -eu
umask 077
root="$HOME/.ha-manager/restores/${backup.data}"
if [ -e "$root" ]; then echo REASON=restore_exists; exit 64; fi
mkdir -p "$root"
upload="$HOME/.ha-manager/restore-${backup.data}.rdb"
if [ ! -f "$upload" ]; then echo REASON=restore_upload_missing; exit 64; fi
mv "$upload" "$root/dump.rdb"
chmod 600 "$root/dump.rdb"
checksum=$(sha256sum "$root/dump.rdb" | awk '{print $1}')
name="ha-restore-${backup.data}"
if ! ${remoteDocker()} run -d --name "$name" --network none -v "$root:/restore" --entrypoint redis-server ${redisImage} --dir /restore --dbfilename dump.rdb --save "" --appendonly no --port 0 --unixsocket /restore/redis.sock --unixsocketperm 700 >/dev/null 2>&1; then
  echo REASON=restore_start; exit 65
fi
i=0
while [ "$i" -lt 60 ]; do
  if ! ${remoteDocker()} inspect -f '{{.State.Running}}' "$name" 2>/dev/null | grep -q true; then
    echo REASON=restore_exited; exit 65
  fi
  if ${remoteDocker()} exec "$name" redis-cli -s /restore/redis.sock PING >/dev/null 2>&1; then
    dbsize=$(${remoteDocker()} exec "$name" redis-cli -s /restore/redis.sock DBSIZE 2>/dev/null | tr -cd '0-9')
    ttlcount=0
    keys=$(${remoteDocker()} exec "$name" redis-cli -s /restore/redis.sock --scan 2>/dev/null | head -n 50)
    for key in $keys; do
      ttl=$(${remoteDocker()} exec "$name" redis-cli -s /restore/redis.sock TTL "$key" 2>/dev/null | tr -cd '0-9-')
      if [ -n "$ttl" ] && [ "$ttl" -gt 0 ]; then ttlcount=$((ttlcount + 1)); fi
    done
    printf 'CONTAINER=%s\\nCHECKSUM=%s\\nDBSIZE=%s\\nTTLCOUNT=%s\\nDONE=clusterBackup\\n' "$name" "$checksum" "$dbsize" "$ttlcount"
    exit 0
  fi
  i=$((i + 1)); sleep 1
done
echo REASON=restore_timeout; exit 65
`
              : `set -eu
umask 077
root="$HOME/.ha-manager/restores/${backup.data}"
if [ -e "$root" ]; then echo REASON=restore_exists; exit 64; fi
mkdir -p "$root/pgdata"
cp "${finalRoot}/configs/pgbackrest.conf" "$root/pgbackrest.conf"
if [ -f "${finalRoot}/configs/s3-ca.crt" ]; then
  cp "${finalRoot}/configs/s3-ca.crt" "$root/s3-ca.crt"
  sed -i 's#/run/ha/config/s3-ca.crt#/restore/s3-ca.crt#g' "$root/pgbackrest.conf"
  chmod 644 "$root/s3-ca.crt"
fi
chmod 700 "$root"
chmod 600 "$root/pgbackrest.conf"
if [ -f "${finalRoot}/configs/pgbackrest-keys.json" ]; then
  cp "${finalRoot}/configs/pgbackrest-keys.json" "$root/pgbackrest-keys.json"
  chmod 600 "$root/pgbackrest-keys.json"
  if ! ${remoteDocker()} run --rm --network none -v "$root:/restore" --entrypoint python3 ${backupImage} -c 'import json,sys
conf = "/restore/pgbackrest.conf"
data = json.load(open("/restore/pgbackrest-keys.json"))
keys = data.get("keys") or {}
key = keys.get(sys.argv[1])
if not key:
    raise SystemExit(2)
lines = open(conf).read().splitlines()
out = []
legacy_path = key.get("repoPath")
posix_path = key.get("posixPath") or (legacy_path if legacy_path and legacy_path.startswith("/var/lib/pgbackrest") else None)
s3_path = key.get("s3Path") or (legacy_path if legacy_path and legacy_path.startswith("/clusters/") else None)
for line in lines:
    if line.startswith("repo") and "-cipher-pass=" in line:
        out.append(line.split("-cipher-pass=")[0] + "-cipher-pass=" + key["cipherPass"])
    elif line.startswith("repo1-path=") and posix_path:
        out.append("repo1-path=" + posix_path)
    elif line.startswith("repo2-path=") and s3_path:
        out.append("repo2-path=" + s3_path)
    else:
        out.append(line)
open(conf, "w").write("\\n".join(out) + "\\n")' "${restoreKeyId}"; then echo REASON=restore_key_missing; exit 65; fi
elif [ "${restoreKeyId}" != "legacy" ]; then
  echo REASON=restore_key_missing; exit 65
fi
if [ -z ${label} ]; then
  setTarget=""
elif [ -n "$(printf '%s' ${label} | tr -d '\\"')" ]; then
  setTarget="--set=$(printf '%s' ${label} | sed 's/^"//;s/"$//')"
else
  setTarget=""
fi
if [ -z ${targetTime} ]; then
  if ! ${remoteDocker()} run --rm --network host --entrypoint /bin/sh -v "$root:/restore" -v "$root/pgdata:/var/lib/postgresql/data" -v "${backupVolume}:/var/lib/pgbackrest" ${backupImage} -c "pgbackrest --stanza='${project}' --config=/restore/pgbackrest.conf ${repoOption} --pg1-path=/var/lib/postgresql/data --type=immediate --target-action=promote --archive-mode=off $setTarget restore" >"$root/restore.err" 2>&1; then
    echo REASON=pgbackrest_restore; exit 65
  fi
else
  pgTarget=$(printf '%s' ${targetTime} | sed 's/^"//;s/"$//')
  if ! ${remoteDocker()} run --rm --network host --entrypoint /bin/sh -v "$root:/restore" -v "$root/pgdata:/var/lib/postgresql/data" -v "${backupVolume}:/var/lib/pgbackrest" ${backupImage} -c "pgbackrest --stanza='${project}' --config=/restore/pgbackrest.conf ${repoOption} --pg1-path=/var/lib/postgresql/data --type=time --target='$pgTarget' --target-action=promote --archive-mode=off $setTarget restore" >"$root/restore.err" 2>&1; then
    echo REASON=pgbackrest_restore; exit 65
  fi
fi
chown -R postgres:postgres "$root/pgdata" 2>/dev/null || true
name="ha-restore-${backup.data}"
if ! ${remoteDocker()} run -d --name "$name" --network host -v "$root:/restore" -v "$root/pgdata:/var/lib/postgresql/data" -v "${backupVolume}:/var/lib/pgbackrest" --entrypoint /bin/bash ${backupImage} -lc "chown -R postgres:postgres /restore /var/lib/postgresql/data; chmod 600 /restore/pgbackrest.conf; exec gosu postgres /usr/lib/postgresql/18/bin/postgres -D /var/lib/postgresql/data -p 55432 -c listen_addresses=127.0.0.1 -c unix_socket_directories=/var/run/postgresql -c ssl=off -c archive_mode=off" >/dev/null 2>&1; then
  echo REASON=restore_start; exit 65
fi
i=0
while [ "$i" -lt 90 ]; do
  if ! ${remoteDocker()} inspect -f '{{.State.Running}}' "$name" 2>/dev/null | grep -q true; then
    echo REASON=restore_exited; exit 65
  fi
  if ${remoteDocker()} exec "$name" /usr/lib/postgresql/18/bin/pg_isready -q -h /var/run/postgresql -p 55432 >/dev/null 2>&1; then
    recovery=$(${remoteDocker()} exec "$name" /usr/lib/postgresql/18/bin/psql -h /var/run/postgresql -p 55432 -U postgres -d postgres -X -At -c "select pg_is_in_recovery()" 2>/dev/null || true)
    if [ "$recovery" = "f" ]; then
      dbs=$(${remoteDocker()} exec "$name" /usr/lib/postgresql/18/bin/psql -h /var/run/postgresql -p 55432 -U postgres -d postgres -X -At -c "select count(*) from pg_database where datistemplate=false" 2>/dev/null || echo 0)
      ver=$(${remoteDocker()} exec "$name" /usr/lib/postgresql/18/bin/psql -h /var/run/postgresql -p 55432 -U postgres -d postgres -X -At -c "show server_version" 2>/dev/null || echo unknown)
      printf 'CONTAINER=%s\\nPORT=55432\\nDATABASES=%s\\nPGVERSION=%s\\nDONE=clusterBackup\\n' "$name" "$dbs" "$ver"
      exit 0
    fi
  fi
  i=$((i + 1)); sleep 1
done
echo REASON=restore_timeout; exit 65
`;
  return withServiceSession(
    target,
    bastion,
    request,
    timeout,
    async (session) => {
      const { config, deadline, start } = session;
      if (request.effect === "redisRestore" && options?.restoreFile) {
        const batch = `put "${options.restoreFile}" ".ha-manager/restore-${backup.data}.rdb"\n`;
        const upload = await command(
          "sftp",
          ["-F", config, "-q", "-b", "-", "target"],
          batch,
          deadline,
        );
        if (upload.interrupted || upload.exit !== 0)
          return failureFrom(upload, start, true);
      }
      const result = await runShell(config, script, deadline);
      const markers = markerLines(result.stdout);
      if (
        request.effect === "redisSnapshot" &&
        localFile &&
        result.exit === 0 &&
        !result.interrupted &&
        markers.get("DONE") === "clusterBackup"
      ) {
        const batch = `get ".ha-manager/backups/redis/${backup.data}/dump.rdb" "${localFile}"\n`;
        const transfer = await command(
          "sftp",
          ["-F", config, "-q", "-b", "-", "target"],
          batch,
          deadline,
        );
        if (transfer.interrupted || transfer.exit !== 0)
          return failureFrom(transfer, start, true);
      }
      if (
        result.exit === 0 &&
        !result.interrupted &&
        markers.get("DONE") === "clusterBackup"
      ) {
        const details: Record<string, string | number | boolean> = {};
        for (const key of [
          "LABEL",
          "CHECKSUM",
          "SIZE",
          "STOP",
          "START",
          "CONTAINER",
          "PORT",
          "DBSIZE",
          "TTLCOUNT",
          "DATABASES",
          "PGVERSION",
        ] as const) {
          const value = markers.get(key);
          if (value !== undefined)
            details[key.toLowerCase()] = [
              "SIZE",
              "PORT",
              "STOP",
              "START",
              "DBSIZE",
              "TTLCOUNT",
              "DATABASES",
            ].includes(key)
              ? Number(value)
              : value;
        }
        if (localFile) details.local_file = localFile;
        return clusterConfirmed(request, start, details);
      }
      const failure = failureFrom(result, start, mutation, markers);
      if (failure.state === "failed" && markers.get("REASON"))
        return baseFailed(failure.code, start, {
          reason: markers.get("REASON") ?? "backup_failed",
        });
      return failure;
    },
  );
}
async function runClusterPurgeVolumes(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "clusterPurgeVolumes" }>,
): Promise<SSHResult> {
  const cluster = uuidValue.safeParse(request.clusterId);
  const action = uuidValue.safeParse(request.actionId);
  const hash = hashValue.safeParse(request.configurationHash);
  if (!cluster.success || !action.success || !hash.success)
    return baseFailed("E_INVALID_REQUEST", Date.now());
  const project = clusterShort(cluster.data, request.engine);
  const prefix = `${project}-`;
  if (
    request.volumes.length === 0 ||
    request.volumes.some((name) => !name.startsWith(prefix))
  )
    return baseFailed("E_INVALID_REQUEST", Date.now());
  const namespace = clusterNodeNamespace(cluster.data, request.engine, request);
  if (!namespace) return baseFailed("E_INVALID_REQUEST", Date.now());
  const listed = request.volumes.map((name) => `'${name}'`).join(" ");
  const containerCheck = namespace.scoped
    ? `containers=$(${remoteDocker()} ps -aq --filter "label=com.docker.compose.project" | while read -r id; do [ -z "$id" ] || ${remoteDocker()} inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$id"; done | grep -E "^${project}(-|$)" || true)`
    : `containers=$(${remoteDocker()} ps -aq --filter "label=com.docker.compose.project=${project}" 2>/dev/null || true)`;
  const script = `set -eu
umask 077
project="${project}"
${containerCheck}
if [ -n "$containers" ]; then echo REASON=containers_present; exit 65; fi
removed=0
missing=0
for volume in ${listed}; do
  case "$volume" in
    "$project"-*) ;;
    *) echo REASON=volume_scope; exit 64 ;;
  esac
  if ${remoteDocker()} volume inspect "$volume" >/dev/null 2>&1; then
    if ! ${remoteDocker()} volume rm "$volume" >/dev/null 2>&1; then echo REASON=volume_remove; exit 68; fi
    removed=$((removed + 1))
  else
    missing=$((missing + 1))
  fi
done
printf 'REMOVED=%s\\nMISSING=%s\\nDONE=clusterPurgeVolumes\\n' "$removed" "$missing"
`;
  return withServiceSession(
    target,
    bastion,
    request,
    35_000,
    async (session) => {
      const { config, deadline, start } = session;
      const result = await runShell(config, script, deadline);
      const markers = markerLines(result.stdout);
      if (
        result.exit === 0 &&
        !result.interrupted &&
        markers.get("DONE") === "clusterPurgeVolumes"
      )
        return clusterConfirmed(request, start, {
          removed: Number(markers.get("REMOVED") ?? "0"),
          missing: Number(markers.get("MISSING") ?? "0"),
        });
      return failureFrom(result, start, true, markers);
    },
  );
}

export async function runImportObservation(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "importObserve" }>,
): Promise<ImportObservationResult> {
  const start = Date.now();
  const deadline = Math.min(
    Date.parse(request.deadline) || Date.now() + 20_000,
    Date.now() + 20_000,
  );
  try {
    const [ip, jumpIp] = await Promise.all([
      pinnedAddress(target),
      bastion ? pinnedAddress(bastion) : undefined,
    ]);
    if (!ip || (bastion && !jumpIp))
      return {
        state: "failed",
        durationMs: Date.now() - start,
        code: "E_SSH_UNREACHABLE",
      };
    return await inMemory(async (directory) => {
      const config = await createConfig(
        directory,
        target,
        ip,
        bastion,
        jumpIp ?? undefined,
      );
      const script = `set -eu
printf 'CONTAINERS_BEGIN\\n'
docker --host unix:///var/run/docker.sock ps -a --format '{{.Names}}|{{.Image}}|{{.State}}' | LC_ALL=C sort
printf 'CONTAINERS_END\\n'
printf 'VOLUMES_BEGIN\\n'
docker --host unix:///var/run/docker.sock volume ls --format '{{.Name}}' | LC_ALL=C sort
printf 'VOLUMES_END\\n'
printf 'DONE=importObserve\\n'
`;
      const output = await runShell(config, script, deadline);
      const markers = markerLines(output.stdout);
      if (
        output.exit === 0 &&
        !output.interrupted &&
        markers.get("DONE") === "importObserve"
      ) {
        const lines = output.stdout.split("\n");
        const containers: { name: string; image: string; state: string }[] = [];
        const volumes: string[] = [];
        let mode: "none" | "containers" | "volumes" = "none";
        for (const raw of lines) {
          const line = raw.trim();
          if (line === "CONTAINERS_BEGIN") {
            mode = "containers";
            continue;
          }
          if (line === "CONTAINERS_END") {
            mode = "none";
            continue;
          }
          if (line === "VOLUMES_BEGIN") {
            mode = "volumes";
            continue;
          }
          if (line === "VOLUMES_END") {
            mode = "none";
            continue;
          }
          if (!line || line.startsWith("DONE=")) continue;
          if (mode === "containers") {
            const [name, image, state] = line.split("|");
            if (name && image && state && containers.length < 200)
              containers.push({ name, image, state });
          } else if (mode === "volumes" && volumes.length < 500) {
            volumes.push(line);
          }
        }
        return {
          state: "confirmed" as const,
          durationMs: Date.now() - start,
          containers,
          volumes,
        };
      }
      const failure = failureFrom(output, start, false, markers);
      return {
        state: "failed" as const,
        durationMs: Date.now() - start,
        code: failure.state === "failed" ? failure.code : "E_REMOTE_UNKNOWN",
      };
    });
  } catch {
    return {
      state: "failed",
      durationMs: Date.now() - start,
      code: "E_SSH_UNREACHABLE",
    };
  }
}

const usageScript = `LC_ALL=C
export LC_ALL
sample() {
  prefix=$1
  printf '%sCPU=' "$prefix"
  awk '/^cpu / { printf "%d %d\\n", $2+$3+$4+$5+$6+$7+$8+$9, $5+$6; exit }' /proc/stat
  printf '%sMEM=' "$prefix"
  awk '/^MemTotal:/ { t=$2 } /^MemAvailable:/ { a=$2 } /^MemFree:/ { f=$2 } /^Buffers:/ { b=$2 } /^Cached:/ { c=$2 } END { if (a == "") a = f + b + c; printf "%d %d\\n", t, a }' /proc/meminfo
  printf '%sNET=' "$prefix"
  awk 'NR > 2 { iface = $1; sub(":", "", iface); if (iface != "lo") { rx += $2; tx += $10 } } END { printf "%.0f %.0f\\n", rx + 0, tx + 0 }' /proc/net/dev
  printf '%sUP=' "$prefix"
  cut -d " " -f 1 /proc/uptime
}
sample A_
sleep 1
sample B_
printf 'DONE=usage\\n'
`;

function usageNumber(value: string | undefined) {
  if (!value || !/^\d+(?:\.\d+)?$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function usagePair(value: string | undefined) {
  const parts = value?.trim().split(/\s+/) ?? [];
  if (parts.length !== 2) return null;
  const left = usageNumber(parts[0]);
  const right = usageNumber(parts[1]);
  if (left === null || right === null) return null;
  return [left, right] as const;
}

function clampPercent(value: number) {
  return Math.min(100, Math.max(0, Math.round(value * 100) / 100));
}

export function parseHostUsage(stdout: string): HostUsageSample | null {
  const values = new Map<string, string>();
  for (const line of stdout.split("\n")) {
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    values.set(line.slice(0, separator), line.slice(separator + 1).trim());
  }
  if (values.get("DONE") !== "usage") return null;
  const cpu0 = usagePair(values.get("A_CPU"));
  const cpu1 = usagePair(values.get("B_CPU"));
  const mem = usagePair(values.get("B_MEM"));
  const net0 = usagePair(values.get("A_NET"));
  const net1 = usagePair(values.get("B_NET"));
  const up0 = usageNumber(values.get("A_UP"));
  const up1 = usageNumber(values.get("B_UP"));
  if (!cpu0 || !cpu1 || !mem || !net0 || !net1 || up0 === null || up1 === null)
    return null;
  const totalDelta = cpu1[0] - cpu0[0];
  const idleDelta = cpu1[1] - cpu0[1];
  const elapsed = up1 - up0;
  if (totalDelta <= 0 || idleDelta < 0 || elapsed <= 0) return null;
  const memoryTotalKiB = mem[0];
  const memoryAvailableKiB = mem[1];
  if (memoryTotalKiB <= 0 || memoryAvailableKiB < 0) return null;
  const memoryUsedKiB = Math.max(0, memoryTotalKiB - memoryAvailableKiB);
  return {
    cpuPercent: clampPercent((1 - idleDelta / totalDelta) * 100),
    memoryPercent: clampPercent((memoryUsedKiB / memoryTotalKiB) * 100),
    memoryUsedMiB: Math.round((memoryUsedKiB / 1024) * 10) / 10,
    memoryTotalMiB: Math.round((memoryTotalKiB / 1024) * 10) / 10,
    rxBytesPerSec: Math.max(0, (net1[0] - net0[0]) / elapsed),
    txBytesPerSec: Math.max(0, (net1[1] - net0[1]) / elapsed),
    intervalMs: Math.max(1, Math.round(elapsed * 1000)),
  };
}

export async function runHostUsage(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "inspectHostUsage" }>,
  signal?: AbortSignal,
): Promise<HostUsageResult> {
  const start = Date.now();
  const deadline = Math.min(
    Date.parse(request.deadline) || Date.now() + 12_000,
    Date.now() + 12_000,
  );
  try {
    const [ip, jumpIp] = await Promise.all([
      pinnedAddress(target),
      bastion ? pinnedAddress(bastion) : undefined,
    ]);
    if (!ip || (bastion && !jumpIp))
      return {
        state: "failed",
        durationMs: Date.now() - start,
        code: "E_SSH_UNREACHABLE",
      };
    return await inMemory(async (directory) => {
      const config = await createConfig(
        directory,
        target,
        ip,
        bastion,
        jumpIp ?? undefined,
      );
      const output = await runShell(config, usageScript, deadline, signal);
      if (signal?.aborted || output.interrupted)
        return {
          state: "unknown" as const,
          durationMs: Date.now() - start,
          code: "E_REMOTE_UNKNOWN" as const,
        };
      const sample = parseHostUsage(output.stdout);
      if (output.exit === 0 && sample)
        return {
          state: "confirmed" as const,
          durationMs: Date.now() - start,
          sample,
        };
      return {
        state: "failed" as const,
        durationMs: Date.now() - start,
        code: sshFailure(output),
      };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      ["ENOTFOUND", "EAI_AGAIN"].includes(String(error.code))
    )
      return {
        state: "failed",
        durationMs: Date.now() - start,
        code: "E_SSH_UNREACHABLE",
      };
    return {
      state: "unknown",
      durationMs: Date.now() - start,
      code: "E_REMOTE_UNKNOWN",
    };
  }
}

export async function runClusterRequest(
  target: Target,
  bastion: Target | undefined,
  request: ClusterRequest,
  options?: {
    files?: Record<string, string | Buffer>;
    sql?: string;
    sqlPort?: number;
    restoreFile?: string;
  },
): Promise<SSHResult> {
  switch (request.kind) {
    case "stageAccessFiles":
    case "stageClusterFiles":
      return stageClusterFiles(target, bastion, request, options?.files ?? {});
    case "accessProxy":
    case "accessPool":
      return runAccessProxy(target, bastion, request);
    case "validateClusterNode":
      return validateClusterNode(target, bastion, request);
    case "applyClusterNode":
      return applyClusterNode(target, bastion, request);
    case "inspectClusterNode":
      return inspectClusterNode(target, bastion, request);
    case "inspectClusterOutcome":
      return inspectClusterOutcome(target, bastion, request);
    case "clusterSql":
      return runClusterSql(
        target,
        bastion,
        request,
        options?.sql ?? "",
        options?.sqlPort,
      );
    case "clusterBackup":
      return runClusterBackup(target, bastion, request, options);
    case "clusterPurgeVolumes":
      return runClusterPurgeVolumes(target, bastion, request);
  }
}

export const accessProxyImage =
  process.env.HA_LAB_HAPROXY_IMAGE ??
  "haproxy@sha256:b0277d2d1dd31051fc74fe5f81b3ed1c9df10046b43a5ec3cf7eb3ce1e7a7d62";

export const pgbouncerImage =
  process.env.HA_LAB_PGBOUNCER_IMAGE ??
  "docker.io/edoburu/pgbouncer@sha256:001ba8507c02529935f25116d7ca678b95a1112c7b1d8b682f6d986b8c76f28c";

export const patroniImage =
  process.env.HA_LAB_PATRONI_IMAGE ?? "ghcr.io/pontria/patroni:5.0.0";

export const etcdImage =
  process.env.HA_LAB_ETCD_IMAGE ??
  "quay.io/coreos/etcd:v3.6.11@sha256:6ae247c7666ceec554c51ba1f9bc8dd2212f975370dbd65710c9ca0e36ae1fff";

export const redisImage =
  process.env.HA_LAB_REDIS_IMAGE ??
  "redis:8.4.10@sha256:e27dca3017a2e3f5d4aae584ad19e44657ffcb9ec0d39baabba471ea3946a2e6";

async function runAccessProxy(
  target: Target,
  bastion: Target | undefined,
  request: Extract<SSHRequest, { kind: "accessProxy" | "accessPool" }>,
): Promise<SSHResult> {
  const id = uuidValue.safeParse(request.accessId);
  const action = uuidValue.safeParse(request.actionId);
  const hash = hashValue.safeParse(request.configurationHash);
  const isPool = request.kind === "accessPool";
  if (
    !id.success ||
    !action.success ||
    !hash.success ||
    !/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(request.address) ||
    !Number.isSafeInteger(request.expectedRevision) ||
    request.expectedRevision < 1 ||
    !Number.isInteger(request.healthPort) ||
    request.healthPort < 1024 ||
    request.healthPort > 65535
  )
    return baseFailed("E_INVALID_REQUEST", Date.now());
  const project = `ha-ap-${id.data.replaceAll("-", "")}`;
  const docker = remoteDocker();
  const mutation = request.effect === "apply" || request.effect === "drain";
  const service = isPool ? "pool" : "proxy";
  const reloadSignal = isPool ? "HUP" : "USR2";
  const doneMarker = isPool ? "accessPool" : "accessProxy";
  const nativeValidation = isPool
    ? `if ! ${docker} run --rm --network none --user "$HA_ACCESS_UID:$HA_ACCESS_GID" --tmpfs /tmp --entrypoint /bin/sh --mount "type=bind,source=$dir,target=/run/ha/current,readonly" ${pgbouncerImage} -c 'cp /run/ha/current/configs/pgbouncer.ini /tmp/pgbouncer.ini; printf "\\nlisten_addr = 127.0.0.1\\nlisten_port = 6432\\nunix_socket_dir =\\n" >> /tmp/pgbouncer.ini; /usr/bin/pgbouncer -q /tmp/pgbouncer.ini & pid=$!; ready=0; i=0; while [ "$i" -lt 30 ]; do if ! kill -0 "$pid" 2>/dev/null; then break; fi; if nc -z 127.0.0.1 6432 >/dev/null 2>&1; then ready=1; break; fi; i=$((i+1)); sleep 0.1; done; kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; [ "$ready" -eq 1 ]' >/dev/null 2>&1; then
  echo REASON=native_validation; exit 65
fi`
    : `if ! ${docker} run --rm --network host --user "$HA_ACCESS_UID:$HA_ACCESS_GID" --mount "type=bind,source=$dir,target=/run/ha/current,readonly" ${accessProxyImage} haproxy -c -f /run/ha/current/configs/haproxy.cfg >/dev/null 2>&1; then
  echo REASON=native_validation; exit 65
fi`;
  const runningCheck = isPool
    ? `[ -n "$(target_container)" ] && [ -n "$(health_container)" ]`
    : `[ -n "$(target_container)" ]`;
  const probeContainer = isPool ? "health_container" : "target_container";
  const scriptHead = `set -eu
umask 077
root="$HOME/.ha-manager/access/${id.data}"
project="${project}"
action="${action.data}"
gen="${request.expectedRevision}"
receipt="$root/receipts/$action"
expected="${hash.data} $gen"
check_url="http://${request.address}:${request.healthPort}"
HA_ACCESS_ROOT="$root"
HA_ACCESS_UID=$(id -u)
HA_ACCESS_GID=$(id -g)
export HA_ACCESS_ROOT HA_ACCESS_UID HA_ACCESS_GID
target_container() {
  ${docker} ps "$@" --filter "label=com.docker.compose.project=$project" --filter "label=com.docker.compose.service=${service}"
}
health_container() {
  ${docker} ps "$@" --filter "label=com.docker.compose.project=$project" --filter "label=com.docker.compose.service=health"
}
probe() {
  cid=$(${probeContainer} -q)
  if [ -n "$cid" ] && ${docker} exec "$cid" wget -q -T 2 -O /dev/null "$check_url/$1"; then return 0; fi
${
  isPool
    ? `  count=0
  while [ "$count" -lt 5 ]; do
    count=$((count + 1))
    sleep 0.2
    cid=$(${probeContainer} -q)
    if [ -n "$cid" ] && ${docker} exec "$cid" wget -q -T 2 -O /dev/null "$check_url/$1"; then return 0; fi
  done
`
    : ""
}  return 1
}
done_ok() {
  printf 'DONE=${doneMarker}\\n'
  exit 0
}
`;
  const lock = `mkdir -p "$root/receipts"
exec 9>"$root/lock"
if ! flock -w 6 9; then echo REASON=lock_timeout; exit 68; fi
`;
  const inspectLock = `if [ ! -f "$root/lock" ]; then echo REASON=absent; exit 64; fi
exec 9<"$root/lock"
if ! flock -s -w 6 9; then echo REASON=lock_timeout; exit 68; fi
`;
  const pendingMatches =
    '[ -f "$root/pending" ] && [ "$(cat "$root/pending")" = "$action" ]';
  const currentMatches =
    '[ "$(readlink "$root/current" 2>/dev/null)" = "artifacts/$action" ]';
  const receiptMatches =
    '[ -f "$receipt" ] && [ "$(cat "$receipt")" = "$expected" ]';
  const writeReceipt = `printf '%s\\n' "$gen" > "$root/generation.tmp"
mv -f "$root/generation.tmp" "$root/generation"
printf '%s\\n' "$expected" > "$receipt.tmp"
mv -f "$receipt.tmp" "$receipt"
rm -f "$root/pending"
done_ok
`;
  const switchRevision = `switch_revision() {
  ln -sfn "$1" "$root/current.tmp"
  mv -Tf "$root/current.tmp" "$root/current"
}
`;
  const scripts = {
    probe: `if probe ready; then done_ok; fi\necho REASON=proxy_unhealthy; exit 65\n`,
    inspectApply: `${inspectLock}
if ${receiptMatches} && ${currentMatches} && ${runningCheck}; then done_ok; fi
if ${pendingMatches} && ${currentMatches} && probe "ready-$action"; then
  echo REASON=verified_pending; exit 64
fi
if [ -e "$root/pending" ] || [ -f "$receipt" ]; then echo REASON=outcome_mismatch; exit 68; fi
echo REASON=absent; exit 64
`,
    inspectDrain: `${inspectLock}
all=$(${docker} ps -aq --filter "label=com.docker.compose.project=$project")
if ${receiptMatches} && [ -z "$all" ]; then done_ok; fi
if ${pendingMatches} && [ -z "$all" ]; then echo REASON=verified_pending; exit 64; fi
if [ -e "$root/pending" ] || [ -f "$receipt" ]; then echo REASON=outcome_mismatch; exit 68; fi
echo REASON=absent; exit 64
`,
    drain: `${lock}
previous=$(cat "$root/generation" 2>/dev/null || echo 0)
if [ "$previous" -gt "$gen" ]; then echo REASON=stale_generation; exit 64; fi
all=$(${docker} ps -aq --filter "label=com.docker.compose.project=$project")
if ${receiptMatches} && [ -z "$all" ]; then done_ok; fi
if ${pendingMatches} && [ -z "$all" ]; then
  ${writeReceipt}
fi
if [ -e "$root/pending" ]; then echo REASON=outcome_mismatch; exit 68; fi
if [ -n "$all" ]; then
  printf '%s\\n' "$action" > "$root/pending"
  if ! ${docker} compose -p "$project" -f "$root/current/compose.yml" down --timeout 10 >/dev/null 2>&1 ||
     [ -n "$(${docker} ps -aq --filter "label=com.docker.compose.project=$project")" ]; then echo REASON=drain_uncertain; exit 68; fi
fi
${writeReceipt}`,
    apply: `${lock}${switchRevision}
previous=$(cat "$root/generation" 2>/dev/null || echo 0)
if [ "$previous" -gt "$gen" ]; then echo REASON=stale_generation; exit 64; fi
if ${receiptMatches} && ${currentMatches} && ${runningCheck}; then done_ok; fi
if ${pendingMatches} && ${currentMatches} && probe "ready-$action"; then
  ${writeReceipt}
fi
if [ -e "$root/pending" ]; then echo REASON=outcome_mismatch; exit 68; fi
dir="$root/artifacts/$action"
if [ ! -f "$dir/.manifest" ]; then echo REASON=missing_artifact; exit 66; fi
if ! ( cd "$dir" && sha256sum -c --status .manifest ); then echo REASON=hash_mismatch; exit 64; fi
if ! ${docker} compose -p "$project" -f "$dir/compose.yml" config --quiet >/dev/null 2>&1; then
  echo REASON=native_validation; exit 65
fi
${nativeValidation}
old=$(readlink "$root/current" 2>/dev/null || true)
cid=$(target_container -q)
if [ -z "$cid" ] && [ -n "$(${docker} ps -aq --filter "label=com.docker.compose.project=$project")" ]; then
  echo REASON=existing_proxy_stopped; exit 64
fi
printf '%s\\n' "$action" > "$root/pending"
switch_revision "artifacts/$action"
if [ -n "$cid" ]; then
  ${docker} kill --signal ${reloadSignal} "$cid" >/dev/null 2>&1 || true
else
  ${docker} compose -p "$project" -f "$root/current/compose.yml" up -d >/dev/null 2>&1 || true
fi
count=0
while [ "$count" -lt 12 ]; do
  if probe "ready-$action"; then
    ${writeReceipt}
  fi
  count=$((count + 1))
  sleep 1
done
if [ -n "$cid" ] && [ -n "$old" ]; then
  switch_revision "$old"
  if ${docker} kill --signal ${reloadSignal} "$cid" >/dev/null 2>&1; then
    count=0
    while [ "$count" -lt 8 ]; do
      if probe "ready-${"$"}{old##*/}"; then
        rm -f "$root/pending"
        echo REASON=previous_revision_restored
        exit 65
      fi
      count=$((count + 1))
      sleep 1
    done
  fi
elif ${docker} compose -p "$project" -f "$root/current/compose.yml" down --timeout 10 >/dev/null 2>&1 &&
     [ -z "$(${docker} ps -aq --filter "label=com.docker.compose.project=$project")" ]; then
  rm -f "$root/current" "$root/pending"
  echo REASON=proxy_unhealthy
  exit 65
fi
echo REASON=outcome_mismatch; exit 68
`,
  };
  return withServiceSession(
    target,
    bastion,
    request,
    mutation ? 85_000 : 15_000,
    async (session) => {
      const result = await runShell(
        session.config,
        scriptHead + scripts[request.effect],
        session.deadline,
      );
      const markers = markerLines(result.stdout);
      if (
        result.exit === 0 &&
        !result.interrupted &&
        markers.get("DONE") === doneMarker
      )
        return clusterConfirmed(request, session.start);
      return failureFrom(result, session.start, mutation, markers);
    },
  );
}
