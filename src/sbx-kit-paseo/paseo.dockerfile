# syntax=docker/dockerfile:1@sha256:4edf897a3ffa55b89f906fc8cc78afdb3f1834cc9c7083565e611a8a7d5fe99e
ARG NODE_IMAGE=docker.io/library/node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4
FROM ${NODE_IMAGE} AS build

ARG PASEO_VERSION

RUN set -eux; \
    : "${PASEO_VERSION:?must be set (args.paseoVersion in paseo.yaml)}"; \
    npm install -g --prefix /opt/paseo --no-fund --no-audit --no-update-notifier "@getpaseo/cli@${PASEO_VERSION}"; \
    mkdir -p /opt/paseo/node/bin /out/opt; \
    cp /usr/local/bin/node /opt/paseo/node/bin/node; \
    cp -a /opt/paseo /out/opt/; \
    rm -rf /root/.npm /root/.cache /tmp/*

COPY --chmod=0755 files/paseo.sh /out/usr/local/bin/paseo

# Self-test: the wrapper must work with no Node on the PATH
RUN set -eux; \
    nonode='PATH=/usr/sbin:/usr/bin:/sbin:/bin'; \
    if env -i "$nonode" sh -c 'command -v node'; then exit 1; fi; \
    version="$(env -i "$nonode" /out/usr/local/bin/paseo --version)"; \
    echo "paseo self-test: ${version}"; \
    [ "${version}" = "${PASEO_VERSION}" ]

RUN chown -R 0:0 /out

FROM scratch
COPY --from=build /out /
