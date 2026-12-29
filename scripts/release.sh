#!/usr/bin/env bash
# Build a release candidate with pinned base image and manifest metadata.
# Signing and SBOM generation require operator-installed cosign/syft; fail closed
# instead of claiming unsigned/unverified artifacts as signed.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
version="${1:-0.0.0-local}"
image="${HA_RELEASE_IMAGE:-ha-manager:release-${version}}"
out="${HA_RELEASE_OUT:-$root/artifacts/release-${version}}"
mkdir -p "$out"

docker build \
  --build-arg "VERSION=${version}" \
  --build-arg "VCS_REF=$(git -C "$root" rev-parse --short HEAD)" \
  -f "$root/infra/control-plane/Dockerfile" \
  -t "$image" "$root"

id="$(docker image inspect "$image" --format '{{.Id}}')"
digest="sha256:$(docker image inspect "$image" --format '{{index .RepoDigests 0}}' 2>/dev/null | sed 's/^[^@]*@//' || true)"
if [[ -z "$digest" || "$digest" == "sha256:" ]]; then
  digest="$id"
fi
cat > "$out/manifest.json" <<JSON
{
  "image": "${image}",
  "imageId": "${id}",
  "digest": "${digest}",
  "version": "${version}",
  "vcsRef": "$(git -C "$root" rev-parse --short HEAD)",
  "builtAt": "$(date -u +%FT%TZ)",
  "signed": false,
  "sbom": null,
  "notes": "Signing/SBOM artifacts require cosign/syft and operator key material; this manifest records the local image identity only."
}
JSON

if command -v syft >/dev/null 2>&1; then
  syft "$image" -o cyclonedx-json="$out/sbom.cdx.json"
  echo "SBOM written to $out/sbom.cdx.json"
else
  echo "syft absent: SBOM not generated. No fake SBOM is written." >&2
fi
if command -v cosign >/dev/null 2>&1; then
  cosign sign --yes "$image"
  echo "Image signed with cosign."
else
  echo "cosign absent: signature not generated. No fake signature is written." >&2
fi
echo "Release candidate image: $image ($id)"
