# Dependencies and licenses

Pontria is released under **Apache License 2.0**. Each direct dependency, container image and lab tool remains distributed under its own license; this registry summarizes the main sources and allows compatibility to be checked before distribution.

Exact npm package versions are pinned in the manifests and `pnpm-lock.yaml`, and summarized in [VERSION_MATRIX.md](../VERSION_MATRIX.md).

## Applications and internal libraries

| Package / surface                                                                                                                 | Role                                                                       | License                                                              |
| --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `apps/web` (@ha-manager/web)                                                                                                      | Next.js panel, Hono API, OpenAPI client                                    | Apache-2.0 (project)                                                 |
| `apps/worker`                                                                                                                     | OpenSSH/SFTP worker and plan execution                                     | Apache-2.0 (project)                                                 |
| `packages/contracts`, `packages/orchestration`, `packages/ssh-executor`, `packages/db`, `packages/auth`, `packages/notifications` | Zod contracts, planning, SSH transport, Prisma/SQLite, Better Auth, emails | Apache-2.0 (project)                                                 |
| `packages/ui`                                                                                                                     | Adapted Coss primitives and theme                                          | Apache-2.0 (project) + MIT (Coss UI, see `packages/ui/LICENSE.coss`) |

## Main npm dependencies

| Dependency                                           | Version         | License          | Source                                          |
| ---------------------------------------------------- | --------------- | ---------------- | ----------------------------------------------- |
| Node.js                                              | 26.15.1         | MIT              | https://nodejs.org/                             |
| pnpm                                                 | 12.29.0         | MIT              | https://pnpm.io/                                |
| Next.js                                              | 16.5.3          | MIT              | https://nextjs.org/                             |
| React / React DOM                                    | 19.3.1          | MIT              | https://react.dev/                              |
| Hono                                                 | 4.13.28         | MIT              | https://hono.dev/                               |
| `@hono/zod-openapi`                                  | 1.7.0           | MIT              | https://www.npmjs.com/package/@hono/zod-openapi |
| Zod                                                  | 4.6.7           | MIT              | https://zod.dev/                                |
| `openapi-typescript` / `openapi-fetch`               | 7.13.0 / 0.17.0 | MIT              | https://openapi-ts.dev/                         |
| Prisma / `@prisma/client`                            | 7.10.1          | Apache-2.0       | https://www.prisma.io/                          |
| `@prisma/adapter-better-sqlite3`                     | 7.10.1          | Apache-2.0       | https://www.prisma.io/                          |
| Better Auth                                          | 1.7.32          | MIT              | https://better-auth.com/                        |
| Tailwind CSS / `@tailwindcss/postcss`                | 4.3.5           | MIT              | https://tailwindcss.com/                        |
| Base UI                                              | 1.10.0          | MIT              | https://base-ui.com/                            |
| Coss UI (`30e2d2bc4fdfa71087dd9d14cb309323023e7fd2`) | —               | MIT              | https://github.com/cosscom/ui                   |
| `next-themes`                                        | 0.4.6           | MIT              | https://www.npmjs.com/package/next-themes       |
| `lucide-react`                                       | 0.577.0         | ISC              | https://lucide.dev/                             |
| TypeScript                                           | 5.9.3           | Apache-2.0       | https://www.typescriptlang.org/                 |
| tsx                                                  | 4.23.1          | MIT              | https://tsx.is/                                 |
| Turbo                                                | 2.11.17         | MIT              | https://turborepo.com/                          |
| Biome                                                | 2.6.12          | MIT / Apache-2.0 | https://biomejs.dev/                            |
| Vitest / Vite                                        | 5.1.2 / 8.4.6   | MIT              | https://vitest.dev/                             |
| Playwright                                           | 1.66.1          | Apache-2.0       | https://playwright.dev/                         |
| `@axe-core/playwright`                               | 4.11.1          | MPL-2.0          | https://github.com/dequelabs/axe-core-npm       |
| `pg` / `@types/pg`                                   | 8.23.1          | MIT              | https://node-postgres.com/                      |
| `@prisma/adapter-pg`                                 | 7.10.1          | Apache-2.0       | https://www.prisma.io/                          |
| yaml                                                 | 2.9.1           | ISC              | https://eemeli.org/yaml/                        |

The **Geist Sans** and **Geist Mono** fonts are loaded via `next/font/google` and self-hosted at build time under the SIL Open Font License 1.1.

## Infrastructure images and engines

Images are pinned by tag and digest in `infra/` (see also `infra/lab/engine-candidates.yaml` for the lab).

