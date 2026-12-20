# IL - image and layer: checks the kit's layers from the OCI layout
#
# Environment:
#   KIT_LAYOUT       OCI layout of the built kit (required)

setup_file() {
  load ../util/common
  load ../util/kit
  require_env KIT_LAYOUT
  require_cmd jq tar

  # Listing of all layers, as "<mode> <uid/gid> <path>", for IL-03 and IL-04
  export LAYER_LISTING="$BATS_FILE_TMPDIR/layers.txt"
  local layer
  for layer in $(kit_layers); do
    tar --numeric-owner -tvf "$(kit_blob "$layer")" |
      awk '{
        path = $6
        for (i = 7; i <= NF && $i != "->" && $i != "link"; i++) path = path " " $i
        sub(/^\.\//, "", path)
        print $1, $2, path
      }'
  done >"$LAYER_LISTING"

  if docker_usable; then
    export WORKLOAD_IMAGE="paseo-sbx-test-il:$$"
    kit_build_workload_image "$WORKLOAD_IMAGE"
  fi
}

teardown_file() {
  if [ -n "${WORKLOAD_IMAGE:-}" ]; then
    docker image rm --force "$WORKLOAD_IMAGE" >/dev/null 2>&1 || true
  fi
}

setup() {
  load ../util/common
  load ../util/kit
}

# Runs a command in the workload image with the kit's layers.
in_workload() {
  docker run --rm --pull never --entrypoint "$1" "$WORKLOAD_IMAGE" "${@:2}"
}

require_workload_image() {
  require_docker
  [ -n "${WORKLOAD_IMAGE:-}" ] || fail "the workload image was not built"
}

# Prints "<ID> <VERSION_CODENAME>" from the image's /etc/os-release.
os_release() {
  docker run --rm --quiet --pull missing --platform "$(kit_platform)" --entrypoint sh "$1" \
    -c '. /etc/os-release && echo "${ID:-?} ${VERSION_CODENAME:-?}"'
}

@test "NODE_IMAGE and the workload image run the same Debian release" {
  require_workload_image
  local node_image
  node_image="$(sed -n 's/^ARG NODE_IMAGE=//p' "$kit_dir/paseo.dockerfile")"
  assert [ -n "$node_image" ]

  run os_release "$node_image"
  assert_success
  local node_os="$output"
  run os_release "$WORKLOAD_IMAGE"
  assert_success
  assert_output "$node_os"
}

@test "The layers contain only /opt/paseo and /usr/local/bin/paseo" {
  local allowed='^(opt/|opt/paseo(/.*)?|usr/|usr/local/|usr/local/bin/|usr/local/bin/paseo'
  allowed+='|usr/share/|usr/share/sandbox/|usr/share/sandbox/kit/|usr/share/sandbox/kit/paseo(/.*)?)$'

  run grep -c ' usr/local/bin/paseo$' "$LAYER_LISTING"
  assert_output 1
  run bash -c 'cut -d" " -f3- "$1" | grep -Ev "$2" | head -20' _ "$LAYER_LISTING" "$allowed"
  assert_success
  assert_output ""
}

@test "All files belong to 0:0 and the wrapper is executable" {
  run bash -c 'awk "\$2 != \"0/0\"" "$1" | head -20' _ "$LAYER_LISTING"
  assert_success
  assert_output ""

  run grep ' usr/local/bin/paseo$' "$LAYER_LISTING"
  assert_output --regexp '^-rwxr-xr-x '
}

@test "The bundled node runs in the workload image" {
  require_workload_image
  run in_workload /opt/paseo/node/bin/node --version
  assert_success
  assert_output --regexp '^v[0-9]+\.[0-9]+\.[0-9]+$'
}

@test "The layers contain the sandbox plugin without its tooling" {
  local plugin=opt/paseo/plugins/paseo-sbx-sandbox
  run bash -c 'cut -d" " -f3- "$1" | grep "^$2/." | grep -v "/$" | sort' _ "$LAYER_LISTING" "$plugin"
  assert_success
  assert_output "$plugin/client/open-in-vscode.ts"$'\n'"$plugin/index.client.ts"$'\n'"$plugin/paseo-plugin.json"

  run grep -c ' opt/paseo/enable-plugin.mjs$' "$LAYER_LISTING"
  assert_output 1
}

