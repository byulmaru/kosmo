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
- Workflow start 실패가 이미 commit된 domain 결과를 바꾸지 않는 capability에서는 start 호출부가 deadline과 오류 격리를 명시한다.
- Home follow reconciliation admission은 `homeTimelineFollowReconciliationWorkflow`를 follower Profile ID로
  식별한다. Worker Activity는 공용 `runWorkflow`의 Update-with-Start로 `USE_EXISTING` conflict와
  `ALLOW_DUPLICATE` reuse 정책을 적용하고 Update에 `followeeProfileId`를 전달한다. Update handler는 known field와
  비어 있지 않은 ID를 검증하고 follower Workflow의 pending Set에 동기적으로 추가해 admission을 응답한다.
  Coordinator는 pending ID를 snapshot한 뒤 Activity 시작 전에 Set을 비우고, snapshot의 target만 전달하는
  `reconcileHomeTimelineFollowChangesActivity`를 한 번에 하나씩 실행한다. 실행 중 받은 요청은 같은 target을 포함해 pending Set에
  다시 들어가 다음 pass에서 합쳐지고, 그 pass 중 새 요청이 오면 다음 pass가 이어진다. `allHandlersFinished` 뒤
  pending Set이 비었을 때 종료해 닫힌 실행 다음 요청은 새 run이 된다. 새 pair/removal history의 `patched` branch는
  이전 direct Activity command와 새 admission command를 분리한다. 기존 pair/removal history는
  `reconcileHomeTimelineFollowActivity` 이름과 follower-only payload를 유지하며, adapter가 canonical Workflow type/ID에서 exact pair를 확인한 뒤 같은 UWS
  admission으로 넘긴다. 누락·알 수 없는 metadata나 follower 불일치는 broad reconciliation fallback 없이
  non-retryable internal context failure가 된다. Coordinator Activity는 현재 캐시에서 해당 관계가 영향을 미치는
  author·reply parent·mention·pure source 항목만 기존 oldest..newest Post ID closed window 안에서 재조정하며,
  전체 Home timeline 재생성을 하지 않는다.
- Reconciliation coordinator의 one-at-a-time 보장은 Workflow가 조정하는 Activity 호출 순서에 적용된다. Shared DB
  client에는 repository-defined `statement_timeout`이 없으므로 Activity timeout 뒤에도 underlying SQL query가
  실행 중일 수 있고 retry attempt와 물리적으로 겹칠 가능성은 배제되지 않는다. 이 경계만으로 SQL 취소나 물리적
  동시 실행 차단을 주장하지 않는다.
