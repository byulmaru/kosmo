# Production migration 실행 경계

## 책임

Production migration은 canonical release image의 preflight 고정 digest를 사용하지만 database consumer와 권한은 분리한다.

- 별도 `kosmo_migration` login, Vault/VSO migration credential, `DATABASE_MIGRATION_ROLE` 또는 `SET ROLE` 경계를 migration 경로에 두지 않는다.
- Runtime workload는 `kosmo_runtime` credential만 사용한다. Owner Secret을 runtime에 복제하거나 migration 장애 시 runtime credential로 fallback하지 않는다.
- PROD-545는 runtime 준비, restore rehearsal, 첫 production release와 public smoke의 최종 통합을 검증한다.

Migration database identity는 schema/database owner `kosmo`이며 database와 기존 schema/table ownership을 유지한다. Runtime workload database identity `kosmo_runtime`에는 DDL 권한을 부여하지 않는다.

Migration Job은 기반 리소스가 적용되는 기본 Sync wave 뒤의 wave 1에서 실행한다. Job 성공 뒤 Worker Deployment, Web Rollout·HPA와 나머지 background workload를 wave 2에서 교체하고, wave 2가 Healthy가 된 뒤 API Rollout과 API HPA를 wave 3에서 교체한다. API HPA는 API Rollout과 같은 wave에서 적용해 fresh install에서 Rollout이 아직 없는 wave 2에 HPA가 먼저 적용되지 않게 한다. Migration을 `PreSync`로 실행하거나 workload와 같은 wave에 배치하지 않는다.

## Release 실행 순서

Git tag push, `production` branch push와 일반 branch push는 production migration을 시작하지 않는다. 배포 전체 절차와 검증 증거는 [Production release 운영 runbook](./production-release.md)을 따른다.

Migration Job과 workload 사이의 success barrier는 PROD-564/PROD-783 구현을 사용하며 전체 release 완료 판단은 PROD-545가 소유한다.

## Production preflight와 postflight

Production migration 전환은 release 승인과 별도의 evidence gate를 유지한다. Preflight와 postflight는 `prod`
Environment의 required reviewer 승인을 대신하지 않으며, 승인 전에는 credential consumer·database role·Vault/VSO
source를 변경하지 않는다.

### Preflight

- 현재 dispatch target full SHA(입력 SHA 또는 preflight가 확정한 최신 `main`), 성공한 canonical main Docker Build run, `sha-<target SHA>` GHCR tag와 조회·고정한 immutable digest, workflow ref를 Helm render와 대조한다.
- 최신 Backup/WAL archive 상태, PostgreSQL Cluster Ready 상태, active `kosmo` owner connection drain과 API·Web·Worker·Fedify readiness를 확인한다.
- `<release>-postgres-owner-client-cert` Secret의 `tls.crt`가 `CN=kosmo`이고 만료되지 않았는지 확인한다. 다르면 sync를 시작하지 않는다. DB는 비밀번호만으로 접속을 받지 않으므로 `<cluster>-app` Secret으로 연결을 시험하지 않는다. 개인키는 조회하거나 출력하지 않는다. 실제 owner 연결은 Migration Job이 확인하고, 연결에 실패하면 SQL과 wave 2·wave 3을 실행하지 않는다.
- Migration Job이 `PGUSER=kosmo`와 같은 Cluster의 `<cluster>-app` Secret `password`, owner 클라이언트 인증서를 사용하고, usable `kosmo_migration` login/consumer, migration-database Secret/VaultStaticSecret, `DATABASE_MIGRATION_ROLE`와 `SET ROLE`이 렌더되지 않는지 확인한다. CNPG inline `ensure: absent` 선언은 role 재생성 방지를 위해 허용한다.
- Active workload가 `kosmo_runtime`를 사용하고 owner Secret을 참조하지 않는지 확인한다. replicas=0 historical owner ReplicaSet 목록은 기록하되 삭제하거나 revision history를 축소하지 않는다.

Role cleanup 전에는 비밀값 없이 다음 catalog 조건을 확인한다. 모든 count가 `0`이고 membership 조회가
`kosmo_migration → kosmo` 외의 dependency를 보이지 않을 때만 cleanup을 진행한다.