@test "Every user can read the sandbox plugin" {
  # The daemon runs as agent: directories need r-x, files r--, for others too
  run bash -c 'grep " opt/paseo/plugins" "$1" |
    awk "(\$1 ~ /^d/ && \$1 != \"drwxr-xr-x\") || (\$1 ~ /^-/ && \$1 != \"-rw-r--r--\")"' \
    _ "$LAYER_LISTING"
  assert_success
  assert_output ""
  run grep -c ' opt/paseo/plugins/paseo-sbx-sandbox/client/\?$' "$LAYER_LISTING"
  assert_output 1
}

@test "Paseo and the bundled node enable the sandbox plugin in a new home" {
  require_workload_image
  # Like the startup command, without a config.json and without a daemon
  run in_workload sh -c 'export HOME=/tmp/home && mkdir -p "$HOME" &&
    paseo daemon config set pluginsEnabled true >/dev/null &&
    /opt/paseo/node/bin/node /opt/paseo/enable-plugin.mjs &&
    cat "$HOME/.paseo/config.json"'
  assert_success
  # Paseo's own defaults, relay off, plus the plugin
  run jq -c '[.version, .daemon.relay.enabled, .pluginsEnabled, .plugins["paseo-sbx-sandbox"]]' <<<"$output"
  assert_output '[1,false,true,{"source":"directory","path":"/opt/paseo/plugins/paseo-sbx-sandbox","enabled":true}]'
}

# assert_only_glibc <dir> <binary>: <dir>/bin/<binary> resolves every library
# but glibc from <dir>/lib, in the workload image.
assert_only_glibc() {
  local glibc='(^|/)(linux-vdso|linux-gate|ld-linux[^/ ]*|libc|libm|libdl|libpthread|librt|libresolv|libutil)[.]so'
  run in_workload ldd "$1/bin/$2"
  assert_success
  refute_output --partial "not found"
  run awk -v glibc="$glibc" -v own="$1/(bin/[.][.]/)?lib/" '$1 !~ glibc && $0 !~ own' <<<"$output"
  assert_success
  assert_output ""
}

@test "The bundled node takes only glibc from the workload image" {
  require_workload_image
  assert_only_glibc /opt/paseo/node node
}

@test "The bundled bzip2 takes only glibc from the workload image" {
  require_workload_image
  assert_only_glibc /opt/paseo/tools bzip2
}

@test "The bundled bzip2 round-trips data in the workload image" {
  require_workload_image
  run in_workload sh -c 'echo paseo | /opt/paseo/tools/bin/bzip2 | /opt/paseo/tools/bin/bzip2 -d'
  assert_success
  assert_output paseo
}

@test "paseo --version reports paseoVersion without node on the PATH" {
  require_workload_image
  local version
  version="$(tool/sbx/kit-version.sh "$kit_dir/paseo.yaml")"

  run in_workload /usr/bin/env -i PATH=/nonexistent /usr/local/bin/paseo --version
  assert_success
  assert_output "$version"
}

@test "The native modules of the daemon load in the workload image" {
  require_workload_image
  local script='
    const fs = require("fs"), path = require("path");
    const arch = { x64: "x64", arm64: "arm64" }[process.arch];
    const other = /(^|[\/.-])(darwin|win32|freebsd|android|musl|x64|arm64|ia32|armv?7?)([\/.-]|$)/;
    const found = [], failed = [];
    (function walk(dir) {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.isFile() && p.endsWith(".node")) found.push(p);
      }
    })("/opt/paseo/lib");
    let loaded = 0;
    for (const p of found) {
      const rel = path.relative("/opt/paseo/lib", p).split(arch).join("");
      const abi = /abi(\d+)/.exec(rel);
      if (other.test(rel) || (abi && abi[1] !== process.versions.modules)) continue;
      try { process.dlopen({ exports: {} }, p); loaded++; console.log("ok   " + p); }
      catch (err) { failed.push(p); console.log("FAIL " + p + ": " + err.message); }
    }
    if (loaded === 0) { console.log("no native module found"); process.exit(1); }
    process.exit(failed.length ? 1 : 0);
  '
  run in_workload /opt/paseo/node/bin/node -e "$script"
  assert_success
}
