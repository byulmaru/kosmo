# Temporal Workflow Memory: Activities

## Activity Registration And Adapters

- 새 Temporal-first mutation의 domain policy, state transition과 commit 시점 재검증은 Worker Activity가 소유한다.
  Activity가 transaction, persistence와 retry/idempotency 판정을 수행하고, GraphQL·HTTP·ActivityPub caller는
  capability별 `mode`·conflict·reuse 옵션과 함께 exported `WorkflowDefinition`, serializable input을 generic
  `runWorkflow`에 한 번 전달할 뿐 state-changing core service나 task queue·deadline·native Temporal 호출을 직접
  조합하지 않는다.
- 기존 non-Temporal/shared core service는 별도 migration 범위로 유지한다. Temporal Activity가 migration 중
  기존 transport-neutral policy나 service를 내부에서 재사용할 수는 있지만, 새 mutation의 필수 public layer나
  caller-facing adapter로 승격하지 않는다.
- 각 Workflow는 `proxyActivities<typeof activities>`와 로컬 destructuring으로 실제 사용하는 Activity를 한 번만
  나열한다. 같은 이름을 `Pick` generic에 다시 적는 compile-time allowlist는 런타임 격리나 보안 경계가 아니므로
  만들지 않는다. 실제 capability 격리가 필요하면 Worker registry나 task queue 경계로 분리한다.
- 여러 Workflow가 같은 retry와 timeout 정책을 사용할 때는 immutable Activity options만 Workflow 공용 모듈에
  둔다. proxied Activity 객체 자체나 domain별 호출 wrapper를 공용화해 실제 Activity 이름을 숨기지 않는다.
- durable source ID를 DB projection과 Workflow input으로 복원하고 retry/no-op을 판정하는 Activity 전용 adapter는
  `apps/worker`가 소유한다. `packages/core`와 `packages/fedify`에는 각각 domain policy와 protocol delivery primitive만
  남기며, Temporal input shape를 맞추기 위한 공개 함수를 추가하지 않는다.
- protocol create Activity는 exact source가 이미 사라진 경우에만 stale-source no-op으로 끝낼 수 있다. commit된
  delivery의 actor 또는 inbox projection이 불완전하면 성공으로 숨기지 않고 실패·retry로 관찰한다. 삭제 Activity는
  현재 source row 대신 exact deleted source ID와 directed pair를 사용하며 실행 시점 participant state로 delivery
  eligibility를 재판정하지 않는다.
- 기존 core/fedify 함수의 input, return과 오류 의미가 Activity 계약과 같으면 `export { source as activityName }`로 직접 alias한다.
- 단순히 같은 인자를 다음 함수에 전달하고 같은 Promise를 반환하는 Worker adapter 파일이나 async wrapper를 만들지 않는다.
- adapter는 input 변환, dependency composition, retry 경계에 필요한 validation 또는 Activity 고유 관찰처럼 실제 책임이 있을 때만 둔다.
- Activity 이름은 Workflow history와 운영 조회에 남는 public runtime identity이므로 rename은 호환성 영향을 검토한다.
- `reconcilePostRequestActivity`는 stable `postId`가 같은 Account/Profile의 완전한 Local Post인지 확인한다. ABSENT는
  조회 시점에 완성된 row가 없다는 뜻뿐이며, in-flight Activity가 이후 commit하지 않는다는 증거가 아니다. timeout 뒤
  이 결과만으로 요청을 FAILED로 마감하지 않는다.
- 누락되거나 현재 이용할 수 없는 Local Reply Parent/Quote Source를 standalone Post로 바꾸지 않는다.

## Quote Consent Owner

- Quote consent의 변경 명령은 Quote ID별 owner의 FIFO admission을 통과한다. Handler는 enqueue만 수행한다.
- `PENDING`은 수신 명령의 처리 결과다. 이후 `Update(Note)`나 `Accept`처럼 새 ActivityPub 이벤트가 들어올 때
  동의를 다시 검증한다. 완료된 명령을 timer로 다시 enqueue하거나 Continue-As-New에 실어 보내지 않는다.
- ActivityPub 객체 조회에는 Fedify loader를 사용한다. Quote 요청·응답·승인서 구성과 승인서 검증에는
  기존 wire 계약을 표현하는 `quoteInteraction` helper를 사용한다.
  Fedify inbox/outbox가 수신 처리 실패와 발신 전달 실패의 재시도를 담당한다. Temporal Activity 재시도는
  진행 중인 작업의 실행 실패를 복구하는 데 사용한다.
- 원격 proof 조회는 읽기 전용 Activity로 분리한다. 쓰기 Activity는 Source → Quote 잠금, 현재 Run/token Query fence,
  기존 identity/state CAS를 같은 transaction에서 검사한다. Query 성공만으로 commit까지의 Temporal 소유권을 보장하지 않는다.
