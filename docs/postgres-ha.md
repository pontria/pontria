# PostgreSQL HA — Patroni and etcd

The Control Plane deploys a highly available PostgreSQL 18.7 cluster with three Patroni data members and three etcd voters. Distinct failure domains are recommended for physical distribution: when provided, the preflight and plan report missing or shared domains as correlated failure risks, without blocking creation for VPS whose real topology is unknown. No standalone mode is offered in this version. Data placement and etcd placement are entered separately in the wizard.

## Create and apply a cluster

1. Check at least three servers in **Servers**, each with a verified SSH connection, a recent SSH/SFTP diagnostic and Docker Engine + Compose available. **Verify and connect** approves the host key on first exchange and installs Docker/Compose if needed. If the physical topology is known, give each server a distinct failure domain; otherwise leave them empty and accept the plan warning.
2. Open **PostgreSQL HA**, choose **New PostgreSQL cluster**, enter the name, the three data members (server, stable name, PostgreSQL port, Patroni port) and the three etcd voters (server, name, client and peer ports). Ports cannot overlap on the same server.
3. Choose the replication policy:
   - **Available (asynchronous)**: confirmed writes may be lost during a failover.
   - **Balanced (sync)**: Patroni can fall back to asynchronous without an eligible synchronous standby.
   - **Durability first (strict)**: writes may block without an eligible synchronous standby.
4. The watchdog is set to `auto` or `off` by default, without hardware anti-split-brain certification. The `required` mode is blocked until a compatible host and a dedicated fencing test are validated; it is not claimed as fenced.
5. Optionally, enter an application database and its owner role. The role password and superuser secret are generated and stored encrypted (AES-GCM); the cluster private key and TLS certificates are generated at creation and stored in a separate encrypted secret. No secret is written in plans, events or logs.
6. **Preview plan** displays the fingerprint, risks, steps and blocking prerequisites. Tick confirmation then **Apply plan** creates the durable operation. The worker prepares each node's files, validates Compose, applies it under lock, observes quorum and waits for a single primary with two streaming replicas before provisioning the requested roles and databases.

The cluster is isolated by its identifier: Patroni namespace, etcd bootstrap token, Docker volume names (`ha-pg-<cluster>-<member>-pgdata`, `-etcd`, `-pgbackrest`), ports reserved in SQLite and secrets are its own. Multiple clusters can coexist on the same servers with distinct ports.

**Single-VPS multi-member**: several server entries can point to the same SSH host if each member's ports are distinct. The preflight refuses port collisions on the same host and cites the port, role and server involved. The worker detects shared hosts and isolates each node by Compose project, container names, receipts and remote directories (`nodes/<member>`) while keeping the Patroni scope, pgBackRest stanza and volumes at cluster level. Compose pulls the digest-pinned etcd image and the published Patroni image on first apply when they are absent from the host; a Docker Compose failure is reported immediately with a clear action instead of being hidden by inspection. Node certificates include `subjectKeyIdentifier` and `authorityKeyIdentifier` for strict TLS validation of Patroni/etcd.

In case of failure during installation, the cluster detail page displays the failed operation and offers **Resume installation**: failed or skipped steps are requeued from the last confirmed point, without replaying already successful steps. If a remote step is uncertain (`unknown`), wait for automatic worker inspection before restarting. The **Danger zone** tab of the cluster detail page (`/app/clusters/{id}/danger`) allows full deletion in one action (admin, exact-name confirmation): containers stopped, project volumes deleted, ports released, cluster hidden from the active list. No prior backup or double approval is required, including for an already provisioned cluster; a pending operation is canceled automatically. Non-destructive retirement with retained volumes and separate purge remain available in the **Maintenance** tab of the detail page (`/app/clusters/{id}/maintenance`), as well as **Databases and access** (`/app/clusters/{id}/databases`), to preserve the cluster context; legacy pages under Monitoring remain served for compatibility.

## Observations and controlled actions

The worker periodically queries the Patroni REST API (TLS + authentication) and etcd endpoints (mutual TLS), and updates dynamic roles, state, timeline, lag, etcd quorum and freshness. Observations are never deduced from declaration order.

- **Switchover**: the wizard offers the action on a replica. In synchronous mode, Patroni only accepts a `sync_standby` candidate; another candidate is blocked at preview. Apply calls the native Patroni API and waits for the new primary; no forced promotion is used.
- **Restart a member**: calls the Patroni API on the targeted member then waits for a healthy topology to return.
- **Quorum and partition**: an etcd quorum loss or a partition is displayed as degraded/unavailable; no new quorum is forced from the panel. Restoring the network or etcd members lets Patroni return to a single primary.

## Recovery, volumes and data

- Each Patroni member keeps its data in a named Docker volume `ha-pg-<cluster>-<member>-pgdata`; each etcd in `ha-pg-<cluster>-<member>-etcd`. Volumes and the associated `Volume` rows remain in `retain` lifecycle.
- Replaying a plan with the same configuration does not rerun `initdb`: Patroni finds the existing volume and DCS cluster. Adding or removing a replica goes through [the lifecycle](lifecycle.md). Do not delete volumes to "repair" a cluster.
- After a Control Plane outage, Patroni and etcd continue election and service. On restart, the worker observes the real state: the old primary rejoins via `pg_rewind`/basebackup or remains degraded with an explicit diagnostic.
- In case of quorum loss or partition, do not run a manual promotion command: restore the network or restart stopped etcd members first, then check a single primary and the application ledger.
- Keep independent backup access to servers and an external encrypted backup. pgBackRest backups and restore are described in [the operations center](operations-center.md). This guide is not a validated etcd/snapshot DR procedure.

## Limits

- `watchdogMode=required` mode is blocked at preflight and no hardware fencing claim is made.
- In single-VPS, PostgreSQL, Patroni, etcd client/pair ports must be unique on the host; required images are pulled automatically on first deployment (the Patroni image is published as `ghcr.io/pontria/patroni:5.0.0`, override with `HA_LAB_PATRONI_IMAGE` for offline labs).
- Lab tests use locally loaded images: the Patroni image is built from the PostgreSQL 18.7 digest and the SHA-256-verified Patroni 5.0.0 wheel, etcd is fetched by digest then retagged for loading into Docker-in-Docker.
- Advanced management of databases, ACLs, backups and member replacements is described in [operations-center.md](operations-center.md) and [lifecycle.md](lifecycle.md).
- The RTO/RPO measurements are those of the disposable laboratory (Patroni `ttl=30`, `loop_wait=10`) and do not constitute a universal guarantee.

## Lab tests

```sh
pnpm lab:build
docker build -t ha-manager:orchestration-lab infra/lab/orchestration
docker build -f infra/lab/postgres/patroni/Dockerfile -t ha-manager:lab-patroni infra/lab/postgres/patroni
docker pull quay.io/coreos/etcd@sha256:6ae247c7666ceec554c51ba1f9bc8dd2212f975370dbd65710c9ca0e36ae1fff
HA_POSTGRES_IMAGE=pontria:local HA_POSTGRES_BROWSER=1 pnpm test:docker:postgres
```

The test creates three disposable Docker hosts, a temporary network and volume, and cleans up its resources. No host Docker socket is mounted.
