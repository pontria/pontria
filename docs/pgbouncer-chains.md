# PgBouncer chains

## Model

A `pgbouncer` access point targets only PostgreSQL in write mode. It has its own placement, generation and replicas. Its upstream is either a `haproxy` write access point of the same cluster, or an external HA endpoint explicitly declared `roleAware`.

A HAProxy used by PgBouncer exposes two distinct listeners:

- the HAProxy client port in direct TLS, unchanged;
- the `poolPort` in TCP TLS passthrough for PgBouncer. PgBouncer 1.26.2 does not know how to open a direct TLS connection to PostgreSQL; it uses STARTTLS. The verified certificate is that of the PostgreSQL node with the cluster CA (`verify-ca`), while the Patroni `/primary` check verifies the CA and the member name.

The quick creation **Create a HAProxy + PgBouncer chain** produces two linked drafts, with pending placements and reserved ports. Deploy HAProxy first, then the pool. A HAProxy retirement or move is refused as long as a pool depends on it.

## Settings

- `poolMode`: `transaction` or `session`. Transaction mode is required for Prisma Client; temporary tables and session state waits use session mode.
- `maxClientConn`, `defaultPoolSize`, `reservePoolSize`, `maxPreparedStatements` and connection/query/wait/idle timeouts are configurable per plan.
- Setting updates are applied by controlled SIGHUP, with rollback to the previous revision if the functional check fails.
- Mandatory client TLS, `auth_type = scram-sha-256`. The `auth_file` contains SCRAM verifiers for application roles and the dedicated `ha_health` role, never their plaintext passwords. PostgreSQL roles are provisioned with the same verifier.
- The dedicated `ha_health` database and `ha_health` role are limited to that database and pool `SHOW` commands. No access to application databases is granted to `public`.

## Budget and health

The budget is calculated over all PgBouncer replicas of the cluster: mapped databases (application databases plus `ha_health`) × roles × (`defaultPoolSize` + `reservePoolSize`), with 10 connections reserved for administration/replication and a direct reserve of `max(4, 2 × databases)`. An insufficient budget blocks the plan and displays the detail.

The HTTP health port `/ready` returns `200` only if a `SELECT 1` query traverses the pool to the dedicated database and if `SHOW POOLS`/`SHOW STATS` is allowed for the health role. Otherwise it returns `503`. The check uses the same process as the pool and contains no secret in its response.

## Verified client guides

Tested versions: PgBouncer 1.26.2, Prisma 7.10.1 with `@prisma/adapter-pg` 7.10.1, `pg` 8.23.1, PostgreSQL 18.7.

- **Prisma Client**: pooled URL in `sslmode=verify-full`, access point CA, transaction mode and `max_prepared_statements > 0`. The `pgbouncer=true` parameter is no longer required from PgBouncer 1.21 according to Prisma 7.10.1 documentation. Prisma queries go through the pool; migrations use the direct HAProxy endpoint without pool via `DIRECT_URL` in `prisma.config.ts`. Do not replay an ambiguous transaction after a failover.
- **pg**: named prepared statements work in transaction mode with `max_prepared_statements`; temporary tables and persistent `SET application_name` are validated in session mode.
- **psql / libpq**: standard TLS negotiation accepted by PgBouncer, `sslmode=verify-full`, CA downloaded from the pool access point. Migrations and administrative tasks must use the direct client port of the upstream HAProxy.
- **External upstream**: refuse a static cluster member address; the endpoint must be a LB/HA that discovers the primary and verifies failover. The configuration requires `roleAware=true` and rejects known member addresses. Failover verification remains the operator's responsibility. Exposures and the provider are described in [exposures.md](exposures.md).

## Data and recovery

Pool operations modify neither PostgreSQL/etcd containers, nor their configurations, nor their volumes. In case of interruption, the recorded operation is inspected before resuming. An invalid native configuration leaves the previous revision in service. Retirement tears down the pool and health service then releases ports after inspection. Secrets and artifact files remain in the private directory of the SSH account.
