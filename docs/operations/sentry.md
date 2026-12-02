# Sentry 오류 수집 운영

Sentry는 셀프호스트 `https://sentry.byulma.run`의 `byulmaru` organization을 사용한다. 이미 설치된 Native 바이너리는 OTA나 스토어 업데이트 전까지 이전 sentry.io DSN으로 보낼 수 있다.

Kosmo는 API, Web BFF, Fedify consumer, Web browser와 Android·iOS Native의 처리되지 않은 오류를 기본적으로 Sentry에 수집한다. Worker는 스마트 필터 (Home Natural Language Mute) Decision provider에 대해서만 명시적 telemetry를 보고한다. 앱은 승인된 처리된 실패도 공통 수집 진입점으로 명시적으로 보고할 수 있으며, 현재 적용 범위는 Post Composer와 Local Profile이 공유하는 이미지 업로드 경계와 Web Push 권한·Firebase 초기화·등록 경계다. BFF의 login/session 예외 보고 경로에서는 예상된 4xx 인증 거절을 제외하되 설정 누락·upstream 실패 같은 5xx 인증 경로 오류는 수집하고, Web에서는 외부 GraphQL 경계와 오류를 소비하는 내부 route·session 경계를 모두 수집한다. Web 자동 session tracking도 비활성화한다. Native Store build와 OTA export는 각 artifact의 full commit SHA를 Sentry release로 사용하고, 선택된 channel을 Sentry environment로 사용한다. Source maps와 Native debug symbols는 각각의 release workflow에서 업로드한다. Prometheus SLI/SLO, Session Replay와 사용자 행동 분석은 이 설정의 범위가 아니다. API와 Web BFF HTTP 요청 trace의 별도 범위와 운영 조건은 아래 Request tracing 정책을 따른다.

피드백 본문·선택적 이미지도 기존 SDK를 통해 User Feedback으로 접수한다. 제출 결과와 Slack 알림의 운영 조건은 [피드백 Sentry 접수 운영](./feedback-sentry.md)을 따른다.

## Project와 자격 증명

브라우저의 공개 Sentry DSN은 코드 공개 설정표로 관리하고, 선택된 `dev`·`prod` 채널의 Sentry environment와 함께 사용한다. API, Web BFF, Fedify consumer와 Worker의 server runtime은 기존 일반 Vault 객체와 `env` Kubernetes Secret의 `EXPO_PUBLIC_SENTRY_DSN`을 사용한다. 두 경계는 같은 공개 ingest DSN을 사용할 수 있지만 client bundle 설정과 server runtime Secret의 수명·전달 경계는 분리한다. API, Web BFF, Fedify consumer, Worker, Web browser와 Android·iOS Native는 Sentry의 `kosmo` project 하나를 공유하고 `runtime` tag로 구분하며 Native platform context를 함께 기록한다. `main` push의 canonical Docker Build가 `sha-<full SHA>` tag와 동일한 full commit SHA release의 Web image와 source map을 한 번 생성·업로드한다. Native Store release workflow는 build의 full `GITHUB_SHA`를 release로 사용해 JavaScript source map과 native debug symbol을 업로드한다. Native OTA는 caller가 승인한 bare full source SHA를 release로 사용해 각 platform export job의 전용 uploader step에서 JavaScript source map을 업로드한다. `byulmaru/kosmo`의 `main` ref `workflow_dispatch` production release는 성공한 main push Docker Build run을 확인한 뒤 GHCR SHA tag digest를 preflight에서 조회·고정하고, `prod` Environment 승인 뒤 그 digest만 배포한다. Production release에서 target image를 다시 build하거나 Web source map을 다시 upload·tag/digest를 재조회하지 않는다. SHA tag가 재빌드되면 Dev와 Production의 조회 digest가 달라질 수 있지만, Production은 preflight digest를 유지한다. `target_sha`를 입력하면 해당 SHA를, 비워 두면 preflight가 확정한 최신 `main` SHA를 target으로 사용한다. 승인 전에는 production source checkout·credential 접근·build를 하지 않으며, tag push와 `production` branch push는 production release를 선택하지 않는다. Web source map upload metadata와 token은 canonical Docker Build에, Native Store source map/debug symbol metadata와 token은 Android·iOS Release build에, Native OTA source map metadata는 platform export job에, token은 전용 uploader step에 workflow가 접근할 수 있는 GitHub Actions variables와 repository secret으로 주입한다.

