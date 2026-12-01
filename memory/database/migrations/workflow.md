# Database Migration Workflow: Phases

## Purpose

PostgreSQL/Drizzle schema를 변경하거나 리뷰할 때 이 문서를 사용한다. 특히 column/table/enum/constraint를
rename, drop, rewrite하거나 기존 row의 의미를 바꾸는 변경은 구현 전에 이 절차로 전달 단위를 나눈다.

이 문서는 repository 작업 순서와 production migration safety gate를 정의한다. 현재 dev migration runner의
사용법은 `memory/script.md`, schema shape와 naming은 `memory/database-design.md`를 따른다. GitHub Issue에는
호환성·롤백·운영 결과를 기록하고, OpenSpec은 필요할 때 현재 세션의 검증 체크리스트로만 사용한다.

## Classify Before Generating SQL

새 migration을 만들기 전에 구버전과 신버전 workload가 같은 DB를 동시에 사용해도 되는지 판단한다. 확실하지
않으면 breaking으로 분류한다.

Safe/additive 후보:

- 구버전이 모르는 nullable column이나 독립 table 추가.
- 구버전 query와 write를 바꾸지 않는 index 또는 constraint 준비.
- 기존 row와 API 의미를 바꾸지 않고 old/new workload가 모두 동작하는 변경.

Additive SQL이라고 자동으로 안전한 것은 아니다. table rewrite, 장시간 lock, transaction 안에서 실행할 수 없는
index 작업과 즉시 검증되는 constraint는 별도로 실행 계획을 검토한다.

Breaking/destructive 후보:

- column, table, enum value, index 또는 constraint의 rename/drop.
- column type rewrite, 의미 변경 또는 기존 값의 재해석.
- 기존 nullable column을 즉시 `NOT NULL`로 변경.
- 구버전 read/write가 실패하거나 rollback 대상 workload를 깨뜨리는 변경.

## Standard Breaking-Change Sequence

```text
Expand / pre-migrate
  -> Transition application
  -> Backfill and verify
  -> Drain old workloads and close rollback window
  -> Approved Contract / post-migrate
```

각 단계는 독립 GitHub 구현 이슈, PR과 release로 전달한다. 여러 단계가 하나의 행동 계약을 공유해도 각 PR의
merge와 배포 gate는 분리한다. OpenSpec session harness를 만들 수는 있지만, 그 수명과 archive 상태는 단계의
운영 책임이나 merge·배포 gate를 바꾸지 않는다.

### 1. Expand / pre-migrate

- 새 nullable column/table처럼 구버전과 신버전이 모두 사용할 수 있는 schema만 추가한다.
- expand migration 적용 후에도 현재 active/preview workload와 rollback 대상 version이 정상 동작해야 한다.
- transition 또는 contract code를 이 단계의 완료 조건으로 숨기지 않는다.
- contract SQL은 이 PR이나 runtime image에 포함하지 않는다.
- 적용 후 schema, lock duration과 구버전 read/write 호환을 확인한다.

### 2. Transition application and backfill

- 별도 PR에서 애플리케이션을 새 schema로 전환한다.
- 전환 기간에 필요하면 dual write, `COALESCE(new_column, old_column)` read 또는 같은 수준의 compatibility
  adapter를 사용한다.
- data backfill은 재실행 가능하고 중단 후 이어갈 수 있어야 한다. 큰 backfill은 단일 DDL transaction에
  숨기지 않고 batch, progress와 실패 관측 경계를 둔다.
- API/web active와 preview를 포함한 모든 workload가 전환됐는지 image identity와 runtime 상태로 확인한다.
- production에서는 migration Job과 workload가 같은 immutable release를 사용해야 한다. 이 장치는 PROD-564가
  소유한다.

기존 compatibility constraint가 Backfill을 막고 대체 uniqueness가 이미 유효·활성 상태인 경우에만, 해당
constraint 제거와 Backfill을 독립 release로 분리할 수 있다. Transition이 실제 배포되고 이전 active·preview와
rollback workload가 drain된 뒤, 보장한 rollback 기간 종료, backup/restore 준비와 명시적 production 승인을
확인해야 제거를 시작할 수 있다. 이 release에서는 Backfill을 막는 constraint만 제거하고, final Contract에서
제거할 조회 인덱스는 유지한다. 이 판단과 순서는 GitHub Issue에 기록한다. 아래 Contract gate는 그대로 적용하며,
final Contract는 Backfill 검증이 끝나기 전에 진행하지 않는다.

