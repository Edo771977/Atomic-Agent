# Self-host image; credentials and state are created only in runtime volumes.
ARG NODE_VERSION=25.7.0
FROM node:25.7.0-bookworm-slim@sha256:e07427bc8f075386eafa62c1ddab758815f1fd11dd8eaacb61919e8b09ab00b3 AS build
WORKDIR /app
COPY package.json package-lock.json ./
# Deny dependency lifecycle scripts; this source build uses tsc and shipped native bindings.
RUN --mount=type=secret,id=npm_ca \
    if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
    npm ci --ignore-scripts
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY starter-skills ./starter-skills
COPY grammars ./grammars
COPY assets ./assets
RUN npm run build

FROM node:25.7.0-bookworm-slim@sha256:e07427bc8f075386eafa62c1ddab758815f1fd11dd8eaacb61919e8b09ab00b3 AS production-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=npm_ca \
    if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
    npm ci --omit=dev --ignore-scripts --no-audit --no-fund

# Used by the dedicated smoke gate to inspect the actual filtered build context.
FROM scratch AS context-audit
COPY . /context/

FROM node:25.7.0-bookworm-slim@sha256:e07427bc8f075386eafa62c1ddab758815f1fd11dd8eaacb61919e8b09ab00b3
# Signed Debian snapshot; expired Valid-Until is disabled only for this archive.
RUN sed -i 's|http://deb.debian.org/debian-security|http://snapshot.debian.org/archive/debian-security/20261130T000000Z|; s|http://deb.debian.org/debian|http://snapshot.debian.org/archive/debian/20261130T000000Z|' /etc/apt/sources.list.d/debian.sources \
 && apt-get -o Acquire::Check-Valid-Until=false update \
 && apt-get install -y --no-install-recommends ca-certificates git ripgrep tini \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/package.json ./package.json
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/grammars ./grammars
COPY --from=build /app/assets ./assets
COPY scripts/self-host-key.mjs scripts/self-host-entrypoint.sh ./scripts/
RUN ln -s /app/dist/cli/index.js /usr/local/bin/atag \
 && chmod +x /app/dist/cli/index.js /app/scripts/self-host-entrypoint.sh \
 && mkdir -p /data /work && chown node:node /data /work
ENV NODE_ENV=production ATOMIC_AGENT_STATE_DIR=/data ATOMIC_AGENT_UPDATE_CHECK_ON_STARTUP=false
USER node
VOLUME ["/data", "/work"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/health?llama=0').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--", "/app/scripts/self-host-entrypoint.sh"]
CMD ["serve", "--host", "0.0.0.0", "--port", "8787", "--cwd", "/work", "--api-key-file", "/data/serve-api.key", "--no-parent-exit"]
