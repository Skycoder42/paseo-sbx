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

# shellcheck disable=SC2034 # used by the test files
kit_dir=src/sbx-kit-paseo

# Reports a missing prerequisite: skips the test locally, fails it in CI, so a
# missing prerequisite never shows up as a green run there.
missing() {
  if [ "${CI:-}" = true ]; then
    fail "missing prerequisite: $1"
  else
    skip "$1"
  fi
}

# require_cmd <command>...: every command must be on the PATH.
require_cmd() {
  local cmd
  for cmd in "$@"; do
    command -v "$cmd" >/dev/null 2>&1 || missing "command '$cmd' not found"
  done
}

# require_env <name>...: every variable must be set and not empty.
require_env() {
  local name
  for name in "$@"; do
    [ -n "${!name:-}" ] || missing "$name is not set"
  done
}

# docker_usable: true if the Docker CLI can reach a daemon.
docker_usable() {
  command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1
}

# require_docker: Docker must be usable.
require_docker() {
  docker_usable || missing "no usable Docker daemon"
}
