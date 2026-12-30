# Contributing to Pontria

Thank you for your interest in the project. Contributions are welcome: bug fixes, documentation, translations, tests, and new features bounded by existing contracts.

## Prerequisites

- Node and pnpm at the versions in [VERSION_MATRIX.md](VERSION_MATRIX.md) (see `.nvmrc` and `packageManager`)
- Docker for the VPS lab, SSH tests, and disposable integration scenarios

```sh
pnpm install --frozen-lockfile
pnpm dx
pnpm dev
```

Local demo account: `dev@pontria.test` / `pontria-dev-local` at http://127.0.0.1:3000.

For three persistent SSH VPSs: `pnpm lab:up` (details in [docs/lab-vps.md](docs/lab-vps.md)).

## Quality

Avoid running several heavy commands (build, installation, full suites) in parallel on the same machine.

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm check:contracts
pnpm check:ui-registry
pnpm build
```

OpenAPI contracts are regenerated with `pnpm generate:contracts`; CI fails if generated files do not match the schemas.

## Disposable Docker Scenarios

These scenarios create their own temporary networks, volumes, and containers and do not touch the persistent lab volumes.

```sh
pnpm lab:build
HA_AUTH_IMAGE=pontria:local pnpm test:docker:auth
docker build -t ha-manager:ssh-lab infra/lab/ssh
pnpm test:docker:ssh
docker build -f infra/lab/orchestration/Dockerfile -t ha-manager:orchestration-lab infra/lab/orchestration
docker build -f infra/lab/orchestration/stateless.Dockerfile -t ha-manager-lab-stateless:1 infra/lab/orchestration
HA_DEPLOY_IMAGE=pontria:local pnpm test:docker:deploy
docker build -f infra/lab/postgres/patroni/Dockerfile -t ha-manager:lab-patroni infra/lab/postgres/patroni
HA_POSTGRES_IMAGE=pontria:local pnpm test:docker:postgres
HA_REDIS_IMAGE=pontria:local pnpm test:docker:redis
HA_ACCESS_IMAGE=pontria:local pnpm test:docker:access
```

Screenshots produced by browser scenarios are written under `test-results/screenshots/` (ignored by Git).

## Development Rules

- Strict TypeScript, Zod validation, and versioned resource contracts (`packages/contracts`).
- Every mutation goes through an idempotent plan, a verified generation, and persistent locks; an uncertain remote step is inspected before resuming.
- The worker uses only OpenSSH, SFTP, and typed commands. Secrets must never appear in arguments, logs, plans, or API responses.
- Clusters, proxies, and local monitoring remain self-contained. Default volumes are kept; never run `docker compose down -v`, `prune`, or `initdb` on a non-empty volume.
- Prisma migrations are additive and accompanied by their tests.
- To change the interface, reuse pinned Coss primitives; if no equivalent exists, check Coss Particles then shadcn and record the provenance in [docs/ui-registry.json](docs/ui-registry.json) before running `pnpm check:ui-registry`.

## Pull Requests

1. Create a short, focused branch.
2. Add or update the relevant tests and documentation.
3. Verify `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm check:contracts`, `pnpm check:ui-registry`, and the relevant scenarios.
4. Describe the changed behavior, risks, and any migrations.

Commits ideally follow the Conventional Commits format (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).

## Releases

Releases are prepared from a clean worktree with `pnpm release:prepare <alpha|beta|rc|stable|patch|minor|major|version>`. Prereleases are prepared from `dev`, stable releases from `main` after merging `dev`. The script updates the version references, generates the `CHANGELOG.md` section from commits since the previous tag, commits and creates the annotated tag; add `--dry-run`, `--edit` or `--push` as needed. Pushing the `v*` tag triggers the Release workflow. See [docs/operating-pontria.md](docs/operating-pontria.md#release-and-publication).

## Secrets and Local Data

Do not commit `.env`, keys, `.data/` databases, or files in `test-results/`. Configuration examples remain in `.env.example`.

## Reporting a Vulnerability

Do not open a public issue for a vulnerability: follow [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contribution will be published under the Apache License 2.0, in accordance with the [LICENSE](LICENSE) file.
