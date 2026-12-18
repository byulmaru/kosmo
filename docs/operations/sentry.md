# Sentry 오류 수집 운영

Sentry는 셀프호스트 `https://sentry.byulma.run`의 `byulmaru` organization, `kosmo` project를 사용한다. 이미 설치된 Native 바이너리는 OTA나 스토어 업데이트 전까지 이전 sentry.io DSN으로 보낼 수 있다.

Kosmo는 API, Web BFF, Fedify consumer, Web browser와 Android·iOS Native의 처리되지 않은 오류를 기본적으로 Sentry에 수집한다. Worker는 오류를 자동 수집하지 않고 스마트 필터 (Home Natural Language Mute) Decision provider의 오류만 명시적으로 보고한다. 앱은 승인된 처리된 실패도 공통 수집 진입점으로 명시적으로 보고할 수 있으며, 현재 적용 범위는 Post Composer와 Local Profile이 공유하는 이미지 업로드 경계와 Web Push 권한·Firebase 초기화·등록 경계다. BFF의 login/session 예외 보고 경로에서는 예상된 4xx 인증 거절을 제외하되 설정 누락·upstream 실패 같은 5xx 인증 경로 오류는 수집하고, Web에서는 외부 GraphQL 경계와 오류를 소비하는 내부 route·session 경계를 모두 수집한다. Web 자동 session tracking도 비활성화한다. Native Store build와 OTA export는 각 artifact의 full commit SHA를 Sentry release로 사용하고, 선택된 channel을 Sentry environment로 사용한다. Prometheus SLI/SLO, Session Replay와 사용자 행동 분석은 이 설정의 범위가 아니다. API와 Web BFF HTTP 요청 trace의 별도 범위와 운영 조건은 아래 Request tracing 정책을 따른다.

피드백 본문·선택적 이미지도 기존 SDK를 통해 User Feedback으로 접수한다. 제출 결과와 Discord 알림의 운영 조건은 [피드백 Sentry 접수 운영](./feedback-sentry.md)을 따른다.

## Project와 자격 증명

브라우저의 공개 Sentry DSN은 코드 공개 설정표로 관리하고, API, Web BFF, Fedify consumer와 Worker의 server runtime은 환경별 Vault 객체의 `EXPO_PUBLIC_SENTRY_DSN`을 사용한다. 두 경계는 같은 공개 ingest DSN을 사용할 수 있지만 client bundle 설정과 server runtime Secret의 수명·전달 경계는 분리한다. 모든 runtime은 `kosmo` project 하나를 공유하고 `runtime` tag로 구분한다.

| 이름                     | 용도                                                           |
| ------------------------ | -------------------------------------------------------------- |
| `SENTRY_ORG`             | Sentry organization slug                                       |
| `SENTRY_PROJECT`         | Web·Native source map/debug symbol project slug                |
| `SENTRY_URL`             | Web·Native source map/debug symbol 업로드 대상 Sentry 서버 URL |
| browser Sentry DSN       | Web bundle의 공개 ingest DSN                                   |
| `EXPO_PUBLIC_SENTRY_DSN` | API/Web BFF/Fedify consumer/Worker server runtime ingest DSN   |
| `SENTRY_AUTH_TOKEN`      | Web·Native map/debug symbol 업로드 token                       |

브라우저·Native DSN은 공개 ingest endpoint이므로 bundle에 포함될 수 있지만 client secret이나 upload credential은 포함하지 않는다.

GitHub repository secret `SENTRY_AUTH_TOKEN`에는 source map/debug symbol 업로드와 release artifact 생성 권한만 가진 organization token을 둔다. Native Store token은 generated `android/`·`ios/` 프로젝트와 bundle/artifact에 기록하지 않는다. Organization·project slug는 token과 함께 runtime image·Native artifact에 포함하지 않는다. workflow·Dockerfile의 token 노출 경계(secret mount, step 단위 env)는 `lint:policy`가 검사한다.

DSN, environment와 release가 모두 있으면 해당 runtime은 Sentry를 활성화한다. 로컬·테스트에는 production build metadata를 기본 주입하지 않는다.

## Request tracing

Kosmo는 모든 런타임의 trace를 Sentry Performance로 관측한다. API와 Web BFF는 HTTP 요청, Fedify consumer는 queue 메시지 처리, Worker는 Temporal Activity 실행을 root로 삼는다. Web browser는 페이지 load와 화면 이동, Native는 app start와 화면 이동을 root로 삼고, 그 안에서 Kosmo로 보낸 요청을 서버 trace와 연결한다. Health check와 metrics scrape 요청은 trace를 만들지 않는다.