| 이름                     | 저장 위치                             | 용도                                                                                                   |
| ------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `SENTRY_ORG`             | GitHub repository variable            | Sentry organization slug                                                                               |
| `SENTRY_PROJECT`         | GitHub repository variable            | Web·Native source map/debug symbol project slug                                                        |
| `SENTRY_URL`             | GitHub repository variable            | Web·Native source map/debug symbol 업로드 대상 Sentry 서버 URL. 미설정 시 `https://sentry.byulma.run/` |
| browser Sentry DSN       | 코드 공개 설정표의 공용값             | Web bundle의 공개 ingest DSN                                                                           |
| `EXPO_PUBLIC_SENTRY_DSN` | 기존 환경별 Vault 객체와 `env` Secret | API/Web BFF/Fedify consumer/Worker server runtime ingest DSN                                           |
| `SENTRY_AUTH_TOKEN`      | GitHub repository secret              | Web·Native map/debug symbol 업로드 token                                                               |

Canonical Docker Build와 Native Store Release workflow는 공개 client 설정을 Vault나 GitHub Variables에서 읽거나 Docker build arg로 주입하지 않는다. 코드 설정표가 Web bundle과 Native bundle에 포함되고, GitHub Actions variables의 `SENTRY_ORG`·`SENTRY_PROJECT`는 source map/debug symbol upload metadata로 사용한다. `SENTRY_PROJECT`는 repository variable이며, `SENTRY_ORG`와 `SENTRY_URL`도 repository variable이다. Web Docker build의 `SENTRY_AUTH_TOKEN`은 canonical `secret-envs`를 통한 BuildKit secret으로, Native Store token은 실제 Release build step에서만 전달하며, OTA token은 platform export job의 전용 uploader step에서만 전달한다. 브라우저·Native DSN은 공개 ingest endpoint이므로 bundle에 포함될 수 있지만 client secret이나 upload credential은 포함하지 않는다.

GitHub repository secret `SENTRY_AUTH_TOKEN`에는 source map/debug symbol 업로드와 release artifact 생성 권한만 가진 organization token을 둔다. Web token은 canonical artifact build의 해당 `RUN`에서 환경 변수 secret mount로만 보이며 layer에 복사하지 않는다. Native Store token은 Android Gradle 또는 iOS Xcode Release build step의 환경 변수로만 보이고 generated `android/`·`ios/` 프로젝트와 bundle/artifact에 기록하지 않는다. OTA upload token은 platform export job의 Sentry uploader step에서만 보인다. Organization·project slug는 공개 build metadata이지만 token과 함께 runtime image·Native artifact에는 포함하지 않는다.

Vault Secrets Operator는 환경별 Vault 객체 전체를 기존 `env` Kubernetes Secret으로 변환하고, API, Web BFF, Fedify consumer와 Worker server runtime은 여기서 기존 `EXPO_PUBLIC_SENTRY_DSN`을 읽는다. Worker의 Decision telemetry도 `ENVIRONMENT`와 `SENTRY_RELEASE`를 포함해 같은 세 metadata가 모두 있을 때만 활성화한다. Web rollout은 Helm의 `dev`·`prod` 환경값을 `ENVIRONMENT`로 전달하고, BFF의 same-origin `/channel.js`가 이를 검증해 client가 코드 설정표의 채널을 선택하게 한다. Event의 dev/prod 구분은 선택된 채널에서 파생한 browser environment와 server의 `ENVIRONMENT`가 담당한다. `Docker Build`의 `SENTRY_RELEASE`는 canonical main build run의 target full 40-character commit SHA를 그대로 사용한다. Production release는 GHCR SHA tag에서 preflight가 조회·고정한 digest를 승격한다. Android·iOS Native release workflow는 `SENTRY_RELEASE`와 `EXPO_PUBLIC_SENTRY_RELEASE`에 build의 full `GITHUB_SHA`를 사용한다. 각 release 값은 event를 Web·Native OTA source map 또는 Native debug symbol에 연결한다. DSN, environment와 release가 모두 있으면 해당 runtime은 Sentry를 활성화한다. 로컬·테스트에는 production build metadata를 기본 주입하지 않는다.

### Channel 공개 설정과 production 전환

공개 client 설정은 다음 순서로 전환하며, 실제 배포 증거 없이 production 완료로 기록하지 않는다.

