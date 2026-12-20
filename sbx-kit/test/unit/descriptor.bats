# KD - kit descriptor: static checks of paseo.yaml and paseo.dockerfile, no
# container. See doc/TESTS.md, section 3.

setup() {
  load ../util/common
  require_cmd yq
  descriptor="$kit_dir/paseo.yaml"
  dockerfile="$kit_dir/paseo.dockerfile"
}

# Prints the startup commands of the lifecycle capability that run in the
# background, as JSON lines.
background_startup() {
  yq -o=json -I=0 '.capabilities[]
    | select(.type == "com.docker.sandbox/lifecycle@1")
    | .config.startup[]
    | select(.background == true)' "$descriptor"
}

@test "The kit declares the capability long-running@1" {
  run yq '[.capabilities[] | select(.type == "com.docker.sandbox/long-running@1")] | length' "$descriptor"
  assert_success
  assert_output 1
}

@test "The daemon's startup command declares the proxy and CA variables" {
  local expected=(
    HTTP_PROXY HTTPS_PROXY NO_PROXY
    http_proxy https_proxy no_proxy
    SSL_CERT_FILE SSL_CERT_DIR
    REQUESTS_CA_BUNDLE CURL_CA_BUNDLE NODE_EXTRA_CA_CERTS
  )

  run background_startup
  assert_success
  assert_equal "${#lines[@]}" 1
  local startup="$output"

  local name missing=()
  for name in "${expected[@]}"; do
    NAME="$name" yq -e '.env // [] | any_c(. == strenv(NAME))' <<<"$startup" >/dev/null ||
      missing+=("$name")
  done
  assert_equal "${missing[*]}" ""
}

@test "The frontends and NODE_IMAGE are pinned by digest" {
  local pinned='@sha256:[0-9a-f]{64}$'

  run sed -n '1s/^# syntax=//p' "$descriptor"
  assert_output --regexp "^docker/sandbox-kit:.+$pinned"

  run sed -n '1s/^# syntax=//p' "$dockerfile"
  assert_output --regexp "^docker/dockerfile:.+$pinned"

  run sed -n 's/^ARG NODE_IMAGE=//p' "$dockerfile"
  assert_output --regexp "^.+$pinned"
}

@test "The sandbox plugin requires the Paseo version of the kit" {
  require_cmd jq
  local version
  version="$(yq -r '.args.paseoVersion.default' "$descriptor")"

  run jq -r '.requirements.paseo' "$kit_dir/paseo-plugin/paseo-plugin.json"
  assert_success
  assert_output ">=$version"
  run jq -r '.devDependencies["@getpaseo/plugin"]' "$kit_dir/paseo-plugin/package.json"
  assert_output "$version"
}
