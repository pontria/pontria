import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));

type ParsedVersion = {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
};

const versionPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

export function parseVersion(value: string): ParsedVersion {
  const match = versionPattern.exec(value);
  if (!match) throw new Error(`Invalid semantic version: ${value}`);
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  };
}

function formatVersion(version: ParsedVersion): string {
  const base = `${version.major}.${version.minor}.${version.patch}`;
  return version.prerelease ? `${base}-${version.prerelease}` : base;
}

function compareIdentifiers(left: string, right: string): number {
  const leftNumber = /^\d+$/.test(left);
  const rightNumber = /^\d+$/.test(right);
  if (leftNumber && rightNumber) return Number(left) - Number(right);
  if (leftNumber) return -1;
  if (rightNumber) return 1;
  return left.localeCompare(right);
}

export function compareVersions(left: string, right: string): number {
  const a = parseVersion(left);
  const b = parseVersion(right);
  for (const key of ["major", "minor", "patch"] as const) {
    if (a[key] !== b[key]) return a[key] - b[key];
  }
  if (a.prerelease === b.prerelease) return 0;
  if (!a.prerelease) return 1;
  if (!b.prerelease) return -1;
  const leftIds = a.prerelease.split(".");
  const rightIds = b.prerelease.split(".");
  const length = Math.max(leftIds.length, rightIds.length);
  for (let index = 0; index < length; index += 1) {
    const leftId = leftIds[index];
    const rightId = rightIds[index];
    if (leftId === undefined) return -1;
    if (rightId === undefined) return 1;
    const comparison = compareIdentifiers(leftId, rightId);
    if (comparison !== 0) return comparison;
  }
  return 0;
}

function parsePrerelease(
  value: string,
): { channel: string; number: number } | null {
  const match = /^([A-Za-z]+)\.(\d+)$/.exec(value);
  if (!match) return null;
  return { channel: match[1] ?? "", number: Number(match[2]) };
}

export function nextVersion(current: string, request: string): string {
  const parsed = parseVersion(current);
  const cleaned = request.trim().replace(/^v/, "");
  if (/^\d/.test(cleaned)) {
    const explicit = parseVersion(cleaned);
    if (compareVersions(formatVersion(explicit), current) <= 0) {
      throw new Error(
        `Requested version ${cleaned} must be greater than current version ${current}.`,
      );
    }
    return formatVersion(explicit);
  }
  const base = `${parsed.major}.${parsed.minor}.${parsed.patch}`;
  switch (cleaned) {
    case "alpha":
    case "beta":
    case "rc": {
      if (!parsed.prerelease) {
        return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}-${cleaned}.1`;
      }
      const currentPrerelease = parsePrerelease(parsed.prerelease);
      if (currentPrerelease?.channel === cleaned) {
        return `${base}-${cleaned}.${currentPrerelease.number + 1}`;
      }
      return `${base}-${cleaned}.1`;
    }
    case "stable":
    case "release":
      if (!parsed.prerelease) {
        throw new Error(
          `Version ${current} is already stable; use patch, minor, major or an explicit version.`,
        );
      }
      return base;
    case "patch":
      return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
    case "minor":
      return `${parsed.major}.${parsed.minor + 1}.0`;
    case "major":
      return `${parsed.major + 1}.0.0`;
    default:
      throw new Error(
        `Unknown release request "${request}". Use alpha, beta, rc, stable, patch, minor, major or an explicit version.`,
      );
  }
}

type ChangeGroup = "Added" | "Changed" | "Removed" | "Fixed" | "Security";

const groupOrder: ChangeGroup[] = [
  "Added",
  "Changed",
  "Removed",
  "Fixed",
  "Security",
];

const typeGroups: Record<string, ChangeGroup | null> = {
  feat: "Added",
  security: "Security",
  fix: "Fixed",
  perf: "Changed",
  refactor: "Changed",
  revert: "Fixed",
  docs: null,
  chore: null,
  test: null,
  build: null,
  ci: null,
  style: null,
};

const conventionalSubject =
  /^(?:[^\p{L}\p{N}]+\s*)?([a-z]+)(?:\([^)]*\))?!?:\s*(.+)$/iu;

function cleanSubject(subject: string): string {
  const match = conventionalSubject.exec(subject.trim());
  if (match) return (match[2] ?? "").trim();
  return subject.trim().replace(/^[^\p{L}\p{N}]+\s*/u, "");
}

function classifySubject(
  subject: string,
): { group: ChangeGroup; text: string } | null {
  const match = conventionalSubject.exec(subject.trim());
  if (!match) {
    return { group: "Changed", text: cleanSubject(subject) };
  }
  const type = (match[1] ?? "").toLowerCase();
  const text = (match[2] ?? "").trim();
  const group = typeGroups[type];
  if (group === undefined) return { group: "Changed", text };
  if (group === null) return null;
  return { group, text };
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function buildChangelogSection(
  version: string,
  date: string,
  commitSubjects: string[],
): string {
  const entries = commitSubjects
    .map(classifySubject)
    .filter((entry): entry is { group: ChangeGroup; text: string } =>
      Boolean(entry),
    );
  const usable =
    entries.length > 0
      ? entries
      : commitSubjects.map((subject) => ({
          group: "Changed" as const,
          text: cleanSubject(subject),
        }));
  const grouped = new Map<ChangeGroup, string[]>();
  for (const entry of usable) {
    if (!entry.text) continue;
    const items = grouped.get(entry.group) ?? [];
    items.push(`- ${capitalize(entry.text)}`);
    grouped.set(entry.group, items);
  }
  const blocks = groupOrder
    .filter((group) => (grouped.get(group)?.length ?? 0) > 0)
    .map((group) => {
      const items = grouped.get(group) ?? [];
      return `### ${group}\n\n${items.join("\n")}\n`;
    });
  if (blocks.length === 0) {
    blocks.push("### Changed\n\n- Describe the user-visible changes.\n");
  }
  return `## [${version}] - ${date}\n\n${blocks.join("\n")}`;
}