Profile은 API, Web BFF, Fedify consumer, Worker와 Native에서 수집한다. Profile은 표본 trace의 실행 구간에서 얻은 함수 호출 stack sample이며 표본 trace 중 일부에만 붙는다. Web browser profiling은 범위에 포함하지 않는다.

셀프호스트 Sentry 자원에 맞춰 `prod`에서는 새로운 root trace를 낮은 비율로 표본 추출하고 profile은 그보다 더 낮은 비율로 수집한다. 런타임별 비율은 각 런타임의 Sentry 설정이 정한다. Web·Native와 상위 요청의 sampling decision은 Kosmo 서버 요청, Fedify queue 메시지와 같은 trace의 자식 span이 이어받으므로 한 trace는 통째로 수집되거나 빠진다. 그 밖의 환경은 기존 runtime metadata gate를 통과하면 모든 trace와 profile을 수집한다. Local·test 실행은 이 gate를 통과하지 않으므로 기본적으로 외부 trace와 profile을 전송하지 않는다.

샘플링된 trace 안에서 SDK가 관측하는 DB span도 함께 전송한다. 이는 서비스에서 관측한 DB round-trip 시간이며 PostgreSQL 서버의 순수 실행 시간으로 해석하지 않는다. Web BFF HTTP 요청 안에서 실행된 queue producer의 SQL도 해당 요청에 연결된 span으로 포함될 수 있다. 별도 DB query filter는 추가하지 않으며, SQL 값의 placeholder 처리는 기존 SDK SQL sanitizer에 따른다. 이는 모든 SQL 문법을 해석하는 별도 완전 정제 보장이 아니다.

샘플링된 DB span에는 지연 원인을 나눠 보는 attribute를 붙인다. SDK의 DB span은 postgres.js가 연결을 고르기 전에 열려 결과가 돌아올 때 닫히므로, 연결 대기, 새 연결, 서버 실행, 이벤트 루프 정지가 한 duration에 합쳐진다. `kosmo.db.connections_opened`는 그 span 구간에 같은 포트로 새 TCP 연결이 열린 횟수이고, `kosmo.db.connect_ms_max`는 그 연결들의 소켓을 만든 시점부터 연결까지의 시간 최댓값이며 DNS 조회와 libuv threadpool 대기를 포함한다(TLS, 인증, 타입 조회는 포함하지 않는다). 연결 수립을 알리는 postgres.js 공개 훅이 없어 Node의 `net.client.socket` 채널을 쓰며, 포트만으로 DB 연결을 알아보므로 같은 포트를 쓰는 다른 서버의 연결이나 다른 쿼리가 연 연결도 구간이 겹치면 센다. unix 소켓 호스트로 연결하면 remotePort가 없어 `kosmo.db.connections_opened`는 항상 0이다. `kosmo.db.in_flight_at_start`는 그 쿼리가 시작될 때 같은 DB 서버 연결 풀(같은 주소와 포트를 쓰는 postgres.js 클라이언트는 한 풀로 센다)에서 이미 진행 중이던 쿼리 수이고 샘플링되지 않은 쿼리도 센다. 다만 활성 span 밖에서 나간 쿼리는 세지 않는다. 부모 span이 없으면 Sentry SDK가 hook을 부르지 않으며, 예를 들어 Fedify consumer의 queue poll이 그렇다. postgres.js는 유휴 연결과 빈 연결 슬롯을 모두 쓴 뒤에야 바쁜 연결 뒤에 쿼리를 이어 보내므로, 풀 한도(코어 DB 클라이언트는 `max: 20`, Fedify queue 클라이언트는 postgres.js 기본값 10) 이상이면 앞선 쿼리 뒤에서 기다렸을 수 있다. 진행 중 쿼리 수는 같은 주소와 포트의 클라이언트를 합산하지만 한도는 클라이언트마다 따로 적용된다. 트랜잭션이 연결을 쥐고 있는 동안은 진행 중 쿼리 수에 잡히지 않아 한도보다 적어도 풀이 찰 수 있다. `kosmo.event_loop.max_delay_ms`는 span 구간 동안 그 프로세스 이벤트 루프의 최대 정지 시간이다. 10ms 간격의 확인 타이머가 늦게 돈 시간 중 span 구간에 겹친 부분을 재며, 정지가 span 종료와 같은 순간에 끝난 경우도 포함한다. 확인 타이머 자체의 지터 때문에 정상 상태에서도 몇 ms가 나올 수 있다. 프로세스 전체의 정지라 그 쿼리 때문에 생겼다는 뜻은 아니다. 이 attribute들은 sampled trace에만 붙고 Sentry가 활성화된 runtime에서만 측정한다. 진행 중 쿼리 수와 이벤트 루프 지연 추적은 끝나지 않는 span이 있으면 실제보다 크게 남을 수 있다. 실행 전에 취소(`.cancel()`)된 쿼리는 SDK가 span을 끝내지 않아 같은 추적이 남으며, 현재 앱 코드에는 `.cancel()` 호출이 없다. 서버 실행 시간은 이 attribute들로 직접 재지 못하고 위 값이 모두 해당하지 않을 때 남는 시간으로만 추정하므로, 확정하려면 DB 서버의 쿼리 로그나 통계가 필요하다. 쿼리 문장과 인자를 새로 노출하는 경로는 만들지 않는다.

