#!/usr/bin/env bash
set -euo pipefail
umask 077

node infra/control-plane/config-check.mjs
exec flock --no-fork --nonblock /data/ha-manager.lock bash -euo pipefail -c '
  pnpm --filter @ha-manager/db db:migrate
  exec node infra/control-plane/supervisor.mjs
'
