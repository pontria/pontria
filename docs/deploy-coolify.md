# Deploy Pontria on Coolify

## Compose template

In your Coolify project, create a **Docker Compose Empty** resource and paste the template below. Coolify pulls the public Pontria image from GHCR and routes HTTPS to container port 3000. The panel and its worker share the same container, with SQLite stored on the named volume.

```yaml
# documentation: https://github.com/pontria/pontria/blob/main/docs/deploy-coolify.md
# slogan: Self-hosted control plane for Linux servers, Docker, PostgreSQL HA, and Redis HA.
# category: devtools
# tags: docker, postgresql, redis, infrastructure
# port: 3000

services:
  pontria:
    image: ghcr.io/pontria/pontria:latest
    restart: unless-stopped
    environment:
      - SERVICE_URL_PONTRIA_3000
      - BETTER_AUTH_URL=${SERVICE_URL_PONTRIA_3000}
      - BETTER_AUTH_SECRET=${SERVICE_PASSWORD_64_PONTRIAAUTH}
      - HA_BOOTSTRAP_TOKEN=${SERVICE_PASSWORD_64_PONTRIASETUP}
      - HA_MASTER_KEY=${HA_MASTER_KEY:?}
      - PORT=3000
      - DATABASE_URL=file:/data/ha-manager.sqlite
    volumes:
      - pontria-data:/data
    healthcheck:
      test: ["CMD", "curl", "-fsS", "http://127.0.0.1:3000/api/v1/health/ready"]
      interval: 10s
      timeout: 5s
      retries: 6
      start_period: 30s
    stop_grace_period: 30s

volumes:
  pontria-data:
```

## Set up the service

1. Assign an HTTPS domain to the `pontria` component and route it to internal port `3000`. Check that `BETTER_AUTH_URL` resolves to the exact public origin, such as `https://panel.example.com`.
2. In **Environment Variables**, set `HA_MASTER_KEY` to the output of `openssl rand -base64 32`. Store a copy separately from `/data` and its backups. Coolify generates `SERVICE_PASSWORD_64_PONTRIAAUTH` for authentication and `SERVICE_PASSWORD_64_PONTRIASETUP` for the first setup.
3. Deploy and wait for **Healthy**. Open the domain and use the generated setup token to create the first administrator. After verifying sign-in, remove the `HA_BOOTSTRAP_TOKEN` entry from the Compose file and redeploy. Keep the master key, authentication secret, and volume.

## Verify and upgrade

Verify `/api/v1/health/ready` over HTTPS and check that real-time updates reach the browser. Use **Pull latest and restart** to apply a new release to the same resource. Keep the existing volume. Stable releases update `latest` automatically. The current alpha was tagged manually, and future prereleases do not move the tag automatically. Set a version tag or digest to pin a specific release.

The public image has been tested on a fresh standalone Docker Compose deployment. Verify variable generation, HTTPS authentication, and SSE on your Coolify instance. See the [Coolify Compose guide](https://coolify.io/docs/services/configuration/docker-compose).

For backups and recovery, see [Operate Pontria](operating-pontria.md).
