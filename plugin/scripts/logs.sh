#!/usr/bin/env bash
# Prints the recent output of the installed plugin once.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

paseo plugin logs "$plugin_id" "$@"