1. 코드 공개 설정표에 공용값과 완전한 `dev`·`prod` 채널 설정을 반영하고, 공개값·credential·release metadata의 경계를 review한다.
2. Helm dev/prod render와 Web rollout에서 `ENVIRONMENT`가 올바른 채널로 전달되고, `/channel.js`가 유효한 채널에는 `public, max-age=300`, invalid/missing 환경에는 500과 `no-store`로 응답하는지 확인한다.
3. 먼저 `main` canonical Docker Build가 `sha-<full SHA>` tag와 Web bundle의 Sentry release/source map을 생성·검증·업로드하는지 확인한다. Dev는 triggering `head_sha` tag의 digest를 조회한다. 이후 `main`의 `workflow_dispatch`를 target SHA로 실행하고 preflight가 GHCR SHA tag digest를 고정한 뒤 `prod` Environment 승인 후 Web을 그 digest로 배포한다. Production Web build·source map upload·tag/digest 재조회는 수행하지 않는다.
4. Production browser에서 `/channel.js`, 채널별 origin·OIDC·Sentry 동작을 확인하고, Android/iOS release binary가 기본 `prod` 설정과 native login을 사용하는지 확인한다. 각 Native binary에서 검증 오류를 발생시켜 full `GITHUB_SHA` release와 원본 JavaScript/native 위치가 연결되는지 확인한다.
5. 위 증거가 모두 있은 뒤 별도 검토된 cleanup에서 더 이상 사용하지 않는 GitHub `EXPO_PUBLIC_*` variables를 제거한다. API/Web BFF server runtime이 사용하는 기존 `env` Secret의 Sentry DSN은 이 client 설정 정리의 대상이 아니다.

## Request tracing

Kosmo는 모든 런타임의 trace를 Sentry Performance로 관측한다. API와 Web BFF는 HTTP 요청, Fedify consumer는 queue 메시지 처리, Worker는 Temporal Activity 실행을 root로 삼는다. Web browser는 페이지 load와 화면 이동, Native는 app start와 화면 이동을 root로 삼고, 그 안에서 Kosmo로 보낸 요청을 서버 trace와 연결한다. Health check와 metrics scrape 요청은 trace를 만들지 않는다.

Profile은 API, Web BFF, Fedify consumer, Worker와 Native에서 수집한다. Profile은 표본 trace의 실행 구간에서 얻은 함수 호출 stack sample이며 표본 trace 중 일부에만 붙는다. Web browser profiling은 범위에 포함하지 않는다.

셀프호스트 Sentry 자원에 맞춰 `prod`에서는 새로운 root trace를 낮은 비율로 표본 추출하고 profile은 그보다 더 낮은 비율로 수집한다. 런타임별 비율은 각 런타임의 Sentry 설정이 정한다. Web·Native와 상위 요청의 sampling decision은 Kosmo 서버 요청, Fedify queue 메시지와 같은 trace의 자식 span이 이어받으므로 한 trace는 통째로 수집되거나 빠진다. 그 밖의 환경은 기존 runtime metadata gate를 통과하면 모든 trace와 profile을 수집한다. Local·test 실행은 이 gate를 통과하지 않으므로 기본적으로 외부 trace와 profile을 전송하지 않는다.

샘플링된 trace 안에서 SDK가 관측하는 DB span도 함께 전송한다. 이는 서비스에서 관측한 DB round-trip 시간이며 PostgreSQL 서버의 순수 실행 시간으로 해석하지 않는다. Web BFF HTTP 요청 안에서 실행된 queue producer의 SQL도 해당 요청에 연결된 span으로 포함될 수 있다. 별도 DB query filter는 추가하지 않으며, SQL 값의 placeholder 처리는 기존 SDK SQL sanitizer에 따른다. 이는 모든 SQL 문법을 해석하는 별도 완전 정제 보장이 아니다.

측정 결과를 해석할 때는 요청·환경·release, 관측 기간과 sampled trace 수를 함께 기록한다. Trace 수를 전체 요청 수로, DB round-trip 시간을 PostgreSQL 서버 실행 시간으로 표현하지 않는다. Query optimization은 이 범위에 포함하지 않는다.

Trace 전파 header는 Kosmo 자체 origin으로 보내는 요청에만 붙인다. Web·Native는 Kosmo 공개 설정의 API origin과 Web origin, Web BFF는 GraphQL proxy가 호출하는 API에만 붙이며, API·Fedify consumer·Worker는 HTTP 요청에 붙이지 않는다. 원격 ActivityPub 서버, OIDC provider, 외부 API 같은 그 밖의 요청에는 붙이지 않는다. Fedify queue 메시지에는 같은 trace를 잇기 위한 trace context를 싣는다. Web·Native는 같은 origin으로 보내는 요청만 request span으로 기록하므로 서명된 upload URL 같은 외부 요청 URL은 trace에 남지 않는다. Web trace는 오류 event처럼 현재 페이지 URL을 포함할 수 있다. Native 화면 이동 trace는 route template만 기록하고 실제 경로와 route parameter 값은 기록하지 않는다.

