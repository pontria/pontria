#!/usr/bin/env bash
set -euo pipefail

port=${LAB_SSH_PORT:-22}
[[ "$port" =~ ^[0-9]+$ ]] && ((port >= 1 && port <= 65535))

mkdir -p /run/sshd /var/log
dockerd --host=unix:///var/run/docker.sock >/var/log/dockerd.log 2>&1 &
for _ in $(seq 1 90); do
  if docker --host unix:///var/run/docker.sock version >/dev/null 2>&1; then break; fi
  sleep 0.5
done
docker --host unix:///var/run/docker.sock version >/dev/null
chmod 0666 /var/run/docker.sock

adduser -D -s /bin/sh labssh
passwd -d labssh >/dev/null
mkdir -p /home/labssh/.ssh
chown labssh:labssh /home/labssh/.ssh
chmod 0700 /home/labssh/.ssh
: > /home/labssh/.ssh/authorized_keys
chown labssh:labssh /home/labssh/.ssh/authorized_keys
chmod 0600 /home/labssh/.ssh/authorized_keys
ssh-keygen -q -t ed25519 -N '' -f /run/sshd/orchestration_host
ssh-keygen -q -t ed25519 -N '' -f /etc/ssh/ssh_host_ed25519_key

cat > /run/sshd/orchestration_config <<CONFIG
Port $port
HostKey /run/sshd/orchestration_host
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitEmptyPasswords no
AllowUsers labssh
AllowAgentForwarding no
AllowTcpForwarding no
AllowStreamLocalForwarding no
PermitTTY no
PermitTunnel no
X11Forwarding no
Subsystem sftp /usr/lib/ssh/sftp-server
CONFIG
exec /usr/sbin/sshd -D -e -f /run/sshd/orchestration_config
