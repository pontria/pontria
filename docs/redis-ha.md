# Redis HA — Multi-cluster Sentinel

The Control Plane deploys Redis 8.4.10 in primary + two replicas mode per cluster with three independent Sentinels and a configurable Sentinel quorum (2/3 by default). No Redis Cluster sharding is offered in this version. Multiple Redis clusters can coexist with PostgreSQL clusters on the same servers with distinct ports, master set names, volumes, ACLs and secrets.

## Create and apply a cluster

1. Verify three servers in **Servers** with recent SSH/SFTP diagnostics (Docker Engine + Compose available). Provide distinct failure domains if the physical topology is known; missing or shared domains produce a warning in the plan without blocking creation.
2. Open **Redis HA**, choose **New Redis cluster**, fill in:
   - the cluster name and the **unique master set name**;
   - three Redis nodes (server, member name, TLS port) with an initial designated primary;
   - three Sentinels (server, name, TLS port); a Sentinel port cannot equal the Redis port of the same server;
   - the Sentinel quorum, AOF persistence (`always`, `everysec`, `no` or disabled) and RDB, the eviction policy, `maxmemoryMiB` and container memory with mandatory margin;
   - `min-replicas-to-write`, `min-replicas-max-lag` and the client ACL user.
3. The plan review displays risks, including **asynchronous replication**: acknowledged writes can be lost during a failover; no RPO 0 guarantee is promised. Under `noeviction`, writes may fail at `maxmemory`; this protects queues without guaranteeing availability. Any other policy may evict keys.
4. Confirm and apply the plan. The worker prepares the files per node (Compose, `redis.conf`, `users.acl`, `sentinel.conf`, certificates), validates them, applies them under lock, then waits for a single primary, two streaming replicas, three healthy Sentinels with quorum and agreement on the same master.

## Security and identities

- TLS with a CA and a certificate per node (SAN names and private IPs) is enabled on Redis, replication and Sentinels (`tls-replication yes`).
- Redis uses distinct ACLs: `admin` (operations), `replica` (replication), `sentinel` (supervision and reconfiguration), and the dedicated client user that cannot execute dangerous commands (`FLUSHALL`, `CONFIG`, `ACL`, `SHUTDOWN`, etc.).
- Sentinels are password-protected (`requirepass`/`sentinel-pass`), authenticate to Redis with the `sentinel` user, and their persistent configuration is written to a dedicated volume.
- Certificates and credentials are generated at creation time, stored encrypted (AES-GCM) and resolved only in the worker. No secret appears in plans, events or logs.

## Observations, failover and recovery

The worker periodically observes Redis nodes (`ROLE`, `INFO replication`) and Sentinels (`get-master-addr-by-name`, `CKQUORUM`) over TLS. It updates the dynamic role, streaming state, lag, Sentinel health, master agreement and quorum.

- **Controlled failover**: the **Controlled Sentinel failover** action first verifies a single primary, quorum, Sentinel agreement and at least one streaming replica, then executes `SENTINEL FAILOVER <master-set>` on a reachable Sentinel. The worker waits to observe a new single primary. Sentinel chooses the promoted replica; no `REPLICAOF NO ONE` promotion is issued by the Control Plane.
- **Former primary / rejoin**: after a stop or partition, a former primary restarting as an isolated master is detected when multiple masters are observed with a unique Sentinel quorum and designated master. The worker inspects the state, issues `REPLICAOF <master>` then `CONFIG REWRITE` on the orphan node via the admin ACL, and persists role changes so that a restart respects the current role. Without quorum or clear agreement, no reconfiguration is attempted.
- **Partition**: `min-replicas-to-write` and `min-replicas-max-lag` limit writes on an isolated primary; the remaining Sentinels with quorum can promote a replica. Loss of Sentinel majority triggers no promotion; restoration of the majority enables native failover.
- **Restart**: the `ha-rd-<cluster>-<member>-data` and `...-<sentinel>-sentinel` volumes retain data and Sentinel configuration (`/data/sentinel.conf`). Per-role permissions are persisted via `CONFIG REWRITE` after an observed change.

## Native client guide

Prefer a native Sentinel connection (e.g. a Sentinel-compatible client) with:

- the list of Sentinels (TLS, cluster CA, client certificate, Sentinel password);
- the master set name;
- the client ACL user and its secret;
- `sslmode`/strict TLS verification and application-level reconnection.

An example with `redis-cli` over TLS:

```sh
redis-cli --tls --cacert ca.crt --cert node.crt --key node.key \
  -h <sentinel> -p <sentinelPort> -a <sentinelPassword> \
  SENTINEL get-master-addr-by-name <master-set>
```

The result returns the private address actually reachable from the private network; clients must verify the node certificate (private IP/name SAN) and must not disable TLS verification.

## Limitations

- Redis replication is asynchronous: the RPO observed in the lab can be zero when idle, but loss of acknowledged writes remains possible under load; no RPO 0 promise is made.
- RDB backups, restoration and retention policies are described in [operations-center.md](operations-center.md).
- Redis Cluster sharding is not offered. Replacing a Sentinel is described in [lifecycle.md](lifecycle.md).
- The PostgreSQL hardware watchdog remains blocked in `required` mode without a dedicated test.
- Redis is pulled automatically from the digest-pinned official image on first apply; offline labs can override it with `HA_LAB_REDIS_IMAGE` after loading the image locally.

## Lab tests

```sh
pnpm lab:build
docker build -f infra/lab/postgres/patroni/Dockerfile -t ha-manager:lab-patroni infra/lab/postgres/patroni
docker pull quay.io/coreos/etcd@sha256:6ae247c7666ceec554c51ba1f9bc8dd2212f975370dbd65710c9ca0e36ae1fff
docker pull redis:8.4.10@sha256:e27dca3017a2e3f5d4aae584ad19e44657ffcb9ec0d39baabba471ea3946a2e6
HA_REDIS_IMAGE=pontria:local HA_REDIS_BROWSER=1 pnpm test:docker:redis
```
