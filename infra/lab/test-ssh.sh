#!/usr/bin/env bash
set -euo pipefail

lab_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
image="ha-manager-ssh-lab:local"

docker build --quiet --file "$lab_dir/Dockerfile.ssh" --tag "$image" "$lab_dir"
docker run --rm --network none --label com.ha-manager.lab=ssh --pids-limit 64 \
  --tmpfs /run/lab:rw,nosuid,nodev,noexec,mode=0700 \
  "$image"
