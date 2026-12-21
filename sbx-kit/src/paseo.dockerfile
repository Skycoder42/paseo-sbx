# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
ARG NODE_IMAGE=docker.io/library/node:24.23.0-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143
FROM ${NODE_IMAGE} AS build

ARG PASEO_VERSION

RUN set -eux; \
    : "${PASEO_VERSION:?must be set (args.paseoVersion in paseo.yaml)}"; \
    apt-get update; \
    apt-get install -y --no-install-recommends patchelf bzip2; \
    rm -rf /var/lib/apt/lists/*; \
    npm install -g --prefix /opt/paseo --no-fund --no-audit --no-update-notifier "@getpaseo/cli@${PASEO_VERSION}"; \
    # bundle <binary> <dir>: copies the binary to <dir>/bin and every library
    # it needs but glibc (e.g. libatomic for Node 26) to <dir>/lib. glibc is
    # always in the workload image and only works with its own loader
    bundle() { \
      mkdir -p "$2/bin" "$2/lib"; \
      cp -L "$1" "$2/bin/"; \
      if ldd "$1" | grep 'not found'; then exit 1; fi; \
      ldd "$1" \
        | awk '$2 == "=>" && $1 !~ /(^|\/)(linux-vdso|linux-gate|ld-linux[^\/ ]*|libc|libm|libdl|libpthread|librt|libresolv|libutil)[.]so/ { print $3 }' \
        | while read -r lib; do cp -L "$lib" "$2/lib/"; done; \
      # RPATH, unlike RUNPATH, also applies to the dependencies of these libraries
      patchelf --force-rpath --set-rpath '$ORIGIN/../lib' "$2/bin/$(basename "$1")"; \
    }; \
    bundle /usr/local/bin/node /opt/paseo/node; \
    # Tools the daemon calls that the workload image lacks: bzip2 unpacks the
    # voice models (tar xf on .tar.bz2). The wrapper appends tools/bin to PATH
    bundle "$(command -v bzip2)" /opt/paseo/tools; \
    mkdir -p /out/opt; \
    cp -a /opt/paseo /out/opt/; \
    rm -rf /root/.npm /root/.cache /tmp/*

COPY --chmod=0755 files/paseo.sh /out/usr/local/bin/paseo
# The plugin of paseo-sbx for the sandbox (M19): only what Paseo compiles, no
# tests and no dependencies. enable-plugin.mjs adds it to config.json on start
COPY --chmod=0644 files/enable-plugin.mjs /out/opt/paseo/enable-plugin.mjs
# No --chmod here: it also applies to the directories COPY creates, and the
# daemon (user agent) cannot enter a directory without x. The RUN sets the modes
COPY paseo-plugin/paseo-plugin.json paseo-plugin/index.client.ts \
    /out/opt/paseo/plugins/paseo-sbx-sandbox/
COPY paseo-plugin/client/open-in-vscode.ts \
    /out/opt/paseo/plugins/paseo-sbx-sandbox/client/

RUN chown -R 0:0 /out && chmod -R u=rwX,go=rX /out/opt/paseo/plugins

FROM scratch
COPY --from=build /out /
