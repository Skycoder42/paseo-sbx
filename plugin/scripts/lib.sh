# shellcheck shell=bash
# Shared helpers of the dev scripts. Source it at the top of every script:
#
#   source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

set -euo pipefail

plugin_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
plugin_id="$(jq -er .id "$plugin_dir/paseo-plugin.json")"

typecheck() {
  npm --prefix "$plugin_dir" run --silent typecheck
}

installed_source() {
  paseo plugin ls --json | jq -r --arg id "$plugin_id" '
    (.data? // .)[] | select(.id == $id) | .path // "unknown"'
}
