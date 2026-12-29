# Security

Pontria is **alpha** software that handles SSH access, cluster credentials, and infrastructure operations. Caution is advised before any use on sensitive environments.

## Supported Versions

| Version         | Security Support                          |
| --------------- | ----------------------------------------- |
| `0.1.x` (alpha) | Fixes as long as the branch is maintained |

## Reporting a Vulnerability

Please do **not** open a public issue to report a vulnerability.

Use the repository's **GitHub Security Advisories** ("Security" → "Report a vulnerability") or contact the maintainers privately. Include if possible:

- the affected version and environment (browser, Docker, target hosts);
- a description of the attack scenario and its impact;
- minimal reproduction steps;
- any useful evidence or logs, **redacted of all secrets**.

Reports are handled confidentially. A fix and a changelog entry will be published as soon as possible.

## Scope

Particularly in scope:

- authentication, sessions, role-based access controls, and administrative actions;
- secret generation, storage, and disclosure (SSH keys, database credentials, backup secrets);
- remote execution via OpenSSH/SFTP, host key verification, and command injection;
- deployment isolation, volume cleanup, and deletion capabilities;
- validation of contracts, generated Compose files, and backup/restore operations;
- pinned npm dependencies and Docker images.

## Operational Best Practices

- Expose the panel behind HTTPS and a trusted reverse proxy; never publish the API over HTTP on the Internet.
- Generate distinct random secrets for `BETTER_AUTH_SECRET` and `HA_MASTER_KEY`, and keep the master key separate from backups of `/data`.
- Remove `HA_BOOTSTRAP_TOKEN` from the environment after the first installation.
- Use a dedicated SSH account and distinct panel identities per environment; keep independent emergency access to servers.
- Reserve destructive operations (volume purging, full cluster deletion) for test environments until the version is stabilized.
- Regularly update the image and dependencies; the changelog details security fixes.

## Known Limitations

- No external security audit has been conducted on this alpha yet.
- Authentication rate limiting is stored in memory and resets when the instance restarts.