- Local GraphQL의 Post·Reply·Quote 작성은 caller, 입력, Media ownership과 optional Media rights를 검증하고 Local Post
  입력을 준비한다. Post 대상 UPLOADING Media의 `mediaUploadWithMetadataWorkflow` type과
  `mediaUploadMetadataPublish` Update-with-Start는 기존 `media-upload:${mediaId}` logical Workflow ID를 대상으로 하며,
  generic `runWorkflow`에서 `USE_EXISTING` conflict와 `REJECT_DUPLICATE` reuse policy를 사용한다.
  `prepareMediaUploadActivity`는 provider 호출 전에 해당 posting Profile의 전체 핸들(`@username@instance.domain`)과 공개 Profile URL, optional rights를
  `Media.publicationMetadata`로 한 번 고정한다. 이 snapshot에는 Post ID나 Post URL이 없다. 이미 snapshot이 있는
  UPLOADING retry는 rights 값과 rights 입력 여부가 같아야 하며 원래 attribution을 유지한다. READY Media 재사용은
  snapshot을 수정하거나 backfill하지 않고 새 rights 입력도 적용하지 않는다. Sync/async Post ID는 모든 대상 Media가
  READY가 된 뒤 기존 Post 생성 시점에 할당하며 Media 처리 전에 예약하지 않는다. 신규 Workflow는 preparation
  Activity가 유효한 persisted frozen metadata를 반환하기 전에는 `startUpload`나 public provider operation을 호출하지
  않는다. Provider 적용 metadata receipt가 누락되거나 snapshot과 다르면 Media READY 전환과 Post 생성을 차단한다.
  이 type은 READY/filter 확인을 위해 기존 `mediaUploadPublish` Update도 등록한다. Legacy `mediaUploadWorkflow` type은
  기존 Update와 history command trace를 유지하고 metadata-required Update를 등록하지 않는다. 이미 실행 중인 Legacy
  type은 새 publication caller에 실패를 돌려준다. `publishUploadV2`가 `completed`를 반환하고 metadata receipt가 일치하면
  DB finalizer가 이를 적용해 Media를 READY로 전환한 뒤 publication Update가 응답한다. Workflow 자체는 Update 응답 뒤에도
  Nexus `startUpload` operation을 정산한 다음 반환한다. `processing`은 provider acceptance만 뜻하며, 이후
  `startUpload.result()`의 최종 receipt가 일치해 적용된 뒤에만 finalizer가 READY로 전환한다. 누락·불일치 receipt는 READY와 Post 생성 없이
  non-retryable failure가 된다. 모든 새 Post-target Media의 AI 학습 거부는 file metadata이며, user-controlled optional
  `applyAiProhibitFilter`/Glaze pixel processing과 별개이고 filter를 자동으로 켜지 않는다. 이 filter는 기본 off다.
  Provider의 filter/Hope 선택과 실행은 Media가 소유한다. UPLOADING preflight 이후 Workflow가
  먼저 닫혀 UWS `REJECT_DUPLICATE`로 거절될 때는 exact Workflow ID/type의 `WorkflowExecutionAlreadyStartedError`만 recovery
  후보로 분류한다. Primary DB에서 같은 Account 소유의 Local Media를 다시 읽어 READY+URL과 retained filter 호환성이 모두
  확인되면 completed로 이어가고, 그렇지 않으면 원래 오류 또는 filter `ValidationError`를 보존한다. 기존 history/input은
  `applyNightshade`와 기존 `applyHope` 및 `publishUpload({id})` acknowledgement sequence를 그대로 재생한다. Legacy workflow에
  기존 Update가 합류하면 Media를 다시 호출하지 않고 원래 flag와 요청 선택을 비교한다. 불일치는 거부하고 기존 result
  semantics를 유지한다.
  신규 history는 `patched('post-request-media-nexus-v1')` 뒤에서 namespace-local `kosmoMediaUpload.processUpload` workflow-backed Nexus operation을
  `ABANDON` cancellation과 76시간 schedule-to-close 한도로 실행한다. Worker handler는 기존 `media-upload:${mediaId}` Workflow ID로
  `USE_EXISTING` conflict와 `REJECT_DUPLICATE` reuse 정책을 사용해 실제 upload Workflow를 시작하므로, 동시 PostRequest가 같은
  active upload에 붙고 닫힌 실행을 새 run으로 덮어쓰지 않는다. Operation 결과를 기다리는 동안 Activity slot은 점유하지 않는다. 기존 history의 child start/execute
  command 순서는 그대로 유지하며, `post-request-media-retry-poll-v1` marker가 있는 history는 기존
  `checkPostRequestMediaUploadActivity` 5초 간격 retry, marker가 없는 history는 기존
  `waitForPostRequestMediaUploadActivity` 76시간 heartbeat 경로를 사용한다. 두 legacy Activity와 각 branch는 해당 history가
  drain될 때까지 등록한다. Nexus operation 또는 legacy child start/join 실패 뒤 새 history는
  `patched('post-request-media-ready-recovery-v1')`에서 취소가 아닐 때 동일 Account의 Local Media가 primary DB에서
  READY인지 재확인한다. READY면 그 Media identity를 재사용하고, 그렇지 않거나 재확인에 실패하면 원래 upload 오류를
  보존한다. 취소는 recovery 확인을 건너뛰며 Nexus operation과 legacy child 모두 `ABANDON`으로 취소 전파를 막는다. 취소는 publication 시작 전에만 확정한다. publication
  중 timeout이나 응답 유실이 있으면 exact `postId`를 조회해 정산하되, 아직 row가 없다는 결과만으로 FAILED를 확정하지
  않는다. 이전 post Activity가 나중에 commit할 수 있기 때문이다. Publication은 stable `postId`와 현재 authorization
  재검증을 지정한 `postCreateWorkflowV2` child가 맡고, 공통 create Activity가 commit과 retry/idempotency를 소유한다.
  처리 실패나 publication 전 취소는 각각 `FAILED`·`CANCELLED`를 반환하고 Workflow를 닫는다. 상태와 상세는
  Temporal namespace retention 동안의 history/detail에만 남으며, 별도 Product DB submission row나 Media cleanup을
  만들지 않는다. GraphQL projection은 [Post domain contract](../../docs/domain/objects/post.md)을 따르며,
  immutable input 전체나 public error detail을 복원하지 않는다. No-media 또는 모든 Media publication 완료 결과는 준비된
  Local input과 서버 내부 `requestId`를 전달해 `revalidateAuthorization: true`인 canonical `postCreateWorkflow`를
  `execute` mode로 실행하고 실제 Post와 `request=null`을 반환한다. 하나라도 processing이면 서버가 새로운 `requestId`로
  `postRequestWorkflow`를 `start`하고 `post=null`과 request state를 즉시 반환한다. 같은 내용의 별도 호출도 별도 Workflow
  identity를 받는다. 클라이언트는 identity를 제출하지 않으므로 응답 손실 뒤 재제출은 새 실행일 수 있고 HTTP 요청이 정확히
  한 번 접수된다고 보장하지 않는다. 이 분기와 응답 shape는 GraphQL field selection에 무관하며, API는 Workflow start 오류
  뒤에 state 조회로 admission을 복구하지 않는다. 비동기 PostRequest 응답은 이후 Workflow를 기다리거나 Post를 조회하지
  않는다. Publication, authorization, Workflow 오류는 GraphQL error로 전달된다. API의 bounded wait는 caller 대기만 제한하며
  이미 시작된 Media나 Post Workflow를 취소하지 않는다.