| Component                                 | Version                          | License                                        | Source                             |
| ----------------------------------------- | -------------------------------- | ---------------------------------------------- | ---------------------------------- |
| PostgreSQL                                | 18.7                             | PostgreSQL License                             | https://www.postgresql.org/        |
| Patroni (`ghcr.io/pontria/patroni:5.0.0`) | 5.0.0                            | MIT                                            | https://github.com/patroni/patroni |
| etcd                                      | 3.6.11                           | Apache-2.0                                     | https://etcd.io/                   |
| Redis                                     | 8.4.10                           | RSALv2 / SSPLv1 / AGPLv3 at your choice        | https://redis.io/legal/licenses/   |
| HAProxy                                   | 3.2.29                           | GPL-2.0-or-later with exceptions               | https://www.haproxy.org/           |
| PgBouncer                                 | 1.26.2 (edoburu/pgbouncer image) | ISC (and Alpine/PostgreSQL/OpenSSL components) | https://www.pgbouncer.org/         |
| pgBackRest                                | 2.60.2                           | MIT                                            | https://pgbackrest.org/            |
| Docker Engine / Compose (lab)             | 29.10.2                          | Apache-2.0                                     | https://www.docker.com/            |
| Debian (base image and lab)               | 13.8                             | DFSG (multiple free licenses)                  | https://www.debian.org/            |
| OpenSSH (client/server)                   | Debian 13 package                | BSD and third-party licenses                   | https://www.openssh.com/           |
| `motoserver/moto` (S3 lab only)           | latest                           | Apache-2.0                                     | https://github.com/getmoto/moto    |
| Resend API                                | external service                 | provider terms                                 | https://resend.com/docs/           |

Redis 8 is distributed under a triple license; the image used by clusters is pulled from Docker Hub and is not redistributed by Pontria. Check applicable obligations before any redistribution or hosted offering.

## Catalog of deployable tools

Each template in the catalog pins its image by tag and digest in `packages/contracts/src/templates.ts`; licenses and sources are recalled in the interface and in the contract.

| Template    | Pinned image                                                                                          | Version | License              | Source                                  |
| ----------- | ----------------------------------------------------------------------------------------------------- | ------- | -------------------- | --------------------------------------- |
| Uptime Kuma | `louislam/uptime-kuma:2.5.13@sha256:d4cc60d8f4f2b103425ae4206ddbb2f2cc8f01b3280c7b9f9b4f1a5dc9eb279e` | 2.5.13  | MIT                  | https://github.com/louislam/uptime-kuma |
| Adminer     | `adminer:6.3.4@sha256:fddec136d213b480afcd54831b7c52bf7a6eeb95540dc6f7690a5ac381367d4a`               | 6.3.4   | Apache-2.0 / GPL-2.0 | https://github.com/vrana/adminer        |
| pgAdmin 4   | `dpage/pgadmin4:9.20.0@sha256:be5b963a2c81bef2aef121e88d0258842b9594f096d83eb95ab6b11f071e1077`       | 9.20.0  | PostgreSQL           | https://www.pgadmin.org/                |
| pgweb       | `sosedoff/pgweb:0.17.0@sha256:a5256d416e2e8b92d69a4459058e3eca33a9f075d8325491644411d0bc3bd70b`       | 0.17.0  | MIT                  | https://github.com/sosedoff/pgweb       |
| Gotify      | `gotify/server:3.2.0@sha256:0d136716127ca81f2ffd451b9aaf98c3e9e335e50c0c16d5a49180b5a40468eb`         | 3.2.0   | MIT                  | https://github.com/gotify/server        |
| Databasus   | `databasus/databasus:v3.87.0@sha256:ac740ee7e6b90fa9c7237037132ed70c90b354a0291990027b8280ae00fce0e9` | 3.87.0  | Apache-2.0           | https://github.com/databasus/databasus  |

The logos of these tools in `apps/web/public/template-icons/` come from their official repositories and are used only to identify them in the gallery.

## Lab and CI tools

GitHub Actions workflows use actions pinned by SHA and scan images (`gitleaks`, `hadolint`, `shellcheck`, `trivy`) pinned by digest in `.github/workflows/ci.yml`. These tools are not required to run Pontria outside CI.

The Patroni image workflow uses [Docker Setup QEMU v4.4.0](https://github.com/docker/setup-qemu-action/tree/v4.4.0) (Apache-2.0) to build the ARM64 image on the AMD64 runner.
