# Pontria Repository Guide

Read the [README](README.md), the guides under `docs/`, and the [project status](docs/status.md) before modifying the code.

## Development

- Run only one heavy command (installation, build, full suite) at a time, and prefer targeted validations per package and file.
- For broad commands, keep default parallelism limits and avoid `--parallel`.
- Use Node and pnpm at the versions in `VERSION_MATRIX.md` / `.nvmrc` / `packageManager`.

## Implementation Rules

- Strict TypeScript, Zod, and versioned resource contracts. Handle mutations with idempotency, generation, and persistent locks.
- Pin and track versions, licenses, and official sources in the [dependency registry](docs/dependencies.md).
- The worker uses OpenSSH and SFTP. Verify host keys, restrict operations to typed commands, and re-examine effects after every interruption before resuming a mutation. Keep secrets out of arguments, outputs, and examples.
- Clusters, proxies, and local monitoring remain self-contained. Keep default volumes. Reserve destructive tests and tests that require providers for authorized labs.
- Reuse pinned Coss UI primitives before adding new ones; record any new provenance or alternative in [docs/ui-registry.json](docs/ui-registry.json) and verify with `pnpm check:ui-registry`.
- Never use `compose down -v`, `prune`, or `initdb` on a non-empty volume.
- Do not commit secrets, `.env`, `.data/`, or local screenshots.
