# DI - daemon in the workload image
#
# Environment:
#   KIT_LAYOUT       OCI layout of the built kit (required)

setup_file() {
  load ../util/common
  load ../util/kit
  require_env KIT_LAYOUT
  require_cmd jq yq
  require_docker

  export DAEMON_TIMEOUT="${DAEMON_TIMEOUT:-90}"
  export DAEMON_STATUS="$BATS_FILE_TMPDIR/status.json"
  export DAEMON_LOG="$BATS_FILE_TMPDIR/daemon.log"
  export DAEMON_FAILURE="$BATS_FILE_TMPDIR/failure.txt"

  local command env_args=() name
  command="$(startup_command)"
  while read -r name; do
    # Like sbx: the command sees only the variables it declares
    env_args+=(--env "$name")
  done < <(startup_field '.env // [] | .[]')

  export WORKLOAD_IMAGE="paseo-sbx-test-di:$$"
  export CONTAINER="paseo-sbx-test-di-$$"
  kit_build_workload_image "$WORKLOAD_IMAGE"
  docker run --detach --pull never --name "$CONTAINER" "${env_args[@]}" \
    --entrypoint sh "$WORKLOAD_IMAGE" -c "$command" >/dev/null

  wait_for_daemon
}

teardown_file() {
  docker rm --force "${CONTAINER:-}" >/dev/null 2>&1 || true
  docker image rm --force "${WORKLOAD_IMAGE:-}" >/dev/null 2>&1 || true
}

setup() {
  load ../util/common
  load ../util/kit
}

startup_field() {
  yq -r ".capabilities[]
    | select(.type == \"com.docker.sandbox/lifecycle@1\")
    | .config.startup[]
    | select(.background == true)
    | $1" "$kit_dir/paseo.yaml"
}

# startup_command: prints the daemon's startup command, with every
# ${{ kit.args.<name> }} replaced by the default of the kit arg.
startup_command() {
  local command value ref='\$\{\{ *kit\.args\.([A-Za-z0-9_]+) *\}\}'
  command="$(startup_field .command)"
  [ -n "$command" ] || fail "no startup command with background: true in paseo.yaml"
  while [[ $command =~ $ref ]]; do
    value="$(ARG="${BASH_REMATCH[1]}" yq -r '.args[strenv(ARG)].default // ""' "$kit_dir/paseo.yaml")"
    [ -n "$value" ] || fail "kit arg ${BASH_REMATCH[1]} has no default"
    command="${command//"${BASH_REMATCH[0]}"/$value}"
  done
  printf '%s\n' "$command"
}

wait_for_daemon() {
  local deadline=$((SECONDS + DAEMON_TIMEOUT))
  until docker exec "$CONTAINER" paseo daemon status --json >"$DAEMON_STATUS" 2>&1 &&
    jq -e '.serverId' "$DAEMON_STATUS" >/dev/null 2>&1; do
    if [ "$(docker inspect --format '{{.State.Running}}' "$CONTAINER")" != true ]; then
      echo "the startup command exited" >"$DAEMON_FAILURE"
      break
    elif [ "$SECONDS" -ge "$deadline" ]; then
      echo "the daemon did not answer within ${DAEMON_TIMEOUT}s" >"$DAEMON_FAILURE"
      break
    fi
    sleep 1
  done
  docker logs "$CONTAINER" >"$DAEMON_LOG" 2>&1 || true
}

require_daemon() {
  [ ! -e "$DAEMON_FAILURE" ] || fail "the daemon did not start: $(cat "$DAEMON_FAILURE")"
}

# listeners: prints the TCP sockets listening in the container, as
# "<address>:<port>".
listeners() {
  local addr port
  # /proc/net/tcp6 is missing without IPv6
  docker exec "$CONTAINER" sh -c 'cat /proc/net/tcp /proc/net/tcp6 2>/dev/null' |
    awk '$4 == "0A" { print $2 }' |
    while IFS=: read -r addr port; do
      case "$addr" in
        ????????) addr="$(ipv4 "$addr")" ;;
        00000000000000000000000000000000) addr="::" ;;
        00000000000000000000000001000000) addr="::1" ;;
        0000000000000000FFFF0000????????) addr="::ffff:$(ipv4 "${addr:24}")" ;;
        *) addr="[$addr]" ;;
      esac
      printf '%s:%d\n' "$addr" "0x$port"
    done
}

# ipv4 <hex>: converts an address from /proc/net/tcp (little endian).
ipv4() {
  printf '%d.%d.%d.%d' "0x${1:6:2}" "0x${1:4:2}" "0x${1:2:2}" "0x${1:0:2}"
}

@test "The kit's startup command starts the daemon in the workload image" {
  if [ -e "$DAEMON_FAILURE" ]; then
    echo "--- paseo daemon status --json:"
    cat "$DAEMON_STATUS"
    echo "--- container log:"
    cat "$DAEMON_LOG"
    fail "$(cat "$DAEMON_FAILURE")"
  fi
  run jq -r '.serverId' "$DAEMON_STATUS"
  assert_success
  refute_output ""
}

@test "The daemon reports paseoVersion" {
  require_daemon
  local version
  version="$(tool/sbx/kit-version.sh "$kit_dir/paseo.yaml")"

  run jq -r '.daemonVersion' "$DAEMON_STATUS"
  assert_success
  assert_output "$version"
}

@test "The daemon listens on 127.0.0.1:6767 and no other address" {
  require_daemon
  run listeners
  assert_success
  assert_line 127.0.0.1:6767
  # Only the daemon runs in the container: every listener must be loopback
  run bash -c 'grep -Ev "^(127\.[0-9.]+|::1|::ffff:127\.[0-9.]+):[0-9]+$" <<<"$1"' _ "$output"
  assert_output ""
}

@test "tar unpacks a .tar.bz2 with the daemon's PATH, like the voice models" {
  require_daemon
  local path
  # PID 1 is the daemon: the startup command and the wrapper exec into node
  path="$(docker exec "$CONTAINER" sh -c 'tr "\0" "\n" </proc/1/environ' | sed -n 's/^PATH=//p')"
  assert [ -n "$path" ]

  # Paseo unpacks the sherpa-onnx models with `tar xf <archive> -C <dir>`
  run docker exec --env PATH="$path" --workdir /tmp "$CONTAINER" sh -c '
    mkdir -p model && echo paseo >model/tokens.txt && tar cjf model.tar.bz2 model &&
      rm -r model && mkdir out && tar xf model.tar.bz2 -C out && cat out/model/tokens.txt'
  assert_success
  assert_output paseo
}

@test "The daemon runs the sandbox plugin of paseo-sbx" {
  require_daemon
  local deadline=$((SECONDS + 60)) list=""
  until jq -e '[.] | flatten | any(.id == "paseo-sbx-sandbox" and .status == "running")' \
    <<<"$list" >/dev/null 2>&1; do
    if [ "$SECONDS" -ge "$deadline" ]; then
      echo "--- paseo plugin ls --json:"
      echo "$list"
      echo "--- container log:"
      docker logs "$CONTAINER" 2>&1 | tail -50
      fail "the sandbox plugin is not running"
    fi
    sleep 1
    list="$(docker exec "$CONTAINER" paseo plugin ls --json 2>&1)" || true
  done
}

@test "Enabling the plugin keeps the relay off" {
  require_daemon
  run docker exec "$CONTAINER" sh -c 'cat "${PASEO_HOME:-$HOME/.paseo}/config.json"'
  assert_success
  run jq -c '[.daemon.relay.enabled, .pluginsEnabled]' <<<"$output"
  assert_output '[false,true]'
}
