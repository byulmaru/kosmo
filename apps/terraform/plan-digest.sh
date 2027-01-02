#!/usr/bin/env bash
set -euo pipefail

terraform show -json "$1" \
  | jq -S '
      {
        configuration,
        variables,
        resource_changes: [
          (.resource_changes // [])[]
          | select(.change.actions != ["no-op"])
        ],
        output_changes,
        checks
      }
    ' \
  | sha256sum \
  | cut -d' ' -f1
