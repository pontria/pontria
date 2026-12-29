#!/usr/bin/env bash
set -euo pipefail

state=/var/lib/ha-lab
port=${LAB_SSH_PORT:-22}
[[ "$port" =~ ^[0-9]+$ ]] && ((port >= 1 && port <= 65535))

mkdir -p /run/sshd /var/log "$state"

if [ -f /var/run/docker.pid ]; then
  pid=$(cat /var/run/docker.pid)
  if ! kill -0 "$pid" 2>/dev/null || ! tr '\0' ' ' < "/proc/$pid/cmdline" | grep -q '[d]ockerd'; then
    rm -f /var/run/docker.pid /var/run/docker.sock
  fi
fi

dockerd --host=unix:///var/run/docker.sock >/var/log/dockerd.log 2>&1 &
dockerd_pid=$!
for _ in $(seq 1 90); do
  if docker --host unix:///var/run/docker.sock version >/dev/null 2>&1; then break; fi
  if ! kill -0 "$dockerd_pid" 2>/dev/null; then
    cat /var/log/dockerd.log >&2
    exit 1
  fi
  sleep 0.5
done
docker --host unix:///var/run/docker.sock version >/dev/null
chmod 0666 /var/run/docker.sock

if ! id labssh >/dev/null 2>&1; then
  adduser -D -s /bin/sh labssh
  passwd -d labssh >/dev/null
fi
mkdir -p /home/labssh/.ssh
chown labssh:labssh /home/labssh/.ssh
chmod 0700 /home/labssh/.ssh

if [ ! -f "$state/ssh_host_ed25519_key" ]; then
  ssh-keygen -q -t ed25519 -N '' -f "$state/ssh_host_ed25519_key"
fi
chmod 0600 "$state/ssh_host_ed25519_key"
chmod 0644 "$state/ssh_host_ed25519_key.pub"

if [ ! -f "$state/authorized_keys" ]; then
  : > "$state/authorized_keys"
fi
chown labssh:labssh "$state/authorized_keys"
chmod 0600 "$state/authorized_keys"
ln -sfn "$state/authorized_keys" /home/labssh/.ssh/authorized_keys

cat > /run/sshd/lab_config <<CONFIG
Port $port
HostKey $state/ssh_host_ed25519_key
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
exec /usr/sbin/sshd -D -e -f /run/sshd/lab_config
