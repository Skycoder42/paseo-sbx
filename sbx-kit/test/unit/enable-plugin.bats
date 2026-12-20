# EP - enable-plugin.mjs: adds the sandbox plugin to the daemon's config.json
#
# Runs the script with the node on the PATH, on a config.json written here;
# Paseo writes the real one (`paseo daemon config set`). The image test runs
# both with the bundled node and Paseo.

setup() {
  load ../util/common
  require_cmd node jq

  export PASEO_HOME="$BATS_TEST_TMPDIR/paseo"
  mkdir -p "$PASEO_HOME"
  script="$kit_dir/files/enable-plugin.mjs"
  config="$PASEO_HOME/config.json"
}

# plugin_entry: prints the entry of the sandbox plugin, compact.
plugin_entry() {
  jq -c '.plugins["paseo-sbx-sandbox"]' "$config"
}

@test "It adds the plugin, enabled, and keeps every other setting and plugin" {
  echo '{"version":1,"daemon":{"relay":{"enabled":false}},"pluginsEnabled":true,"plugins":{"other":{"source":"directory","path":"/x"}}}' >"$config"

  run node "$script"
  assert_success
  assert_output ""

  run jq -c '{version, daemon, pluginsEnabled, other: .plugins.other}' "$config"
  assert_output '{"version":1,"daemon":{"relay":{"enabled":false}},"pluginsEnabled":true,"other":{"source":"directory","path":"/x"}}'
  run plugin_entry
  assert_output '{"source":"directory","path":"/opt/paseo/plugins/paseo-sbx-sandbox","enabled":true}'
  run stat -c '%a' "$config"
  assert_output 600
}

@test "It turns the plugin back on" {
  echo '{"plugins":{"paseo-sbx-sandbox":{"source":"directory","path":"/old","enabled":false,"required":true}}}' >"$config"

  run node "$script"
  assert_success

  run plugin_entry
  assert_output '{"source":"directory","path":"/opt/paseo/plugins/paseo-sbx-sandbox","enabled":true}'
}

@test "A second run does not write the file again" {
  echo '{"version":1}' >"$config"
  run node "$script"
  assert_success
  cp -p "$config" "$BATS_TEST_TMPDIR/first.json"
  local inode
  inode="$(stat -c %i "$config")"

  run node "$script"
  assert_success
  assert_output ""
  run stat -c %i "$config"
  assert_output "$inode"
  run cmp "$BATS_TEST_TMPDIR/first.json" "$config"
  assert_success
}

@test "It takes the plugin directory as argument" {
  echo '{}' >"$config"
  run node "$script" /somewhere/else
  assert_success
  run jq -r '.plugins["paseo-sbx-sandbox"].path' "$config"
  assert_output /somewhere/else
}

@test "It fails without config.json and writes none" {
  run node "$script"
  assert_failure 1
  assert_output --partial "paseo-sbx: not enabling paseo-sbx-sandbox: cannot read $config"
  assert_not_exist "$config"
}

@test "It leaves a config.json it cannot read as JSON alone and fails" {
  printf '{ // comment\n}\n' >"$config"
  cp "$config" "$BATS_TEST_TMPDIR/before.json"

  run node "$script"
  assert_failure 1
  assert_output --partial "is no plain JSON"
  run cmp "$BATS_TEST_TMPDIR/before.json" "$config"
  assert_success
}

@test "It fails on a config.json that holds no object" {
  echo '[]' >"$config"
  run node "$script"
  assert_failure 1
  assert_output --partial "holds no JSON object"

  echo '{"plugins":[]}' >"$config"
  run node "$script"
  assert_failure 1
  assert_output --partial "plugins in $config is no object"
}

@test "The startup command lets Paseo write config.json, then adds the plugin, then starts the daemon" {
  require_cmd yq
  run yq -r '.capabilities[]
    | select(.type == "com.docker.sandbox/lifecycle@1")
    | .config.startup[] | select(.background == true) | .command' "$kit_dir/paseo.yaml"
  assert_success
  assert_line --partial "paseo daemon config set pluginsEnabled true >/dev/null &&"
  assert_line --partial "/opt/paseo/node/bin/node /opt/paseo/enable-plugin.mjs; } || true"
  # The daemon reads config.json only on start
  run awk '/daemon config set/ { c = NR } /enable-plugin.mjs/ { e = NR } /exec paseo daemon run/ { d = NR }
    END { print (c && e && d && c < e && e < d) }' <<<"$output"
  assert_output 1
}
