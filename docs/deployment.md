# Deploy Pontria with Docker Compose

Use this guide for a standalone Docker installation. For a Coolify-managed service, see [Deploy Pontria on Coolify](deploy-coolify.md).

## Variables and secrets

Copy `infra/release/release.env.example` to a private file and inject secrets outside the image:

- `HA_MANAGER_IMAGE=ghcr.io/pontria/pontria:latest` to follow the floating tag, or use a version tag or digest to pin the installation;
- `BETTER_AUTH_URL=https://<domain>`: exact public origin, in HTTPS behind a reverse proxy;
- `BETTER_AUTH_SECRET`: at least 32 random bytes, or the `_FILE` variant;
- `HA_MASTER_KEY`: 32 random bytes in base64, or `HA_MASTER_KEY_FILE`, to be kept **separately** from `/data` and backups;
- `HA_BOOTSTRAP_TOKEN`: only for the first installation, to be removed afterwards;
- `PORT=3000` and `DATABASE_URL=file:/data/ha-manager.sqlite`: image defaults.

## Start the container

```sh
cp infra/release/release.env.example .env.release
# set HA_MANAGER_IMAGE to ghcr.io/pontria/pontria:latest and fill in the secrets and BETTER_AUTH_URL
docker compose --project-directory . -f infra/release/compose.yaml --env-file .env.release up -d
curl -fsS http://127.0.0.1:3000/api/v1/health/ready
```

Open `http://127.0.0.1:3000` with the default port mapping. Create the first administrator with the bootstrap token and verify sign-in. Remove the token from the environment and recreate the container with the same volume.

## Update the image

The release workflow updates `latest` automatically for stable releases. The current alpha was tagged `latest` manually. A new beta does not move this alias automatically. Back up the control plane, then use `docker compose --project-directory . -f infra/release/compose.yaml --env-file .env.release pull` and rerun the startup command with the same volume. Set `HA_MANAGER_IMAGE` to a version tag or digest to pin the installation.

## Configure HTTPS

For a deployment behind a reverse proxy or a containerized platform:

- run the Docker image as a single container;
- expose the internal port `3000` and set `BETTER_AUTH_URL` to the public HTTPS domain;
- inject `BETTER_AUTH_SECRET` and `HA_MASTER_KEY` as platform secrets;
- mount a persistent volume on `/data`;
- use the `/api/v1/health/ready` healthcheck;
- preserve the origin and headers on the proxy side, with a timeout suited to SSE streams and browser reconnection;
- do not mount the host Docker socket.

Behavior may vary depending on the reverse proxy; check authentication, secure cookies and real-time supervision after installation.

For backups, upgrades, and recovery, see [Operate Pontria](operating-pontria.md).
