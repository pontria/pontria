<p align="center">
  <img src="apps/web/app/icon.svg" alt="Pontria" width="96" />
</p>

<h1 align="center">Pontria</h1>

<p align="center">
  <strong>Open-source, self-hosted control plane</strong> for managing Linux servers, Docker services,<br />
  high-availability PostgreSQL clusters (Patroni + etcd) and Redis clusters (Sentinel).
</p>

<p align="center">
  <a href="../../actions/workflows/ci.yml"><img src="../../actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="../../actions/workflows/release.yml"><img src="../../actions/workflows/release.yml/badge.svg" alt="Release" /></a>
  <a href="../../actions/workflows/codeql.yml"><img src="../../actions/workflows/codeql.yml/badge.svg" alt="CodeQL" /></a>
  <img src="https://img.shields.io/badge/version-0.1.0--alpha.3-f59e0b" alt="Version 0.1.0-alpha.3" />
  <img src="https://img.shields.io/badge/status-public%20alpha-f59e0b" alt="Public alpha" />
  <img src="https://img.shields.io/badge/node-%5E26.15.1-339933?logo=node.js&amp;logoColor=white" alt="Node 26.15.1" />
  <img src="https://img.shields.io/badge/pnpm-12.29.0-f69220?logo=pnpm&amp;logoColor=white" alt="pnpm 12.29.0" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-blue" alt="Apache 2.0 License" /></a>
</p>

> [!WARNING]
> **Public alpha (`0.1.0-alpha.3`)**: Pontria is ready to discover and test the control plane, but it is not yet certified for critical production workloads. Read [project status and known limitations](docs/status.md) before any important use.

---

## Table of contents