측정 결과를 해석할 때는 요청·환경·release, 관측 기간과 sampled trace 수를 함께 기록한다. Trace 수를 전체 요청 수로, DB round-trip 시간을 PostgreSQL 서버 실행 시간으로 표현하지 않는다. Query optimization은 이 범위에 포함하지 않는다.

Trace 전파 header는 Kosmo 자체 origin으로 보내는 요청에만 붙인다. Web·Native는 Kosmo 공개 설정의 API origin과 Web origin, Web BFF는 GraphQL proxy가 호출하는 API에만 붙이며, API·Fedify consumer·Worker는 HTTP 요청에 붙이지 않는다. 원격 ActivityPub 서버, OIDC provider, 외부 API 같은 그 밖의 요청에는 붙이지 않는다. Fedify queue 메시지에는 같은 trace를 잇기 위한 trace context를 싣는다. Web·Native는 같은 origin으로 보내는 요청만 request span으로 기록하므로 서명된 upload URL 같은 외부 요청 URL은 trace에 남지 않는다. Web trace는 오류 event처럼 현재 페이지 URL을 포함할 수 있다. Native 화면 이동 trace는 route template만 기록하고 실제 경로와 route parameter 값은 기록하지 않는다.

Trace에는 인증 정보나 불필요한 사용자 콘텐츠를 별도 custom attribute로 추가하지 않는다. 위 DB span의 시간 attribute(`kosmo.db.*`, `kosmo.event_loop.*`)는 숫자와 불리언이며 쿼리 내용을 담지 않는다. GraphQL 문서·변수는 별도 custom attribute로 추가하지 않으며, SDK의 HTTP 요청 본문(`request.data`) 기본 수집은 유지한다. 따라서 SDK가 수집한 요청 본문에는 GraphQL 문서·변수가 포함될 수 있다. Worker Activity 실패는 trace의 span 상태로만 남고 오류 event를 만들지 않는다.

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
별도의 공통 관측 경계를 따른다.

| 분류                 | 구체적인 예시                                                                                                      | 구조화 로그 | Kosmo reporter의 Sentry Issue capture |
| -------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------- | ------------------------------------- |
| 보안·정책 거절       | malformed/foreign/mismatched activity                                                                              | 1회 기록    | 기록하지 않음                         |
| 멱등·현재 상태 no-op | 없는 대상, 이미 처리된 관계                                                                                        | 1회 기록    | 기록하지 않음                         |
| 명시된 외부 실패     | remote 5xx/timeout/DNS, document·actor lookup, protocol 해석·delivery 실패                                         | 1회 기록    | 기록하지 않음                         |
| Kosmo 내부 오류      | DB projection, post-commit effect, inbound Reaction Effects Workflow start, typed listener의 예상하지 못한 `Error` | 1회 기록    | 기존 runtime reporter로 1회 capture   |

Fedify inbox의 LogTape record는 공식 Sentry sink에도 전달된다. 따라서 sink에 도달한 기록은 Sentry Logs에 남고 `error`·`fatal` 기록은 기본 동작으로 Sentry Issue도 만든다. 애플리케이션은 LogTape `message`와 `properties`를 재작성·정제하거나 error/fatal Issue를 억제하지 않는다. 이 동작은 Kosmo inbound observation reporter의 Issue capture 정책과 별개다. 표의 Issue capture는 그 reporter가 `captureException`을 호출하는 경우만 설명하며, Inbox 인증 거절 등 예상된 실패도 Fedify native record가 Sentry Logs로 전달될 수 있다. Web BFF typed listener의 내부 오류는 기존 reporter를 통해 계속 1회 capture하며, Fedify consumer는 이 앱 reporter를 사용하지 않는다.

