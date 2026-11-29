#!/usr/bin/env bash
# Reloads the installed plugin, so the daemon compiles the current working copy.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

typecheck

# reload answers once the plugin runs again or has failed. Its exit code is the
# outcome; `paseo plugin ls` lags behind and shows "failed" during a reload.
if ! paseo plugin reload "$plugin_id"; then
  echo "Reload failed, see: paseo plugin logs $plugin_id" >&2
  exit 1
fi
