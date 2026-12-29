# Pontria Cloud

**Status — Plan to be implemented later.**

## Scope

Pontria Cloud hosts, updates, monitors and backs up the Pontria panel and its worker. Customers provide and pay for their Linux servers. PostgreSQL, Redis, applications and their volumes run on the customer's servers. VPS provisioning and databases hosted by Pontria are out of scope.

The offering covers backup and restoration of the panel. Cluster backup policies and their destinations are the customer's responsibility. A panel outage suspends operations that depend on the worker. Already-deployed clusters, proxies and local mechanisms continue to operate according to their own state and quorum. See the [deployment guide](../../docs/deployment.md) and [project status](../../docs/status.md).

## Proposed architecture for the beta

- **Shared portal.** A user can belong to several organizations. The organization carries memberships, entitlements, the instance and, eventually, the subscription. The portal verifies membership server-side before granting access to the relevant instance.
- **Instance per organization.** Reuse the Pontria image with one panel, one OpenSSH/SFTP worker, one SQLite volume, one master key and backups specific to each organization. Multiple instances can share a host. The portal keeps service metadata and instance references. SSH keys and cluster secrets are kept within the scope of their instance.
- **Access separation.** Isolate volumes, secrets, tunnels, tasks, network traffic and backup artifacts. Check permissions in the panel and worker, and propagate the organization identity through operations and audit. Each worker must only be able to reach destinations authorized for its organization. Internal platform services and other instances must be unreachable from connections requested by a customer.
- **Adding a server.** The organization administrator authorizes a dedicated SSH key, confirms the host fingerprint and runs a diagnostic. The worker uses typed operations. After an outage, it verifies the remote state before resuming any mutation.
- **Autonomy and reversibility.** Provide a protected export of panel data and recovery material, self-hosted restoration and revocation of Cloud access. During the transfer, only one instance must be able to launch mutations on the same resources.

