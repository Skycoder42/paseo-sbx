#!/usr/bin/env bash
# Checks that the Paseo daemon starts in the agent workload: builds the image
# paseo-daemon-check from src/sbx-kit-paseo/paseo.hcl and runs
# `paseo daemon run` in it.
set -euo pipefail
# shellcheck source=../base.sh
. "$(dirname "$0")/../base.sh"

kit_dir=src/sbx-kit-paseo
daemon_timeout="${DAEMON_TIMEOUT:-60}"
paseo_version="$(yq -e '.args.paseoVersion.default' "${kit_dir}/paseo.yaml")"

make_temp_dir work
container="paseo-sbx-check-$$"
image="paseo-sbx-daemon-check:$$"
cleanup() {
  docker rm --force "$container" >/dev/null 2>&1 || true
  docker image rm "$image" >/dev/null 2>&1 || true
  cleanup_temp_dirs
}
trap cleanup EXIT

PASEO_VERSION="$paseo_version" PASEO_CHECK_IMAGE="$image" \
  docker buildx bake --pull --load \
  -f "${kit_dir}/paseo.hcl" \
  --set "*.platform=linux/${arch}" \
  paseo-daemon-check

docker run --detach --quiet --platform "linux/${arch}" \
  --name "$container" \
  --entrypoint paseo \
  "$image" daemon run >/dev/null

# shellcheck disable=SC2154 # work is set by make_temp_dir
status="${work}/status.json"
deadline=$((SECONDS + daemon_timeout))
until docker exec "$container" paseo daemon status --json >"$status" 2>&1 &&
  jq -e '.serverId' "$status" >/dev/null 2>&1; do
  reason=
  if [ "$(docker inspect -f '{{.State.Running}}' "$container")" != true ]; then
    reason="paseo daemon run exited"
  elif [ "$SECONDS" -ge "$deadline" ]; then
    reason="the Paseo daemon doesn't answer within ${daemon_timeout}s"
  fi
  if [ -n "$reason" ]; then
    echo "FAIL: $reason" >&2
    echo "--- paseo daemon status:" >&2
    cat "$status" >&2
    echo "--- container log:" >&2
    docker logs "$container" >&2 || true
    exit 1
  fi
  sleep 1
done

version="$(jq -r '.daemonVersion' "$status")"
echo "daemon: version $version"
if [ "$version" != "$paseo_version" ]; then
  echo "FAIL: daemon version is $version, expected $paseo_version" >&2
  exit 1
fi
echo "OK: paseo daemon starts in the workload image"
