#!/usr/bin/env bash
# Prints all kits (src/sbx-kit-<kit>/<kit>.yaml) with their published version
# as a JSON list of {kit, version} objects, for use as a GitHub Actions matrix.
# Run from the repository root.
set -euo pipefail

kits='[]'
for dir in src/sbx-kit-*/; do
  dir=${dir%/}
  kit=$(basename "$dir")
  kit=${kit#sbx-kit-}
  [ -f "$dir/$kit.yaml" ] || continue
  version=$(tool/sbx/kit-version.sh "$dir")
  echo "$kit: $version" >&2
  kits=$(jq -c --arg kit "$kit" --arg version "$version" \
    '. + [{kit: $kit, version: $version}]' <<< "$kits")
done
echo "$kits"
