#!/usr/bin/env bash
# Creates a standalone Git repo to test the Paseo kit.
set -euo pipefail

if [ "$#" -ne 1 ] || [ -z "$1" ]; then
  echo "Usage: $0 <target-dir>" >&2
  exit 2
fi
target="$1"
origin="${FIXTURE_ORIGIN:-https://git.example.invalid/paseo-sbx/fixture.git}"

# create and resolve real target dir
if [ -e "$target" ] && [ -n "$(ls -A "$target")" ]; then
  echo "error: $target exists and is not empty" >&2
  exit 1
fi
mkdir -p "$target"
target="$(cd "$target" && pwd -P)"

# shellcheck source=../../base.sh
. "$(dirname "$0")/../../base.sh"

kit_dir="${repo_root}/src/sbx-kit-paseo"
cat >"${target}/sbxenv.yaml" <<EOF
schemaVersion: "1"
name: paseo-sbx-fixture
agent: shell
kits:
  - ${kit_dir}
workspace:
  path: .
  clone: true
EOF

git -C "$target" init -q -b main
git -C "$target" add -A
git -C "$target" \
  -c user.name=paseo-sbx \
  -c user.email=paseo-sbx@invalid \
  -c commit.gpgsign=false \
  commit -q -m "Initial fixture"
git -C "$target" remote add origin "$origin"

echo "$target"