오류 분류의 경계는 다음과 같다.

- 외부 실패는 명시된 remote error 종류(또는 그 `cause`)로만 판단한다. generic `error.code`만으로는 외부 오류라고 추정하지 않는다.
- 기존 Kosmo inbound failure/rejection observation과 그 reporter가 직접 추가하는 Sentry context에는 raw Activity JSON, Note 본문·수신 대상, signature/key material, credential과 불필요한 개인정보를 넣지 않는다. 이는 위의 Fedify native LogTape `message`·`properties` 전달에는 별도 정제 규칙을 추가하지 않는 정책과 구분한다.
  기존 structured log에는 복구 대상을 식별하기 위해 전체 object URI와 origin을 남긴다.
  Sentry context는 origin 수준으로 유지하고 URI를 metric, tag 또는 fingerprint에 넣지 않는다.

Inbound Reaction transaction 뒤 Effects Workflow start 실패는 Web BFF inbound reporter가 기존과 같이 1회 capture하고, committed Reaction과 inbox 처리 성공을 바꾸지
않는다. 반면 accepted Reaction Effects Workflow의 terminal Activity 실패와 retry/restart 이력은 Temporal
history와 Worker runtime 경계가 소유한다. 이 Worker 경계는 Web BFF inbound reporter의 중복 Sentry capture
대상이 아니다.

### 스마트 필터 Decision telemetry

Core의 공통 스마트 필터 Decision provider는 API와 Worker에서 같은 제한 telemetry를 기록한다. 직접 계측하는 값은 `runtime`, 제한된 outcome 분류, provider/model 식별자와 숫자 HTTP status다. Raw input, 요청·응답 body, 사용자 condition과 원본 error cause를 기록하지 않는다.

각 Decision error event에서는 request, user, extra, 기타 context와 attachments를 제거하고 검증된 trace 식별자와 고정 operation·status만 허용한다. 이 per-event 정제는 API의 기존 request 수집과 다른 runtime의 전역 Sentry event 정책을 바꾸지 않는다.

Worker 전체 오류와 Temporal Activity 실패를 오류 event로 자동 수집하지 않으며, accepted Activity terminal failure와 retry/restart 이력은 Temporal history에 남는다.

Sentry의 기본 개인정보 전송은 활성화하지 않지만, SDK event에는 오류 진단을 위해 request metadata, exception message, mechanism data, source context, frame local variable와 애플리케이션이 추가한 context가 포함될 수 있다. 애플리케이션 오류나 명시적 Sentry context에 인증 정보 또는 불필요한 사용자 콘텐츠를 넣지 않아야 한다.

## Build와 source map

Web·Native source map과 Native debug symbol은 각 build·release workflow가 full commit SHA release에 업로드한다. 업로드 성공은 실제 event의 symbolication 증거와 구분하며, OTA artifact와 R2 map 경계는 [Expo OTA 운영](./expo-ota.md)을 따른다.

Release의 commit 연결은 `Sentry Release Commits` workflow가 맡는다. main의 Docker Build 또는 Native Store Distribution이 성공하면 같은 SHA release에 `byulmaru/kosmo` commit을 연결한다. Dev 배포와 Production release가 Docker Build 결론을 게이트로 쓰므로 release 생성과 커밋 연결은 Docker Build에 두지 않는다(source map 업로드는 실패해도 경고로만 남는다). 연결이 실패하면 이 workflow만 실패하며, 해당 run을 다시 실행해 복구한다.

Suspect commit과 GitHub source link는 `kosmo` project의 Code Mapping(repository `byulmaru/kosmo`, branch `main`)이 처리한다. 아래 두 mapping은 Sentry가 자동으로 만들었다.

| Stack root | Source root | Runtime                                       |
| ---------- | ----------- | --------------------------------------------- |
| `/app/`    | 빈 값       | API, Web BFF, Fedify consumer, Worker (image) |
| `/`        | 빈 값       | Web browser, Native, OTA source map           |

