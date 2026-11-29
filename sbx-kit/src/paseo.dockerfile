# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
ARG NODE_IMAGE=docker.io/library/node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4
FROM ${NODE_IMAGE} AS build

ARG PASEO_VERSION

RUN set -eux; \
    : "${PASEO_VERSION:?must be set (args.paseoVersion in paseo.yaml)}"; \
    apt-get update; \
    apt-get install -y --no-install-recommends patchelf; \
    rm -rf /var/lib/apt/lists/*; \
    npm install -g --prefix /opt/paseo --no-fund --no-audit --no-update-notifier "@getpaseo/cli@${PASEO_VERSION}"; \
    mkdir -p /opt/paseo/node/bin /opt/paseo/node/lib /out/opt; \
    cp /usr/local/bin/node /opt/paseo/node/bin/node; \
    if ldd /usr/local/bin/node | grep 'not found'; then exit 1; fi; \
    # Bundle every library but glibc (e.g. libatomic since Node 26). glibc is
    # always in the workload image and only works with its own loader
    ldd /usr/local/bin/node \
      | awk '$2 == "=>" && $1 !~ /(^|\/)(linux-vdso|linux-gate|ld-linux[^\/ ]*|libc|libm|libdl|libpthread|librt|libresolv|libutil)[.]so/ { print $3 }' \
      | while read -r lib; do cp -L "$lib" /opt/paseo/node/lib/; done; \
    # RPATH, unlike RUNPATH, also applies to the dependencies of these libraries
    patchelf --force-rpath --set-rpath '$ORIGIN/../lib' /opt/paseo/node/bin/node; \
    cp -a /opt/paseo /out/opt/; \
    rm -rf /root/.npm /root/.cache /tmp/*

COPY --chmod=0755 files/paseo.sh /out/usr/local/bin/paseo

RUN chown -R 0:0 /out

FROM scratch
COPY --from=build /out /
