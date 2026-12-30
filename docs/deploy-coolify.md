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

`SERVICE_URL_PONTRIA_3000` declares Coolify proxy routing to port `3000` and receives the full public URL. `BETTER_AUTH_URL=${SERVICE_URL_PONTRIA_3000}` reuses that URL so authentication and the link you open in the browser stay on one HTTPS origin. You do not need a separate `BETTER_AUTH_URL` in Coolify for a normal install.

## Set up the service

Pontria rejects a public `http://` origin. If startup fails with `BETTER_AUTH_URL must be an HTTPS origin or loopback HTTP origin`, Coolify is still publishing HTTP. Finish TLS on your domain, confirm the generated URL uses `https://`, then redeploy without deleting the volume.

1. In **Environment Variables**, set `HA_MASTER_KEY` to the output of `openssl rand -base64 32`. Store a copy separately from `/data` and its backups. Coolify generates `SERVICE_PASSWORD_64_PONTRIAAUTH` (the value of `BETTER_AUTH_SECRET`) and `SERVICE_PASSWORD_64_PONTRIASETUP` (the value of `HA_BOOTSTRAP_TOKEN`) for authentication and the first setup. `HA_MASTER_KEY` is intentionally not generated: enter it yourself and never type it in the panel's setup form.
2. Assign the domain you will use in the browser to the `pontria` component and route it to internal port `3000`. Enable HTTPS. Confirm `SERVICE_URL_PONTRIA_3000` (and thus `BETTER_AUTH_URL`) is exactly `https://panel.example.com` with no trailing slash—the same URL Coolify shows for opening the app.
3. Deploy only after the public URL is HTTPS, or redeploy once TLS is ready if an earlier attempt failed. Wait for **Healthy**, open that HTTPS URL, and in the **Installation token** field enter the generated value of `SERVICE_PASSWORD_64_PONTRIASETUP` (not `HA_MASTER_KEY`) to create the first administrator. After verifying sign-in, remove the `HA_BOOTSTRAP_TOKEN` entry from the Compose file and redeploy. Keep the master key, authentication secret, and volume.

If setup reports `Request origin rejected.`, the browser URL differs from `BETTER_AUTH_URL` (for example another domain, `www`, or `http://`): open the exact HTTPS origin assigned to the component and verify `SERVICE_URL_PONTRIA_3000`. If it reports `Invalid setup token.`, copy the current `HA_BOOTSTRAP_TOKEN` value from the running container and compare it with the generated `SERVICE_PASSWORD_64_PONTRIASETUP` entry, not `HA_MASTER_KEY` or `SERVICE_PASSWORD_64_PONTRIAAUTH`.

## Verify and upgrade

Verify `/api/v1/health/ready` over HTTPS and check that real-time updates reach the browser. Use **Pull latest and restart** to apply a new release to the same resource. Keep the existing volume. Stable releases update `latest` automatically. The current alpha was tagged manually, and future prereleases do not move the tag automatically. Set a version tag or digest to pin a specific release.

The public image has been tested on a fresh standalone Docker Compose deployment. Verify variable generation, HTTPS authentication, and SSE on your Coolify instance. See the [Coolify Compose guide](https://coolify.io/docs/services/configuration/docker-compose).

For backups and recovery, see [Operate Pontria](operating-pontria.md).
