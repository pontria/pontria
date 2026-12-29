# Orchestration

The Control Plane prepares immutable plans then the worker executes operations on hosts via OpenSSH and SFTP. No arbitrary shell and no user-entered Compose file are accepted.

## Deploy a stateless service

1. Check in **Servers** that the SSH connection is verified with **Verify and connect** and run a recent diagnostic. The server must expose Docker Engine and Docker Compose in a non-expired observation; automatic installation by **Verify and connect** covers Docker and Compose if the SSH account is root or has `sudo -n`.
2. Open **Deployments** and click **Deploy**: the popover offers **From a template** to choose a model from the versioned catalog (Uptime Kuma, Adminer, pgAdmin 4, pgweb, Gotify, Databasus) and enter name, target server, published port, access and variables/secrets, or **Custom** for a manual stateless service (name, server, image, ports and retained volume).
3. **Preview plan** creates a plan with its SHA-256 fingerprint, base generation, expiration (15 minutes), diff, risks and blocking prerequisites. The **Deployments** list offers search, status filter, state/health/generation and pagination; the detail page allows checking prerequisites, modifying the service via a new plan, preparing retirement and tracking the latest operation.
4. Review the plan review, tick the confirmation then **Apply plan**. The operation immediately returns a tracking identifier; compact tracking (state, progress, current step, resume/stop) and the scrubbed event log (SSE with polling fallback, copy and pause) update automatically.
5. The worker reserves ports in SQLite, generates a Compose file from a fixed template, transfers it via SFTP to a private directory, validates it with `docker compose config`, then applies the isolated project `ha-svc-<id>` under a remote `flock` lock. It then checks the container and records a receipt linked to the action identifier and fingerprint.

`GET /deployments` accepts `status`, `health`, `serverId`, `q` and `cursor`; `GET /operations` accepts `resourceKind`, `resourceId`, `state`, `kind` and `cursor`. Each operation includes its `kind` for readable display.

A second apply with the same configuration does not recreate a container. A port change reassigns the reservation and recreates the container in the same project. Named volumes are kept on retirement.

### Tool catalog, variables and secrets

- `GET /api/v1/deployments/templates` exposes the versioned catalog (`id`, `version`, category, description, digest-pinned image, port, volume, variables, pull policy, license, source, warnings). The six shipped templates are `uptime-kuma`, `adminer`, `pgadmin4`, `pgweb`, `gotify` and `databasus`.
- `POST /api/v1/deployments/templates/{templateId}/plan` requires `Idempotency-Key` and a typed body (`resourceId`, `baseGeneration`, `name`, `serverId`, `publishPort`, `bindIp`, `env`, `secrets`). The server validates required fields, formats (email, PostgreSQL URL, boolean, patterns and lengths), refuses unknown and duplicate keys, encrypts secrets in `Secret` (AES-256-GCM, master key), builds the `service.apply` specification with `pullPolicy: "missing"` and secret references, then goes through the same preflight, plan review and confirmation as manual deployments. A replay with the same key returns the same plan without recreating secrets; an error before plan creation cleans up temporary secrets.
- When modifying a deployment created from a template, a secret left empty keeps the existing reference; a new value replaces the secret via a new plan.
- `desiredSpec` is extended with `env` (non-secret variables), `secrets` (`secretId` references), `pullPolicy` (`never` by default for manual services, `missing` for templates) and `template` (`id`, `version`). Legacy fields remain compatible by default.
- The Compose generator sets `pull_policy` according to the specification, writes non-secret variables while escaping `$` (`$$`), and inserts for each secret only a `__HA_SECRET_<secretId>__` placeholder in the persisted artifact. The worker resolves encrypted secrets at `stageConfig` time, escapes the value for Compose/YAML, transfers the file via private SFTP and the final file remains mode `0600` on the host. No secret appears in plans, DTOs, events, logs or artifacts in the database.
- The default template publishes on `127.0.0.1` (UI label `SSH tunnel (loopback)`) and explicitly warns if `0.0.0.0` (`Network (all interfaces)`) is chosen; pgAdmin and Gotify require an administrator password (**Generate** button in the UI, value never shown again after creation), pgweb requires a secret PostgreSQL URL.
- The deployment detail page exposes **Access the tool**: on loopback, it provides an `Open tool` button to `http://127.0.0.1:<port>` and the ready-to-copy SSH tunnel command (with SSH port and `-J` bastion if needed); on `0.0.0.0`, it provides the direct link `http://<server-address>:<port>` and reminds that firewall and TLS/authentication protection remain the operator's responsibility.

## Plans, idempotence and concurrency