- [What Pontria does](#what-pontria-does)
- [Architecture](#architecture)
- [Docker quick start](#docker-quick-start)
- [Local development](#local-development)
- [Configuration](#configuration)
- [Images, releases and signatures](#images-releases-and-signatures)
- [Three-VPS lab](#three-vps-lab)
- [Tests and quality](#tests-and-quality)
- [Tech stack](#tech-stack)
- [Documentation](#documentation)
- [Security](#security)
- [Contributing](#contributing)
- [License](#license)

## What Pontria does

Pontria brings server inventory, deployment, operations and monitoring together in a single console. Every mutation goes through a verifiable plan, explicit confirmations, persistent locks, post-interruption inspection and an audit log. Clusters, proxies and local PostgreSQL backups keep running if the panel goes down.

| Area                            | Features                                                                                                                                                                                                                                                  |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Inventory and SSH/SFTP**      | Add Linux servers, verify host fingerprints, run system diagnostics, install Docker/Compose when needed, rotate SSH keys, and view live CPU, memory and network usage.                                                                                    |
| **Docker orchestration**        | Reviewable plans, configuration fingerprints, idempotency, networks, stateless deployments, typed variables, AES-256-GCM encrypted secrets, and a catalog of six ready-to-deploy tools (Uptime Kuma, Adminer, pgAdmin 4, pgweb, Gotify, Databasus).       |
| **PostgreSQL HA**               | Three-node Patroni + etcd clusters, configurable asynchronous/synchronous/strict replication, controlled switchover, replica add/remove, databases, roles, grants, guarded SQL migrations and full removal.                                               |
| **Redis HA**                    | Sentinel clusters with TLS, primary/replica replication, dedicated ACLs, controlled failover, configuration and removal.                                                                                                                                  |
| **Access points and exposures** | HAProxy, PgBouncer, native Sentinel and private admin access; TCP, declarative Cloudflare LB and floating IP exposures with generated client guides (Prisma, `pg`, `psql`, `redis-cli`).                                                                  |
| **Backups and monitoring**      | pgBackRest policies and backups (local, S3-compatible or dual destination), Redis and SQLite backups; isolated restores with PostgreSQL PITR; metrics, deduplicated alerts, acknowledgements, silences, history and email notifications (SMTP or Resend). |
| **Lifecycle**                   | Read-only import of existing containers and volumes, etcd/Sentinel voter replacement, credential and PKI rotation, documented upgrades and restore procedures.                                                                                            |
| **Interface**                   | English (default) and French, light/dark/system themes, responsive from 360 px, keyboard navigation and verified contrast.                                                                                                                                |

## Architecture

```text
Pontria
├── apps/web        Next.js panel + Hono API (versioned OpenAPI)
├── apps/worker     OpenSSH/SFTP worker: plans, monitoring, backups, durable tasks
├── packages/       Zod contracts, Prisma/SQLite database, auth, orchestration, SSH, UI, notifications
├── infra/          Control Plane Docker image and disposable Docker labs
└── tests/          Unit, integration, browser and Docker scenario tests
```

The control plane runs as **a single container** with one persistent `/data` volume (SQLite database, encrypted secrets, local backups). The worker connects to hosts over **OpenSSH and SFTP**: no agent is installed on managed servers and no arbitrary shell command is accepted. Secrets are encrypted in the application vault (AES-256-GCM) and are never returned by the API.

Target server requirements: Linux with OpenSSH/SFTP and root or `sudo -n` access to install Docker/Compose.

## Docker quick start

The production image is built from the repository root or pulled from the repository's GHCR registry (see [Images, releases and signatures](#images-releases-and-signatures)).

```sh
git clone https://github.com/pontria/pontria.git pontria && cd pontria
cp infra/release/release.env.example .env.release
# Fill in BETTER_AUTH_URL, BETTER_AUTH_SECRET, HA_MASTER_KEY and HA_BOOTSTRAP_TOKEN,
# then set HA_MANAGER_IMAGE if needed.
docker compose --project-directory . -f infra/release/compose.yaml --env-file .env.release up -d
curl -fsS http://127.0.0.1:3000/api/v1/health/ready
```

To build the image locally and run a single container:

```sh
docker build -f infra/control-plane/Dockerfile -t pontria:local .
docker volume create pontria-data
docker run -d --name pontria --env-file .env.release \
  -p 127.0.0.1:3000:3000 \
  --mount type=volume,src=pontria-data,dst=/data \
  pontria:local
```

Open `http://127.0.0.1:3000`, create the first administrator account with the bootstrap token, then remove `HA_BOOTSTRAP_TOKEN` from the environment. For remote access, see the [standalone Docker Compose HTTPS guide](docs/deployment.md#configure-https) or the [Coolify template](docs/deploy-coolify.md), which gets the public HTTPS origin from Coolify and routes traffic to the internal port `3000`.

Expose Pontria only behind an HTTPS reverse proxy for remote access. The API and its OpenAPI documentation are served at `/api/v1` and `/api/v1/openapi.json`.

## Local development

Requirements: Node and pnpm at the versions listed in the [version matrix](VERSION_MATRIX.md) (with nvm, `nvm use` reads `.nvmrc`).

```sh
pnpm install --frozen-lockfile
pnpm dx
pnpm dev
```

`pnpm dx` generates the Prisma client, applies migrations, creates the demo account and loads sample data when the database is empty. `pnpm dev` starts Next.js and the worker with hot reload. Data stays in `.data/dev/`.

|           |                       |
| --------- | --------------------- |
| URL       | http://127.0.0.1:3000 |
| Email     | `dev@pontria.test`    |
| Password  | `pontria-dev-local`   |
| Workspace | Pontria Dev           |

`pnpm db:seed` fills an empty database and `pnpm dev:reset` recreates the demo dataset (stop `pnpm dev` before resetting). See the [development guide](docs/development.md).

## Configuration

| Variable             | Purpose                                                                                                                      |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `BETTER_AUTH_URL`    | Exact public origin of the panel, using HTTPS behind a reverse proxy.                                                        |
| `BETTER_AUTH_SECRET` | Session signing secret (at least 32 random bytes); `_FILE` variant supported.                                                |
| `HA_MASTER_KEY`      | Vault encryption master key (32 random bytes, base64); `_FILE` variant supported. Keep it separate from `/data` and backups. |
| `HA_BOOTSTRAP_TOKEN` | One-time token for initial setup; remove it afterwards.                                                                      |
| `PORT`               | Internal HTTP port (default `3000`).                                                                                         |
| `DATABASE_URL`       | Control Plane SQLite database (default `file:/data/ha-manager.sqlite`).                                                      |

Health endpoints: `/api/v1/health/live` (liveness) and `/api/v1/health/ready` (SQLite and worker readiness). Required persistent volume: `/data`.

## Images, releases and signatures

Prepare a release with `pnpm release:prepare <alpha|beta|rc|stable|patch|minor|major|version>` (add `--dry-run` to preview or `--edit` to review the generated notes). Pushing the resulting `v*` tag triggers the [Release](../../actions/workflows/release.yml) workflow, which also runs manually with an existing tag:

- builds `infra/control-plane/Dockerfile` for `linux/amd64` and `linux/arm64`;
- publishes semantic tags and the image digest to **GHCR** (`ghcr.io/pontria/pontria`);
- generates Buildx provenance attestations and SBOM;
- signs the digest with **cosign** in keyless (OIDC) mode;
- creates a **GitHub Release** from the matching [CHANGELOG.md](CHANGELOG.md) section.

Each release exposes the digest to pin in production:

```sh
docker pull ghcr.io/pontria/pontria@sha256:<digest>
```

For a local release candidate using `syft`/`cosign` when available: `scripts/release.sh <version>` (writes a manifest to `artifacts/release-<version>/`). Lab images are still built locally.

## Three-VPS lab

To exercise SSH, SFTP and Docker against real hosts, a Compose lab provides three persistent Docker-in-Docker VPS nodes and a panel:

```sh
pnpm lab:up
```

The lab panel listens on http://127.0.0.1:31574 with the same local account. `pnpm lab:down` stops containers without deleting volumes. Details: [VPS lab](docs/lab-vps.md).

## Tests and quality

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm check:contracts
pnpm check:ui-registry
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
pnpm test:ssh
```

Docker is required for disposable integration scenarios (`pnpm test:docker:*`) and the SSH test. Scenarios are described in [CONTRIBUTING.md](CONTRIBUTING.md). After changing contracts, run `pnpm generate:contracts`: CI fails if generated files do not match the schemas.

GitHub CI also runs secret scanning (`gitleaks`), dependency audit, `shellcheck`, `hadolint`, image scanning (`trivy`), Docker scenarios (auth, SSH, orchestration, PostgreSQL HA, Redis HA, access) and browser tests. The [CodeQL](../../actions/workflows/codeql.yml), [Dependency Review](../../actions/workflows/dependency-review.yml) and [Scorecard](../../actions/workflows/scorecard.yml) workflows complete the security and supply-chain checks.

## Tech stack

| Area                 | Technologies                                                                      |
| -------------------- | --------------------------------------------------------------------------------- |
| Panel                | Next.js 16, React 19, Tailwind CSS 4, Coss UI primitives, Base UI                 |
| API and contracts    | Hono, `@hono/zod-openapi`, Zod, versioned OpenAPI and generated TypeScript client |
| Persistence and auth | Prisma / SQLite, Better Auth, AES-256-GCM vault                                   |
| Worker               | Node.js, OpenSSH, SFTP, typed commands and durable tasks                          |
| Managed engines      | PostgreSQL 18, Patroni 5, etcd 3.6, Redis 8.4, HAProxy 3.2, PgBouncer 1.26        |
| Quality              | Strict TypeScript, Biome, Vitest, Playwright, Turbo                               |

Exact versions and licenses are recorded in [VERSION_MATRIX.md](VERSION_MATRIX.md) and [docs/dependencies.md](docs/dependencies.md).

## Documentation

- [Local development](docs/development.md)
- [Deploy with Docker Compose](docs/deployment.md)
- [Deploy on Coolify](docs/deploy-coolify.md)
- [Operate Pontria](docs/operating-pontria.md)
- [VPS lab](docs/lab-vps.md)
- [SSH inventory](docs/ssh-inventory.md)
- [Docker orchestration](docs/orchestration.md)
- [PostgreSQL HA](docs/postgres-ha.md) · [Redis HA](docs/redis-ha.md)
- [Access points](docs/access-points.md) · [PgBouncer chains](docs/pgbouncer-chains.md) · [Exposures and LB](docs/exposures.md)
- [Backups and monitoring](docs/operations-center.md) · [Lifecycle, import and rotations](docs/lifecycle.md)
- [Alpha status and limitations](docs/status.md)
- [Version matrix](VERSION_MATRIX.md) · [Dependency registry](docs/dependencies.md)
- [UI component registry](docs/ui-registry.md) · [Design system](DESIGN.md)
- [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)

## Security

Pontria handles SSH access, cluster credentials and infrastructure operations. Never report a vulnerability in a public issue: follow [SECURITY.md](SECURITY.md) and use the repository's GitHub Security Advisories. Secrets stay out of plans, logs and API responses; the external master key is required to recover the Control Plane.

## Contributing

Contributions are welcome: fixes, documentation, translations, tests and features within the existing contracts. Read [CONTRIBUTING.md](CONTRIBUTING.md), open an issue using the available templates, or submit a pull request using the repository template. Commits should follow Conventional Commits where possible (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).

## License

Pontria is distributed under **Apache License 2.0**. See [LICENSE](LICENSE) and [NOTICE](NOTICE). UI components adapted from Coss UI remain under their MIT license (`packages/ui/LICENSE.coss`) and other dependencies remain under their respective licenses, documented in [docs/dependencies.md](docs/dependencies.md).
