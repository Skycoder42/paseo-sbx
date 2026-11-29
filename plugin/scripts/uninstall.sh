#!/usr/bin/env bash
# Removes the plugin from the local Paseo daemon, if it is installed.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

if [ -z "$(installed_source)" ]; then
  echo "$plugin_id is not installed"
  exit 0
fi

paseo plugin remove "$plugin_id"