export function insertChangelogSection(
  changelog: string,
  version: string,
  section: string,
): string {
  if (changelog.includes(`## [${version}]`)) {
    throw new Error(`CHANGELOG.md already contains version ${version}.`);
  }
  const sectionWithoutTrailing = section.trimEnd();
  const firstEntry = changelog.indexOf("\n## [");
  if (firstEntry === -1) {
    return `${changelog.trimEnd()}\n\n${sectionWithoutTrailing}\n`;
  }
  const before = changelog.slice(0, firstEntry);
  const after = changelog.slice(firstEntry + 1);
  return `${before}\n${sectionWithoutTrailing}\n\n${after}`;
}

export function updatePackageJson(
  raw: string,
  current: string,
  next: string,
): string {
  const parsed = JSON.parse(raw) as { version?: unknown };
  if (parsed.version !== current) {
    throw new Error(
      `package.json version (${String(parsed.version)}) does not match ${current}.`,
    );
  }
  parsed.version = next;
  return `${JSON.stringify(parsed, null, 2)}\n`;
}

export function updateReadme(
  readme: string,
  current: string,
  next: string,
): string {
  const badge =
    /<img src="https:\/\/img\.shields\.io\/badge\/version-[^"]+" alt="Version [^"]+" \/>/;
  if (!badge.test(readme)) {
    throw new Error("README.md version badge was not found.");
  }
  const escaped = next.replaceAll("-", "--");
  let updated = readme.replace(
    badge,
    `<img src="https://img.shields.io/badge/version-${escaped}-f59e0b" alt="Version ${next}" />`,
  );
  updated = updated.replace(
    /^(> \*\*Public alpha \()(`[^`]+`)(\)\*\*)/m,
    `$1\`${next}\`$3`,
  );
  if (updated === readme && !readme.includes(current)) {
    throw new Error("README.md did not reference the current version.");
  }
  return updated;
}

export function updateStatus(status: string, next: string): string {
  const pattern = /^Version: \*\*[^*]+\*\*/m;
  if (!pattern.test(status)) {
    throw new Error("docs/status.md version line was not found.");
  }
  return status.replace(pattern, `Version: **${next}**`);
}

export function replaceImageVersion(
  contents: string,
  current: string,
  next: string,
): string {
  return contents.replaceAll(
    `ghcr.io/pontria/pontria:${current}`,
    `ghcr.io/pontria/pontria:${next}`,
  );
}

function git(args: string[]): string {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || "").trim();
    throw new Error(
      `git ${args.join(" ")} failed${detail ? `: ${detail}` : ""}`,
    );
  }
  return result.stdout.trim();
}

function lastVersionTag(): string | null {
  const result = spawnSync(
    "git",
    ["describe", "--tags", "--abbrev=0", "--match", "v*"],
    { cwd: root, encoding: "utf8" },
  );
  if (result.status !== 0) return null;
  const tag = result.stdout.trim();
  return tag || null;
}

function tagExists(tag: string): boolean {
  const result = spawnSync(
    "git",
    ["rev-parse", "-q", "--verify", `refs/tags/${tag}`],
    {
      cwd: root,
      stdio: "ignore",
    },
  );
  return result.status === 0;
}

