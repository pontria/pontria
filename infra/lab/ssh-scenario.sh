#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
umask 077

lab=/run/lab
port=22422
mkdir -p /run/sshd
useradd -m -s /bin/sh labssh
passwd --delete labssh >/dev/null

for key in host replacement client unauthorized; do
  ssh-keygen -q -t ed25519 -N '' -f "$lab/$key"
done

install -d -m 0700 -o labssh -g labssh /home/labssh/.ssh
install -m 0600 -o labssh -g labssh "$lab/client.pub" /home/labssh/.ssh/authorized_keys
cat > "$lab/sshd_config" <<CONFIG
Port $port
ListenAddress 127.0.0.1
HostKey $lab/host
PidFile $lab/sshd.pid
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitEmptyPasswords no
PubkeyAuthentication yes
UsePAM no
AllowUsers labssh
DisableForwarding yes
Subsystem sftp internal-sftp
CONFIG

printf '[127.0.0.1]:%s %s\n' "$port" "$(cat "$lab/host.pub")" > "$lab/known_hosts"
printf '[127.0.0.1]:%s %s\n' "$port" "$(cat "$lab/replacement.pub")" > "$lab/changed_hosts"
touch "$lab/empty_hosts"

cat > "$lab/ssh_config" <<CONFIG
Host *
    HostName 127.0.0.1
    Port $port
    User labssh
    BatchMode yes
    StrictHostKeyChecking yes
    IdentitiesOnly yes
    IdentityAgent none
    ForwardAgent no
    ClearAllForwardings yes
    GlobalKnownHostsFile /dev/null
    ConnectTimeout 2
    ConnectionAttempts 1
Host lab
    IdentityFile $lab/client
    UserKnownHostsFile $lab/known_hosts
Host changed
    IdentityFile $lab/client
    UserKnownHostsFile $lab/changed_hosts
Host unknown
    IdentityFile $lab/client
    UserKnownHostsFile $lab/empty_hosts
Host unauthorized
    IdentityFile $lab/unauthorized
    UserKnownHostsFile $lab/known_hosts
CONFIG

/usr/sbin/sshd -t -f "$lab/sshd_config"
/usr/sbin/sshd -D -f "$lab/sshd_config" &
sshd_pid=$!
trap 'kill "$sshd_pid" 2>/dev/null || true; wait "$sshd_pid" 2>/dev/null || true' EXIT
for ((attempt=0; attempt<30; attempt++)); do
  if [[ -f "$lab/sshd.pid" ]]; then break; fi
  kill -0 "$sshd_pid"
  sleep 0.1
done

ssh -F "$lab/ssh_config" lab true
printf 'SSH trusted host and authorized key: PASS\n'

printf 'ha-manager-ssh-lab\n' > "$lab/payload"
printf 'put %s upload.tmp\nrename upload.tmp upload.txt\nget upload.txt %s\nrm upload.txt\n' \
  "$lab/payload" "$lab/download" | sftp -q -F "$lab/ssh_config" -b - lab >/dev/null
cmp "$lab/payload" "$lab/download"
printf 'SFTP stage, rename, and round trip: PASS\n'

assert_refused() {
  local host=$1 expected=$2 log="$lab/refused.log"
  if ssh -F "$lab/ssh_config" "$host" 'touch refused-connection' >"$log" 2>&1; then
    printf 'Connection unexpectedly accepted: %s\n' "$host" >&2
    exit 1
  fi
  if ! grep -Fq "$expected" "$log"; then
    printf 'Connection produced the wrong diagnostic: %s\n' "$host" >&2
    exit 1
  fi
  printf 'SSH %s refused with expected diagnostic: PASS\n' "$host"
}

assert_refused unknown 'Host key verification failed'
assert_refused changed 'REMOTE HOST IDENTIFICATION HAS CHANGED'
assert_refused unauthorized 'Permission denied (publickey)'
ssh -F "$lab/ssh_config" lab 'test ! -e refused-connection'
dpkg-query -W openssh-client openssh-server
