# SSH Inventory

Create the server in **Servers**, with the name, address, SSH port and dedicated account. The authorized network is no longer requested: it is inferred from the address (exact IP as `/32` or `/128`, or resolved address for a hostname, with a `0.0.0.0/0` fallback if the name is resolvable only from the worker) and remains enforced by the worker to prevent forbidden internal targets. The **Failure domain** is optional in the advanced options; it becomes required again, with distinct values, for nodes in an HA cluster. Select the direct, private or via already verified bastion path in the same workspace. When the same address and port already match a server in the workspace, the form displays a **Server already exists** warning but allows continuing, for example for a test. The worker resolves the name, chooses an address in the authorized network and uses that address for the session. The private network must be reachable from the container or through the selected bastion.

After creation, the panel opens the server detail page directly to complete configuration. Copy the **panel public key** with the copy button next to the value, add it to `authorized_keys` for the SSH account, then click **Verify and connect**: the panel establishes the SSH session, approves and records the host key fingerprint on the first successful exchange, checks this fingerprint on every subsequent connection, collects system facts and installs Docker Engine + Compose if necessary. Automatic installation uses the distribution's package manager (`apt-get` or `dnf`/`yum`) and requires a root account or `sudo -n` without a password; otherwise a message indicates the required manual action. Once the connection is verified, an **Install Docker and Compose** button allows rerunning this bootstrap if prerequisites are still missing. A **manual fingerprint verification** remains available in the advanced options to pin the key out of band before any connection. Deleting a server from its detail page removes its connection, observations, diagnostics and SSH secrets from the panel; deletion is refused if a deployment, volume, cluster, voter, access point, bastion or ongoing diagnostic still uses it. Remote removal commands are not executed automatically: removing the public key from `authorized_keys` remains manual.

For a record without an SSH connection, choose **Configure SSH connection**. This action adds the connection to the existing record and keeps its identifier and name. Then confirm the connection with **Verify and connect**.

## Establishing trust

The standard flow is trust on first successful exchange: **Verify and connect** records the server host key and its fingerprint, then checks them on every session. To pin the fingerprint before any connection, use the advanced manual verification: from a trusted console on the server, obtain the Ed25519 host public key and its fingerprint with the system's OpenSSH tools. On Debian, the usual commands are as follows.

```sh
cat /etc/ssh/ssh_host_ed25519_key.pub
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

In the form, enter the `ssh-ed25519 …` part of the first command, without its comment, and the `SHA256:…` fingerprint from the second. Perform this comparison out of band, including for the bastion. An unexpected fingerprint must be verified from the console before replacement in the panel.

Copy the **panel public key** into `~/.ssh/authorized_keys` for the dedicated account through this trusted access. Verify ownership, the 700 mode on `.ssh` and the 600 mode on the file. Test the server in the panel. The verification SFTP transfer reads a fixed system file. Facts and observation date are associated with the server.

## Live usage

The detail page of a verified server displays CPU, memory, download and upload usage. The panel reads `/proc` over SSH, with no agent on the host, only while the page is open and visible. Leaving the detail page, changing servers or hiding the tab stops reading. No sample is recorded. Operators and administrators see these metrics; no periodic diagnostic is launched for this view.

## Docker and rotation

If Docker is absent, plan its installation and that of Compose on the server according to the distribution. If Docker is inaccessible, first confirm the service and the account's permissions. Access to the standard Docker daemon is equivalent to administrator access. [Docker reference](https://docs.docker.com/engine/install/linux-postinstall/)

For rotation, prepare the new key and add it to the server. Test it in an independent session. After a successful test, remove the old entry from `authorized_keys`. Confirm the rotation in the panel. The worker verifies the new connection and the effective rejection of the old key before revoking it from the vault.

To remove access, disable it in the panel then remove the entry from the file on the server. The state remains pending until key rejection has been observed from the worker. Once removal is confirmed, the private secret is deleted from the vault and **Regenerate access key** creates a new identity: copy the new public key into `authorized_keys`, then click **Verify and connect**. Keep an independent backup access, for example the provider console with a distinct administration account. After an SFTP outage, first rerun a read-only diagnostic.

## Persistent lab

`pnpm lab:up` rebuilds the panel image, then starts three persistent Docker VPSs and the panel on the same network. The addresses are `10.40.0.11`, `10.40.0.12` and `10.40.0.13`, CIDR `10.40.0.0/24`, account `labssh`. The panel is at http://127.0.0.1:31574. `pnpm lab:down` preserves the volumes. Details: [VPS lab](lab-vps.md).

Inventory tests remain disposable and create their own networks.

## Run the inventory test

```sh
pnpm lab:build
docker build -t ha-manager:ssh-lab infra/lab/ssh
HA_SSH_IMAGE=pontria:local pnpm test:docker:ssh
```

With Chromium Playwright installed, `HA_SSH_BROWSER=1 HA_SSH_IMAGE=pontria:local pnpm test:docker:ssh` also captures the inventory screen. The test creates its own networks, three Linux targets and a disposable volume. Only the panel port is published on the loopback interface.
