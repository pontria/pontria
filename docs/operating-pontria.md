# Operate Pontria

Installation guides: [Docker Compose](deployment.md) and [Coolify](deploy-coolify.md).

## Back up the Control Plane

The named volume is kept by default; never delete or recreate `/data` to "fix" a startup. For a consistent Control Plane backup, use the backup API or `node infra/control-plane/backup.mjs` to a new file, then extract the file out of the container. Back up the master key separately.

## Upgrade and recover

- **Upgrade**: deploy the image with the validated tag/digest, keep the same volume and the same secrets. Additive migrations run under a lock on startup and readiness must return to green. An application rollback is safe only if the schema remains compatible; otherwise restore a Control Plane backup into an isolated **new** instance with the master key, then reconcile stale jobs/plans before resuming.
- **Workload autonomy**: PostgreSQL/Redis/etcd data remain outside the Control Plane container and continue if the panel stops; the local pgBackRest timer keeps running PostgreSQL backups. The worker resumes in observation mode before any mutation and uncertain remote steps remain blocked until inspection.
- **Uninstall**: stop the container, export the redacted inventory, revoke the authorized SSH keys on each host and verify their revocation; preserve clusters, volumes and backups. Never delete data volumes by default.
- **Troubleshooting**: check private DNS/routing from the container (`ssh`, `curl`), NTP and certificates, Docker firewall (`DOCKER-USER`), ports, `known_hosts`/fingerprints, redacted logs, and `/api/v1/health/live` vs `/api/v1/health/ready`.

## Image and container

- `infra/control-plane/Dockerfile` is multi-stage: dependencies installed with `pnpm install --frozen-lockfile`, Prisma and Next.js clients built in a dedicated stage, minimal runtime without a compiler or Python. The Node base image is pinned by SHA-256 digest.
- The runtime runs as the non-root `node` user (UID 1000) under `tini`; `supervisor.mjs` supervises Next.js and the worker. A single HTTP port (`3000`) is exposed and a single persistent volume `/data` is required: SQLite database, keys and encrypted secrets, local backups. No host Docker socket or external database is mounted.
- The tools present in the image are `openssh-client`, `sftp`, `openssl`, `flock` (`util-linux`) and `curl`. The OCI healthcheck queries `/api/v1/health/ready`.
- The build accepts `--build-arg VERSION=...` and `--build-arg VCS_REF=...`, recorded in the OCI labels (`org.opencontainers.image.*`).

## Release and publication

Prepare a release from a clean worktree with `pnpm release:prepare`:

```sh
pnpm release:prepare alpha            # on dev: 0.1.0-alpha.1 -> 0.1.0-alpha.2
pnpm release:prepare beta             # on dev: 0.1.0-alpha.2 -> 0.1.0-beta.1
pnpm release:prepare stable           # on main: 0.1.0-beta.1 -> 0.1.0
pnpm release:prepare patch            # on main: 0.1.0 -> 0.1.1 (also minor, major)
pnpm release:prepare 0.2.0-alpha.1    # explicit version
```

Useful options: `--dry-run` prints the computed version, tag and generated notes without writing; `--edit` opens the generated `CHANGELOG.md` section in `$GIT_EDITOR`/`$EDITOR` before committing; `--push` pushes the branch and tag; `--allow-any-branch` skips the default `dev` (prerelease) / `main` (stable) branch check.

The script derives the next SemVer version, updates `package.json`, `CHANGELOG.md` (grouping commits since the previous `v*` tag by Conventional Commit type), the README badge, `docs/status.md`, and the default release image references, then commits `chore: prepare v<version>` and creates the annotated `v<version>` tag. Without `--push`, it prints the two `git push` commands to run. It then leaves the image build, signature and GitHub Release to the workflow.

Each `v*` tag triggers the `.github/workflows/release.yml` workflow (also runnable manually with a tag): it checks that the tag matches the version in `package.json` and that `CHANGELOG.md` contains the matching section, builds the multi-arch image (`linux/amd64`, `linux/arm64`), publishes it to GHCR (`ghcr.io/pontria/pontria`) with semantic tags and digest, attaches Buildx provenance and SBOM, signs the digest with `cosign` in keyless mode, then creates the GitHub Release from `CHANGELOG.md`.

For a locally built candidate, `scripts/release.sh <version>` builds the image with OCI metadata and writes a manifest to `artifacts/release-<version>/`. It attempts `syft` (CycloneDX SBOM) and `cosign` (signature); if these tools or keys are missing, it reports this explicitly without claiming that an SBOM or signature was produced.
