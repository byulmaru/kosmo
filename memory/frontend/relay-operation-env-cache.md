# Frontend: Relay Operation, Environment And Cache

Read this entire file when changing Relay documents, actor environments, mutations, normalized state, or connection updates. When writing or modifying React components that use Relay, also use [`relay-best-practices`](../../.codex/skills/relay-best-practices/SKILL.md). Select [`relay-performance`](../../.codex/skills/relay-performance/SKILL.md) for data-fetching, rendering, or cache performance optimization.

## Relay Colocation

- GraphQL query, mutation, fragment document는 실제로 사용하는 `.tsx` 파일에 `graphql` tag로 둔다.
- route는 `useLazyLoadQuery`로 화면 query를 소유하고, GraphQL entity를 소비하는 자식은 자신의 fragment를 선언해 generated `{FragmentName}$key`를 prop으로 받는다.
- 부모는 자식 fragment를 spread하고 fragment ref를 그대로 넘긴다. `id`, `handle`, `displayName` 같은 field subset을 수동 scalar prop으로 복제하지 않는다.
- 한 컴포넌트가 여러 부모 query에서 재사용되더라도 document를 공용 query helper로 빼지 않는다. 재사용 경계는 query가 아니라 fragment다.
- operation name은 화면/컴포넌트 책임을 드러내는 기존 이름을 유지한다. Relay network request body는 `operationName`, persisted text가 아닌 `request.params.text`, `variables`를 포함해 API와 E2E interception 계약을 지킨다.
- generated `__generated__` artifact는 commit하지 않는다. schema 또는 document가 바뀌면 `pnpm --filter @kosmo/app relay`를 실행하고 `check`/build에서도 compiler를 선행한다.
- `DateTime` 같은 custom scalar는 `apps/app/relay.config.json`에서 native-safe TypeScript type으로 매핑한다. DOM 기반 editor type을 scalar boundary에 넣지 않는다.

## Relay Environment And Mutations

