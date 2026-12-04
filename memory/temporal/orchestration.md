# Temporal Workflow Memory: Orchestration

## Purpose

- Kosmo의 Temporal Workflow, Activity 등록과 domain transaction 이후 Workflow start 코드를 작성하거나 리뷰할 때 이 문서를 따른다.
- 이 문서는 코드 구조와 실행 경계에 관한 개발 규칙이다. 각 domain의 실제 transition, retry 허용 범위와 delivery 성공 의미는 canonical domain 문서와 해당 capability가 소유한다.

## Ownership And Flow

- 새 Temporal-first capability의 domain policy, state transition과 commit 시점 재검증, transaction, persistence와
  멱등성 판정은 Worker Activity가 소유한다. Workflow는 결정론적 orchestration만 수행한다. Activity는 필요한
  기존 transport-neutral core policy나 service를 내부에서 재사용할 수 있지만 state-changing core service는 필수가
  아니다.
- Temporal-first caller는 caller 검증 뒤 generic `runWorkflow`에 exported `WorkflowDefinition`, serializable
  input과 capability별 `mode`·conflict·reuse 옵션을 한 번 전달한다. GraphQL·HTTP·ActivityPub caller가
  state-changing core service를 직접 호출하거나 task queue·deadline·native Temporal 호출을 반복 조합하지
  않는다. 기존 non-Temporal/shared action과 그 core service는 별도 migration 범위로 유지한다.
- 기존 effects-only capability가 transition commit 뒤 Workflow를 시작하는 경로는 migration 전까지 유지할 수
  있다. Follow처럼 durable admission부터 transaction을 연결해야 하는 Temporal-first capability는 caller 검증
  뒤 exported `WorkflowDefinition`을 generic `runWorkflow`에 전달해 directed Profile pair Workflow를
  Update-with-Start admission하고, transaction Activity가 commit을 소유한다.
- Update-with-Start를 사용하는 Temporal-first mutation은 transaction Activity가 반환한 committed domain result를
  Update handler가 caller에 먼저 반환하고, Workflow는 그 뒤 post-commit effect queue를 drain한다. 이미 commit된
  state는 effect failure로 rollback하지 않으며, 이 result/effect 순서와 오류 격리는 공용 Update-with-Start 실행
  계약이 소유한다. capability caller가 Temporal 호출과 effect 정산을 다시 조합하지 않는다.
- Workflow는 결정론적 orchestration만 수행한다. DB domain transition은 Activity에서 실행하고, pair Workflow의
  source identity와 effect queue는 JSON-serializable한 Workflow state로 보존한다.
- Activity는 Notification projection이나 Fedify queue handoff처럼 retry 가능한 하나의 외부 효과 경계를 소유한다.
- transition eligibility와 effect execution을 분리한다. transaction Activity는 각 시도에서 현재 Profile/Instance
  상태를 평가해 effect plan을 반환한다. commit 전에 실패한 시도의 retry가 다른 상태를 관찰하면 delivery를
  포함하거나 생략할 수 있다. commit 뒤 completion 응답이 유실되어 retry가 기존 create row를 관찰하면 이번
  transition의 commit이라고 추론해 create effect를 재구성하지 않는다. Workflow는 반환된 plan을 그대로 실행하고
  effect Activity는 이후 mutable 상태를 다시 조회해 delivery를 추가하거나 취소하지 않는다. Inbound ActivityPub
  Follow의 exact local APPROVE는 예외로, 같은 request identity의 별도 Accept effect를 재구성해야 한다. Workflow history에
  원본 Follow envelope가 있으면 ID와 published를 보존해 보내고, envelope가 없으면 exact approved pair의 현재 remote
  actor URI와 local actor URI로 ID와 published가 없는 Follow를 구성한다. 누락된 값을 임의로 만들지 않는다. 이는 별도
  Accept delivery 의무이며 일반 CREATE effect를 재구성하는 규칙은 아니다.
- Profile lifecycle의 actor 상태 알림(`Delete`(Actor), actor `Update`)은 원격에서 멱등이다. 그래서 transaction Activity는 commit 뒤 재시도나 중복 요청이 이미 목표 상태를 관찰해도 목표 상태 기준으로 알림을 계획한다. 이것은 위 create effect 재구성 금지 규칙의 예외다.
- Workflow start 실패가 이미 commit된 domain 결과를 바꾸지 않는 capability에서는 start 호출부가 deadline과 오류 격리를 명시한다.
- Home follow reconciliation coordinator의 one-at-a-time 보장은 Workflow가 조정하는 Activity 호출 순서에 적용된다. Shared DB
  client에는 repository-defined `statement_timeout`이 없으므로 Activity timeout 뒤에도 underlying SQL query가
  실행 중일 수 있고 retry attempt와 물리적으로 겹칠 가능성은 배제되지 않는다. 이 경계만으로 SQL 취소나 물리적
  동시 실행 차단을 주장하지 않는다.
- Link preview는 Embed service가 public URL, DNS·redirect, CPU와 response body 경계를 보장할 때만 사용하며, 운영 요청은 이 경계를 검증한 뒤에만 연결한다.
- Link preview Worker는 service 응답 metadata만 사용하며 원문 HTML을 직접 가져오는 local parser fallback을 두지 않는다.
- link preview가 쓰는 Vault `kubernetes/kosmo/{dev,prod}` env Secret은 다른 workload에도 공유된다.
- Post Content 수정 `postEditWorkflow`는 `updated` 결과에만 effects를 시작하고 `unchanged`는 아무 effects도 시작하지 않는다. link-preview collection ID에는 `contentId`를 포함해 revision마다 구분한다. POST_EDITED 알림은 수정한 Account를 actor로 두고 push를 보내지 않는다. 수정 effects는 아직 출시 전 Workflow 변경이므로 `patched` marker를 두지 않는다.

