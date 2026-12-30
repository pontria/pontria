# Local development

## Prerequisites

- Node and pnpm at the versions in [VERSION_MATRIX.md](../VERSION_MATRIX.md) (`.nvmrc` and `packageManager`)
- Docker for the VPS lab, disposable integration tests and some browser scenarios

## Development environment

From the root:

```sh
pnpm install --frozen-lockfile
pnpm dx
pnpm dev
```

`pnpm dx` prepares the development database: generates the Prisma client, applies migrations, creates the demo administrator account and loads the dataset if the database is empty. `pnpm dev` starts Next.js and the worker with hot reload.

Local data stays in `.data/dev/` (SQLite database, generated secrets, local backups). Documented account: `dev@pontria.test` / `pontria-dev-local`, workspace `Pontria Dev`. Subsequent startups keep the database. `pnpm db:seed` fills an empty database and `pnpm dev:reset` recreates the demo dataset (stop `pnpm dev` first). The default port is `3000` (`PORT=3001 pnpm dev` to change it).

The hosts in the demo dataset are fictional and remain unverified; the demo proxies can be probed. For three active VPSs with SSH, SFTP and Docker, run `pnpm lab:up` (see [VPS lab](lab-vps.md)).

## Internationalization

The interface is available in English (default language) and French. The language is stored on the workspace (`Workspace.locale`) and is set in **Settings → Workspace**.

- Server components use `getTranslations()` (`apps/web/lib/i18n/server.ts`) and client components use `useTranslations()` (`apps/web/lib/i18n/client.tsx`).
- English source strings serve as message keys; French translations are grouped by domain in `apps/web/lib/i18n/messages/fr/`. English aliases for grammatical variants live in `apps/web/lib/i18n/messages/en/`.
- Date and number formats follow the active language via `apps/web/app/app/format.ts`, and static API error messages are translated through the same locale catalogs (`apps/web/lib/i18n/translate.ts`).

## Control Plane Docker image

Build the image from the root:

```sh
docker build -f infra/control-plane/Dockerfile -t pontria:local .
```

The container runs as the non-root `node` user, applies Prisma migrations on startup under a `flock` lock and supervises Next.js and the worker with `tini`. Publish a single HTTP port and mount a local, exclusive Docker volume on `/data`.

## Configuration

Copy `.env.example` to a private local file (not versioned). Generate two independent secrets with `openssl rand -base64 32` for `BETTER_AUTH_SECRET` and `HA_MASTER_KEY`, then an installation token with `openssl rand -hex 32` for `HA_BOOTSTRAP_TOKEN`. The `_FILE` variants accept secret file paths readable by the container user. Keep a copy of the two permanent secrets outside the volume and separate from a backup.

```sh
docker volume create ha-manager-data
docker run -d --name ha-manager --env-file .env \
  -p 127.0.0.1:3000:3000 \
  --mount type=volume,src=ha-manager-data,dst=/data \
  pontria:local
```

Open `http://127.0.0.1:3000`, create the first administrator account, then remove the installation token from the environment when replacing the container. The next startup must reuse the volume and the same permanent secrets. The account and settings live in `/data/ha-manager.sqlite`. Over HTTPS, cookies use the `Secure` flag; the reverse proxy must preserve the public origin configured in `BETTER_AUTH_URL`.

## Local supervision and backup

- HTTP liveness: `/api/v1/health/live`; SQLite and worker readiness: `/api/v1/health/ready`.
- `HA_AUTH_IMAGE=pontria:local pnpm test:docker:auth` uses an ephemeral volume, a loopback port and generated secrets. `HA_AUTH_BROWSER=1` also enables browser tests after installing Chromium via Playwright.
- For a consistent SQLite backup: `docker exec ha-manager node infra/control-plane/backup.mjs /data/ha-manager-backup.sqlite`, then extract the backup to protected storage. The command refuses to overwrite an existing file.
- To verify a restore, start an isolated container with a separate volume populated from the backup and the matching secrets. The operating procedure is described in [Operate Pontria](operating-pontria.md).
