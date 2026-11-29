#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 1 || ! $1 =~ ^[^@]+@sha256:[0-9a-f]{64}$ ]]; then
  echo 'Usage: bash scripts/read-image-sbom.sh IMAGE@sha256:INDEX_DIGEST' >&2
  exit 2
fi
image=$1

platform_digest=$(
  docker buildx imagetools inspect "$image" --raw | jq -er '
    .manifests as $entries
    | [$entries[] | select(.platform.os == "linux" and .platform.architecture == "arm64")]
    | if length == 1 then .[0].digest else error("expected one linux/arm64 image manifest") end
    | . as $arm64
    | if any($entries[]; .annotations["vnd.docker.reference.type"] == "attestation-manifest"
                         and .annotations["vnd.docker.reference.digest"] == $arm64)
      then $arm64 else error("no attestation for the linux/arm64 manifest") end'
)
printf 'linux/arm64 manifest: %s\n' "$platform_digest" >&2

# Buildx exposes SPDX directly for one runnable platform and keys it by platform for several.
docker buildx imagetools inspect "$image" --format '{{json .SBOM}}' | jq -e '
  (.["linux/arm64"].SPDX // .SPDX)
  | if .SPDXID == "SPDXRef-DOCUMENT" and (.packages | type == "array")
    then . else error("no linux/arm64 SPDX SBOM for this release") end'