- 정상 종료·Continue-As-New는 token 폐기와 DB drain을 수행한다. Source 삭제는 공유 잠금 순서를 따르는 제한된 다중 자원 transaction이다.
- SDK Worker shutdown은 Workflow의 finish/drain과 다르다. 구형 writer admission 차단 및 미완료 작업·DB session·process 확인 뒤 writer를 전환한다. bootstrap의 행 잠금은 아직 시작하지 않은 구형 writer를 fence하지 않는다.
- 강제 Terminate/Reset은 drain을 실행하지 않으므로 이미 fence를 통과한 늦은 commit을 취소하지 못한다.
  새 Run bootstrap과 운영 복구의 보장 범위는 [ADR 0030](../../docs/architecture/decisions/0030-quote-consent-owner.md)을 따른다.
- Quote publication은 공통 PostRequest와 V2 create 경로를 사용하되 같은 admission의 immutable 입력과 미디어 처리·이용 권한 선택을 고정한다. 반복 접수 Update는 현재 state를 반환해야 하므로 완료된 Update 결과를 고정하는 payload 기반 Update ID를 재사용하지 않는다. 닫힌 요청의 결과 회수도 최초 snapshot fingerprint를 대조한다. Parent의 실제 startTime을 공통 create에 전달해 긴 업로드를 최초 접수 창 만료로 처리하지 않는다. Quote owner의 신규 INSERT transaction은 공통 Account/membership authorization 검사를 실행하고, 기존 성공 결과의 재시도는 새 INSERT로 취급하지 않는다. 구형 admission 없는 Quote writer의 drain·전환 Gate는 ADR 0030을 따른다.

## Inputs And Identity

- Temporal Workflow/Activity/Update/Signal object payload schema는 기본적으로 `z.object(...)`를 사용해 알려진
  필드를 검증하고 알 수 없는 필드를 제거한다. 알 수 없는 key 거부가 해당 경계의 명시적 계약일 때만
  `z.strictObject(...)`를 쓰고, 알 수 없는 필드를 의도적으로 보존해 전달해야 할 때만 `.passthrough()`를 쓴다.
  외부 trust boundary의 알려진 필드, 타입과 의미 검증은 유지한다.
- Workflow/Update wire input schema는 해당 Workflow의 trust boundary 가까이에 둔다. Workflow validator와
  handler replay 경계는 같은 local schema를 사용하고, Activity가 state-changing command를 실행하며 core service를
  재사용하는 경우에도 core는 transport-neutral compile-time DTO type만 소유한다. `typeof`를 나열한 수동
  validator나 Core에 runtime wire schema를 복제하지 않는다.
- 새 payload 필드는 optional 또는 defaulted로 추가한다. 필수 필드 추가나 기존 필드의 type·의미 변경은
  compatibility strategy와 coordinated rollout/versioning이 필요하다. 알 수 없는 필드를 제거하는 것만으로 새 필수
  의미를 구현할 수는 없다.
- Workflow input은 JSON-serializable한 immutable source identity여야 한다. 삭제 뒤 필요한 값은 exact source ID와 pair identity로 표현하고, Activity가 삭제된 source row를 다시 읽는 것으로 복원하지 않는다.
- create effect는 stable source identity를 우선 사용하고 Activity가 현재 projection을 조회하게 한다.
- input type은 한 Workflow에서만 쓰면 Workflow 파일 가까이에 둔다. Worker, core와 protocol adapter가 실제로 같은 shape를 소비할 때만 neutral contract module로 공유한다. 이름만 같은 type을 package마다 복제하지 않는다.
- Workflow ID는 logical generation을 구분하는 immutable source ID를 포함한다. create/delete와 서로 다른 source kind가 완료된 같은 ID를 공유하지 않게 한다.

## Verification

- Node test preload는 Node test 자식의 main thread에서만 runtime/client를 생성한다. runner와 SDK Worker thread는
  `--import`와 `NODE_TEST_CONTEXT`를 상속할 수 있으므로 둘 다 소유권 경계에서 제외한다. suite 종료 summary와 process exit를 구분하고,
  preload가 소유한 원래 connection만 정리한다. 테스트가 임시 environment의 client로 교체한 연결을 닫지 않는다.
- 장기 실행 Quote owner를 사용하는 E2E의 DB reset은 finish Signal과 정상 drain 완료를 기다린다.
  `result()`만 대기하거나 강제 Terminate로 정상 종료를 대체하지 않는다.

- Worker build로 Workflow bundle과 Activity type wiring을 확인한다.
- production registry를 사용하는 Workflow test로 origin/transition 분기, sibling Activity 전부 시도, retry와 restart 재개를 확인한다.
- Temporal-first Activity test로 실제 commit, duplicate/no-op/rollback, retry와 restart 재개를 확인한다. 기존
  non-Temporal/shared core service test는 공통 domain policy와 transaction contract를 검증하며 Workflow start
  여부를 새 Temporal-first acceptance로 요구하지 않는다.
- PR/CI 검증과 exact revision dev의 Temporal history, Activity retry, Worker restart 증거를 구분한다.
