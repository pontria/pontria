#!/usr/bin/env bash
set -euo pipefail

port=${LAB_SSH_PORT:-22}
[[ "$port" =~ ^[0-9]+$ ]] && ((port >= 1 && port <= 65535))
mkdir -p /run/sshd
if [[ "${LAB_DOCKER_CLI:-0}" == 1 ]]; then
  ln -s /opt/lab-docker/docker /usr/local/bin/docker
  mkdir -p /usr/local/libexec/docker/cli-plugins
  ln -s /opt/lab-docker/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
fi
useradd -m -s /bin/sh labssh
passwd --delete labssh >/dev/null
install -d -m 0700 -o labssh -g labssh /home/labssh/.ssh
install -m 0600 -o labssh -g labssh /dev/null /home/labssh/.ssh/authorized_keys
ssh-keygen -q -t ed25519 -N '' -f /run/sshd/ssh_host

cat > /run/sshd/ssh_config <<CONFIG
Port $port
HostKey /run/sshd/ssh_host
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitEmptyPasswords no
UsePAM no
AllowUsers labssh
AllowAgentForwarding no
AllowTcpForwarding local
AllowStreamLocalForwarding no
PermitTTY no
PermitTunnel no
X11Forwarding no
Subsystem sftp /usr/local/bin/sftp.sh
CONFIG
exec /usr/sbin/sshd -D -e -f /run/sshd/ssh_config
