# Script Memory: Dev Database Migrations

## Dev database migrations

- dev migration은 기존 dev DB와 credential을 그대로 사용하고 데이터를 reset하지 않는다. dev downtime은 허용한다.
- 로컬에서는 `pnpm --filter @kosmo/core db:migrate`로 같은 runner를 실행한다. migration directory와 Drizzle history schema/table의 source of truth는 `packages/core/drizzle.config.ts`다.
- disposable PostgreSQL에서 실제 package entrypoint와 migration 경로를 확인하려면 `pnpm --filter @kosmo/core test:migrate:smoke`를 실행한다.
- production의 immutable image, expand/contract, backup/rollback/approval gate와 배포 smoke는 production migration runbook과 PROD-269 계약을 따르며, dev 성공만으로 production gate가 검증됐다고 보지 않는다.