- 선택적인 내부 `PostAnalyticsPlatform`은 호출자가 제공했을 때 동기 canonical `postCreateWorkflow` 인자 또는 비동기 PostRequest
  snapshot에서 V2 create child와 stable effects child까지 전달한다. 값이 없으면 worker analytics를 기본 활성화하지 않는다.
  각 child argument 추가와 effects Activity 추가는 별도 `patched` marker로 old history의 command
  순서를 보존한다. Effects child는 기존처럼 `ABANDON`으로 시작하고, capture는 Post DB commit이 확인된 뒤에만
  실행하므로 capture retry/failure가 publication 결과를 바꾸지 않는다.
- inbound ActivityPub Post 생성은 일반 Workflow `postCreateWorkflow`와 `post-create:${requestId}` ID를 사용한다.
  Caller는 DB transaction보다 먼저 `execute` mode의 `runWorkflow`에 `USE_EXISTING`, `REJECT_DUPLICATE`,
  `returnExistingResult: true`를 전달해 Workflow를 admission한다. Transaction Activity가 공통 결과를 commit한 뒤
  Workflow는 post-create effects를 `ABANDON`으로 start하고 결과를 반환한다. ID가 일치하는
  `WorkflowExecutionAlreadyStartedError`만 opt-in client가 같은 caller deadline 안에서
  `getHandle(workflowId).result()`로 복구하므로 완료된 중복 요청은 저장된 결과를 받고 새 run을 만들지 않는다.
  그 외 오류는 그대로 전파한다. 기존 local·remote create Workflow export는 history replay를 위해 Worker registry에 남긴다.
