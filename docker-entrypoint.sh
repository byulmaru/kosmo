#!/bin/sh
set -eu

case "${1:-web}" in
  admin)
    cd /app/apps/admin
    exec node build
    ;;
  web)
    cd /app/apps/web
    exec node --import tsx --import ./src/server/sentry.ts src/server/index.ts
    ;;
  api)
    cd /app/apps/api
    exec node --import tsx --import ./src/sentry.ts src/index.ts
    ;;
  worker)
    cd /app/apps/worker
    exec node --import tsx --import ./src/sentry.ts src/index.ts
    ;;
  fedify-queue)
    cd /app/apps/fedify-consumer
    exec node --import tsx --import ./src/sentry.ts src/index.ts
    ;;
  migrate)
    cd /app/packages/core
    exec node --import tsx db/migrate.ts
    ;;
  *)
    echo "Unknown app: $1" >&2
    exit 1
    ;;
esac
