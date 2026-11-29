#!/usr/bin/env bash
# Installs the checksum-verified actionlint into $RUNNER_TEMP and adds it to the
# PATH of the following steps of the GitHub Actions job. Ubuntu runners only.
set -euo pipefail

# https://github.com/rhysd/actionlint/releases
# Both lines are updated together by Renovate
ACTIONLINT_TAG=v1.7.12
ACTIONLINT_SHA256=8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8

version=${ACTIONLINT_TAG#v}
archive="$RUNNER_TEMP/actionlint.tar.gz"
curl -fsSL -o "$archive" \
  "https://github.com/rhysd/actionlint/releases/download/${ACTIONLINT_TAG}/actionlint_${version}_linux_amd64.tar.gz"
echo "$ACTIONLINT_SHA256  $archive" | sha256sum -c -
mkdir -p "$RUNNER_TEMP/actionlint"
tar -xzf "$archive" -C "$RUNNER_TEMP/actionlint" actionlint
echo "$RUNNER_TEMP/actionlint" >> "$GITHUB_PATH"
