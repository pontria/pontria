#!/usr/bin/env sh
set -eu
if [ -f /tmp/ssh-delay-transfer ]; then
  exec python3 /usr/local/libexec/sftp-relay.py
fi
exec /usr/lib/openssh/sftp-server