## Workflow Source Structure

- `apps/worker/src/workflows`에서는 exported Workflow 하나를 파일 하나가 소유한다. create/delete처럼 lifecycle이 다르면 파일도 나눈다.
- `workflows/index.ts`는 Worker bundle에 포함할 Workflow를 re-export하기만 한다. 실행 로직이나 adapter를 두지 않는다.
- 한 Workflow에서 서로 독립적인 sibling Activity를 모두 시도해야 하면 공용 `settleEffects`를 사용한다. Follow pair Workflow의
  transition effects는 domain contract가 정한 FIFO queue에 넣고, queue 순서를 보존해 drain한다.
- `settleEffects` 같은 deterministic Workflow 전용 공통 로직은 `workflows` 아래 공용 모듈 한 곳에 둔다. 특정 domain Workflow 파일에 복사하거나 그 파일의 private helper로 두지 않는다.
- Workflow effect는 개수와 관계없이 `settleEffects`로 정산해 종료와 실패 보고 경계를 일관되게 유지한다.
- 실행 중인 history의 command 순서를 바꾸는 변경은 `patched` marker 뒤에 둔다. marker 이전 history의 command 순서, legacy Workflow·Activity 등록과 replay fixture는 해당 history가 drain될 때까지 유지한다.
- Continue-As-New chain의 child Workflow ID에는 현재 run ID 대신 `firstExecutionRunId`를 쓴다. Reset 재실행에서도 chain 시작 run을 가리켜 child identity가 유지된다.
- origin이나 transition variant와 무관하게 실행하는 Activity는 match 바깥에서 선언한다. `ts-pattern`의 exhaustive match는 variant별 추가 Activity만 선택하고, 공통 Activity를 각 branch에 반복해서 나열하지 않는다.
- notification과 effect 목록처럼 한 번만 소비하는 중간 변수는 만들지 않는다. 공통 Activity와 variant별 추가 Activity를 `settleEffects([...])` 호출에 함께 인라인해 실제 실행 조합을 한 위치에서 읽을 수 있게 한다.
- Workflow code에서는 wall clock, network, database와 process-local state에 직접 접근하지 않고 Temporal이 허용하는 deterministic API와 proxied Activity만 사용한다.

## Starting A Workflow

- 각 Workflow는 자기 input과 그 input에서 stable Workflow ID를 만드는 규칙을 한 곳에 정의하고, caller가
  가져올 수 있는 exported `WorkflowDefinition`으로 공개한다. Temporal-first caller는 이 definition과
  serializable input을 사용해 Workflow type·ID 규칙을 한 번만 참조한다.
- Workflow caller는 Workflow 종류와 무관한 공용 `runWorkflow`에 `WorkflowDefinition<T>`와
  `{ args, mode, workflowIdConflictPolicy, workflowIdReusePolicy }` 같은 capability 옵션을 한 번 전달한다.
- 공용 client는 domain별 fallback·reporting 정책을 소유하지 않는다.
- 공통 ID format·name prefix·JSON 조합, Workflow 자동 감지, trampoline, registry/decorator/framework, domain별 pass-through
  wrapper를 추가하지 않으며, 실제 child caller가 없는 domain에 child helper 호출이나 `ABANDON` 정책을 추가하지
  않는다. 기존 domain의 ID와 UWS를 자동으로 마이그레이션하지 않는다.
- Workflow 안에서 다른 Workflow를 native child로 실행해야 하는 경우에는 `apps/worker/src/workflows/child.ts`의 `runChildWorkflow<T>`를 사용한다. client `runWorkflow`의 task queue와 bounded deadline을 child에 복사하지 않고, `parentClosePolicy`와 `cancellationType`은 실제 remote async child caller가 있는 경우에만 caller가 명시한다.
- 조건별 Workflow start가 대부분 하나이고 각 start 오류를 이미 격리한다면 Promise를 `effects` 배열에 push한 뒤 `Promise.all`로 모으지 않는다. 한 transaction 결과에서 두 Workflow가 필요한 경우에도 각 조건에서 직접 `await`해 type, input과 Workflow별 ID 규칙을 가까이 둔다. 실제 동시 start가 계약인 경우에만 배열과 병렬 대기를 사용한다.
- Capability caller는 `runWorkflow`에 `mode`와 capability별 conflict/reuse policy를 전달한다. 예를 들어 일반적인
  새 실행은 `USE_EXISTING` conflict policy와 `REJECT_DUPLICATE` reuse policy를 사용하지만, directed Profile pair
  Workflow는 실행 중인 lifecycle에는 `USE_EXISTING`을 사용하고 완료된 lifecycle의 새 실행에는 `ALLOW_DUPLICATE`
  reuse policy를 사용한다. task queue·bounded deadline·native client 호출은 `runWorkflow`가 중앙화한다.
- 기존 post-commit start 경로가 남아 있는 capability의 start 오류는 최소 identity와 transition context로
  관찰하고 committed action 결과와 분리한다. observer callback 자체의 실패도 결과를 바꾸지 않는다. 새
  Temporal-first mutation은 commit 전에 Workflow를 admission하고 Activity가 state transition을 소유하므로
  이 post-commit gap을 새 contract로 도입하지 않는다.
- API는 Workflow start 오류 뒤에 state 조회로 admission을 복구하지 않는다.
- GraphQL projection은 immutable input 전체나 public error detail을 복원하지 않는다.