Stack root가 바뀌지 않도록 `lint:policy`가 image `WORKDIR /app`을, source map 검사가 workspace root 기준 `sources` 경로를 확인한다.

## 배포 후 검증

각 [Production release](./production-release.md) 뒤 실제 서비스에 상시 검증 route나 오류 button을 남기지 않는다. 임시 검증 branch에서 기존 전역 경계까지 도달하는 오류를 만들고 배포한 뒤 확인 즉시 제거한다.

1. API GraphQL resolver에서 예상하지 못한 `Error`를 한 번 발생시키고 `api` event가 기존 `INTERNAL_SERVER_ERROR` 응답과 함께 한 번만 수집되는지 확인한다.
2. Web BFF route에서 예상하지 못한 `Error`를 발생시키고 `web-bff` event와 기존 500 응답을 확인한다.
3. Web React boundary 아래에서 render 오류를 발생시키고 기존 오류 화면·재시도와 `web` event를 확인한다.
4. 세 event의 environment, runtime tag와 full commit SHA release가 일치하는지 확인한다.
5. Web stack이 원본 TypeScript·React 파일과 행으로 symbolicate되는지 확인한다. 서버 원본 TypeScript symbolication은 PROD-516에서 확인한다.
6. event JSON에서 SDK가 만든 exception, request와 context가 누락 없이 유지되고 breadcrumb는 없는지 확인한다.
7. Sentry project의 새 issue 알림이 Discord 채널에 도착하는지 확인한다.

실제 event와 알림 증거가 없으면 PROD-477의 통합 검증은 완료하지 않는다.

## 알림

알림은 셀프호스트 Sentry의 Discord 연동으로 받는다. Grafana와 Sentry 중 어느 쪽에 알림을 둘지는 [알림 도구 선택](https://github.com/byulmaru/infrastructure/blob/main/docs/oke-alerting.md#알림-도구-선택)을 따른다. 규칙은 Sentry Alerts 화면에서 관리하며, 조건과 임계값은 각 규칙에만 둔다.

| Sentry 규칙                          | 종류                              | 목적                                                                                                 |
| ------------------------------------ | --------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `Notify via Discord`                 | Alert (모든 프로젝트 이슈 스트림) | 새 이슈, 회귀, 재등장 이슈와 User Feedback 알림                                                      |
| `kosmo API 오류 빈도 급증 (prod)`    | Metric Monitor                    | prod API 서버 오류가 짧은 시간에 몰리는 장애 감지(홈 피드 포함). 여러 이슈로 나뉜 오류도 합쳐서 센다 |
| `kosmo API 오류 빈도 급증 → Discord` | Alert (위 Metric Monitor 연결)    | 위 Metric Monitor가 발화하거나 해제될 때 Discord로 전달                                              |

## Triage

새 Sentry issue를 확인한 운영자는 environment와 release를 먼저 확인해 현재 배포인지 판단한다. stack의 첫 Kosmo source frame으로 owning runtime과 영역을 식별하고 재현 가능성, 영향 사용자 여정과 발생량을 기록해 프로덕트 팀 GitHub issue를 만든다. GitHub issue에는 Sentry issue URL, 최초·최근 발생 시각, environment/release/runtime, redacted stack 위치와 재현 절차를 첨부한다. 인증 정보, request payload, 사용자 콘텐츠를 GitHub issue로 복사하지 않는다.

이미 담당 issue가 있으면 새 issue를 만들지 않고 Sentry link와 최신 release 증거를 기존 issue에 추가한다. 오류가 예상 도메인 실패이거나 중복 경계 보고라면 SDK 필터·경계 회귀로 분류한다.

## 설정 회전

브라우저 Sentry DSN 변경은 코드 공개 설정표를 검토된 변경으로 갱신하고 [Production release](./production-release.md)로 배포한다. 이미 배포된 정적 bundle의 DSN은 server runtime 환경 변수 변경만으로 바뀌지 않는다. API/Web BFF server runtime DSN은 기존 환경별 Vault 객체와 `env` Secret을 갱신하고 rollout restart로 반영한다. Source map/debug symbol 업로드 token은 GitHub repository secret `SENTRY_AUTH_TOKEN`에서 회전한다. 업로드 대상 서버를 바꿀 때는 GitHub repository variable `SENTRY_URL`, `SENTRY_ORG`, `SENTRY_PROJECT`와 `SENTRY_AUTH_TOKEN`을 같은 서버 기준으로 함께 바꾼다.
