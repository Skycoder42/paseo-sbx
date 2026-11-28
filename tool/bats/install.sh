#!/usr/bin/env bash
# Installs bats-core and its helper libraries into .cache/bats
set -euo pipefail

# "<repository> <tag> <commit>", updated by Renovate
repos=(
  "bats-core/bats-core v1.14.0 eb7f42f8d608ac693d7a4b67474f6714ea68cfc5"
  "bats-core/bats-support v0.3.0 24a72e14349690bcbf7c151b9d2d1cdd32d36eb1"
  "bats-core/bats-assert v2.2.4 f1e9280eaae8f86cbe278a687e6ba755bc802c1a"
  "bats-core/bats-file v0.4.0 13ad5e2ffcc360281432db3d43a306f7b3667d60"
)

install_dir=.cache/bats
mkdir -p "$install_dir"
for entry in "${repos[@]}"; do
  read -r repo tag commit <<< "$entry"
  target="$install_dir/${repo#*/}"
  if [ -e "$target/.git" ] && [ "$(git -C "$target" rev-parse HEAD)" = "$commit" ]; then
    echo "$repo $tag: already installed"
    continue
  fi
  rm -rf "$target"
  git init -q "$target"
  git -C "$target" fetch -q --depth 1 "https://github.com/$repo.git" "$commit"
  git -C "$target" -c advice.detachedHead=false checkout -q FETCH_HEAD
  echo "$repo $tag: installed ($commit)"
done
