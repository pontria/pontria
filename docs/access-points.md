# Access points

## Creating an access

In **Access points**, choose an active cluster, the target and the proxy servers. Traffic and health ports are reserved for each host. A cluster server can host a proxy. A dedicated host is also possible if it has verified SSH access, a Docker engine, Compose and private routes to all PostgreSQL and Patroni members. Distinguish failure domains. With a single proxy, a failure of that host takes the endpoint down.

- **PostgreSQL · Write** follows the primary indicated by Patroni. Connections to a server declared unavailable are closed. The client must open a new connection after a failover.
- **PostgreSQL · Read** follows eligible replicas below the configured lag threshold. Fallback to the primary is disabled by default. When enabled, use a read-only SQL role to forbid writes.
- **Redis · Native Sentinel** publishes the list of TLS Sentinels and their master set name. The client uses the Sentinel password to query the topology, then the Redis ACL credentials on the discovered node.
- **Private administration** publishes the members' direct endpoints for the administrator. Their role may change after a failover.

Provisioning, relocation and removal go through a confirmed plan. During a replacement, the operation configures and checks the new proxy before removing the old one. Non-private exposures and active dependencies block removal until they are migrated. Direct targets on the cluster are accepted. PgBouncer chains and exposures are described below.

## PostgreSQL connection

Download the authority from the access point guide. After adding a proxy, retrieve the updated bundle and distribute it to clients. Each proxy has its own TLS identity. Generated identities expire after 30 days.

```sh
psql "host=proxy-a.example.invalid,proxy-b.example.invalid port=15432,15432 dbname=app user=app_role sslmode=verify-full sslrootcert=/path/to/access-ca.pem sslnegotiation=direct channel_binding=disable"
```

The proxy encrypts and verifies the client connection and the connection to the data server separately. Front-end mode requires libpq 17+ or a driver that can announce ALPN `postgresql` as soon as TLS opens. The example uses SCRAM without channel binding because the two TLS connections carry distinct identities. Prisma connections via PgBouncer are described in [PgBouncer chains](pgbouncer-chains.md). For a direct administration endpoint, use the cluster authority and standard PostgreSQL negotiation.

The HTTP health port on the private network returns `200` on `/ready` when HAProxy has an upstream whose role was confirmed by the Patroni API over TLS. It returns `503` when no upstream is eligible. This check runs on the proxy itself even if the panel is stopped. A SQL test with an application user complements the HTTP check. Restrict ports through the private network firewall.

## Recovery

If native validation fails, the current revision remains in service. If the reload starts then fails the functional check, the worker re-enables the previous revision and checks its health endpoint. Inspect the operation before proposing another revision. When the remote effect remains uncertain, the worker inspects the lock, the receipt and the active revision. A removal releases ports only once the proxy container has disappeared. Artifact directories and receipts remain in the SSH account's private space for recovery.

The Redis proxy is disabled. Native Sentinel keeps election and access independent of the panel. [Redis guide](redis-ha.md)

## PgBouncer pools

Add a PostgreSQL pool or create an HAProxy + PgBouncer chain from **Access points**. The HAProxy must expose a passthrough TLS upstream port dedicated to the pool; without an active HA or with a static member address, the plan is refused. Pool settings, the connection budget, functional health and the Prisma/pg guides are described in [PgBouncer chains](pgbouncer-chains.md).

## Exposures and LB

Existing TCP load balancers, the Cloudflare LB and floating IPs are declared in **Exposures**. Backends are always the proxies, never the data nodes. A scale/replacement with a manual LB active waits for explicit confirmation that the old backends have been removed before draining. See [Exposures and external LBs](exposures.md).
