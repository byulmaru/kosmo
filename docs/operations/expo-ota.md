# Expo OTA 운영

`kosmo-native`의 Expo OTA는 Docker Build가 성공한 같은 source SHA를 사용해 Android와 iOS
업데이트를 export하고 publisher reusable workflow에 전달한다. Deploy Dev에서는 두
platform export가 Argo 배포와 병렬로 시작하고, 각 publish는 Argo 배포와 자신의 export가
성공한 뒤 시작한다. Native module, SDK, entitlement, permission 또는 그 밖의 native
설정이 바뀐 release는 OTA가 아니라 새 Store binary 경로를 사용한다.

`runtimeVersion`은 자동 계산이 아닌 수동 호환성 세대다. 현재 source의 세대는 `"0.4"`이며,
JavaScript/assets-only OTA는 현재 세대를 유지한다. Native compatibility가 바뀌면 세대를 증가시키고
새 Android/iOS Store binary를 만든 뒤 그 세대에 호환되는 OTA만 publish한다. 새 binary와 증가한 세대
없이 호환되지 않는 OTA를 publish하지 않으며, `EXPO_UPDATES_FINGERPRINT_OVERRIDE`는 사용하지 않는다.

`expo-store-review`는 현재 `0.4` 런타임을 유지하는 선택적 native module이다. 새 Store binary에
module이 포함되며, 기존 module 미포함 `0.4` binary도 같은 JavaScript OTA를 받을 수 있지만 module이
없으면 rating 요청을 건너뛴다. OTA만으로 native module을 설치하거나 rating 기능을 활성화하지 않는다.

PROD-812의 `userInterfaceStyle: automatic`은 새 Native binary에 포함되어야 한다. 테마의 `시스템`
선택을 Light 고정인 기존 `0.3` binary에 OTA로 전달하지 않도록 `0.4`로 분리하며, Android/iOS 새 binary와
OS 모드 전환 검증을 완료한 뒤 해당 세대를 출시한다. 이 source 변경 자체는 Store 배포 완료를 뜻하지 않는다.

Native Store binary의 기본 OTA channel은 `prod`다. 인증된 Native Settings의 `설정 → 정보 → 개발 정보`에서만 `dev`·`prod`를 선택해
API origin·OIDC 로그인 환경과 OTA channel을 함께 전환한다. 로그인 화면에는 channel selector나 복구 진입점을 두지 않으며,
로그인하지 못한 사용자는 앱 내부에서 channel을 되돌릴 수 없다. Web channel과 `/settings/info` policy link는 이 전환의
대상이 아니다.

## 책임과 release tuple

Kosmo는 승인된 source checkout, Expo CLI export와 artifact handoff를 소유하고, local
`.github/workflows/expo-ota.yml` reusable workflow는 한 platform의 export와 artifact를
담당한다. `byulmaru/expo-ota` reusable workflow는 artifact를 내려 받아 R2 credential을 읽고
caller가 제공한 `signing_private_key`를 사용해 static `multipart/mixed` manifest와 immutable
asset을 발행한다. Publisher는 signing key의 저장 경로나 provider를 결정하지 않는다. Client와
static delivery에는 private key나 publish credential을 넣지 않는다.

모든 release는 다음 tuple로 식별한다.

| 항목           | 값                                       |
| -------------- | ---------------------------------------- |
| project        | `kosmo-native`                           |
| platform       | `android` 또는 `ios`                     |
| OTA channel    | caller가 선택한 안전한 단일 path segment |
| runtimeVersion | 수동 호환성 세대 (현재 `0.4`)            |
| keyid          | 등록된 signing key identifier            |

채널은 비어 있지 않고 영문 대소문자, 숫자, `.`, `_`, `-`만 포함하는 단일 path segment여야
한다. `.`과 `..`은 사용할 수 없다. 현재 자동 caller는 Native public-config 의미에 맞춰
Deploy Dev에 `dev`, Production Release에 `prod`를 전달한다. Publisher와 delivery의 existing
tuple object path는 다음 형태를 유지한다.

```text
releases/{project}/{platform}/{channel}/{runtimeVersion}/manifest.json
releases/{project}/{platform}/{channel}/{runtimeVersion}/assets/{sha256-hex}
```

Manifest는 Expo protocol headers를 포함한 `multipart/mixed` 응답으로 제공하고
`private, no-store`로 캐시한다. Asset은 SHA-256 hex 이름의 immutable object이며
`public, max-age=31536000, immutable`로 캐시한다.