- 공통 `postCreateWorkflow`와 V2 registry alias는 create Activity가 `created`를 반환한 뒤
  `patched('post-create-link-preview-collection-v1')`로 `linkPreviewCollectionWorkflow`를 `ABANDON` start한다.
  이 post-ID keyed collection child는 `publish`와 `import` 모두에서 child Workflow start acknowledgement만 기다리고,
  start 오류를 기록해도 committed create 결과와 기존 effects child를 바꾸지 않는다. `created` 이외 결과에는
  시작하지 않는다. Collection Activity는 primary DB의 Post current content에서 canonical document를 읽어 Media가
  없을 때 첫 HTTP(S) 링크의 metadata를 authenticated Embed service에서 가져와 기존 URL-keyed cache를 갱신한다. KOSMO
  Worker는 service 응답 metadata만 사용하며 원문 HTML을 직접 가져오는 local parser fallback을 두지 않는다. Service key는
  `EMBED_API_KEY` 환경 변수로 전달하고 Bearer token으로 보낸다. Vault VSO는 `secret` mount의
  `kubernetes/kosmo/{dev,prod}` 경로에서 `env` Secret을 동기화하고, Worker는 기존 `envFrom`으로 이 key를 받는다. 이 Secret은
  다른 workload에도 공유된다. key가 없으면 Worker startup은 계속되고 collection은 service 요청 없이
  `null`과 failure backoff로 처리되어 기존 성공 metadata를 보존한다. HTTP 또는 JSON decoding 실패도 같은 실패 경계에 두며,
  기존 성공 metadata를 덮어쓰지 않는다. Embed service가 public URL, DNS·redirect, CPU와 response body 경계를 보장해야
  하며, 운영 요청은 이 경계를 검증한 뒤에만 연결한다.
- Shared `PostCreateWorkflowArgs`의 optional mode는 `publish` 또는 `import`를 허용하며, 생략은 `publish`와 같다.
  V1/V2 공통 Workflow가 mode를 검증하지만 두 mode 모두 같은 Post persistence Activity와 인자를 사용한다. `created`
  결과이며 mode가 `publish`이거나 생략된 경우에만 post-create effects child를 시작한다. `import`는 결과 상태와 관계없이
  effects child를 시작하지 않으므로 새 Reply·Quote·Mention Notification과 해당 push, Local Create delivery,
  `post_created` analytics를 생략한다. 이전 history는 mode가 생략되어 replay 시 `publish` 분기로 진행한다. 이 경우
  기존 effects child의 argument와 command trace를 그대로 유지하고, 명시적 `import`는 새 input branch라 새
  `patched` marker가 필요하지 않다. Effects child의 입력 shape와 기존 effects execution은 유지한다.

- 신규 `postRequestWorkflow` history는 bulk READY lookup 뒤 `patched('post-request-media-parallel-v1')`로 non-READY Media 작업을 processing ID 순서로 시작하고 기존 `settleEffects`로 모두 정산한다. 한 batch `CancellationScope`는 PostRequest의 대기를 취소하면서 `ABANDON` shared upload는 유지한다. Marker 이전 history는 per-ID scope와 직렬 command 순서를 보존하며 per-ID Nexus·retry·READY recovery 동작은 그대로 둔다.

## Workflow Source Structure

- `apps/worker/src/workflows`에서는 exported Workflow 하나를 파일 하나가 소유한다. create/delete처럼 lifecycle이 다르면 파일도 나눈다.
- `workflows/index.ts`는 Worker bundle에 포함할 Workflow를 re-export하기만 한다. 실행 로직이나 adapter를 두지 않는다.
- 한 Workflow에서 서로 독립적인 sibling Activity를 모두 시도해야 하면 공용 `settleEffects`를 사용한다. 이 helper는 모든 Promise가 settle될 때까지 기다린 뒤 실패가 있으면 하나를 다시 throw한다. Follow pair Workflow의
  transition effects는 domain contract가 정한 FIFO queue에 넣고, queue 순서를 보존해 drain한다.