- `POST /api/v1/plans` requires `Idempotency-Key`. Replaying the same key with the same request returns the same plan; another request is refused with `409 E_CONFLICT`.
- `POST /api/v1/plans/{id}/apply` requires `Idempotency-Key`, `If-Match` with the base generation in quotes and `approval.confirmed=true`. An expired, already applied or stale-generation plan responds `412 E_STALE_PLAN`.
- Stale SSH facts, unavailable Docker or Compose block creation or application. The worker rechecks facts and port reservation just before mutating the host. For a cluster whose multiple servers share the same SSH host, each node is isolated by dedicated Compose project, containers and remote directory; ports must remain distinct on the host. A `docker compose up` failure is treated as a definitive error (`E_UNSUPPORTED`) with an actionable message, without inspection or retry loop.
- Port reservations cover address conflicts and the `0.0.0.0` / `::` wildcard on the same server. Concurrent applies on the same resource serialize: only one is accepted, the other receives `409 E_CONFLICT` or `412 E_STALE_PLAN`. Worker resource, server and port locks are ordered.

## Resume, cancellation and uncertain states

- Each operation carries a renewed lease, a fencing token and durable steps. A step left `running` by a stopped worker becomes `unknown`; the operation moves to `blocked` with `E_REMOTE_UNKNOWN`.
- The worker then inspects the host read-only (`inspectOutcome`) from the stable `actionId` kept before sending. If the receipt confirms the effect, the step is marked successful without replay. If absence is proven and the mutation is idempotent, the step resumes with the same `actionId`. Otherwise the operation remains blocked with a diagnostic.
- An SSH disconnection or timeout during a mutation is never concluded as a certain failure: the step becomes `unknown`, then inspection resumes after reconnection. Automatic inspection is bounded (3 attempts): beyond that, the operation moves to `waiting_operator` with an explicit message instead of retrying indefinitely. The user can then **Resume inspection** (targeted resume that resets attempts) or **Stop operation**.
- **Stop operation / cancellation** is safe between steps: the current step is not interrupted. An operation still queued or awaiting inspection moves directly to `canceled` and releases the lock; unexecuted steps are skipped. A retirement canceled before drain restores the `ready` state.
- **Resume after inspection** requeues a failed or blocked operation without an `unknown` step, with the same action identifiers and a new attempt. An `unknown` step must first be inspected by the worker or restarted via manual inspection after moving to `waiting_operator`.

## Networks

**Networks** lists the workspace CIDRs, their type (`existing`, `overlay`) and their authorized access points. The diagnostic reports overlapping CIDRs, stale observations, unverified keys, shared failure domains and reserved ports. Pairwise latency is not yet measured by the worker and remains displayed as unavailable.

## Retirement and data retention

**Prepare retirement** creates a `service.remove` plan with `drainService` then `releasePort` steps. `docker compose down` removes the project containers and network without `-v`: named volumes remain present on the host and in the `Volume` table with lifecycle `retain`. The port reservation is released only after drain confirmation. Retirement keeps the volumes.

### Purging volumes of a retired deployment

- `GET /api/v1/deployments/{id}/volume-purges` exposes the deployment's purge history (status, volumes, server, error, result).
- `POST /api/v1/deployments/{id}/volume-purges` (admin via `deployments:write`, body `{ confirmation, reason? }`) requires a deployment with status `deleted`, the exact deployment name, no active or blocked operation, no other `queued`/`running` purge, and an inventory of retained not-yet-deleted volumes in the `ha-<12 characters of the id>-…` scope (60 volumes max). The request creates a `ServiceVolumePurge` row with status `queued` and two audit events.
- The worker processes the `ServiceVolumePurge` queue via the typed SSH action `servicePurgeVolumes`: service `flock` lock, refusal if a project container `ha-svc-…` remains, volume prefix check, `docker volume rm` without `prune`, then marking `Volume` rows as `lifecycle=deleted`, status `succeeded` and audit. An SSH error or a protected volume marks the request `failed` with a bounded message, without marking volumes deleted.
- The deployment detail page shows the **Retained volumes** section with Docker names, mount points, lifecycle, typed confirmation and latest purge tracking; the form appears only for a retired deployment that still has retained volumes.
- `DELETE /api/v1/deployments/{id}` (admin via `deployments:write`, response `204`) permanently removes the detail page from the list: the deployment must be `deleted`, have no volume with `lifecycle != deleted`, no active or blocked operation and no `queued`/`running` purge. The transaction deletes port reservations, settled `Volume` rows, `ServiceVolumePurge` and `ServiceInstance` history, writes the `deployment.removed_from_list` audit, then frees the deployment name. `Operation`, `OperationStep`, `Event` and `Audit` rows remain kept as history; the **Remove from list** button appears on the detail page only when these conditions are met.

## Rollback and incident recovery

- To return to a previous configuration, create a new plan with the old specification; never replay a promotion or data deletion.
- An application rollback requires a SQLite backup compatible with the restored image. Keep the volume and secrets. Docker volumes of services remain on their target hosts.
- If the worker is stopped mid-mutation, do not delete the lock or database: restart the Control Plane and let the read-only inspection decide, or check receipts under `~/.ha-manager/services/<serviceId>/receipts/` on the host.
- Keep an independent backup SSH access to the target server.

## Limits

- The `ha-manager-lab-stateless:1` image is used only for the disposable lab and is loaded locally into the lab Docker daemon.
- Access plans go through [access points](access-points.md).
- Pairwise latency measurement is not yet provided by the worker.
