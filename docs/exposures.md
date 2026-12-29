# Exposures and external LBs

## Existing TCP load balancer

In **Exposures**, choose an active proxy access point (`haproxy` or `pgbouncer`) and create a `tcp_lb` exposure. Pontria records the ingress address. You configure the load balancer and its list of proxies on your side. Once health checks are in place, the load balancer directs new connections to an available proxy if another fails. The offered backends are only the proxy replicas, with their traffic port and their `/ready` health port. The exported guide provides the LB checklist, firewall rules (client → LB, LB → proxies and health port, `nftables`/`DOCKER-USER` check), recommended TLS passthrough and a client verification example.

The status is `configured` until verification by a TCP probe from the Control Plane or the verified result of an approved client. A change in placement of an access point with an active manual LB generates a `confirmManualLb` step: the operation moves to `waiting_operator`, and the old backend remains in service. The operator registers the new backends, removes the old ones, confirms the removal in the exposure and then resumes the operation; draining is performed only after this confirmation. PostgreSQL/Redis/etcd data are not modified.

## Cloudflare LB

In **Exposures**, the **Cloudflare LB** type records the hostname your applications will use. You configure the Cloudflare load balancer, its origins and its health checks on your side. The origins are the access point proxies, never a data node. The exposure is declarative only: Pontria does not call the Cloudflare API and does not create the load balancer automatically in this version.

## Floating IP

A `vip` exposure remains `configured`/unverified until client-side verification. The guide requires L2/ARP/NDP or provider support and notes that no Keepalived/VRRP automation is enabled in this version.

## Recovery

A removed exposure becomes `retired` locally; no external resource is deleted. An operation waiting on a manual LB resumes only if all active manual LB exposures of the access point confirm removal for its `operationId`. After a worker outage, inspect the operation, the backends registered in the LB and the exposure state before any resume.
