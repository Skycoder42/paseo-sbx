#!/usr/bin/env bash
# Checks that the agent workload image the kit is used with runs the same
# Debian release as the image paseo.dockerfile builds with.
#
# SBX_SHELL_IMAGE overrides the workload image. The default is the agent
# "shell" (oci://docker.io/sbx/shell:latest).
set -euo pipefail
# shellcheck source=../base.sh
. "$(dirname "$0")/../base.sh"

dockerfile=src/sbx-kit-paseo/paseo.dockerfile

shell_image="${SBX_SHELL_IMAGE:-docker.io/sbx/shell:latest}"
node_image="$(sed -n 's/^ARG NODE_IMAGE=//p' "$dockerfile")"
if [ -z "$node_image" ]; then
  echo "FAIL: no 'ARG NODE_IMAGE=' default in $dockerfile" >&2
  exit 1
fi

# Prints "<ID> <VERSION_CODENAME>" from the image's /etc/os-release.
os_of() {
  docker run --rm --quiet --pull always --platform "linux/${arch}" --entrypoint sh "$1" \
    -c '. /etc/os-release && echo "${ID:-?} ${VERSION_CODENAME:-?}"'
}

shell_os="$(os_of "$shell_image")"
node_os="$(os_of "$node_image")"

echo "workload: $shell_image -> $shell_os"
echo "build:    $node_image -> $node_os"

if [ "$shell_os" != "$node_os" ]; then
  echo "FAIL: workload and build image run different releases; update NODE_IMAGE in src/sbx-kit-paseo/paseo.dockerfile" >&2
  exit 1
fi
echo "OK: workload and build image both run $shell_os"
