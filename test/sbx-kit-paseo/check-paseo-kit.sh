#!/usr/bin/env bash
# Local check of the Paseo kit: validates src/sbx-kit-paseo and builds it (bake
# target paseo-kit in src/sbx-kit-paseo/paseo.hcl) for the host
# architecture. The Dockerfile's self-test runs as part of the build.
set -euo pipefail
# shellcheck source=../base.sh
. "$(dirname "$0")/../base.sh"

make_temp_dir work

sbx kit validate src/sbx-kit-paseo
# shellcheck disable=SC2154 # work is set by make_temp_dir
docker buildx bake \
  -f src/sbx-kit-paseo/paseo.hcl \
  --allow "fs.write=${work}" \
  --set "*.platform=linux/${arch}" \
  --set "*.output=type=oci,dest=${work}/kit,tar=false" \
  paseo-kit

echo "OK: paseo kit valid and builds"
