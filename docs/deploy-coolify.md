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
      - SERVICE_URL_PONTRIA
      - BETTER_AUTH_URL=${SERVICE_URL_PONTRIA}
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

Coolify generates `SERVICE_URL_PONTRIA` from the service domain. Pontria uses that public HTTPS URL for `BETTER_AUTH_URL`. The Coolify proxy forwards requests to the internal port `3000`, which the image already declares with `EXPOSE 3000`. The proxy route works without a host port mapping.

## Set up the service

Pontria rejects a public `http://` origin. If startup fails with `BETTER_AUTH_URL must be an HTTPS origin or loopback HTTP origin`, Coolify is still publishing HTTP. Finish TLS on your domain, confirm the generated URL uses `https://`, then redeploy without deleting the volume.

1. In **Environment Variables**, set `HA_MASTER_KEY` to the output of `openssl rand -base64 32`. Store a copy separately from `/data` and its backups. Coolify generates `SERVICE_PASSWORD_64_PONTRIAAUTH` (the value of `BETTER_AUTH_SECRET`) and `SERVICE_PASSWORD_64_PONTRIASETUP` (the value of `HA_BOOTSTRAP_TOKEN`) for authentication and the first setup. `HA_MASTER_KEY` is intentionally not generated: enter it yourself and never type it in the panel's setup form.
2. In **Domains**, assign your HTTPS domain to `pontria`. Leave **Port** empty if Coolify detects `3000` from the image. Otherwise, set **Port** to `3000`. Open the public URL as `https://panel.example.com`.
3. Deploy only after the public URL is HTTPS, or redeploy once TLS is ready if an earlier attempt failed. Wait for **Healthy**, open that HTTPS URL, and in the **Installation token** field enter the generated value of `SERVICE_PASSWORD_64_PONTRIASETUP` (not `HA_MASTER_KEY`) to create the first administrator. After verifying sign-in, remove the `HA_BOOTSTRAP_TOKEN` entry from the Compose file and redeploy. Keep the master key, authentication secret, and volume.

If setup reports `Request origin rejected.`, run `printenv BETTER_AUTH_URL` in the running Pontria container and compare it with the `Origin` header of the setup request in your browser. For `https://panel.example.com` on standard HTTPS, the value should be `https://panel.example.com` with no `:3000`. Check the generated `SERVICE_URL_PONTRIA` and the service domain, then redeploy the same resource after correcting the configuration. If setup reports `Invalid setup token.`, use the current value of `SERVICE_PASSWORD_64_PONTRIASETUP` from Coolify in the **Installation token** field.

## Verify and upgrade

Verify `/api/v1/health/ready` over HTTPS and check that real-time updates reach the browser. Use **Pull latest and restart** to apply a new release to the same resource. Keep the existing volume. Stable releases update `latest` automatically. The current alpha was tagged manually, and future prereleases do not move the tag automatically. Set a version tag or digest to pin a specific release.

See the [Coolify Compose guide](https://coolify.io/docs/applications/builds/docker-compose#generate-domains-for-services) for generated URLs and the [Coolify Domains guide](https://coolify.io/docs/core/networking/domains#route-to-a-port-or-path) for proxy routing.

For backups and recovery, see [Operate Pontria](operating-pontria.md).
