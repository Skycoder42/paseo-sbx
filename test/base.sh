# shellcheck shell=bash
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$repo_root" || exit 1

# shellcheck disable=SC2034 # used by the sourcing scripts
arch="$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')"

_temp_dirs=()

cleanup_temp_dirs() {
  # Expands to nothing for an empty array, also under set -u in Bash 3.2.
  rm -rf ${_temp_dirs[@]+"${_temp_dirs[@]}"}
  _temp_dirs=()
}

make_temp_dir() {
  local dir
  dir="$(mktemp -d)"
  _temp_dirs+=("$dir")
  printf -v "$1" '%s' "$dir"
}

trap cleanup_temp_dirs EXIT