Trace에는 인증 정보나 불필요한 사용자 콘텐츠를 별도 custom attribute로 추가하지 않는다. GraphQL 문서·변수는 별도 custom attribute로 추가하지 않으며, SDK의 HTTP 요청 본문(`request.data`) 기본 수집은 유지한다. 따라서 SDK가 수집한 요청 본문에는 GraphQL 문서·변수가 포함될 수 있다. Worker Activity 실패는 trace의 span 상태로만 남고 오류 event를 만들지 않는다.

서버 런타임의 Performance trace는 Sentry로 전송하기 전에 대소문자를 구분하지 않고 `Authorization`, `Proxy-Authorization`, `Cookie` 요청 헤더와 파싱된 `request.cookies`를 제거한다. Fedify가 span에 기록하는 HTTP Signatures·Linked Data Signatures·Object Integrity Proofs 서명 값과 activity 수신자 목록도 제거한다. Fedify가 activity 본문을 기록하는 span event는 SDK가 전송하지 않는다. 이 제거는 trace transaction에만 적용하며 URL, 그 밖의 요청 헤더와 attribute 등 나머지 trace 정보를 유지한다. 기존 error event는 이 제거 대상이 아니며 기존 event 전달 정책을 따른다.

## Event 전달 정책

Sentry SDK가 만든 error event는 `beforeSend`에서 재구성하거나 제거하지 않고 그대로 전송한다. Request tracing에 명시한 trace 전용 인증 정보 제거는 error event에 적용하지 않는다. 따라서 다음 진단 정보를 유지한다.

- Sentry SDK가 만든 exception 전체(values, type, message, mechanism, stack frame과 frame metadata)
- Web event의 source map debug ID
- 각 runtime event의 environment와 full commit SHA release
- `api`, `web-bff`, `fedify-consumer`, `worker`, `web`, `native` runtime tag와 Native platform context
- SDK가 수집한 request, user, extra와 context

자동 breadcrumb는 `beforeBreadcrumb`에서 모두 제거한다.

- console, network, navigation과 UI breadcrumb

### Relay GraphQL 전송 실패

Relay GraphQL 요청이 HTTP 응답을 받기 전에 오프라인 상태, timeout, DNS 또는 TLS 오류 등 연결 실패로 거절되는
경우는 예상된 연결성 실패로 분류한다. Web·Native의 React 오류 경계는 기존 fallback·재시도 동작을 유지하되, 이 거절을
React 오류 경계 Sentry reporter로 다시 수집하지 않는다. 이 제외는 HTTP 응답 이전의 Relay 전송 거절에만
적용한다. HTTP 응답(비정상 상태 포함), GraphQL `errors` payload, 응답 JSON 파싱 실패와 그 밖의 예상하지
못한 React render/runtime 오류는 기존 Sentry 관측 대상이며, 명시적으로 호출한 처리된 오류 수집도 이 규칙으로
제외하지 않는다.

### 앱에서 명시적으로 수집하는 처리된 실패

공통 앱 수집 진입점은 Web·Native 플랫폼별 SDK의 `captureException` 경계를 한 번 호출할 수 있으며 `unknown` 오류를 받는다. 전달된 값이 `Error`이면 원본 객체를 바꾸지 않고 전달하고, 호출자가 구성한 안전한 context도 임의의 전역 정제 규칙으로 재작성하지 않는다. `Error`가 아닌 값은 원시 값을 직렬화하거나 `cause`에 넣지 않고 `Error('Unexpected error')`로 대체한다. 오류를 어떤 context로 전달할지는 호출 경계가 소유하고, 인증 정보·불필요한 사용자 콘텐츠·개인정보를 추가하지 않아야 한다.

현재 처리된 실패의 적용 범위는 공통 이미지 업로드와 Web Push 경계다.

#### 이미지 업로드

- 게시물·프로필 호출부가 같은 업로드 실패를 다시 capture하지 않도록 공통 업로드 경계에서 실패당 한 번만 수집한다.
- 업로드 실패 event에는 기존 오류 정책에서 허용한 안전한 `stage`·`reason` 분류와 다음 context를 전달한다. `operation`은 `issue`, `normalize`, `read`, `put`, `complete` 중 하나로 실패 경계를 구분하고, 공통 업로드 경계에서 직접 확인할 수 있는 normalized-image read/PUT 응답이 있는 경우에만 숫자 `status`를 기록한다. 응답의 machine-readable `code`는 `unsupported_image`, `content_type_mismatch`, `size_limit_exceeded`, `pixel_limit_exceeded`, `dimension_limit_exceeded`, `invalid_image` 중 하나일 때만 기록하며, 그 밖의 code는 버린다.
- 성공, 비활성 항목의 `null` 결과와 명시적 no-op은 처리된 실패 event를 만들지 않는다.
- Sentry capture 자체의 실패나 동기 예외는 업로드 오류 결과, 오류 UI, 재시도와 성공 동작을 바꾸지 않는다.
- 호출자에게 던지는 업로드 오류는 원본 Error를 표준 `cause`에 연결해 진단 정보를 보존한다. Sentry에는 같은 실패 분류와 관측 정보만 가진, 원본 `cause`가 없는 업로드 오류를 전달한다. 사용자-facing 오류 분류와 안내 문구는 유지한다.
- 업로드 경계가 추가하는 관측 context에는 위에서 허용한 진단 필드만 넣는다. 이미지 byte, File/Blob, 서명 upload URL, 인증 토큰, raw request/response와 사용자 콘텐츠를 오류나 context에 별도로 첨부하지 않는다.
- SDK가 생성한 원본 Error는 호출자에게 던지는 오류의 `cause`에서 수정 없이 보존한다. Sentry event의 오류·context에는 원본의 data/blob/file URI나 signed URL을 포함하지 않는다.

