#!/usr/bin/env bash
# Local check of the Paseo kit: validates src/sbx-kit-paseo and builds it with Buildx
# for the host architecture. The Dockerfile's self-test runs as part of the
# build.
set -euo pipefail
# shellcheck source=../base.sh
. "$(dirname "$0")/../base.sh"

make_temp_dir work

sbx kit validate src/sbx-kit-paseo
# shellcheck disable=SC2154 # work is set by make_temp_dir
docker buildx build \
  --platform "linux/${arch}" \
  -f src/sbx-kit-paseo/paseo.yaml \
  --output "type=oci,dest=${work}/kit,tar=false" \
  src/sbx-kit-paseo

echo "OK: paseo kit valid and builds"
