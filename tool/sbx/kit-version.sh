#!/usr/bin/env bash
# Prints the published version of a kit: its `version:`, or the default of the
# kit arg that `version:` references (`${{ kit.args.<name> }}`).
#
#   tool/sbx/kit-version.sh <kit-directory>
#
# The kit directory is src/sbx-kit-<kit>/ with the descriptor <kit>.yaml.
# Used by .github/workflows/sbx-kits*.yml (the workflow cannot spell the
# reference syntax itself, GitHub Actions would expand it).
set -euo pipefail

kit_dir=${1:?usage: $0 <kit-directory>}
kit_dir=${kit_dir%/}
kit=$(basename "$kit_dir")
kit=${kit#sbx-kit-}
descriptor="$kit_dir/$kit.yaml"

if [ ! -f "$descriptor" ]; then
  echo "$descriptor: no such kit descriptor" >&2
  exit 1
fi

version=$(yq -r '.version // ""' "$descriptor")
arg_ref='^\$\{\{ *kit\.args\.([A-Za-z0-9_]+) *\}\}$'
if [[ $version =~ $arg_ref ]]; then
  version=$(ARG="${BASH_REMATCH[1]}" yq -r '.args[strenv(ARG)].default // ""' "$descriptor")
fi

if [[ ! $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "$descriptor: cannot resolve a x.y.z version, got '$version'" >&2
  exit 1
fi
echo "$version"