#### Web Push 처리된 실패

- 기존 Web Push 처리된 오류 경계에서 실패당 한 번 공통 앱 수집 진입점을 호출한다. 오류 전달과 `Error`가 아닌 값의 처리는 위 공통 정책을 따른다.
- 성공, 정상적인 권한 `default`·`denied`, 설정 누락, 비인증 guest와 Firebase의 정상적인 미지원 결과는 event를 만들지 않는다.
- 별도의 단계 분류나 진단용 context와 raw data를 추가하지 않는다. Sentry capture 실패나 동기 예외는 권한 결과, 지원 상태, 등록·해제, 오류 전달과 재시도 동작을 바꾸지 않는다.

이 처리된 실패 수집은 기존 runtime 활성화 조건을 따른다. DSN·environment·release metadata가 완전하지 않은 local·test 실행은 외부 event를 전송하지 않으며, 자동 breadcrumb·session tracking을 다시 활성화하지 않는다.

### ActivityPub inbound 처리 실패

Production Web BFF의 Fedify inbox listener가 처리한 inbound ActivityPub 실패는 전역 HTTP 오류 경계와
별도의 공통 관측 경계를 따른다. `packages/fedify/src/inbound-accept.ts`, `inbound-announce.ts`,
`inbound-create.ts`/`inbound-create-note.ts`, `inbound-delete.ts`, `inbound-follow.ts`,
`inbound-reaction.ts`, `inbound-reject.ts`와 `inbound-update.ts`의 `suppressError`, 예상 오류 catch,
projection 및 post-commit delivery 경계를 inventory로 유지한다. Listener 등록은
`packages/fedify/src/federation.ts`에서 같은 경계를 통과한다.

| 분류                 | 구체적인 예시·reason code                                                                                                                                                                                                                                               | 구조화 로그 | Kosmo reporter의 Sentry Issue capture |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------- |
| 보안·정책 거절       | malformed/foreign/mismatched activity, `invalid_*`, `*_projection_rejected`                                                                                                                                                                                             | 1회 기록    | 기록하지 않음                         |
| 멱등·현재 상태 no-op | 없는 대상, 이미 처리된 관계, `duplicate_pending_follow_noop`, `duplicate_established_follow_noop`, `duplicate_accept_noop`, `accept_follow_state_changed_noop`, `reject_follow_state_changed_noop`, `announce_undo_ignored`                                             | 1회 기록    | 기록하지 않음                         |
| 명시된 외부 실패     | remote 5xx/timeout/DNS, document·actor lookup, protocol 해석·delivery 실패, `delete_object_lookup_failed`, `*_object_lookup_failed`, `external_listener_error`                                                                                                          | 1회 기록    | 기록하지 않음                         |
| Kosmo 내부 오류      | DB projection, post-commit effect, inbound Reaction Effects Workflow start(`reaction_notification_effect_failed`, `reaction_undo_notification_effect_failed`), `follow_notification_effect_failed`, typed listener의 예상하지 못한 `Error`, `unexpected_listener_error` | 1회 기록    | 기존 runtime reporter로 1회 capture   |