Coolify serves as a reference for the customer-provided server journey and per-team permissions. The per-organization deployment described here is a proposed choice for Pontria. [Coolify Cloud journey](https://coolify.io/docs/start-with-cloud) · [Team isolation](https://coolify.io/docs/core/team/members/overview)

## Split between the public and private repositories

The proposed model relies on two repositories and a single Pontria image shared by self-hosted and Cloud installations.

| Repository                    | Responsibilities                                                                                                                                                                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`pontria` (public)**        | Panel, versioned API, OpenSSH/SFTP worker, inventory, cluster management, roles, backup and restoration. This repository builds and publishes the Pontria image. Panel and engine fixes are delivered here for both installation modes. |
| **`pontria-cloud` (private)** | Shared portal, Cloud organizations, portal invitations, subscriptions and quotas, Pontria instance provisioning, HTTPS routing, updates, monitoring and service operations. This repository deploys the image published by `pontria`.   |

- **Contract between repositories.** Cloud uses the published image, documented configuration options and versioned APIs. It decides which instance to create, update or suspend. The Pontria instance authorizes operations on its own resources and executes them via its worker. Shared changes go through the public repository.
- **Identity and secrets.** The portal keeps the link between the organization and its instance. For sign-in, evaluate OpenID Connect as a public, optional integration while keeping the usual self-hosted sign-in. The portal verifies organization membership. The instance controls its own session and enforces its roles. Each instance keeps the SSH keys and cluster secrets of its organization.
- **Publication and deployment.** The public repository publishes the versioned image following the [Pontria publication pipeline](../../docs/deployment.md). The private repository references its immutable digest, validates compatibility and lab restoration, then deploys progressively per organization. Changes specific to the portal or billing follow the private repository pipeline.

## Sign-up and sign-in flow

### Sign-up and opening the first workspace

1. **Create an account on the portal (`pontria-cloud`).** The user enters and verifies their email address. During the beta, opening a workspace requires a valid invitation. In self-service, the portal will verify eligibility and, depending on the commercial plan, subscription activation.
2. **Create or join an organization (`pontria-cloud`).** The creator becomes owner of the new organization. A team invitation is tied to an organization, the recipient's verified email address and a role. Accepting it adds the member to the existing organization. The link expires and can only be used once.
3. **Prepare the panel (`pontria-cloud`).** The portal starts provisioning the new organization's instance and displays its status. A reload or retry after an error resumes the same operation. An existing organization reuses its instance. The **Open Pontria** button becomes available once the instance is ready.
4. **Open the first session (`pontria`).** The portal verifies membership and redirects the user to the selected organization's instance. The instance validates its identity and access to that organization, maps the external identity to a local profile, applies the intended role and opens its own session. The user lands on the panel and can add a server according to their permissions.

### Subsequent sign-ins and exchanges between repositories

- **From the portal.** The user signs in, chooses an organization among those they belong to and opens its panel. To change organization, they return to the selector. Each instance limits its session to its own domain and organization.
- **From a direct link.** The instance redirects to the sign-in flow if the session is missing or expired. After the portal verifies access, it reopens the requested page if its route is authorized on that instance. A denied access shows a dedicated page and a return to the portal.
- **Integration to evaluate.** For the OpenID Connect scenario, `pontria-cloud` handles Cloud authentication and checks membership of the requested organization. `pontria` includes the optional sign-in client, validates the response for the expected instance and organization, then establishes its local session. The durable link uses the stable identifier of the external identity and its issuer. The verified email address is used to accept the invitation. The effective role is checked on the instance side from entitlements transmitted and validated server-side.
- **Sign-out and revocation.** Distinguish closing the panel session from global Cloud sign-out. Removing a member or lowering their role must apply to already-open sessions. Provide instance-side invalidation and a maximum propagation delay to be verified. New sign-ins by a removed member are refused as soon as revocation occurs.

Acceptance testing covers email verification, concurrent organization creation, invitation acceptance and expiration, access to two organizations from the same account, direct link after session expiration, denial of access to another instance and revocation during an active session. Also verify the usual self-hosted sign-in flow.

## Payment and subscription management

The subscription is attached to the organization. Its owner and members authorized to manage billing can view the plan, pay and modify the subscription. The private repository `pontria-cloud` handles payments, invoices and plan-related entitlements. The public repository `pontria` enforces the Cloud access entitlements needed by the panel and worker. Payment data remains with the provider and the portal keeps the references needed for billing.

### Subscription and first payment

1. The billing manager opens **Billing** in the organization, chooses a plan and checks the amount, currency, renewal frequency and number of included servers. In invitation-only beta, access may be granted without payment according to pilot terms.
2. The portal associates the payment attempt with the organization and opens the provider's payment page. If cancelled or failed, the user returns to **Billing** and can try again. If confirmation is delayed, the portal displays **Payment pending**.
3. The portal activates the subscription after server-side verified confirmation. The browser return displays the payment status. Repeated or out-of-order notifications are reconciled against the provider's state and processed idempotently to avoid double activation or a second provisioning.
4. For a first subscription, the portal starts provisioning or reuses the instance already associated with the organization. It displays payment status and panel status separately. If payment succeeds and provisioning fails, the payment remains recorded and the portal can retry provisioning without a new charge.

### Renewal, plan change and termination

| Action                | Flow and effect                                                                                                                                                                                                                                          |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| View billing          | The portal displays the plan, used quota, next due date or end date, displayable payment method and invoice history with downloads.                                                                                                                      |
| Update payment method | The billing manager opens the form hosted by the provider. After confirmation, the portal refreshes the displayed status.                                                                                                                                |
| Change plan           | Display the new price, effective date and amount due before confirmation. For a quota decrease, display the affected servers and require compliance before it takes effect. A quota decrease must not trigger any automatic sign-out or server deletion. |
| Renew                 | After payment confirmation, extend the period and make the invoice available. On failure, report the unpaid invoice, notify the billing manager and allow them to update the payment method and regularize.                                              |
| Terminate             | Schedule the end at the end of the paid period. See the [termination and migration flow](#termination-and-migration-to-self-hosted).                                                                                                                     |
| Reactivate            | After regularization or a new subscription as applicable, reopen access to the existing instance as long as its data is retained. Before resuming an interrupted mutation, the worker checks the remote state.                                           |

In case of non-payment, the portal may grant a grace period before suspending the panel and tasks that depend on the worker. During suspension, the billing manager keeps access to **Billing** and the export flow. The customer's servers, clusters and volumes remain in place. Operations already started follow the interruption recovery rules. On closure, erasure covers data hosted by Pontria Cloud, after the announced retention period. The exit flow provides for revoking Cloud keys on the customer's servers.

The provider, payment methods, currencies, proration rules and grace and retention periods remain to be defined before self-service. Acceptance testing covers accepted, declined, abandoned or late-confirmed payments, duplicate or out-of-order notifications, provisioning failure after payment, billing entitlements, unpaid renewal, reactivation, export and termination. Verify that a subscription change only affects the organization that requested it.

## Termination and migration to self-hosted

Termination and migration are two distinct actions. The billing manager can schedule the end of the subscription. Only an organization owner, after re-authentication, can export panel secrets and initiate the transfer of control. The customer can export and prepare the migration before terminating. Applications, running databases and their volumes remain on their servers.

### Terminate the subscription

1. From **Billing**, the billing manager views the last full-access day, the export deadline and the planned date of panel data purge. They confirm disabling renewal. The portal records the request idempotently, displays the **Termination scheduled** status and sends a confirmation.
2. Until the due date, the billing manager can withdraw the request. Panel access continues as long as the subscription and Cloud control are active. A transfer already finalized to self-hosted requires an explicit switch back before restoring Cloud control.
3. At the due date, the portal closes operational access and stops the Cloud worker from accepting new tasks. It applies the shutdown and verification procedure for in-progress operations before removing the instance from service. During the exit window, authorized people retain access to invoices and export. The portal displays the applicable dates and confirms the end of the exit window.
4. After the announced period, delete panel data according to the retention policy, with a separate deadline for backup copies and billing records if necessary. Closing the Cloud account does not trigger any remote deletion of servers, clusters or volumes.

### Transfer the panel and control

1. **Prepare the target.** From **Export to self-hosted**, the owner obtains the compatible image version or digest, prerequisites and restoration procedure. Install the public image on a host controlled by the customer with a fresh volume. Verify that it has independent SSH access to the servers and that the target can reach them.
2. **Export and verify.** Produce a consistent, encrypted SQLite backup with a manifest of version, integrity and content. Include the inventory, configurations, backup repository references and secrets needed for recovery. Provide the organization-specific recovery material separately through a protected channel. Specify in the manifest how Cloud-stored artifacts are handled and what must be copied separately. Current panel restoration requires the corresponding master key. [Deployment guide](../../docs/deployment.md) · [Operations center](../../docs/operations-center.md)
3. **Perform a control restoration.** Verify integrity, local administrator access, required roles and resource presence on the target. Portal sessions and Cloud subscriptions belong to the portal. Plan for enabling local access and recreating the necessary team access and tokens. Keep the target worker in observation mode during preparation.
4. **Switch control.** Block new Cloud mutations and let in-progress operations finish. If their result remains uncertain, check the actual state of the servers before resuming. Export the final state and restore it on the target. Verify the inventory, host fingerprints, cluster health and backup access. Install and test the target's SSH keys with the customer's independent access, enable its worker, then revoke the old worker's access. Only one instance can mutate the same resources at any time. Review old or interrupted tasks from the remote state before resuming them.
5. **Confirm resumption.** Verify application connections, scheduled backups, alerts and monitoring tasks from the target. If restoration fails before the target worker is enabled, keep that target isolated and resume Cloud control only after verifying the remote state and if Cloud access is still available. After activation, any rollback requires the same transfer procedure in reverse.

Acceptance testing must cover termination alone, its cancellation before the due date, export during the exit window, restoration on a fresh volume, an outage during a mutation and resumption without two active workers. Verify continuity of application traffic, revocation of Cloud access and panel closure without loss of remote volumes.

## Migration from self-hosted to Pontria Cloud

The owner can choose **Import a self-hosted panel** when opening a Cloud organization. The proposed beta flow restores a source instance into a new, dedicated Cloud instance. Merging into an already-used Cloud panel is a separate flow. The transfer covers the panel and control. Applications, databases, access points and volumes remain on the customer's servers.

1. **Prepare the organization and check compatibility.** Verify owner authorization on the Cloud side and their administrator access to the source panel. Verify organization eligibility, panel version and schema, server quota and presence of recovery material. Display incompatibilities before preparing the switch and indicate, if necessary, the intermediate version to install on the source.
2. **Export from the self-hosted panel.** Produce a consistent, encrypted SQLite backup with a manifest indicating version, integrity, resources and items to transfer separately. Include inventory, configurations, backup policies and references, and secrets needed for recovery. Transmit recovery material through a separate protected channel. Current restoration requires the corresponding master key. Plan an isolated restoration and re-encryption of secrets under the Cloud instance's own key before activation, then remove temporary recovery material. Document separately the transfer of historical backups that depend on it. [Deployment guide](../../docs/deployment.md) · [Operations center](../../docs/operations-center.md)
3. **Restore and verify without mutation.** Load the export into the new Cloud instance, with the worker in observation mode. Verify inventory, cluster health, backup repository access and SSH/SFTP reachability from the Cloud network. Prepare network permissions and dedicated Cloud keys, then check host fingerprints. Invite members via the Cloud portal and verify their roles. Source panel sessions and tokens must be invalidated in the Cloud instance and integrations must receive new tokens.
4. **Switch control.** Stop new mutations on the self-hosted side and let in-progress operations finish. Examine server states if an operation's result remains uncertain. Make a final export, restore it and repeat the checks on the target. Enable its worker only after confirming that the source worker can no longer modify these resources. Review pending tasks according to the observed state before resuming them.
5. **Validate and close.** Verify panel access, application connections, existing access points, monitoring, alerts and the next scheduled backup run. Temporarily keep the source copy and its recovery material secure, with the worker stopped. After accepting the migration, revoke the old control keys on the servers while keeping an independent backup access.

Before the Cloud worker is enabled, a failure leaves the customer able to continue or resume control on the source after verifying the remote state. After activation, a return to self-hosted requires an explicit transfer and an up-to-date backup of the Cloud panel. Avoid restarting an old copy with its worker active.

Acceptance testing covers an incompatible version, an invalid backup, a server unreachable from Cloud, an interruption during import, handling of source sessions and tokens, rollback before and after the switch, traffic continuity and mutation exclusivity. On a new import attempt, reuse the prepared Cloud instance without creating a duplicate or overwriting a live panel.

## Pontria Cloud backup and restore

### Covered data and backup tracking

| Scope                              | Data to back up                                                                                                                                                                                  | Restoration unit                                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| **Cloud portal (`pontria-cloud`)** | Organizations, memberships, links between organizations and instances, deployment metadata and billing references. Also keep the items needed to restore routing and notifications.              | Full portal in case of a shared failure. Reconcile access, instances and billing before returning to service. |
| **Pontria instance (`pontria`)**   | Consistent SQLite backup, inventory, configurations, encrypted secrets, task states and references to cluster backup repositories. Provide the master key and image version needed for recovery. | A new instance and volume for the affected organization.                                                      |
| **Customer servers**               | Customer policies cover PostgreSQL and Redis data, application volumes and their backup repositories. The panel can drive operations according to configured policies.                           | Workload-specific procedures, with each engine's backup and restore mechanisms.                               |

Schedule automatic backups for the portal and instances. Produce a verified backup before a schema change or major maintenance operation. For the instance, reuse the documented consistent SQLite backup mechanism. Encrypt copies and keep them off the runtime host. The restoration catalog links each copy to its scope, creation date, version and integrity check result. Keep recovery material separately, under restricted and logged access, throughout the retention period of the copies that depend on it. [Deployment guide](../../docs/deployment.md) · [Operations center](../../docs/operations-center.md)

The organization owner sees the last verified point and the backup status of their panel. They can report an incident or request a restoration. The operations team receives an alert on failure or when the recovery point is too old, keeps the last verified point and records the retry. To move back to their own servers, the owner follows the [export to self-hosted flow](#termination-and-migration-to-self-hosted).

### Frequency, retention and beta objectives

| Scope                                 | Automatic frequency                             | Alert if the last verified point is older than | Target RPO | Target RTO |
| ------------------------------------- | ----------------------------------------------- | ---------------------------------------------- | ---------- | ---------- |
| Cloud portal                          | Every 30 minutes                                | 45 minutes                                     | 1 hour     | 4 hours    |
| Panel and worker of each organization | Hourly, staggering start times on the same host | 90 minutes                                     | 2 hours    | 8 hours    |

For both scopes, keep all verified points from the **last 48 hours**, then **one point per day for up to 14 days** and **one point per week for up to 28 days**. Daily and weekly points are selected from existing verified copies. Keep pre-maintenance backups for at least 7 days, then apply normal rotation. Delay automatic expiration if it would delete the last verified point of an active service. After an organization closes, apply the end-of-export and purge deadlines announced to the customer.

**RPO** measures the gap between the start of the incident and the data timestamp of the verified point actually restored. **RTO** runs from the start of observed unavailability to validated service resumption. For the portal, recovery covers sign-in, access to organizations, routing to instances and billing reconciliation. For an organization, it covers panel access, server diagnostics and safe resumption of authorized tasks. On host loss, measure RTO until the last affected organization resumes.

These internal targets apply to the Pontria Cloud service during the beta. PostgreSQL, Redis and customer volumes backups follow their own objectives. Verify the targets on a fresh host with the density planned for the beta and measure actual storage volume to confirm the budget. Rehearse a restoration exercise every month during the beta and record discrepancies with corrective actions.

### Restoring and resuming service

1. **Choose the recovery point.** Identify whether the incident affects an instance, the portal or both. Select a verified copy for the right scope. Record the time of the selected point, changes likely to be lost and expected impact before the switch. For a request concerning an organization, verify the requester's identity and entitlements.
2. **Restore in an isolated environment.** For an instance, use a fresh volume and a compatible version. Verify SQLite integrity, secret decryption, organization membership and inventory. Leave its worker in observation mode. For the portal, verify organization-to-instance mappings, then reconcile billing with the provider before re-enabling events and provisioning operations.
3. **Reconcile changes made since the backup.** Confirm current memberships and revocations of sessions, tokens and keys. Verify host fingerprints, observe servers and compare remote state with restored operations. Ambiguous operations remain blocked until verified. An old copy must not restore revoked access or reopen a closed organization.
4. **Switch routing and resume tasks.** Verify that the old instance can no longer modify the servers. Redirect the portal to the restored instance, validate owner sign-in and SSH/SFTP diagnostics, then resume authorized tasks. Confirm monitoring, alerts and execution of a new verified backup. On failure before the switch, keep the target isolated and evaluate another recovery point.
5. **Close the incident.** Inform affected organizations of the point actually restored, changes to redo and tasks still pending. Record delays and verifications in the operations log.

Acceptance testing covers a corrupted copy, an unavailable recovery key, a request concerning another organization, loss of the portal or an instance host, and an interrupted mutation. Verify continuity of workloads on the customer's servers while the panel is restored.

## Phases and exit criteria

| Phase                    | Work                                                                                                                                      | Exit criteria                                                                                                                                                                                                                          |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Lab**                  | Deploy the portal and two organizations on test servers. Automate instance creation and recovery with idempotent operations.              | Replayed creation produces a single instance. Each organization accesses only its resources, including through the API and via the worker. Test removal of a member and revocation of an SSH key.                                      |
| **Invitation-only beta** | Enable invitations, encrypted backups at the planned cadence and retention, progressive updates, panel monitoring and support procedures. | Validate portal and instance RPO and RTO on a fresh host, task resumption and an exit to self-hosted. Verify continuity of already-deployed services during panel outage.                                                              |
| **Self-service**         | Automate billing, quotas, suspension and closure. Define pricing, per-host capacity, region, retention periods and support.               | Validate sign-up, payment, suspension and reactivation flows. Verify that these operations and subscription closure preserve customer workloads and volumes. Validate capacity, recovery objectives and security review before launch. |

Isolation tests must cover resource identifiers referenced from another organization, sessions and invitations, SSH tasks, event streams, tunnels, logs, keys and backups. They must also verify that misrouting or recovery after an interruption never triggers a mutation at another customer.

## Cost estimate per organization

Indicative monthly budget in euros excluding tax for a beta in a European region, with one Pontria instance per organization on shared hosts. Amounts are budget assumptions to be confirmed before purchase. Customer VPSs and backup storage for their clusters are at their expense.

| Item                       |      Monthly budget | Assumption                                                                                                                                     |
| -------------------------- | ------------------: | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Instance host              |        €12 per host | 4 vCPU, 8 GB RAM and 80 GB disk, IPv4 included in the envelope. [Hetzner configuration example](https://www.hetzner.com/cloud/cost-optimized/) |
| Portal and HTTPS entry     | €9 for the platform | A small shared server for the portal, routing and its database.                                                                                |
| Object storage             | €6 for the platform | Envelope for encrypted panel backups within the base quota. [Hetzner object storage](https://www.hetzner.com/storage/object-storage/pricing/)  |
| Monitoring, emails and DNS | €5 for the platform | Starter envelope for low volume.                                                                                                               |

The calculation assumes **8 organizations per host**, i.e. 6 GB usable at 768 MiB per instance and 2 GB reserved for the system and spikes. This is a density assumption to be verified with concurrent SSH operations, backups, SSE connections and updates. Add a host if CPU, memory or disk reaches its limit before the planned number of instances.

| Active organizations | Instance hosts | Total infrastructure per month | Infrastructure per organization per month |
| -------------------: | -------------: | -----------------------------: | ----------------------------------------: |
|                    1 |              1 |                            €32 |                                    €32.00 |
|                    4 |              1 |                            €32 |                                     €8.00 |
|                    8 |              1 |                            €32 |                                     €4.00 |
|                   16 |              2 |                            €44 |                                     €2.75 |
|                   24 |              3 |                            €56 |                                     €2.33 |

At 8 organizations, if tests limit density to 4 instances per host, the cost rises to **€5.50 per organization per month**. A provisioned standby host adds €12 to the shared budget. The scenarios in the table cover a beta with on-incident restoration. An architecture with portal failover and instance redundancy requires a separate estimate.

To estimate the full recurring cost, add payment processing fees, shared operations time distributed across organizations and support time per organization. With a labor cost of €30/h, 2 h of shared operations per month and 10 minutes of support per organization, the 8-organization scenario amounts to **€16.50 per organization per month before payment processing fees** (€4 infrastructure, €7.50 operations and €5 support). Initial development and onboarding support should be budgeted separately. Measure these items during the beta before setting the sale price.

## Future multi-tenancy

A shared application for multiple organizations is a possible evolution if costs or instance operational load justify it. Pontria has `Workspace`, `Membership` and resources tied to `workspaceId`. Sharing would require dedicated validation of boundaries between organizations in the API, storage, tasks, workers, network and restoration. The shared portal makes it possible to offer a single entry point from the beta onward.
