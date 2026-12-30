import { describe, expect, it } from "vitest";
import {
  buildChangelogSection,
  insertChangelogSection,
  nextVersion,
  updateReadme,
  updateStatus,
} from "../../scripts/release.js";

describe("release version planning", () => {
  it("increments prerelease channels and promotes to stable", () => {
    expect(nextVersion("0.1.0-alpha.1", "alpha")).toBe("0.1.0-alpha.2");
    expect(nextVersion("0.1.0-alpha.2", "beta")).toBe("0.1.0-beta.1");
    expect(nextVersion("0.1.0-beta.1", "beta")).toBe("0.1.0-beta.2");
    expect(nextVersion("0.1.0-rc.1", "stable")).toBe("0.1.0");
    expect(nextVersion("0.1.0-alpha.1", "stable")).toBe("0.1.0");
  });

  it("increments stable components and explicit versions", () => {
    expect(nextVersion("0.1.0", "patch")).toBe("0.1.1");
    expect(nextVersion("0.1.0", "minor")).toBe("0.2.0");
    expect(nextVersion("0.1.0", "major")).toBe("1.0.0");
    expect(nextVersion("0.1.0-alpha.1", "patch")).toBe("0.1.1");
    expect(nextVersion("0.1.0", "0.2.0-alpha.1")).toBe("0.2.0-alpha.1");
    expect(nextVersion("0.1.0", "v0.2.0")).toBe("0.2.0");
  });

  it("rejects invalid releases", () => {
    expect(() => nextVersion("0.1.0", "stable")).toThrow(/already stable/);
    expect(() => nextVersion("0.1.0", "0.1.0")).toThrow(/greater than/);
    expect(() => nextVersion("0.1.0", "unknown")).toThrow(/Unknown/);
  });
});

describe("release changelog generation", () => {
  it("groups conventional commits and ignores chores", () => {
    const section = buildChangelogSection("0.1.0-alpha.2", "2026-12-30", [
      "🛠️ fix: clarify setup token and origin",
      "✨ feat(setup): add guided configuration",
      "📝 docs: update deployment guide",
      "🛠️ chore: prepare v0.1.0-alpha.2",
      "🔒 security: pin SSH host keys",
    ]);
    expect(section).toContain("## [0.1.0-alpha.2] - 2026-12-30");
    expect(section).toContain("### Added\n\n- Add guided configuration");
    expect(section).toContain("### Fixed\n\n- Clarify setup token and origin");
    expect(section).toContain("### Security\n\n- Pin SSH host keys");
    expect(section).not.toContain("deployment guide");
    expect(section).not.toContain("prepare v0.1.0-alpha.2");
  });

  it("falls back to listing commits when only chores exist", () => {
    const section = buildChangelogSection("0.1.0-alpha.2", "2026-12-30", [
      "📝 docs: update deployment guide",
    ]);
    expect(section).toContain("### Changed");
    expect(section).toContain("- Update deployment guide");
  });

  it("inserts the section before older releases", () => {
    const changelog =
      "# Changelog\n\nHeader text.\n\n## [0.1.0-alpha.1] - 2026-12-29\n\nOld notes.\n";
    const updated = insertChangelogSection(
      changelog,
      "0.1.0-alpha.2",
      "## [0.1.0-alpha.2] - 2026-12-30\n\n### Fixed\n\n- Something\n",
    );
    expect(updated).toBe(
      "# Changelog\n\nHeader text.\n\n## [0.1.0-alpha.2] - 2026-12-30\n\n### Fixed\n\n- Something\n\n## [0.1.0-alpha.1] - 2026-12-29\n\nOld notes.\n",
    );
  });

  it("rejects duplicate changelog versions", () => {
    expect(() =>
      insertChangelogSection(
        "## [0.1.0] - 2026-12-30\n",
        "0.1.0",
        "## [0.1.0] - 2026-12-30\n",
      ),
    ).toThrow(/already contains/);
  });
});

describe("release metadata updates", () => {
  it("updates the README badge and public alpha note", () => {
    const readme =
      '  <img src="https://img.shields.io/badge/version-0.1.0--alpha.1-f59e0b" alt="Version 0.1.0-alpha.1" />\n> **Public alpha (`0.1.0-alpha.1`)**: note\n';
    const updated = updateReadme(readme, "0.1.0-alpha.1", "0.1.0-beta.1");
    expect(updated).toContain(
      'src="https://img.shields.io/badge/version-0.1.0--beta.1-f59e0b" alt="Version 0.1.0-beta.1"',
    );
    expect(updated).toContain("> **Public alpha (`0.1.0-beta.1`)**");
  });

  it("updates the status version line", () => {
    expect(
      updateStatus("Version: **0.1.0-alpha.1** (first public alpha).", "0.2.0"),
    ).toBe("Version: **0.2.0** (first public alpha).");
  });
});