Web server와 Fedify consumer는 inbox LogTape 기록에 `fedify.federation.inbox` category의 표준 JSON console sink를 사용하며, 출력은 log level에 따라 stdout 또는 stderr에 남긴다. `info` 기록은 1%를 표본 기록하고, `warning`·`error`·`fatal`은 모두 기록하며 `debug`는 끈다. 이 category는 같은 LogTape record를 공식 Sentry sink에도 전달한다. 따라서 sink에 도달한 기록은 Sentry Logs에 남고 `error`·`fatal` 기록은 기본 동작으로 Sentry Issue도 만든다. LogTape 자체 warning 이상은 기존처럼 console sink에 남는다. Fedify의 기본 message는 enqueue와 consumer 처리를 구분한다. 애플리케이션은 LogTape `message`와 `properties`를 재작성·정제하거나 error/fatal Issue를 억제하지 않는다. 이 동작은 Kosmo inbound observation reporter의 Issue capture 정책과 별개다. 표의 Issue capture는 그 reporter가 `captureException`을 호출하는 경우만 설명하며, Inbox 인증 거절 등 예상된 실패도 Fedify native record가 Sentry Logs로 전달될 수 있다. Web BFF typed listener의 내부 오류는 기존 reporter를 통해 계속 1회 capture하며, Fedify consumer는 이 앱 reporter를 사용하지 않는다. Fedify의 `error`·`fatal` record는 별도 Sentry Issue를 만들 수 있다.

오류 분류의 경계는 다음과 같다.

- 외부 실패는 `AbortError`, `FetchError`, `RemoteActorMaterializationError`, `SendActivityError`,
  `UrlError`, `WebFingerError`라는 명시된 remote error name(또는 그 `cause`)으로만 판단한다. `ECONNREFUSED`,
  `ECONNRESET` 같은 generic `error.code`만으로는 외부 오류라고 추정하지 않는다. 예를 들어 typed
  handler가 `code = "ECONNREFUSED"`인 일반 `Error`를 던지면 내부 오류로 Sentry에 capture한다.
- Fedify가 typed listener에 도달하기 전 request JSON을 파싱하다 던진 `SyntaxError`는
  `federation.ts`의 관측되지 않은 `onError` 경계에서 malformed body 외부 실패로 로그만 남긴다.
  `withInboundObservability`가 typed listener 오류를 먼저 observed로 표시하므로 typed handler 안에서
  발생한 `SyntaxError`는 이 예외에 해당하지 않고 내부 오류로 capture한다.
- 기존 Kosmo inbound failure/rejection observation과 그 reporter가 직접 추가하는 Sentry context에는 raw Activity JSON, Note 본문·수신 대상, signature/key material, credential과 불필요한 개인정보를 넣지 않는다. 이는 위의 Fedify native LogTape `message`·`properties` 전달에는 별도 정제 규칙을 추가하지 않는 정책과 구분한다.
  기존 structured log에는 복구 대상을 식별하기 위해 전체 object URI와 origin을 남긴다.
  Sentry context는 origin 수준으로 유지하고 URI를 metric, tag 또는 fingerprint에 넣지 않는다.

Inbound Reaction transaction 뒤 Effects Workflow start 실패는 Create의
`reaction_notification_effect_failed` 또는 Undo의 `reaction_undo_notification_effect_failed` reason으로
Web BFF inbound reporter가 기존과 같이 1회 capture하고, committed Reaction과 inbox 처리 성공을 바꾸지
않는다. 반면 accepted Reaction Effects Workflow의 terminal Activity 실패와 retry/restart 이력은 Temporal
history와 Worker runtime 경계가 소유한다. 이 Worker 경계는 Web BFF inbound reporter의 중복 Sentry capture
대상이 아니다.

### 스마트 필터 Decision telemetry

Core의 공통 스마트 필터 Decision provider는 API와 Worker에서 같은 제한 telemetry를 기록한다. 직접 계측하는 값은 `runtime` (`api` 또는 `worker`), `success`, `timeout`, `rate_limited`, `http_error`, `network_error`, `invalid_response` 중 하나의 outcome, 제한된 provider/model 식별자와 숫자 HTTP status다. Worker는 스마트 필터의 수동 관측만 활성화하며, API의 기존 global Sentry 설정은 변경하지 않는다. Raw input, 요청·응답 body, 사용자 condition과 원본 error cause를 기록하지 않는다.

Worker가 Sentry에 내보내는 root span은 이름이 `smart-filter.decision`인 Decision span만이며, `dev` 등 `prod` 이외 환경에서는 100%, `prod`에서는 10% 표본 기록한다. Fedify vendor span 등 다른 수동 root span은 Worker Sentry trace에서 제외한다. API의 기존 span sampling과 Fedify consumer의 LogTape/Sentry Logs 정책은 바뀌지 않는다. Decision span은 request 정보 없이 별도 isolation context에서 생성·종료되어 자동 HTTP span hook이 원본 request를 붙이지 않는다. 각 Decision error event에서는 request, user, extra, 기타 context와 attachments를 제거하고 검증된 trace 식별자(`trace_id`, `span_id`), 고정 operation `ai.decision`과 `ok`·`internal_error` 중 하나의 status만 허용한다. 이 per-event 정제는 API의 기존 request 수집과 다른 runtime의 전역 Sentry event 정책을 바꾸지 않는다.

