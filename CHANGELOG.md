# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) and [Semantic Versioning](https://semver.org/lang/fr/).

## [0.1.0-alpha.3] - 2027-01-01

### Fixed

- Pull cluster images on fresh servers

## [0.1.0-alpha.2] - 2026-12-30

### Fixed

- Clarify setup token, origin and deployment checks
- Publish latest for Pontria releases
- Use Pontria repository URLs in docs and release config

## [0.1.0-alpha.1] - 2026-12-29

First public alpha of Pontria.

### Added

- Web Control Plane, versioned OpenAPI API, OpenSSH/SFTP worker, and session-based authentication.
- Server inventory, host fingerprint verification, diagnostics, Docker/Compose installation, and key rotation.
- Docker orchestration: idempotent plans, plan review, stateless deployments, networks, a catalog of six ready-to-deploy tools, and supervised purging of retained volumes.
- PostgreSQL HA clusters (Patroni + etcd): creation, switchover, restart, replica addition/removal, configuration, databases, roles, privileges, supervised SQL migrations, and full deletion.
- Redis HA clusters (Sentinel): creation, controlled failover, ACLs, configuration, and deletion.
- HAProxy, PgBouncer, native Sentinel, and private admin access points; TCP, declarative Cloudflare LB, and floating IP exposures with client guides.
- pgBackRest backups (local, S3-compatible, and dual destination), Redis and SQLite backups, isolated restores with PostgreSQL PITR, monitoring, alerts, silences, and SMTP/Resend emails.
- Read-only import, cluster maintenance, etcd/Sentinel voter replacement, and credential and PKI rotation.
- Multilingual interface in English (default language) and French, responsive, light/dark/system themes, keyboard accessibility, and verified contrast.
- Three-VPS lab, unit, integration, browser, and Docker test suites, non-root Docker image with `/data` volume.
- Apache 2.0 license and operations documentation.

### Known Limitations

See [docs/status.md](docs/status.md). This alpha is not certified for production; backup/restore procedures and destructive tests must be validated in each environment.