function editSection(version: string, section: string): string {
  const editor = process.env.GIT_EDITOR || process.env.EDITOR || "vi";
  const directory = mkdtempSync(join(tmpdir(), "pontria-release-"));
  const file = join(directory, "changelog-section.md");
  writeFileSync(file, section);
  try {
    const result = spawnSync("sh", ["-c", `${editor} "$1"`, "sh", file], {
      cwd: root,
      stdio: "inherit",
    });
    if (result.status !== 0) {
      throw new Error(
        `Editor (${editor}) exited with status ${result.status}.`,
      );
    }
    const edited = readFileSync(file, "utf8").trim();
    if (!edited.startsWith(`## [${version}]`)) {
      throw new Error(
        `Edited changelog section must start with "## [${version}]".`,
      );
    }
    return `${edited}\n`;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

type Options = {
  request: string;
  dryRun: boolean;
  edit: boolean;
  push: boolean;
  allowAnyBranch: boolean;
};

function parseArgs(argv: string[]): Options {
  const options: Options = {
    request: "",
    dryRun: false,
    edit: false,
    push: false,
    allowAnyBranch: false,
  };
  for (const arg of argv) {
    switch (arg) {
      case "--dry-run":
        options.dryRun = true;
        break;
      case "--edit":
        options.edit = true;
        break;
      case "--push":
        options.push = true;
        break;
      case "--allow-any-branch":
        options.allowAnyBranch = true;
        break;
      default:
        if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}`);
        if (options.request) throw new Error(`Unexpected argument: ${arg}`);
        options.request = arg;
    }
  }
  if (!options.request) {
    throw new Error(
      "Usage: pnpm release:prepare <alpha|beta|rc|stable|patch|minor|major|X.Y.Z[-pre]> [--dry-run] [--edit] [--push] [--allow-any-branch]",
    );
  }
  return options;
}

function read(path: string): string {
  return readFileSync(join(root, path), "utf8");
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const rawPackage = read("package.json");
  const parsedPackage = JSON.parse(rawPackage) as { version?: string };
  if (!parsedPackage.version) throw new Error("package.json has no version.");
  const current = parsedPackage.version;
  const next = nextVersion(current, options.request);
  const tag = `v${next}`;
  const branch = git(["branch", "--show-current"]);
  const isPrerelease = parseVersion(next).prerelease !== null;
  const expectedBranch = isPrerelease ? "dev" : "main";
  if (!options.allowAnyBranch && branch !== expectedBranch) {
    throw new Error(
      `Version ${next} should be prepared from ${expectedBranch} (current branch: ${branch || "detached HEAD"}). Use --allow-any-branch to override.`,
    );
  }
  if (tagExists(tag)) throw new Error(`Tag ${tag} already exists.`);

  const previousTag = lastVersionTag();
  const range = previousTag ? `${previousTag}..HEAD` : "HEAD";
  const subjects = git(["log", range, "--no-merges", "--format=%s"])
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (subjects.length === 0) {
    throw new Error(
      `No commits found since ${previousTag ?? "the repository root"}.`,
    );
  }
  const date = new Date().toISOString().slice(0, 10);
  let section = buildChangelogSection(next, date, subjects);

  if (options.dryRun) {
    console.log(`Current version: ${current}`);
    console.log(`Next version:    ${next}`);
    console.log(`Git tag:         ${tag}`);
    console.log(
      `Branch:          ${branch || "(detached)"}${options.allowAnyBranch ? "" : ` (expected: ${expectedBranch})`}`,
    );
    console.log(`Commits since ${previousTag ?? "root"}: ${subjects.length}`);
    console.log("");
    console.log(section);
    return;
  }

  if (git(["status", "--porcelain"])) {
    throw new Error("Working tree must be clean before preparing a release.");
  }
  if (options.edit) section = editSection(next, section);

  const updates: Array<{ path: string; content: string }> = [];
  updates.push({
    path: "package.json",
    content: updatePackageJson(rawPackage, current, next),
  });
  updates.push({
    path: "CHANGELOG.md",
    content: insertChangelogSection(read("CHANGELOG.md"), next, section),
  });
  updates.push({
    path: "README.md",
    content: updateReadme(read("README.md"), current, next),
  });
  updates.push({
    path: "docs/status.md",
    content: updateStatus(read("docs/status.md"), next),
  });
  for (const path of [
    "infra/release/compose.yaml",
    "infra/release/release.env.example",
  ]) {
    const original = read(path);
    const content = replaceImageVersion(original, current, next);
    if (content !== original) updates.push({ path, content });
  }

  const changedPaths: string[] = [];
  for (const update of updates) {
    if (read(update.path) === update.content) continue;
    writeFileSync(join(root, update.path), update.content);
    changedPaths.push(update.path);
  }
  if (changedPaths.length === 0) {
    throw new Error("No files were changed while preparing the release.");
  }

  git(["add", "--", ...changedPaths]);
  git(["commit", "-m", `🛠️ chore: prepare ${tag}`]);
  git(["tag", "-a", tag, "-m", `Pontria ${tag}`]);
  console.log(`Prepared ${tag} on ${branch}.`);
  console.log(`Changed files: ${changedPaths.join(", ")}`);
  if (options.push) {
    git(["push", "origin", branch]);
    git(["push", "origin", tag]);
    console.log(
      `Pushed ${branch} and ${tag}; the Release workflow will build and publish the image.`,
    );
  } else {
    console.log(
      "Next step (pushes the commit and triggers the Release workflow):",
    );
    console.log(`  git push origin ${branch} && git push origin ${tag}`);
  }
}

const isMain =
  process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  main().catch((error: unknown) => {
    console.error(
      `Release preparation failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  });
}