### 3. Contract gate

다음을 모두 근거로 확인하기 전에는 contract 이슈나 PR을 merge하지 않는다.

- backfill이 완료됐고 null, mismatch와 legacy write가 허용 기준 안에 있다.
- 구버전 active/preview Pod와 rollback 대상 ReplicaSet이 drain됐다.
- 합의한 rollback 보장 기간이 끝났다.
- backup/restore와 rollback 절차가 준비됐다.
- production contract 실행에 필요한 명시적 승인을 받았다.

Argo CD `PostSync` 성공만으로 이 gate를 대체하지 않는다. `PostSync` 시점에는 구버전 ReplicaSet이나 rollback
경로가 남아 있을 수 있다.

### 4. Contract / post-migrate

- gate를 통과한 뒤 별도 PR과 release에서 legacy column/table/constraint를 제거한다.
- contract는 승인된 별도 Job으로 실행하거나, 나중 release에 처음 포함해 그 release의 migration-gated
  `Sync` wave 1에서 실행할 수 있다. 어느 방식이든 구버전이 다시 실행될 가능성이 없어야 한다.
- contract 실행 후 schema, application error, mismatch와 rollback 가능 범위를 다시 확인한다.
- contract와 함께 compatibility code를 제거할 수 있지만, 독립적으로 rollback해야 한다면 cleanup PR을 한 번 더
  분리한다.

## Issue, OpenSpec And PR Shape

권장 이슈 구조:

```text
Breaking-change contract issue
  -> Expand implementation issue / PR / release
  -> Transition and backfill implementation issue / PR / release
  -> Contract implementation issue / PR / release
```

위 compatibility-constraint 의존성이 있는 경우에만 `Transition -> gated Backfill -> Contract`를 각각 별도
이슈·PR·release로 전달한다. Backfill 이슈는 검증 결과를 소유하고, Contract는 그 결과를 확인한 뒤 시작한다.
다른 migration은 표준 순서를 따른다.

- 계약 이슈는 전체 호환성 목표, rollback window와 contract 완료 조건을 소유한다.
- 구현 이슈는 한 단계의 독립 결과와 검증만 소유한다.
- PR 본문에는 선행 PR, 현재 단계, 다음 단계와 아직 merge하면 안 되는 contract dependency를 명시한다.
- 단계가 여러 PR에 걸쳐 하나의 결과를 공유하면 PR 본문에 현재 단계, 남은 검증과 production gate를 명시한다.
  독립 운영 결과나 위험이 있을 때만 별도 GitHub Issue로 기록한다. OpenSpec session harness를 만들었다면
  중간 PR 완료를 막는 권위나 archive gate로 사용하지 않는다.
- contract SQL이 필요한 사실을 발견했지만 gate가 준비되지 않았다면 현재 PR에 넣지 않고 후속 GitHub Issue로
  만든다.

## Example: Rename A Column

물리 column rename을 한 release에서 처리하지 않는다.

1. **Expand:** 새 column을 nullable로 추가한다. 구버전은 기존 column을 계속 사용한다.
2. **Transition:** 새 코드는 필요한 기간 두 column에 write하고 새 값 우선으로 read한다.
3. **Backfill:** 기존 row를 idempotent하게 채우고 mismatch와 legacy write를 관측한다.
4. **Gate:** 모든 workload 전환, 구버전 drain, rollback window 종료와 승인을 확인한다.
5. **Contract:** legacy column과 compatibility code를 제거한다.

## Review Checklist

- 이 변경은 구버전과 신버전이 같은 DB를 사용할 때 안전한가?
- breaking이면 expand, transition/backfill과 contract가 독립 이슈와 release로 나뉘었는가?
- transition image에 contract SQL이 미리 포함되지 않았는가?
- backfill은 idempotent하고 진행률과 실패를 확인할 수 있는가?
- active/preview와 rollback 대상 구버전이 모두 drain됐는가?
- rollback window, backup/restore와 승인이 확인됐는가?
- migration Job과 workload가 같은 immutable release를 사용하는가?
- PR과 GitHub Issue의 단계·production gate 상태가 실제 진행 상태를 반영하는가?