```sql
SELECT count(*) FROM pg_stat_activity WHERE usename = 'kosmo_migration';
SELECT count(*) FROM pg_class
WHERE relowner = (SELECT oid FROM pg_roles WHERE rolname = 'kosmo_migration');
SELECT count(*) FROM pg_default_acl
WHERE defaclrole = (SELECT oid FROM pg_roles WHERE rolname = 'kosmo_migration');
SELECT count(*) FROM pg_database
WHERE datdba = (SELECT oid FROM pg_roles WHERE rolname = 'kosmo_migration');
SELECT count(*) FROM pg_tablespace
WHERE spcowner = (SELECT oid FROM pg_roles WHERE rolname = 'kosmo_migration');
SELECT count(*) FROM pg_shdepend
WHERE refclassid = 'pg_authid'::regclass
  AND refobjid = (SELECT oid FROM pg_roles WHERE rolname = 'kosmo_migration');
SELECT member.rolname AS member, granted.rolname AS granted_role
FROM pg_auth_members
JOIN pg_roles member ON member.oid = pg_auth_members.member
JOIN pg_roles granted ON granted.oid = pg_auth_members.roleid
WHERE member.rolname = 'kosmo_migration' OR granted.rolname = 'kosmo_migration';
```

Preflight 실패 시 owner migration SQL과 wave 2·wave 3 workload activation을 시작하지 않는다.

### Postflight

- Migration Job의 성공, migration history 식별 정보, CNPG reconciliation과 owner/catalog 상태를 확인한다. Secret 값, password hash와 row 값은 출력하지 않는다.
- 모든 active API·Web·Worker·Fedify workload가 Production preflight가 고정한 canonical immutable digest와 `kosmo_runtime` principal을 사용하는지, owner Secret을 소비하지 않는지 확인한다. Dev가 다른 시점에 조회한 SHA tag digest와의 일치는 요구하지 않는다.
- `kosmo_migration`의 유효 login·owner membership·active session과 migration Vault/VSO consumer가 남아 있지 않은지 확인한다.
- Historical owner ReplicaSet은 controller history로 보존하고 지원되는 rollback 대상에서 제외한다. 재활성화하면 owner credential을 다시 소비할 수 있다는 잔여 위험을 운영 기록에 남긴다.

Postflight에서는 `pg_roles`, `pg_auth_members`, `pg_stat_activity`, `pg_class`, `pg_default_acl`,
`pg_database`, `pg_tablespace`, `pg_shdepend`의
`kosmo_migration` 결과가 모두 비어 있거나 `0`인지 확인하고, CloudNativePG Cluster status에 managed-role
reconciliation error가 없는지 확인한다. Password hash, Secret data와 row payload는 출력하지 않는다.

Postflight 실패 시 release 완료 또는 OpenSpec archive를 주장하지 않고, 기존 workload 유지·새 forward release·승인된 restore 판단을 기존 복구 경계에 따라 수행한다.

## Destructive migration

`memory/database-migrations.md`의 expand → transition → contract 정책은 계속 적용한다. 다만 모든 production release에 generic phase/evidence JSON gate를 적용하지 않는다.

실제 destructive contract migration은 해당 schema migration 이슈·PR·release에서 다음을 구체적으로 정의하고 검증한다.

- Expand/transition/backfill 완료 상태
- Active, preview와 rollback 대상 구버전 workload 호환성
- Rollback 보장 기간 종료
- 필요한 backup/restore evidence와 복구 절차
- 실패 뒤 forward migration 또는 승인된 restore 판단

Contract SQL은 transition image에 미리 포함하지 않는다. 각 단계는 독립 PR과 release로 전달한다.

## 실패와 복구

- Credential 또는 Secret 실패: SQL을 실행하지 않는다. Runtime credential로 우회하지 않는다.
- Advisory lock 실패: 다른 migration을 확인하고 종료된 뒤 원인을 수정한 main PR 또는 승인된 workflow_dispatch target SHA로 새 production release를 재시도한다.
- SQL 또는 timeout 실패: 실패한 migration 파일의 schema와 history를 rollback하고 wave 2·wave 3 workload 활성화를 중단한다. Drizzle history를 수동 성공 처리하지 않는다.
- 부분 적용: 앞서 성공한 파일의 schema와 history는 유지한다. 자동 down migration이나 database rollback을 실행하지 않고, 원인을 수정한 뒤 workflow_dispatch production release가 이미 적용된 name/hash를 건너뛰고 아직 적용되지 않은 파일만 재시도하거나 새 forward migration을 사용한다.
- Destructive migration의 restore 판단: 해당 schema migration runbook과 [Production PostgreSQL backup과 복구](./postgres-backup.md)를 따른다.

완료 여부와 Drizzle migration count/hash 같은 비민감 식별 정보만 감사 기록에 남긴다. Credential, connection string과 database row 값은 출력하지 않는다.
