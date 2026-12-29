# Three-VPS lab

A lab Compose stack provides three persistent Linux hosts with SSH, SFTP and nested Docker, plus a Control Plane on the same Docker network. It is used to exercise inventory and remote operations against real isolated targets.

The worker started by `pnpm dev` runs on the host machine; the SSH executor refuses loopback and Docker bridge addresses are not always reachable from the host (notably with Docker Desktop). The lab panel therefore runs in Docker, reachable on loopback.

## Topology

| Role  | Name                | Address      | Publication       |
| ----- | ------------------- | ------------ | ----------------- |
| Panel | `pontria-lab-panel` | `10.40.0.10` | `127.0.0.1:31574` |
| VPS   | `pontria-lab-vps-1` | `10.40.0.11` | none              |
| VPS   | `pontria-lab-vps-2` | `10.40.0.12` | none              |
| VPS   | `pontria-lab-vps-3` | `10.40.0.13` | none              |

Network: `pontria-lab-net`, CIDR `10.40.0.0/24`. Host SSH account: `labssh`. VPS containers are privileged for the nested Docker daemon. Do not publish their SSH ports.

## Start

From the repository root:

```sh
pnpm lab:up
```

`pnpm lab:up` rebuilds the panel image `pontria:local`, builds `ha-manager:ssh-lab-dev`, starts Compose, waits for SSH and Docker in each VPS, initializes the panel if needed, registers the three servers and runs a diagnostic. `pnpm lab:build` rebuilds only the panel image. Panel secrets remain in `.data/lab/`.

|           |                        |
| --------- | ---------------------- |
| URL       | http://127.0.0.1:31574 |
| Email     | `dev@pontria.test`     |
| Password  | `pontria-dev-local`    |
| Workspace | Pontria Lab            |

`pnpm lab:status` shows the containers and panel health. `pnpm lab:register` re-registers the hosts if the panel keys changed. `pnpm lab:down` stops the containers and keeps the volumes.

`HA_LAB_PANEL_IMAGE` can point to another local tag for `lab:build` and `lab:up`.

## Persistence

The volumes `pontria-lab_vps-*-docker`, `pontria-lab_vps-*-state` and `pontria-lab_panel-data` survive `pnpm lab:down` and a `docker compose -f infra/lab/dev/compose.yaml stop`. SSH host keys and `authorized_keys` files remain in the state volumes: a restart does not change the fingerprint already confirmed in the panel.

Never run `docker compose down -v`, `docker volume rm` or `docker volume prune` on these volumes. `pnpm dev:reset` does not touch the lab.

## Limits

- Lab VPS are Alpine Docker-in-Docker containers, not Debian machines provided by a hosting provider.
- `systemctl` is not available; workloads go through the internal Docker.
- The lab panel does not have `pnpm dev` hot reload. Use `pnpm dev` to develop the UI and the lab for remote SSH, SFTP and Docker.
- Destructive operations remain reserved for this isolated lab.
