## Summary

<!-- Briefly describe what this pull request changes and why. -->

Closes #

## Type of change

- [ ] Bug fix
- [ ] New feature
- [ ] Refactor or performance improvement
- [ ] Documentation
- [ ] Tests or tooling / CI
- [ ] Dependencies or images

## Changes

<!-- Concise list of important changes, especially contracts, Prisma schema, migrations, UI or workflows. -->

## Verification

- [ ] `pnpm lint`
- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] `pnpm test:integration`
- [ ] `pnpm check:contracts` (and `pnpm generate:contracts` if contracts changed)
- [ ] `pnpm check:ui-registry` (if the interface changed)
- [ ] `pnpm build`
- [ ] Relevant Docker or browser scenarios (`pnpm test:docker:*`, `pnpm test:e2e`, `pnpm test:ssh`)

## Risks, migrations and rollback

<!-- Describe database migrations, operational impact, known risks and the rollback procedure. -->

## Screenshots

<!-- For visual changes: light/dark or mobile screens, without sensitive data. -->

## Checklist

- [ ] Commits follow Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
- [ ] No secrets, `.env`, `.data/` or local screenshots are included in this pull request.
- [ ] Mutations use idempotent plans and persistent locks, and never leak secrets into logs or the API.
- [ ] Documentation and changelog are updated when needed.
- [ ] Added or updated tests cover the changed behavior.
