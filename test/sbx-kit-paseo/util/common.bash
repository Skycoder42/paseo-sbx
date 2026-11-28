# shellcheck shell=bash
# Shared setup of the paseo kit tests. Load it in setup() or setup_file() of
# every test file:
#
#   load ../util/common
#
# Loads bats-support, bats-assert and bats-file (installed by
# tool/bats/install.sh) and changes to the repository root.

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
export BATS_LIB_PATH="$repo_root/.cache/bats${BATS_LIB_PATH:+:$BATS_LIB_PATH}"

bats_load_library bats-support
bats_load_library bats-assert
bats_load_library bats-file

cd "$repo_root" || return 1
