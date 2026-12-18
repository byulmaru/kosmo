# syntax=docker/dockerfile:1

ARG NODE_VERSION=26.15.1
# 12.26.0 bundles undici 7.30.2 (via node-gyp); workspace overrides do not patch pnpm's own dependencies.
ARG PNPM_VERSION=12.26.0

FROM ghcr.io/pnpm/pnpm:${PNPM_VERSION}@sha256:a786cedd8eb12b4952d107fc1fd803b1f5dbd09bbe6b3ff324bdbabcb582e842 AS pnpm

FROM node:${NODE_VERSION}-trixie-slim@sha256:733cc443cf6497f7bbaa3e522c0367f36a806b53713eae68cbc28bfbc5e8849b AS workspace

WORKDIR /app

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME/bin:$PATH

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl libatomic1 libc-bin libc6 libzstd1 \
  && dpkg --compare-versions "$(dpkg-query -W -f='${Version}' libc6)" ge "2.41-12+deb13u6" \
  && dpkg --compare-versions "$(dpkg-query -W -f='${Version}' libc-bin)" ge "2.41-12+deb13u6" \
  && dpkg --compare-versions "$(dpkg-query -W -f='${Version}' libzstd1)" ge "1.5.7+dfsg-1+deb13u1" \
  && rm -rf /var/lib/apt/lists/*

COPY --link --from=pnpm /opt/pnpm /opt/pnpm

RUN install -d -m 0777 "$PNPM_HOME" "$PNPM_HOME/bin" \
  && ln -s /opt/pnpm/pnpm /usr/local/bin/pnpm

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY apps/admin/package.json ./apps/admin/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY apps/app/package.json ./apps/app/package.json
COPY apps/fedify-consumer/package.json ./apps/fedify-consumer/package.json
COPY apps/worker/package.json ./apps/worker/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/core/package.json ./packages/core/package.json
COPY packages/fedify/package.json ./packages/fedify/package.json

FROM workspace AS deps

# Keep the store in the cached deps layer so the app license check can read it.
RUN pnpm install --frozen-lockfile --ignore-scripts --store-dir=/var/cache/pnpm/store

# Name the allowBuilds dependencies explicitly: an unnamed rebuild also runs workspace
# project scripts (apps/app prepare needs relay sources that are not copied yet).
# The non-empty check matters because an empty name list would rebuild everything.
RUN names=$(pnpm config get allowBuilds --json | node -e 'const m=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(Object.keys(m).filter((k)=>m[k]===true).join(" "))') \
  && test -n "$names" \
  && pnpm rebuild --pending $names

# pnpm install --ignore-scripts skips this package-name bin link, but app builds invoke it.
RUN test -e apps/app/node_modules/.bin/relay-compiler \
  || ln -s ../relay-compiler/cli.js apps/app/node_modules/.bin/relay-compiler

FROM deps AS app-build

ARG SENTRY_ORG
ARG SENTRY_PROJECT
ARG SENTRY_URL=https://sentry.byulma.run/
ARG SENTRY_RELEASE
ARG SENTRY_UPLOAD_REQUIRED=0

ENV SENTRY_RELEASE=$SENTRY_RELEASE
ENV EXPO_PUBLIC_SENTRY_RELEASE=$SENTRY_RELEASE
ENV SENTRY_UPLOAD_REQUIRED=$SENTRY_UPLOAD_REQUIRED

COPY tsconfig.json ./
COPY apps ./apps
COPY packages ./packages
COPY scripts ./scripts

# Public client settings are selected from the channel configuration in the Web bundle.
RUN --mount=type=secret,id=sentry_auth_token,env=SENTRY_AUTH_TOKEN,required=false \
  PNPM_CONFIG_STORE_DIR=/var/cache/pnpm/store pnpm build:sentry-artifacts
RUN find apps/app/dist -type f \( \
      -name '*.css' -o -name '*.html' -o -name '*.js' -o -name '*.json' \
      -o -name '*.mjs' -o -name '*.svg' -o -name '*.ttf' -o -name '*.wasm' \
    \) -exec gzip -9 -n -k {} +

RUN pnpm --filter @kosmo/admin build

FROM workspace AS runtime-deps

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080
ENV EXPO_WEB_ROOT=/app/apps/app/dist

RUN groupadd --system --gid 10001 app \
  && useradd --system --uid 10001 --gid app --home-dir /app --shell /usr/sbin/nologin app \
  && chown app:app /app

RUN --mount=type=cache,id=kosmo-pnpm-store,target=/var/cache/pnpm/store \
  --mount=type=cache,id=kosmo-pnpm-metadata,target=/root/.cache/pnpm \
  pnpm install --filter @kosmo/admin --filter @kosmo/api... --filter @kosmo/web... --filter @kosmo/worker... --filter @kosmo/fedify-consumer... --frozen-lockfile --prod --ignore-scripts --store-dir=/var/cache/pnpm/store

FROM runtime-deps AS runtime

# Runtime entrypoints use node directly; package managers are only needed during the build.
RUN rm -rf /usr/local/lib/node_modules/npm /opt/pnpm \
  && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/pnpm

COPY --chown=app:app tsconfig.json ./
COPY --chown=app:app apps/api ./apps/api
COPY --chown=app:app apps/fedify-consumer ./apps/fedify-consumer
COPY --chown=app:app apps/worker ./apps/worker
COPY --chown=app:app drizzle ./drizzle
COPY --chown=app:app packages/core ./packages/core
COPY --chown=app:app packages/fedify ./packages/fedify
COPY --chown=app:app apps/web/src/server ./apps/web/src/server
COPY --chown=app:app --from=app-build /app/apps/admin/build ./apps/admin/build
COPY --chown=app:app --from=app-build /app/apps/app/dist ./apps/app/dist
COPY --chown=app:app docker-entrypoint.sh ./docker-entrypoint.sh

RUN chmod +x ./docker-entrypoint.sh

ARG SENTRY_RELEASE
ENV SENTRY_RELEASE=$SENTRY_RELEASE

USER app

EXPOSE 8080

ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["web"]