Native channel 조회는 기존 R2 custom-domain 경로를 유지한 채 Cloudflare URL Rewrite Rule로 제공한다.
Client의 URL은 `https://expo-ota.byulmaru.co/releases/kosmo-native`로 고정하고
`expo-protocol-version: 1`, `expo-platform`, `expo-runtime-version`, `expo-channel-name` header를 보낸다. Rule은 host의
`/releases/{project}` 단일 safe project path와 required header를 검사해 project를 보존한 기존
`manifest.json` tuple로 URI path만 rewrite하며, generic safe channel contract와 기존 static
manifest·asset, publisher, Cache/Response Header Rule을 유지한다. 새 Worker나 public path는 만들지 않는다.

Rule artifact는 [`expo-ota-url-rewrite.json`](./expo-ota-url-rewrite.json)이며, [`PROD-334`](https://linear.app/byulmaru/issue/PROD-334)에서
2026-09-11에 `expo_ota_manifest_header_route`를 배포했다. Active Rule ID는
`a8d13899b9884eeb9cc4088d22942701`이고 기존 Cache/Response Header Rule은 변경하지 않았다.

## Cloudflare URL Rewrite Rule live evidence

Deploy Dev run `34583000701`에서 확인한 runtime tuple을 2026-09-11 09:24 UTC에 live edge에서 조회했다.
Query 없는 `kosmo-native` dev manifest는 iOS 10,242 bytes와 Android 11,685 bytes로 각각 200이었고, 해당
live response는 direct tuple과 signed multipart body bytes, ETag, `cache-control: private, no-store`,
`expo-protocol-version: 1`, `expo-sfv-version: 0`이 일치했다. Manifest launch asset도 두 platform 모두
200과 `application/javascript`, `public, max-age=31536000, immutable`을 유지했다. Exact runtime/update
IDs와 SHA-256은 [`PROD-334`](https://linear.app/byulmaru/issue/PROD-334)의 live snapshot에 기록한다.

Missing protocol header, `windows` platform, unsafe runtime/path, nested project path, safe but missing
`example-project`/`staging` tuple은 404였고 synthetic response는 없었다. Query를 붙인 probe는 body만
동일한 200이었지만 기존 edge 동작으로 Expo protocol/SFV header가 없어 query 없는 고정 Native URL만
이번 지원 계약으로 취급한다.

## 자동 release 경로

Deploy Dev의 Docker Build가 성공하면 Android와 iOS export가 `update_dev` Argo 배포와
병렬로 시작한다. 각 publish는 `update_dev`와 자신의 platform export가 성공한 뒤 자동으로
시작한다. Production Release는 기존 `canonical_preflight`와 `production_deploy`가 성공한
뒤 Android와 iOS export 및 publish를 시작한다. 두 caller는 platform별로 local reusable
workflow인 `.github/workflows/expo-ota.yml`을 호출하고, 각 publish job은
`byulmaru/expo-ota` public reusable workflow를 직접 호출한다. Publish job은 Kosmo
repository secret `EXPO_OTA_SIGNING_PRIVATE_KEY`를 public publisher의 `signing_private_key`
로 전달한다. Secret은 2026-09-10 10:06:24 UTC에 등록했다. Production `prod` publish 및 Native
Store/device 적용은 별도 evidence로 남긴다.

| 호출 workflow      | 성공한 배포            | OTA channel | source SHA                       |
| ------------------ | ---------------------- | ----------- | -------------------------------- |
| Deploy Dev         | `kosmo-dev` Argo 배포  | `dev`       | `workflow_run.head_sha`          |
| Production Release | `kosmo-prod` Argo 배포 | `prod`      | `canonical_preflight.target_sha` |

Source는 caller가 선택하고 검증한 full 40-character SHA를 reusable workflow의 checkout
ref로 사용한다. reusable workflow가 최신 `main`을 다시 선택하거나 별도 SHA를 입력받지
않는다. Production Release의 기존 `prod` Environment 승인과 canonical Docker Build 확인이
OTA 호출에 선행한다. OTA에 별도의 두 번째 production approval을 두지 않는다.

Android와 iOS export job은 `apps/app/app.config.ts`에 명시한 수동 `runtimeVersion`(현재 `"0.4"`)을
resolve해 사용한다. Workflow는 resolve한 값이 비어 있지 않은 안전한 단일 path segment
(`[A-Za-z0-9._-]+`, `.`·`..` 제외)인지 검증한다. Native bundle의 `EXPO_PUBLIC_SENTRY_RELEASE`는
caller가 승인한 full 40-character `source_sha`를 release 값으로 사용한다. Export job은 secret 없이
`pnpm exec expo export --clear --platform "$PLATFORM" --source-maps external`로 artifact를 만든다.
Export가 성공하면 같은 `apps/app` workspace와 환경에서 `pnpm exec expo config --type public --json`의
전체 결과를 export root의 `expo-client.json`으로 저장하고, scheme `kosmo`와 Android/iOS platform
identifier를 검증한다. 이 public config는 Expo SDK 호환성에 필요한 client metadata를 publisher에
전달하기 위한 것으로, secret이나 publish credential을 포함하지 않는다. `expo-client.json`은
export artifact에 포함된다. 각 platform은 한 개의 `expo-ota-${platform}-${run_id}-export`
GitHub Actions artifact를 만들고 90일 보관한다. 이 artifact에는 `sourcesContent`가 든 외부 source map
`.map` 파일을 포함한 원본 Expo export가 그대로 들어가며, 별도 helper나 단계가 map을 제거하거나 bundle의
`sourceMappingURL`을 지우지 않는다. Repository read access가 있는 signed-in 사용자는 이 artifact를
다운로드할 수 있다.

자동 runtime 계산이나 `EXPO_UPDATES_FINGERPRINT_OVERRIDE`로 runtime을 계산하지 않는다. 각 platform
publish job은 자신의 export가 성공하고 caller의 기존 배포 gate를 통과하면 같은 artifact 이름과
runtimeVersion, export root 기준 `expo_client_path: expo-client.json`을 public publisher reusable workflow에
전달한다. Publisher는 해당 platform의 Expo `metadata.json`이 선택한 bundle과 asset만 R2 upload allowlist에
넣으므로 `.map` 파일은 R2에 기록되지 않는다.

각 platform export job은 의존성 설치, export, public config 생성을 secret 없이 실행하고 기존 90일
export artifact를 upload한 뒤 고정 버전의 공식 Sentry uploader를 pnpm dlx로 실행한다.
`SENTRY_AUTH_TOKEN`은 uploader step에만 전달한다.
Uploader는 `SENTRY_ORG`, `SENTRY_PROJECT`, caller의 bare full `source_sha`를 `SENTRY_RELEASE`로,
GitHub variable `SENTRY_URL`(미설정 시 `https://sentry.byulma.run/`)을 업로드 대상으로 사용한다. Sentry upload 실패는 해당 export job을 실패시켜 기존
`needs`에 따라 그 platform의 OTA publish를 막는다. 이미 성공한 Argo/server 배포는 영향을 받지 않는다.

Publisher는 Expo Metro `metadata.json`과 참조된 파일을 읽어 export를 검증하고, 실제 bundle과 asset
bytes를 hashing한 뒤 사전 계산한 SHA-256 표준 Base64를 각 R2 `PutObject`에 전달해 서버 검증을 수행하며
signed immutable release를 R2에 기록한다.

Publisher의 R2 upload SHA-256 서버 검증, manifest signing 또는 R2 write가 실패하면
해당 OTA workflow가 실패한다. 이 workflow는 별도의 provenance 파일을 만들거나 publish
후 public edge를 다시 조회하지 않는다. Static host가 실제로 응답하는지와 Store binary가
device에서 update, rejection, offline fallback을 수행하는지는 별도 운영 evidence로
확인한다.
Sentry uploader step의 성공은 실제 Native event의 OTA JavaScript symbolication 증거와 구분한다.

## Native에서 channel 전환

Native는 `Updates.channel`을 현재 channel source로 읽고 `expo-updates` persistent `expo-channel-name` header를
사용한다. 별도 client-local channel 값은 저장하지 않는다. 다른 channel은 호환 signed update 확인·download가
성공한 뒤에만 login 삭제와 reload를 수행하며, 취소·현재 값·404·검증 실패에서는 원래 channel과
last-known-good 또는 embedded fallback을 유지한다. Native code·module·SDK·permission 변경은 새 Store
binary로 전달한다.

## 다운로드 완료 로컬 알림 확인

Native 기기에서 새 OTA 다운로드가 완료되면, 앱의 `ON_LOAD` 확인으로 관찰된 완료에 따라 기존 OS 알림 권한과
foreground 알림 표시 동작을 사용해 `업데이트가 준비되었어요.` / `누르면 앱을 재시작해 적용합니다.` 로컬 OS 알림을
표시한다. 이는 publish 완료 알림이 아니고 앱이 종료된 동안의 다운로드를 보장하지 않는다. 알림을 누르면 대기
중인 update를 바로 적용하도록 앱이 재시작되며 현재 작업이 중단될 수 있다.

Android와 iOS의 호환 Store binary에서 기기별로 확인하고, 기존 OS 권한이 허용된 상태에서는 다운로드 후 알림이
표시되고 탭 뒤 OTA bundle이 적용되는지 기록한다. 기존 OS 알림 설정이 차단된 경우에는 추가 권한 요청 없이 그
설정을 따르는지 확인한다. 이미 적용된 update 또는 일치하는 대기 update가 없는 오래된 알림을 눌렀을 때 추가
재시작이나 social navigation 없이 처리되는지도 확인한다. 로컬 알림은 canonical Notification 목록이나 unread
count를 만들지 않는다. 이 확인은 workflow publish 성공과 별개의 Native device evidence다.

## 사전 조건과 credential 경계

- 두 caller workflow는 `main`에서 source를 선택하고, Deploy Dev는 성공한 Docker Build의
  `workflow_run.head_sha`를 사용한다.
- Production Release는 기존 `canonical_preflight`가 확인한 SHA와 image digest를 사용한다.
- Publisher reusable workflow는 `EXPO_OTA_PUBLIC_BASE_URL`, `EXPO_OTA_R2_BUCKET`,
  `CLOUDFLARE_ACCOUNT_ID`와 R2 credential을 검증한다.
- reusable publisher는 GitHub OIDC로 Vault에서 R2 credential을 읽고, caller가 전달한
  `signing_private_key`를 publisher input으로 사용한다. Signing key와 R2 credential을
  export artifact, client bundle 또는 job output으로 운반하지 않는다.
- Signing private key는 Vault 원본과 Kosmo repository secret
  `EXPO_OTA_SIGNING_PRIVATE_KEY`에 함께 보관하며, 두 값은 rotation 때 동기화한다. Secret
  값의 등록과 실제 publisher 실행 결과는 별도 운영 evidence로 확인한다.
- `keyid`는 현재 기본값 `2026-09`이며 publisher에 등록된 identifier여야 한다.

## Signing key와 certificate rotation

현재 key registration은 Vault KV v2
`secret/data/expo-ota/signing/kosmo-native/2026-09`의 `private_key` version 1이다. Public
certificate source는 [`apps/app/certs/certificate.pem`](../../apps/app/certs/certificate.pem)이며,
기록된 certificate validity는 2026-09-10부터 2027-09-10까지(KST)다. 첫 rotation 예정일은
2027-03-10이다. 동일한 signing private key는 Kosmo repository secret
`EXPO_OTA_SIGNING_PRIVATE_KEY`에도 동기화해 deploy caller가 사용한다. 최초 등록은
2026-09-10 10:06:24 UTC에 완료했다. Vault version 1 키의 공개키와 bundled certificate의
일치를 확인한 뒤 GitHub에 전달했으며, 등록 결과는 secret 이름과 `updatedAt`으로 확인했다.
GitHub에 저장된 값의 재조회나 실제 OTA 발행 검증을 수행한 것은 아니다.

Rotation은 새 certificate, 증가한 수동 runtime generation과 새 Android/iOS Store binary를 함께 기록하는
명시적 전환이다. Vault 값과 Kosmo repository secret을 함께 갱신하고, 새 keyid를 publisher에
등록하고 public certificate를 새 binary에 bundle한 뒤 새 runtime의 dev publish 결과와 device
evidence를 완료한다. 기존 runtime은
기존 bundled certificate를 계속 사용하며 기존 binary에 새 certificate를 주입하거나 dual
trust를 추가하지 않는다.

## Evidence checklist

자동 release 완료를 기록할 때 workflow 로그와 publisher 결과에서 다음 값을 확인한다.

- workflow run ID, caller workflow ref와 source SHA
- project, platform, OTA channel, 수동 runtime generation(`runtimeVersion`, 현재 `0.4`)과 keyid
- platform별 90일 GitHub Actions export artifact 이름, `.map` 포함 여부와 repository reader 접근 경계
- Sentry uploader 결과와 bare SHA `SENTRY_RELEASE`
- Publisher upload allowlist가 `.map` 파일을 제외하고 R2에 기록하지 않는 결과
- publisher의 R2 upload SHA-256 검증 결과와 publish job 결과
- production release의 Environment 승인과 동일한 source SHA

Android는 PROD-886 Google Play Alpha, iOS는 PROD-876 TestFlight seed path에서 Store binary와
device update/rejection/offline evidence를 별도로 검증한다.
