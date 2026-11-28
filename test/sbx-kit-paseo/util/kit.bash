# shellcheck shell=bash
# Helpers for the kit artifact under test: the OCI layout that the workflow job
# `validate` built and kit-tck validated, passed in as KIT_LAYOUT. Load after
# common.bash:
#
#   load ../util/kit

# kit_blob <digest>: prints the path of a blob in KIT_LAYOUT.
kit_blob() {
  printf '%s/blobs/%s\n' "$KIT_LAYOUT" "${1/://}"
}

# kit_platform: prints the platform the containers run on, e.g. linux/amd64.
# Without a usable Docker daemon it falls back to the host architecture.
kit_platform() {
  local arch
  if docker_usable; then
    arch="$(docker version --format '{{.Server.Arch}}')"
  else
    arch="$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')"
  fi
  printf 'linux/%s\n' "$arch"
}

# kit_manifest [<os/arch>]: prints the digest of the image manifest for the
# platform (default: kit_platform). Follows nested image indexes, as written by
# `docker buildx bake` with type=oci.
kit_manifest() {
  local platform="${1:-$(kit_platform)}" file="$KIT_LAYOUT/index.json" digest
  while :; do
    case "$(jq -r '.mediaType // ""' "$file")" in
      application/vnd.oci.image.manifest.v1+json)
        printf '%s\n' "$digest"
        return 0
        ;;
    esac
    digest="$(jq -r --arg os "${platform%/*}" --arg arch "${platform#*/}" '
      (.manifests // []) as $m
      | ([$m[] | select(.platform.os == $os and .platform.architecture == $arch)]
        + [$m[] | select(.mediaType | test("index"))])
      | first | .digest // empty' "$file")"
    if [ -z "$digest" ]; then
      echo "no manifest for $platform in $file" >&2
      return 1
    fi
    file="$(kit_blob "$digest")"
  done
}

# kit_layers [<os/arch>]: prints the layer digests of the platform's manifest,
# bottom layer first.
kit_layers() {
  local manifest
  manifest="$(kit_manifest "$@")" || return 1
  jq -r '.layers[].digest' "$(kit_blob "$manifest")"
}

# kit_build_workload_image <tag>: builds the agent workload image
# (SBX_SHELL_IMAGE, default docker.io/sbx/shell:latest) with the kit's layers
# on top, for the platform of the Docker daemon.
kit_build_workload_image() {
  local tag="$1" shell_image="${SBX_SHELL_IMAGE:-docker.io/sbx/shell:latest}"
  local layers layer dockerfile
  layers="$(kit_layers "$(kit_platform)")" || return 1
  dockerfile="FROM $shell_image"
  for layer in $layers; do
    # ADD unpacks a local (compressed) tar archive, like sbx applies a layer
    dockerfile+=$'\n'"ADD ${layer#sha256:} /"
  done
  docker build --pull --quiet --tag "$tag" --file - "$KIT_LAYOUT/blobs/sha256" \
    <<<"$dockerfile" >/dev/null
}