- `settleEffects` 같은 deterministic Workflow 전용 공통 로직은 `workflows` 아래 공용 모듈 한 곳에 둔다. 특정 domain Workflow 파일에 복사하거나 그 파일의 private helper로 두지 않는다.
- Workflow effect는 개수와 관계없이 `settleEffects`로 정산해 종료와 실패 보고 경계를 일관되게 유지한다.
- Home timeline fanout의 신규 history는 `patched('home-timeline-batch-fanout-v1')` 뒤에서 수신자 페이지를 최대
  1,000개까지 읽고, 프로필 ID를 최대 100개씩 묶은 `homeTimelineInsertBatchWorkflow` child를 순차 실행한다.
  각 batch child는 입력을 최대 100개로 검증한 뒤 기존 `insertHomeTimelinePostActivity`를 프로필별로 실행하고
  `settleEffects`로 모두 정산한다. 각 프로필은 별도 Activity history와 기존 최대 10회 시도 정책을 가지므로 완료된
  sibling은 Activity retry나 Workflow replay에서 다시 실행되지 않는다. 한 Activity의 지연은 해당 batch와 이후
  batch를 지연시킨다. 실제 동시 Activity 실행은 기존 Worker slot이 제한하며, 새 전역 quota나 누적 호출 예산을
  의미하지 않고 load-tested capacity 보장도 아니다. 현재 페이지의 모든 batch가 끝난 뒤에만 cursor로
  `continueAsNew` 한다. Batch child ID에는 fanout chain의 `firstExecutionRunId`와 첫·마지막 profile ID를
  포함해 identity를 구분한다. `firstExecutionRunId`는 Reset과 Continue-As-New 뒤에도 chain 시작 run을 가리켜,
  현재 run ID와 달리 Reset 재실행에서도 child identity를 유지한다. 종료된 batch child 실패는 context와 함께
  기록하고 나머지 batch/page를 진행하지만, cancellation과 child start 오류는 전파한다. Marker 이전 history는 기존
  page Activity input과 프로필별 `homeTimelineInsertWorkflow` start/acknowledgement, Continue-As-New 순서를 그대로
  재생한다. 두 Workflow와 legacy replay fixture는 해당 history가 drain될 때까지 유지한다.
- origin이나 transition variant와 무관하게 실행하는 Activity는 match 바깥에서 선언한다. `ts-pattern`의 exhaustive match는 variant별 추가 Activity만 선택하고, 공통 Activity를 각 branch에 반복해서 나열하지 않는다.
- notification과 effect 목록처럼 한 번만 소비하는 중간 변수는 만들지 않는다. 공통 Activity와 variant별 추가 Activity를 `settleEffects([...])` 호출에 함께 인라인해 실제 실행 조합을 한 위치에서 읽을 수 있게 한다.
- Workflow code에서는 wall clock, network, database와 process-local state에 직접 접근하지 않고 Temporal이 허용하는 deterministic API와 proxied Activity만 사용한다.

## Starting A Workflow

- 각 Workflow는 자기 input과 그 input에서 stable Workflow ID를 만드는 규칙을 한 곳에 정의하고, caller가
  가져올 수 있는 exported `WorkflowDefinition`으로 공개한다. Temporal-first caller는 이 definition과
  serializable input을 사용해 Workflow type·ID 규칙을 한 번만 참조한다.
- Workflow caller는 Workflow 종류와 무관한 공용 `runWorkflow`에 `WorkflowDefinition<T>`와
  `{ args, mode, workflowIdConflictPolicy, workflowIdReusePolicy }` 같은 capability 옵션을 한 번 전달한다.
  `WorkflowDefinition<T>`는 SDK Workflow 함수 또는 이름과 `workflowIdFromArgs: (...args: Parameters<T>) => string`
  callback을 한 plain object로 묶고, 해당 Workflow가 정의한 input-to-ID 규칙을 함께 참조하게 한다. 이 interface는
  기존 `packages/core/temporal/client.ts`에 둔다.
