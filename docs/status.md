# Project Status

Version: **0.1.0-alpha.3** (first public alpha).

Pontria provides a self-hosted Control Plane for SSH inventory, Docker deployment, PostgreSQL HA clusters (Patroni + etcd) and Redis HA clusters (Sentinel), access points, backups, monitoring, alerts and cluster lifecycle management.

## Available features

- Web panel, versioned OpenAPI API, OpenSSH/SFTP worker, session- and role-based authentication, mutation audit.
- Server inventory, host fingerprint verification, system diagnostics, Docker/Compose installation and key rotation.
- Immutable and idempotent plans, networks, stateless deployments, typed environment variables, AES-256-GCM encrypted secrets, catalog of six tools (Uptime Kuma, Adminer, pgAdmin 4, pgweb, Gotify, Databasus), SSH tunnel access and guided purge of retained volumes.
- PostgreSQL HA: Patroni + etcd on three members, asynchronous/synchronous/strict replication, switchover, restart, replica add/remove, custom configuration, databases, roles, privileges, scoped SQL migrations and full deletion.
- Redis HA: TLS Sentinel, primary/replica replication, dedicated ACLs, controlled failover, configuration and deletion.
- HAProxy, PgBouncer, native Sentinel and private admin access points; TCP exposures, Cloudflare LB and floating IP with client guides (Prisma, `pg`, `psql`, `redis-cli`).
- Local or S3-compatible pgBackRest backups, Redis RDB and Control Plane SQLite; isolated restores with PostgreSQL PITR; retention and verification.
- Monitoring: metric collection, deduplicated alerts with details, acknowledgement, silence, history and email notifications (self-hosted SMTP or Resend API).
- Read-only import of existing containers/volumes, etcd/Sentinel voter replacement, internal credential and PKI rotation, documented upgrade and restore.
- Multilingual English (default language) and French interface, responsive (from 360 px), light/dark/system themes, keyboard navigation and verified contrasts.
- Three-VPS lab, unit, integration, browser, SSH and Docker tests; non-root Docker image with `/data` volume.
- Live CPU, memory and network usage on the server detail page, read over SSH without storage.

## Known alpha limitations

- **No production certification**: no external security audit or validation under real critical workloads has been published yet. Make your own backups, failover drills and restore tests before any significant use.
- **Cloudflare LB**: Cloudflare LB exposures are declarative only; automatic load balancer creation through the Cloudflare API is not yet offered.
- **Redis**: replication is asynchronous (no RPO 0) and no Redis PITR is offered. The Redis proxy is disabled; clients use native Sentinel.
- **PostgreSQL**: the hardware watchdog in `required` mode is blocked at preflight due to lack of fencing certification. Standalone scheduled backups outside the panel are available for PostgreSQL; Redis and the Control Plane depend on the worker.
- **Deliverable publication**: the GitHub Release workflow publishes the multi-arch image to GHCR with provenance, SBOM attestation and keyless cosign signature; this pipeline still needs to be validated on the real repository before production use. Locally, `scripts/release.sh` fails explicitly if `syft`/`cosign` are missing.
- **Reverse proxy and SSE**: deployment behind an HTTPS reverse proxy must preserve the public origin and SSE connections; this setup is not validated for all proxies.
- **Authentication rate limiting**: the counter is in memory in the single instance and resets on restart.

## Security and best practices

See [SECURITY.md](../SECURITY.md). Secrets remain outside plans, logs and API responses; the external master key is essential for Control Plane recovery. Destructive operations (volume purge, full cluster deletion) should be reserved for test environments until the version is stabilized.

Operational procedures and runbooks are in the guides in this folder.
