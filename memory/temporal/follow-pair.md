# Temporal Workflow Memory: Follow Pair

## Follow Pair Update-With-Start

- Follow의 orchestration 단위는 방향성을 가진 Profile pair다.
- `APPROVE`, remote `ACCEPT`, `REJECT`, `CANCEL`은 별도 Workflow type이나 request 전용 시작 경계를 만들지 않고
  같은 pair Workflow의 Update다. Pending 상태에서 terminal command가 commit되면 handler는 commit 결과를 먼저
  반환하고, 선언된 순서의 effects를 FIFO로 drain한 뒤 Workflow를 종료한다. terminal effect failure는 commit을
  rollback하지 않으며, drain이 끝난 뒤 Workflow 결과에 기록해 성공/실패를 관찰할 수 있게 한다.
- 각 distinct `FOLLOW` 호출은 명시적 Update ID를 주지 않아 SDK가 호출별 ID를 배정하게 한다. 같은 호출의 RPC retry는
  같은 ID를 유지하고 별도 Follow 호출은 새 Update로 실행된다. lifecycle transition이 in-flight인 동안 시작된 별도
  Follow는 pair conflict를 반환할 수 있다. PENDING의 후속 Follow는 DB idempotency 결과를 반환해 관계·요청이나 effects를
  중복 생성하지 않는다. terminal command에도 명시적
  Update ID를 주지 않아 같은 exact-row command의 별도 호출이 다시 실행되며, 이 transport ID는 domain
  `operationId`가 아니다.
- 한 pair Workflow는 동시에 lifecycle command를 처리하지 않는다. Update handler는 command를 시작할 때 in-flight guard를
  세우고 동시 command를 conflict로 거부한다. DB unique constraint와 exact-row 조건은 Workflow 밖에서 발생하는 race의
  최종 방어선이다.

- Terminal Update가 DB commit 결과를 반환한 뒤에도 기존 run은 effects를 drain하는 동안 잠시 실행 중일 수 있다.
  이 창에서 같은 pair의 새 Follow attempt가 들어오면 active terminal run이 이를 재시도 가능한 충돌로 거부할 수
  있다. 새 generation을 미리 queue하거나 별도 lease/operation identity를 두지 않으며, caller가 기존 run 종료 뒤
  재시도하는 위험을 의도적으로 수용한다.
- Follow pair command에는 server-generated random `operationId`나 operation receipt를 추가하지 않는다. 신규
  Follow/Request insert는 ID를 지정하지 않고 PostgreSQL `uuidv7()` column default를 사용하며, 정상 Activity 완료 시
  DB가 반환한 row ID를 결과와 create effect source로 사용한다. transaction Activity commit 뒤 completion 응답이
  유실되면 retry는 기존 row를 중복 생성하지 않지만 이번 transition의 commit이라고 추론해 create effect를
  재구성하지도 않는다. Approve/Accept retry는 Workflow history의 exact pending Request ID가 command expected ID와
  일치하고 현재 exact-pair Request가 없으며 Follow가 존재할 때 관계 상태를 `ESTABLISHED`로 수렴시키되 누락된
  effects는 다시 만들지 않는다.
  Temporal Update ID는 RPC deduplication용 메타데이터일 뿐 domain identity나 durable receipt가 아니다.
- 새 pair run의 첫 `FOLLOW`도 mutation 전에 기존 pending request ID만 read-only Activity로 history에 남긴다.
  그래야 OPEN 정책 승격 transaction이 commit된 직후 Activity completion이 유실되어도 request cleanup effect를
  재구성할 수 있다. 장수명 PENDING run에는 execution timeout을 걸지 않되, UWS caller RPC에는 bounded deadline을 둔다.
- Update 응답에는 full DB row나 `Temporal.Instant`를 넣지 않고 domain row ID와 pair identity만 보존한다.
  Unfollow/removal Workflow는 mutation 전에 expected F1 ID와 directed pair의 일치를 read-only Activity로 검증해
  Workflow history에 남긴다. 검증 실패는 mutation/effect 없는 no-op이고, 검증된 F1 removal retry 시 현재 row가
  F2여도 history의 F1 identity로 F1 delete effect만 재구성하고 F2는 보존한다.
- 이 Follow 규칙이 다른 capability의 retry 계약을 제거하지는 않는다. 삭제 source identity나 effect plan을 DB 상태만으로
  복원할 수 없는 별도 Temporal capability는 최소 domain-specific receipt를 transition과 같은 transaction에 기록하고,
  해당 결과가 History에 기록된 뒤 정리할 수 있다. 이를 범용 command ledger나 lifecycle exactly-once 보장으로
  일반화하지 않는다.
