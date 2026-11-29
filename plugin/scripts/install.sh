#!/usr/bin/env bash
# Installs the plugin from this working copy into the local Paseo daemon. If it
# is already installed from here, it reloads it instead.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

typecheck

source="$(installed_source)"
if [ -z "$source" ]; then
  paseo plugin install "$plugin_dir"
elif [ "$source" = "$plugin_dir" ]; then
  echo "$plugin_id is already installed from $plugin_dir, reloading"
  paseo plugin reload "$plugin_id"
else
  echo "$plugin_id is already installed from $source." >&2
  echo "Remove it first: paseo plugin remove $plugin_id" >&2
  exit 1
fi
