#!/usr/bin/env bash
# Installs the packed plugin into a throwaway Paseo daemon and checks that it
# runs. Takes the .tgz of `npm pack`, or packs the working copy without one.
# The daemon gets its own home and port, the daemon under ~/.paseo stays as is.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

listen="${PASEO_TEST_LISTEN:-127.0.0.1:6768}"
timeout=60

expected="$(jq -er '.devDependencies["@getpaseo/plugin"]' "$plugin_dir/package.json")"
actual="$(paseo --version)"
if [ "$actual" != "$expected" ]; then
  echo "paseo is $actual, but the plugin is built against $expected" >&2
  exit 1
fi

work="$(mktemp -d)"
home="$work/home"
cleanup() {
  paseo daemon stop --home "$home" >/dev/null 2>&1 || true
  if [ -n "${daemon_pid:-}" ]; then
    kill "$daemon_pid" 2>/dev/null || true
    wait "$daemon_pid" 2>/dev/null || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT

if [ $# -gt 0 ]; then
  package="$1"
else
  package="$work/$(npm --prefix "$plugin_dir" pack --silent --pack-destination "$work")"
fi
tar -xzf "$package" -C "$work"
# Like Paseo's npm acquisition: production dependencies only, no lifecycle scripts.
npm --prefix "$work/package" install --omit=dev --ignore-scripts --no-audit --no-fund --silent

mkdir -p "$home"
paseo daemon config set --home "$home" pluginsEnabled true >/dev/null
paseo daemon config set --home "$home" daemon.listen "$listen" >/dev/null
paseo daemon run --home "$home" >"$work/daemon.log" 2>&1 &
daemon_pid=$!

deadline=$((SECONDS + timeout))
until paseo plugin ls --home "$home" --json >/dev/null 2>&1; do
  if ! kill -0 "$daemon_pid" 2>/dev/null || [ "$SECONDS" -ge "$deadline" ]; then
    echo "The test daemon on $listen did not answer within ${timeout}s:" >&2
    tail -n 20 "$work/daemon.log" >&2
    exit 1
  fi
  sleep 1
done

status=0
paseo plugin install --home "$home" "$work/package" || status=$?
state="$(paseo plugin ls --home "$home" --json |
  jq -r --arg id "$plugin_id" '.[] | select(.id == $id) | .status')"

echo "--- plugin logs"
paseo plugin logs --home "$home" "$plugin_id" || true

if [ "$status" -ne 0 ] || [ "$state" != running ]; then
  echo "$plugin_id did not start: install exited $status, status ${state:-missing}" >&2
  exit 1
fi
echo "$plugin_id runs"
