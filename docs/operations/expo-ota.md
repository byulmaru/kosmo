# Expo OTA 운영

Native module, SDK, entitlement, permission 또는 그 밖의 native
설정이 바뀐 release는 OTA가 아니라 새 Store binary 경로를 사용한다.

`runtimeVersion`은 자동 계산이 아닌 수동 호환성 세대다.
JavaScript/assets-only OTA는 현재 세대를 유지한다. Native compatibility가 바뀌면 세대를 증가시키고
새 Android/iOS Store binary를 만든 뒤 그 세대에 호환되는 OTA만 publish한다. 새 binary와 증가한 세대
없이 호환되지 않는 OTA를 publish하지 않는다.

`expo-store-review`는 현재 `0.4` 런타임을 유지하는 선택적 native module이다. 새 Store binary에
module이 포함되며, 기존 module 미포함 `0.4` binary도 같은 JavaScript OTA를 받을 수 있지만 module이
없으면 rating 요청을 건너뛴다. OTA만으로 native module을 설치하거나 rating 기능을 활성화하지 않는다.

`expo-localization`도 `0.8` 런타임을 유지하는 선택적 native module이다. 새 Store binary에 module이 포함되며,
module 미포함 `0.8` binary가 같은 JavaScript OTA를 받으면 `apps/app/src/i18n/deviceLocales.ts`가 호출 때
지연 로드하고, 실패하면 Hermes 기본 `Intl` locale로 기기 언어를 대신한다. 앱이 시작 때 던지지 않는다. 새로
추가하는 native module은 이 경로처럼 module이 없어도 초기화되는 경계를 갖추지 못하면 세대를 올린다.

`expo-image`는 `0.8` 런타임을 유지하는 선택적 native module이다. 새 Store binary에 module이 포함되며, native 코드는
`apps/app/src/lib/RemoteImage.tsx`로만 불러온다. module 미포함 `0.8` binary가 같은 JavaScript OTA를 받으면
react-native `Image`로 그리고, 앱이 시작 때 던지지 않는다. `expo-image` 값 import는 이 wrapper 밖에서 lint가 막는다.
`0.8` 미포함 binary를 더 지원하지 않게 되면 세대를 올리고 wrapper를 제거한다.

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
| runtimeVersion | 수동 호환성 세대                         |
| keyid          | 등록된 signing key identifier            |

Publisher와 delivery의 existing tuple object path는 다음 형태를 유지한다.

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

Missing protocol header, `windows` platform, unsafe runtime/path, nested project path, safe but missing
`example-project`/`staging` tuple은 404였고 synthetic response는 없었다. Query를 붙인 probe는 body만
동일한 200이었지만 기존 edge 동작으로 Expo protocol/SFV header가 없어 query 없는 고정 Native URL만
이번 지원 계약으로 취급한다.

## 자동 release 경로

Production Release의 기존 `prod` Environment 승인과 canonical Docker Build 확인이
OTA 호출에 선행한다. OTA에 별도의 두 번째 production approval을 두지 않는다.

Export GitHub Actions artifact에는 `sourcesContent`가 든 외부 source map
`.map` 파일을 포함한 원본 Expo export가 그대로 들어가며, 별도 helper나 단계가 map을 제거하거나 bundle의
`sourceMappingURL`을 지우지 않는다. Repository read access가 있는 signed-in 사용자는 이 artifact를
다운로드할 수 있다.

Publisher는 Expo `metadata.json`이 선택한 bundle과 asset만 R2 upload allowlist에 넣으므로 `.map` 파일은 R2에 기록되지 않는다.

Sentry upload 실패는 해당 export job을 실패시켜 그 platform의 OTA publish를 막는다.
이미 성공한 Argo/server 배포는 영향을 받지 않는다.

Static host가 실제로 응답하는지와 Store binary가 device에서 update, rejection, offline fallback을
수행하는지는 별도 운영 evidence로 확인한다.
Sentry uploader step의 성공은 실제 Native event의 OTA JavaScript symbolication 증거와 구분한다.

## 업데이트 적용 시점

Native 앱은 새로 켤 때 update를 확인하고, [`app.config.ts`](../../apps/app/app.config.ts)의
`updates.fallbackToCacheTimeout`까지 시작 화면에서 다운로드를 기다린다. 그 안에 받으면 이번 실행에
적용하고, 넘기면 기기에 있는 bundle로 시작한 뒤 계속 받아 다음 실행에 적용한다. 앱이 살아 있는 채
background에서 돌아오면 확인도 적용도 하지 않는다. 다운로드 완료를 알리거나 받은 update를 적용하려고 실행 중인
앱을 재시작하지 않으며, 강제 적용 경로는 없다.

대기 시간은 native 설정이라 이 값이 포함된 Store binary부터 적용된다. 그 전 binary가 같은 JavaScript OTA를
받으면 기다리지 않고 시작하고, 받은 update는 다음 실행에 적용한다.

Android와 iOS의 호환 Store binary에서 빠른 network의 첫 실행 적용, 느린 network의 시작 지연 상한과 다음 실행
적용, offline 시작을 기기별로 확인해 기록한다. 이 확인은 workflow publish 성공과 별개의 Native device
evidence다.

## 사전 조건과 credential 경계

- reusable publisher는 GitHub OIDC로 Vault에서 R2 credential을 읽고, caller가 전달한
  `signing_private_key`를 publisher input으로 사용한다. Signing key와 R2 credential을
  export artifact, client bundle 또는 job output으로 운반하지 않는다.
- Signing private key는 Vault 원본과 Kosmo repository secret
  `EXPO_OTA_SIGNING_PRIVATE_KEY`에 함께 보관하며, 두 값은 rotation 때 동기화한다. Secret
  값의 등록과 실제 publisher 실행 결과는 별도 운영 evidence로 확인한다.
- `keyid`는 publisher에 등록된 identifier여야 한다.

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
- project, platform, OTA channel, 수동 runtime generation(`runtimeVersion`)과 keyid
- platform별 90일 GitHub Actions export artifact 이름, `.map` 포함 여부와 repository reader 접근 경계
- Sentry uploader 결과와 bare SHA `SENTRY_RELEASE`
- Publisher upload allowlist가 `.map` 파일을 제외하고 R2에 기록하지 않는 결과
- publisher의 R2 upload SHA-256 검증 결과와 publish job 결과
- production release의 Environment 승인과 동일한 source SHA

Android는 PROD-886 Google Play Alpha, iOS는 PROD-876 TestFlight seed path에서 Store binary와
device update/rejection/offline evidence를 별도로 검증한다.