- `runWorkflow`는 definition의 callback에 native args를 한 번 전달해 ID 문자열을 얻고, 공통 task queue와
  bounded deadline을 적용해 native `start` 또는 `execute`를 호출한다. `WorkflowDefinition.timeoutMs`로 특정
  capability의 caller 대기 deadline을 좁게 조정할 수 있고, 생략하면 30초 기본값을 유지한다. 이는 caller wait만
  제한하며 이미 시작된 Workflow나 원격 처리를 취소하거나 그 최대 실행 시간을 보장하지 않는다. Caller는
  task queue·deadline·native client
  호출을 조합하지 않는다. Callback 오류는 native 호출 전에 원본 그대로 전파한다. Native rejection은
  `Error.cause` chain에서 첫 `ApplicationFailure`를 동일 객체로 전파하고, 없으면 최초 rejection 객체를 그대로
  전파한다. Remote profile lookup caller는 `ApplicationFailure.type`을 분류하지 않고 모든 native rejection을
  공용 API `reportError` callback으로 보내며, callback의 `null`을 기존 빈 connection으로 매핑한다. `reportError`는
  Sentry가 활성화된 경우 오류를 보고하고, 공용 client는 domain별 fallback·reporting 정책을 소유하지 않는다.
  Unknown `ApplicationFailure` 관측 tradeoff는 PROD-808 archived decision에 기록한다. Remote profile lookup caller는
  `packages/core/temporal/remote-profile.ts`의 `remoteProfileLookupWorkflow` 정의 객체를 공유한다. 공통 ID
  format·name prefix·JSON 조합, Workflow 자동 감지, trampoline, registry/decorator/framework, domain별 pass-through
  wrapper를 추가하지 않으며, 실제 child caller가 없는 domain에 child helper 호출이나 `ABANDON` 정책을 추가하지
  않는다. 기존 domain의 ID와 UWS를 자동으로 마이그레이션하지 않는다.
