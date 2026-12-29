# Deployment and operations

## Image and container

- `infra/control-plane/Dockerfile` is multi-stage: dependencies installed with `pnpm install --frozen-lockfile`, Prisma and Next.js clients built in a dedicated stage, minimal runtime without a compiler or Python. The Node base image is pinned by SHA-256 digest.
- The runtime runs as the non-root `node` user (UID 1000) under `tini`; `supervisor.mjs` supervises Next.js and the worker. A single HTTP port (`3000`) is exposed and a single persistent volume `/data` is required: SQLite database, keys and encrypted secrets, local backups. No host Docker socket or external database is mounted.
- The tools present in the image are `openssh-client`, `sftp`, `openssl`, `flock` (`util-linux`) and `curl`. The OCI healthcheck queries `/api/v1/health/ready`.
- The build accepts `--build-arg VERSION=...` and `--build-arg VCS_REF=...`, recorded in the OCI labels (`org.opencontainers.image.*`).

## Variables and secrets

Copy `infra/release/release.env.example` to a private file and inject secrets outside the image:

- `BETTER_AUTH_URL=https://<domain>`: exact public origin, in HTTPS behind a reverse proxy;
- `BETTER_AUTH_SECRET`: at least 32 random bytes, or the `_FILE` variant;
- `HA_MASTER_KEY`: 32 random bytes in base64, or `HA_MASTER_KEY_FILE`, to be kept **separately** from `/data` and backups;
- `HA_BOOTSTRAP_TOKEN`: only for the first installation, to be removed afterwards;
- `PORT=3000` and `DATABASE_URL=file:/data/ha-manager.sqlite`: image defaults.

## Standalone Docker

```sh
cp infra/release/release.env.example .env.release
# fill in the secrets and BETTER_AUTH_URL, then:
docker compose -f infra/release/compose.yaml --env-file .env.release up -d
curl -fsS http://127.0.0.1:3000/api/v1/health/ready
```

The named volume is kept by default; never delete or recreate `/data` to "fix" a startup. For a consistent Control Plane backup, use the backup API or `node infra/control-plane/backup.mjs` to a new file, then extract the file out of the container. Back up the master key separately.

## Reverse proxy and containerized platforms

For a deployment behind a reverse proxy or a containerized platform:

- use the Docker image as the single resource (no arbitrary Compose file on the platform side);
- expose the internal port `3000` and set `BETTER_AUTH_URL` to the public HTTPS domain;
- inject `BETTER_AUTH_SECRET` and `HA_MASTER_KEY` as platform secrets;
- mount a persistent volume on `/data`;
- use the `/api/v1/health/ready` healthcheck;
- preserve the origin and headers on the proxy side, with a timeout suited to SSE streams and browser reconnection;
- do not mount the host Docker socket.

Behavior may vary depending on the reverse proxy; check authentication, secure cookies and real-time supervision after installation.

## Upgrade, restore and operations

- **Upgrade**: deploy the image with the validated tag/digest, keep the same volume and the same secrets. Additive migrations run under a lock on startup and readiness must return to green. An application rollback is safe only if the schema remains compatible; otherwise restore a Control Plane backup into an isolated **new** instance with the master key, then reconcile stale jobs/plans before resuming.
- **Workload autonomy**: PostgreSQL/Redis/etcd data remain outside the Control Plane container and continue if the panel stops; the local pgBackRest timer keeps running PostgreSQL backups. The worker resumes in observation mode before any mutation and uncertain remote steps remain blocked until inspection.
- **Uninstall**: stop the container, export the redacted inventory, revoke the authorized SSH keys on each host and verify their revocation; preserve clusters, volumes and backups. Never delete data volumes by default.
- **Troubleshooting**: check private DNS/routing from the container (`ssh`, `curl`), NTP and certificates, Docker firewall (`DOCKER-USER`), ports, `known_hosts`/fingerprints, redacted logs, and `/api/v1/health/live` vs `/api/v1/health/ready`.

## Release and publication

Each `v*` tag triggers the `.github/workflows/release.yml` workflow (also runnable manually with a tag): it checks that the tag matches the version in `package.json`, builds the multi-arch image (`linux/amd64`, `linux/arm64`), publishes it to GHCR (`ghcr.io/pontria/pontria`) with semantic tags and digest, attaches Buildx provenance and SBOM, signs the digest with `cosign` in keyless mode, then creates the GitHub Release from `CHANGELOG.md`.

For a locally built candidate, `scripts/release.sh <version>` builds the image with OCI metadata and writes a manifest to `artifacts/release-<version>/`. It attempts `syft` (CycloneDX SBOM) and `cosign` (signature); if these tools or keys are missing, it reports this explicitly without claiming that an SBOM or signature was produced.

## Alpha limitations

The standalone mount verifies installation, upgrade, the `/data` volume, the non-root user, restart and authentication persistence. Reverse proxy (HTTPS/SSE), signing/SBOM and image publication scenarios must be validated for your environment.