이 telemetry는 기존 5초 provider timeout, fail-open 결과와 Redis cache 동작을 변경하지 않는다. Worker 전체 오류, 일반 DB 작업, HTTP 요청이나 Temporal Activity 실패를 자동 수집하지 않으며, accepted Activity terminal failure와 retry/restart 이력은 Temporal history에 남는다.

Sentry의 기본 개인정보 전송은 활성화하지 않지만, SDK event에는 오류 진단을 위해 request metadata, exception message, mechanism data, source context, frame local variable와 애플리케이션이 추가한 context가 포함될 수 있다. 애플리케이션 오류나 명시적 Sentry context에 인증 정보 또는 불필요한 사용자 콘텐츠를 넣지 않아야 한다.

## Build와 source map

`pnpm build:sentry-artifacts`는 Expo Web bundle과 external source map을 생성한다. 이어서 debug ID를 주입하고 source map의 `sourcesContent`를 정적으로 검증한다. 업로드 설정이 없는 로컬 실행은 외부 전송을 건너뛰지만 검증 뒤 map과 공개 JavaScript의 `sourceMappingURL`을 제거한다. API와 Web BFF는 기존 TypeScript source를 `tsx`로 직접 실행하며, server JavaScript/source map과 원본 TypeScript symbolication은 Backlog PROD-516에서 다룬다.

`Docker Build` workflow는 GitHub-hosted `ubuntu-24.04-arm` runner에서 `main` push마다 canonical image를 한 번 build하고, `sha-<full SHA>` tag와 동일한 full commit SHA release의 Web bundle source map을 생성·검증·업로드한다. Dev는 triggering `head_sha` tag의 GHCR digest를 사용한다. Production `workflow_dispatch`는 target SHA에 해당하는 성공한 main push Docker Build run을 확인한 뒤 GHCR SHA tag digest를 preflight에서 조회·고정하고, `prod` Environment 승인 뒤 image checkout·build·push·source map upload나 tag/digest 재조회 없이 그 digest만 배포한다. SHA tag 재빌드로 Dev와 Production의 조회 digest가 달라질 수 있으나, production approval 이후에는 preflight digest를 유지한다. 두 경로 모두 공개 client 설정을 Vault나 GitHub Variables에서 읽지 않으며, 코드의 채널 설정표가 Web bundle에 포함된다. Web runtime의 `ENVIRONMENT`는 Helm 값에서 주입되고 BFF의 same-origin `/channel.js`가 이를 검증해 bundle보다 먼저 채널을 선택한다. Sentry organization·project는 canonical build metadata로, repository secret의 `SENTRY_AUTH_TOKEN`은 canonical BuildKit secret mount로만 전달한다. `SENTRY_UPLOAD_REQUIRED=1`인 canonical CI에서는 token, organization, release 또는 project가 누락되면 source map upload와 image build가 실패한다. 최종 image에는 upload token이나 organization/project 설정을 남기지 않으며, 업로드가 성공한 뒤 Web static root에는 `.map` 파일이 남지 않는다. Tag push·`production` branch push·일반 branch push는 Docker Build나 production release를 시작하지 않는다.

`Native Store Distribution` `workflow_dispatch`의 필수 `platform` 선택 입력은 `both`(기본값), `ios`, `android` 옵션을 제공한다. `both`는 Android와 iOS job을 함께 시작하고, `ios` 또는 `android`는 선택한 job만 시작한다. 선택하지 않은 job은 runner나 step을 시작하지 않는다. 시작한 job은 `main`에서 각각 `prod` Environment 승인을 받은 뒤 clean Expo prebuild와 Release build를 독립적으로 수행한다. 두 job이 함께 실행될 때 한쪽 실패가 다른 쪽을 취소하거나 성공으로 숨기지 않는다. 두 job은 `SENTRY_ORG`·`SENTRY_PROJECT`와 full `GITHUB_SHA` 기반의 `SENTRY_RELEASE`·`EXPO_PUBLIC_SENTRY_RELEASE`를 전달하고, `SENTRY_AUTH_TOKEN`은 실제 Gradle/Xcode Release build step 환경 변수로만 전달한다. `@sentry/react-native`가 생성한 build hook이 JavaScript source map과 native debug symbol을 해당 release에 업로드하며, build 후 generated native project와 signing material을 cleanup한다. Android Gradle과 iOS source-map hook은 upload CLI의 nonzero를 Release build 실패로 전파한다. iOS Fastlane은 `build_app` 성공 직후 동일 archive의 `dSYMs`를 `pnpm exec sentry-cli debug-files upload --type dsym --wait`로 명시적으로 업로드하고 CLI nonzero를 lane 실패로 전파한다. Xcode hook의 중복 debug symbol 업로드는 Sentry debug ID dedupe에 맡긴다. token은 앱 bundle·repository·배포 artifact에 포함되지 않는다.