- mutation 응답은 영향받는 Node의 `id`와 변경된 필드를 선택해 Relay normalized store를 갱신한다. connection membership는 Relay connection directive를 우선하고, 표현할 수 없는 좁은 변경만 updater로 처리한다. payload가 부족하면 raw `RecordSource`/전역 cache 보정 대신 API 계약을 보완하며, 서버 재판정은 해당 query·connection만 invalidate/refetch한다.
- web request는 same-origin BFF `/graphql`과 HttpOnly cookie를, Native request는 API `/graphql`에 SecureStore session token Bearer를 사용한다. OIDC client secret은 server에만 두고 Native bundle/request에 포함하지 않는다. BFF REST route, ad hoc GraphQL `fetch`, raw ID/access token 교환을 사용하지 않는다. Native SecureStore 값이 현재 API origin·OIDC 설정과 다르면 삭제해 채널 또는 OIDC application 전환 뒤 이전 bearer를 보내지 않는다. UI code가 web cookie를 직접 읽거나 native token을 URL에 넣지 않는다.
- GraphQL SSE 구독은 query/mutation과 같은 `/graphql` origin, Web cookie 또는 Native Bearer 인증, `selectedProfileId` extension을 사용한다. Relay 표준 disposable로 구독을 dispose하면 해당 operation stream을 닫고, actor Environment 교체나 owner unmount도 같은 Relay lifecycle을 따른다. 클라이언트는 누락된 이벤트를 재생하지 않으며, 이벤트 손실과 Home의 최신 read 조정은 [GraphQL subscription contract](../../docs/architecture/graphql-subscriptions.md)을 따른다.
- Subscription 이벤트는 Relay 선언적 directive로 이미 로드된 connection에만 반영한다. 이벤트마다 전체 query를 다시 실행하거나 payload를 별도로 보관·재적용하지 않는다. Notification stream에는 이벤트 재생, 별도 counter/cache, reconnect 복구나 notification별 refetch를 추가하지 않는다. Notification stream owner는 navigator 옆의 actor 경계에 두어 route 수명이 아니라 actor 수명을 따른다.
- 프로필 actor만 전환하면 Relay Environment와 Store를 새로 만들어 Session과 현재 route query를 새 actor 기준으로 실행한다. 새 actor query가 준비될 때까지 이전 `selectedProfileId`를 숨기되 유효한 Account/Session identity와 auth status를 유지하고, Account-scoped `FeatureFlags` 요청은 프로필 변경으로 다시 시작하거나 무효화하지 않는다. 새 Store에 이전 actor Record를 복사하지 않는다. 준비가 끝나면 shell의 active profile UI는 `currentSession.selectedProfile` 결과에 수렴한다. shell의 `ShellDataLoader`가 새 actor의 shell query를 불러오는 동안 navigator frame은 suspend하지 않고 유지하며, 로드된 값은 actor·auth lifecycle key와 함께 보관해 현재 key와 다르면 버리고, `useActorSettled()`가 true일 때만 노출한다. Profile 전환은 navigator를 remount하지 않아 native back stack을 보존하며, 현재 actor의 화면 query만 leaf route의 actor 경계가 새 key로 다시 실행한다. 이 로딩 중 `selectedProfile`은 `undefined`(로딩)로 전달하고 `null`은 선택된 Profile이 없음만 뜻한다. Settings 화면은 로딩 중에 Profile 선택 안내나 guest UI를 보이지 않는다. 이전 actor Store를 재사용하지 않으며, `homeTimeline`과 canonical viewer-relative 상태인 `Profile.viewerState`를 필드 목록으로 invalidate하지 않는다. 관계 mutation의 성공·실패를 이유로 `resetActor()`를 호출하거나 전체 Store를 교체하지 않는다. 첫 Profile 온보딩처럼 layout이 navigator를 감싸는 흐름에서도 새 actor의 route query는 화면 안쪽 경계에서만 suspend하므로 onboarding frame이 유지된다.
- 기억된 Profile 선택값은 Profile ID만 저장하며 Account ID나 Session ID는 함께 저장하지 않는다. 로그인 성공 때마다 이전 선택을 지운다(같은 Account 재로그인도 포함): Native는 새 session token의 SecureStore 저장 성공 후, Web은 로그인 성공 후 provider가 선택값을 복원하기 전에 정리한다. 명시적 로그아웃, 서버에서 확인된 guest/session 만료, Account 변경 관측 때도 지우지만, 프로필 actor 전환, 일반 reload/requery, 일시적인 네트워크 오류만으로는 지우지 않는다.
- 인증 상태 변경은 프로필 reset과 분리한다. Native token 교환/삭제는 SecureStore 저장/삭제 성공 후 auth state를 무효화하고, Web logout 성공 시 이전 Account를 즉시 숨기는 auth invalidation을 수행한다. 오래된 auth/actor 결과는 무시하고 서버가 guest로 확인하면 Account/Session identity를 비운다.
- Relay fetch·refetch·mutation·pending·disposal은 표준 Relay hook, normalized store, declarative directive를 사용한다. 기능 코드는 low-level Environment/Store 조작, mutation commit을 감싼 Promise, 별도 `pending`/`inFlight` 상태로 Relay lifecycle을 재구현하지 않는다. mutation document와 `useMutation`은 mutation을 실행하는 실제 action owner에 colocate하고 `useMutation`의 in-flight 상태를 사용한다. 표준 Relay API로 표현할 수 없는 좁은 membership updater와 actor Environment provider boundary만 예외로 한다. membership updater는 이미 로드된 기존 real-Post connection 또는 이미 로드된 Profile record의 인자 없는 `postRequests` 목록에만 적용하고, raw `RecordSource`나 전역 Store/cache 조작으로 범위를 넓히지 않는다. actor 변경·요청 실패·접근성 계약은 각자의 소유자가 보존한다.
- 게시 결과(직접 Post 성공, PostRequest 전이)는 Home connection에 Post edge를 추가하지 않는다. Home membership는 `TimelinePostAdded` subscription이 소유하며, 클라이언트는 합성 edge·cursor·Post List 정책 필드를 만들지 않는다.
- 프로필 선택이 성공하면 응답의 `selectProfile.profile.id`를 actor reset input으로 사용하고 새 actor query가 준비되면 UI를 갱신한다. mutation payload의 부분 `Session.selectedProfile`을 이전 actor Store에 게시하지 않으며, GraphQL 오류 응답이나 network 오류에서는 actor reset을 시작하지 않고 기존 picker 오류 계약을 유지한다.
- Native 앱이 백그라운드에서 복귀하면 오류 fallback에 있는 조회만 기존 재시도 경로로 다시 실행한다. 성공·진행 중 조회와 mutation은 이 정책으로 자동 재실행하지 않는다. 초기 로딩·잠금 원인·재시도 횟수를 추적하지 않으며, 다시 실패하면 기존 안내와 수동 재시도를 유지하고 다음 복귀를 기다린다. Session과 route는 같은 actor Environment에서 해당 query만 재시도하고 루트 오류는 기존 runtime reset을 재사용한다. 제품 계약은 `docs/domain/decisions/0032-native-startup-recovery.md`를 따른다.
- Route와 독립 surface의 GraphQL/network 오류는 가장 가까운 error boundary가 소유하고, 해당 query만 새 `fetchKey` 또는 query reference로 재시도한다. 루트까지 전파된 오류는 특정 query를 추측해 재시도하지 않고 Relay·Session provider runtime 전체를 다시 생성한다. backend `message` 원문 노출 정책이 확정되지 않은 흐름에서는 컴포넌트마다 ad hoc 분기를 만들지 않는다.

## Relay Connections

- followers/following처럼 다음 페이지가 필요한 fragment는 `@argumentDefinitions`, `@refetchable`, `@connection`을 선언하고 `usePaginationFragment`로 읽는다.
- route state에서 edge를 수동 concat하거나 cursor 중복 제거 helper를 만들지 않는다. Relay connection identity와 `loadNext`가 누적을 소유한다.
- 다음 페이지 로딩 중에는 중복 요청을 막고, 실패해도 기존 edge를 유지하며 같은 위치에서 재시도할 수 있게 한다. `hasNext`가 false면 load-more action을 숨긴다.
- connection key는 component와 관계가 드러나는 안정적인 이름을 사용한다. filter argument가 생기면 `filters`를 명시해 서로 다른 목록이 같은 connection으로 합쳐지지 않게 한다.
