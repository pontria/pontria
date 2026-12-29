# Version Matrix

Installed versions are pinned in the manifests and the lockfile. References and licenses are recorded in the [dependency registry](docs/dependencies.md).

| Surface              | Versions                                                                                                                    | State                                 |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Runtime              | Node 26.15.1 (LTS), pnpm 12.29.0                                                                                            | Local and CI reference                |
| Build and scripts    | TypeScript 5.9.3, tsx 4.23.1, Turbo 2.11.17, Biome 2.6.12                                                                   | Installed and verified                |
| Web                  | Next 16.5.3, React and React DOM 19.3.1                                                                                     | Next build and start                  |
| API                  | Hono 4.13.28, @hono/zod-openapi 1.7.0, Zod 4.6.7                                                                            | Contract generation and validation    |
| Client               | openapi-typescript 7.13.0, openapi-fetch 0.17.0                                                                             | Generated client and integration test |
| Tests                | Vitest 5.1.2, Vite 8.4.6, Playwright 1.66.1, YAML 2.9.1                                                                     | Unit, integration, and browser suites |
| Persistence and auth | Prisma, @prisma/client and better-sqlite3 adapter 7.10.1, Better Auth 1.7.32                                                | SQLite, migrations, and sessions      |
| UI                   | Tailwind and @tailwindcss/postcss 4.3.5, Base UI 1.10.0, Coss `30e2d2bc4fdfa71087dd9d14cb309323023e7fd2`, shadcn CLI 4.24.1 | Panel theme and primitives            |
| Lab transport        | Debian 13.8, Debian OpenSSH `1:10.0p1-7+deb13u4`                                                                            | Laboratory SSH targets                |

## Engines

Digests and versions are in the [lab catalog](infra/lab/engine-candidates.yaml).

| Engine            | Version |
| ----------------- | ------- |
| PostgreSQL        | 18.7    |
| Patroni           | 5.0.0   |
| etcd              | 3.6.11  |
| Redis             | 8.4.10  |
| HAProxy           | 3.2.29  |
| PgBouncer         | 1.26.2  |
| Lab Docker Engine | 29.10.2 |

The development Control Plane uses the Debian OpenSSH client and publishes a single HTTP port. Laboratory tests load engine images into disposable Docker-in-Docker daemons.
