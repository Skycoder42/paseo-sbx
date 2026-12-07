#!/usr/bin/env bash
# Installs the pinned sbx CLI from Docker's apt repository. Ubuntu runners
# only, run from the repository root.
set -euo pipefail

# Updated by Renovate. It lives here and not in the workflow, because Renovate
# runs with the GITHUB_TOKEN, which may not push changes to workflow files -
# such updates would never get a branch.
SBX_VERSION=0.55.0

# Docker's apt signing key, fingerprint
# 9DC8 5822 9FC7 DD38 854A E2D8 8D81 803C 0EBF CD88
sudo install -d -m 0755 /etc/apt/keyrings
sudo install -m 0644 tool/sbx/docker-apt.asc /etc/apt/keyrings/docker-sbx.asc
codename=$(. /etc/os-release && echo "$VERSION_CODENAME")
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker-sbx.asc] https://download.docker.com/linux/ubuntu $codename stable" \
  | sudo tee /etc/apt/sources.list.d/docker-sbx.list > /dev/null
sudo apt-get update
sudo apt-get install -y --no-install-recommends "docker-sbx=$SBX_VERSION-*"
sbx version