- Workflow 안에서 다른 Workflow를 native child로 실행해야 하는 경우에는 `apps/worker/src/workflows/child.ts`의 `runChildWorkflow<T>`를 사용한다. 이 helper는 기존 `packages/core/temporal/client.ts`의 `WorkflowDefinition<T>`를 `import type`으로 재사용하고, definition의 ID callback에 실제 args를 한 번 전달해 ID를 만든다. `mode: 'start'`는 native child start handle/acknowledgement를 반환하고 `mode: 'execute'`는 native child result를 반환한다. Native child options·error·queue inheritance를 그대로 보존하며 client `runWorkflow`의 KOSMO task queue와 bounded deadline을 복사하지 않는다. `parentClosePolicy`와 `cancellationType`을 생략하면 Temporal 기본값을 사용하고, helper가 `ABANDON`을 자동으로 정하지 않는다. 실제 remote async child caller가 있는 경우에만 caller가 두 옵션을 명시한다.
- remoteProfileLookup(handle·actor), remoteProfileRefresh/Update, remotePostLookup의 Workflow ID는 입력 길이와 무관하게 항상 `prefix:sha256:<hex>`(`hashedWorkflowId`, `packages/core/temporal/workflow-id.ts`)이다. Temporal Postgres가 workflow_id를 varchar(255)로 저장하고 URI·handle 길이에는 상한이 없으므로 길이 임계값으로 형식을 바꾸지 않는다. Worker 안에서 child로 시작하는 site(lookup의 refresh child, featured의 post lookup child, following import의 lookup child)는 `patched('hashed-remote-workflow-id-v1')`로 gate하여, patch 이전 history는 기존 plain ID(`legacy*WorkflowId`)를 replay하고 이후 실행만 hashed ID를 쓴다. following import child ID는 `<lookup ID>:following-import:<parent ID>:<index>` 형식이며 lookup 부분만 hashed로 바뀐다. 이 patch는 나중에 `deprecatePatch`로 바꾸고 pre-patch execution이 남지 않으면 제거할 수 있다.
- 명시적 qualified handle 검색은 `RemoteProfileLookupInput { domain, handle, profileId? }`로 `remoteProfileLookupWorkflow`를 dispatch한다. Workflow ID는 기존 pure handle normalization으로 계산한 `normalizedHandle`, domain과 acting `profileId`에서 만들며 `normalizedHandle`을 wire input에 중복해 넣지 않는다. Workflow는 `lookupRemoteActorUriActivity`로 저장된 canonical actor URI를 먼저 재사용하고, 없을 때만 WebFinger의 ActivityPub self link에서 URI를 확인한다. 이어 `getRemoteProfileActorStateActivity`가 사용 가능한 저장 Profile과 7일 freshness를 확인한다. Fresh cache는 반환하고 stale cache는 별도 refresh ID prefix child를 시작한 뒤 기다리지 않고 반환한다. Allowed miss는 같은 Workflow에서 `fetchRemoteProfileActorActivity`와 `applyRemoteProfileActorActivity`를 차례로 실행한다. Missing actor는 local origin, Instance kind 또는 Suspended 상태로 거부된다. WebFinger 응답만으로 Instance를 추출하거나 상태를 판정하지 않는다. Caller의 bounded 5초 대기 deadline에는 URI discovery가 포함되며 이미 시작된 Workflow는 caller가 더 기다리지 않아도 계속 실행할 수 있다. Materialization 이후 connection·visibility DB 조회는 기존 검색 경계가 유지한다.
- URI lookup은 `{ actorUri, contextOrigin?, profileId?, receipt? }`로 기존 `remoteProfileLookupWorkflow`를 한 번 호출하며 Workflow ID는 항상 hashed 형식이다(위 bullet 참조). Workflow는 `getRemoteProfileActorStateActivity`로 먼저 저장 상태를 읽는다. Cache hit의 verified receipt만 `recoverRemoteProfileActorActivity`에 전달하며 이 Activity는 같은 usable actor URI를 다시 확인하고 Unresponsive Instance를 CAS로 복구한다. Recovery는 actor freshness timestamp를 바꾸지 않는다. Fresh cache는 바로 반환하고 stale cache는 ABANDON refresh child를 시작해 바로 반환한다. Allowed miss는 같은 Workflow 안에서 fetch와 apply를 실행한다. 기존 split marker가 있는 history는 `deprecatePatch('remote-profile-activity-split-v1')`로 replay한다.
- Inbound ActivityPub Update는 별도 `remoteProfileUpdateWorkflow`와 `RemoteProfileUpdateInput`을 사용하며 Workflow ID는 기존 actor URI와 receipt identity에서 만든다. Workflow는 저장된 usable Profile state가 없으면 `null`을 반환하고, 있으면 supplied actor document를 offline apply Activity로 보낸다. `receivedAt`은 validated document apply가 성공했을 때 actor freshness timestamp가 되고, apply는 Unresponsive Instance를 같은 persistence transaction에서 복구할 수 있다. Update는 별도 receipt-only recovery Activity를 호출하지 않는다. Handle input과 public Workflow type은 유지하고, Refresh Workflow ID는 위 bullet의 hashed 형식이다. 각 Worker Workflow는 Activity 호출 전 wire schema를 검증한다. Stale refresh child는 `parentClosePolicy: ABANDON`과 `cancellationType: ABANDON`으로 시작하고 acknowledgement 뒤 cached ID를 반환한다. Child start 실패는 관측하고 cached ID를 유지한다. Public Workflow 자체의 start failure는 기존 오류 경계로 전달한다.
- 조건별 Workflow start가 대부분 하나이고 각 start 오류를 이미 격리한다면 Promise를 `effects` 배열에 push한 뒤 `Promise.all`로 모으지 않는다. 한 transaction 결과에서 두 Workflow가 필요한 경우에도 각 조건에서 직접 `await`해 type, input과 Workflow별 ID 규칙을 가까이 둔다. 실제 동시 start가 계약인 경우에만 배열과 병렬 대기를 사용한다.
- Capability caller는 `runWorkflow`에 `mode`와 capability별 conflict/reuse policy를 전달한다. 예를 들어 일반적인
  새 실행은 `USE_EXISTING` conflict policy와 `REJECT_DUPLICATE` reuse policy를 사용하지만, directed Profile pair
  Workflow는 실행 중인 lifecycle에는 `USE_EXISTING`을 사용하고 완료된 lifecycle의 새 실행에는 `ALLOW_DUPLICATE`
  reuse policy를 사용한다. task queue·bounded deadline·native client 호출은 `runWorkflow`가 중앙화한다.
- 기존 post-commit start 경로가 남아 있는 capability의 start 오류는 최소 identity와 transition context로
  관찰하고 committed action 결과와 분리한다. observer callback 자체의 실패도 결과를 바꾸지 않는다. 새
  Temporal-first mutation은 commit 전에 Workflow를 admission하고 Activity가 state transition을 소유하므로
  이 post-commit gap을 새 contract로 도입하지 않는다.