Native OTA는 caller가 승인한 bare full source SHA를 Sentry release로 사용해 JavaScript source map을 각 platform export job의 전용 uploader step에서 전송한다. Upload 실패는 해당 platform export job을 실패시켜 OTA publish를 막지만 이미 성공한 server 배포를 되돌리지는 않는다. Map upload 성공은 실제 Native event의 OTA JavaScript symbolication 증거와 구분하며, artifact와 R2 map 경계는 [Expo OTA 운영](./expo-ota.md)을 따른다.

로컬에서 artifact 보안 경계를 확인한다.

```sh
pnpm build:sentry-artifacts
find apps/app/dist -name '*.map' -print
rg 'sourceMappingURL=|SENTRY_AUTH_TOKEN' apps/app/dist
actionlint .github/workflows/native-store-distribution.yml
actionlint .github/workflows/expo-ota.yml .github/workflows/deploy-dev.yml .github/workflows/production-release.yml
```

두 검색은 결과가 없어야 한다. generated `dist`는 커밋하지 않는다.

## 배포 후 검증

각 [Production release](./production-release.md) 뒤 실제 서비스에 상시 검증 route나 오류 button을 남기지 않는다. 임시 검증 branch에서 기존 전역 경계까지 도달하는 오류를 만들고 배포한 뒤 확인 즉시 제거한다.

1. API GraphQL resolver에서 예상하지 못한 `Error`를 한 번 발생시키고 `api` event가 기존 `INTERNAL_SERVER_ERROR` 응답과 함께 한 번만 수집되는지 확인한다.
2. Web BFF route에서 예상하지 못한 `Error`를 발생시키고 `web-bff` event와 기존 500 응답을 확인한다.
3. Web React boundary 아래에서 render 오류를 발생시키고 기존 오류 화면·재시도와 `web` event를 확인한다.
4. 세 event의 environment, runtime tag와 full commit SHA release가 일치하는지 확인한다.
5. Web stack이 원본 TypeScript·React 파일과 행으로 symbolicate되는지 확인한다. 서버 원본 TypeScript symbolication은 PROD-516에서 확인한다.
6. event JSON에서 SDK가 만든 exception, request와 context가 누락 없이 유지되고 breadcrumb는 없는지 확인한다.
7. Sentry project의 새 issue 알림이 운영 채널로 전달되는지 확인한다.

실제 event와 알림 증거가 없으면 PROD-477의 통합 검증은 완료하지 않는다. 이 증거는 이 Native change의 OpenSpec archive 조건이 아니다.

## Triage

새 Sentry issue를 확인한 운영자는 environment와 release를 먼저 확인해 현재 배포인지 판단한다. stack의 첫 Kosmo source frame으로 owning runtime과 영역을 식별하고 재현 가능성, 영향 사용자 여정과 발생량을 기록해 프로덕트 팀 GitHub issue를 만든다. GitHub issue에는 Sentry issue URL, 최초·최근 발생 시각, environment/release/runtime, redacted stack 위치와 재현 절차를 첨부한다. 인증 정보, request payload, 사용자 콘텐츠를 GitHub issue로 복사하지 않는다.

이미 담당 issue가 있으면 새 issue를 만들지 않고 Sentry link와 최신 release 증거를 기존 issue에 추가한다. 오류가 예상 도메인 실패이거나 중복 경계 보고라면 SDK 필터·경계 회귀로 분류한다.

## 설정 회전

브라우저 Sentry DSN 변경은 코드 공개 설정표를 검토된 변경으로 갱신하고 `main` canonical Docker Build가 새 bundle·source map과 SHA tag를 생성한 뒤, `workflow_dispatch`로 target을 선택하고 preflight가 GHCR tag digest를 고정한 후 `prod` 승인 후 그 digest를 배포한다. 이미 배포된 정적 bundle의 DSN은 server runtime 환경 변수 변경만으로 바뀌지 않는다. API/Web BFF server runtime DSN은 기존 환경별 Vault 객체와 `env` Secret을 갱신하고 rollout restart로 반영한다. Source map/debug symbol 업로드 token은 GitHub repository secret `SENTRY_AUTH_TOKEN`에서 회전한다. 업로드 대상 서버를 바꿀 때는 `SENTRY_URL`, `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN`을 같은 서버 기준으로 함께 바꾼다. canonical Docker Build는 `SENTRY_UPLOAD_REQUIRED=1`이라 값이 서로 다른 서버를 가리키면 build가 실패한다.
