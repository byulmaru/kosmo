# Kosmo universal app

Expo Router, React Native, React Native Web, and Relay power the same iOS, Android, and web client.

## Development

```sh
pnpm --filter @kosmo/app dev
pnpm --filter @kosmo/app ios
pnpm --filter @kosmo/app android
pnpm --filter @kosmo/app web
```

공개 client 설정은 [`src/config/public.ts`](src/config/public.ts)의 공용 설정과 `dev`·`prod` 채널별 값으로 관리한다. OIDC issuer·shared OIDC client ID·browser Sentry DSN은 공용값으로, API·Web origin은 채널별 값으로 둔다. PostHog는 `prod` 채널에서만 활성화한다. Native는 local development에서 `dev`, release binary에서 `prod` 채널을 선택하고, Web은 same-origin BFF가 제공하는 채널을 선택한다. Browser builds keep same-origin `/login` and `/graphql` through `@kosmo/web`.

로컬에서 `pnpm --filter @kosmo/app web`을 직접 실행할 때는 `public/channel.js`가 `dev` 채널을 제공합니다.

Native 공개 설정은 선택된 채널의 API origin, OIDC issuer와 shared OIDC client ID를 사용한다. API는 server-held OIDC client secret으로 Native authorization code를 교환하며, secret은 Native bundle이나 request에 포함하지 않는다. SecureStore sessions are bound to those values and are discarded instead of being sent after a configuration change.

Native OIDC uses Expo AuthSession with the `kosmo://login/callback` redirect. Register that exact URI with the provider and test login in a development or standalone build; Expo Go cannot use the custom callback scheme for this flow.

After a successful callback, native login sends only the authorization code, PKCE verifier, and exact redirect URI to the API origin's `/graphql` `exchangeNativeOidcSession` mutation. It does not send raw OIDC tokens.

Native projects are generated with `expo prebuild --clean`; they are not source-of-truth files.

Store rating uses an optional native module; see [OTA compatibility](../../docs/operations/expo-ota.md) for existing binaries.

### iOS build tools

Use Ruby 3.4 (the CI version) and the CocoaPods 1.17.0 version locked in `Gemfile.lock` via `bundle exec pod install`. macOS's system Ruby is not the CI toolchain. Run `xcodebuild -version` and `swift --version` when reporting a native build failure: the iOS CI jobs run on the `xcode-27` runner label, which provides the Xcode 27 image but does not pin an exact Xcode 27 version.

Expo SDK 58 locks `expo-modules-jsi` to 58.0.23. SDK 56에서 확인: `expo-modules-jsi` 56.0.14가 관측된 Xcode 27 / Swift 6.4 컴파일 실패에 필요한 [explicit C setter pointer fix](https://github.com/expo/expo/pull/46736)를 포함했다. 58.0.23 잠금에 같은 수정이 들어 있는지는 설치된 소스에서 확인하지 못했다. Install with `pnpm install --frozen-lockfile`; do not patch generated iOS files or `node_modules` to apply that fix.

The local `withIosResourceBundleDeploymentTarget` config plugin raises explicitly lower Pod resource bundle deployment targets to the Expo SDK 58 minimum, iOS 16.4 (`Expo.podspec` in Expo 58.0.26 `platforms`). Xcode 27 rejects the old iOS 12–13 targets left by some Pods; the app's deployment target alone does not update those resource bundles. Higher, inherited, and unset values remain unchanged.

Run its focused regression check with `pnpm --filter @kosmo/app test:config-plugins` (Ruby must be on `PATH`, or set `KOSMO_RUBY`). The app's `test` command also runs it in CI. It executes the generated Podfile hook and checks repeat application and target preservation.

SDK 56에서 확인: 재현 가능한 SDK 56 clean project에는 `pnpm --filter @kosmo/app exec expo prebuild --clean --platform ios --template expo-template-bare-minimum@56.0.36`처럼 맞는 템플릿을 지정했다. 설치된 Expo 56.0.14 tarball의 번들 템플릿은 SDK 57을 가리켰으므로 암묵적 템플릿은 같은 검증 기준을 주지 않았다. SDK 58에 맞는 템플릿 버전은 설치 소스에서 확인하지 못했다.

A normal iOS prebuild also requires `KOSMO_IOS_GOOGLE_SERVICES_FILE` to point to the Firebase plist. A build that temporarily excludes Firebase only validates that reduced configuration, not the production app. SDK 56에서 확인: 성공한 2026-09-22 [Release/device CI build](https://github.com/byulmaru/kosmo/actions/runs/35740298451/job/106787998544) used Xcode 26.6; it does not establish Xcode 27 Debug/simulator compatibility.

SDK 56에서 확인: 2026-09-27에 Firebase 제외 구성이 clean SDK 56 prebuild and Debug simulator build with Xcode 27.0 (27A266a), Swift 6.4, and CocoaPods 1.17.0 running on Homebrew Ruby 4.0.6. The separate QA app installed and launched on iOS 26.5 without a command-line deployment-target override. This does not verify the Firebase-enabled app, Release/device build, UI behavior, or the CI Ruby 3.4 toolchain.

## Android Google Play internal and closed testing (Alpha)

`Native Store Distribution`의 Android job은 `main`에서 수동 실행하는 protected workflow의 일부다. 필수 `platform` 선택 입력의 옵션은 `both`(기본값), `ios`, `android`다. `both`는 Android와 iOS job을 함께 시작하고, `ios` 또는 `android`는 선택한 job만 시작한다. 선택하지 않은 job은 실행되지 않으며, 두 job이 함께 시작되면 서로 독립적으로 실행된다. 매 dispatch에는 필수 `app_version` 문자열 입력으로 이번 배포의 marketing version(예: `0.4.6`)을 지정한다. 매 실행마다 clean CNG Android project를 만들고, Fastlane이 upload key로 서명한 Release AAB를 한 번 빌드·업로드한 뒤 첫 Play edit에서 반환된 versionCode를 Google Play internal track에 지정하고 commit한다. 이어서 새 Play edit에서 같은 versionCode를 closed testing의 Alpha track에 지정하고 commit한다. Play가 package name, versionCode, upload certificate를 검증한다. Android `versionCode`는 고정 기준값 `210579434`에 GitHub Actions `run_number`를 더해 workflow가 자동 계산하므로 새 workflow run마다 증가하고, 같은 run의 재실행에서는 같은 값을 유지한다. 결과는 양의 정수이며 Android signed 32-bit 범위 안에 있다. 이미 업로드에 성공한 run을 재실행하면 같은 versionCode를 다시 사용하므로 새 AAB를 업로드할 수 없다. 새 versionCode가 필요하면 새 workflow run을 시작한다. Play API를 미리 조회하거나 장기 credential을 저장하지 않는다.

이 앱의 Play app, Google 관리 Play App Signing, upload key는 이미 설정되어 있다. workflow는 새 AAB를 한 번 업로드하고, 첫 Play edit에서 반환된 versionCode를 Internal track에 지정해 commit한 뒤 새 edit에서 같은 versionCode를 Alpha track의 release에 지정해 commit한다. `release_status` 입력은 두 track에 같은 값으로 적용된다. `draft`는 두 track에 출시 초안을 저장하며 테스터에게 자동 제공하지 않는다. `completed`는 두 track의 출시를 요청하며 앱·트랙 상태에 따라 commit이 거부될 수 있다. 내부 테스트 출시와 Alpha 심사·제출은 별도 절차다. Play Console에서 다음 Internal/Alpha 설정과 CI 자산을 확인한다.

1. internal testing track의 tester 목록을 유지하고, closed testing의 Alpha track에 Doply tester 목록을 연결하며 출시 국가/지역에 대한민국을 포함한다.
2. [Terraform outputs](../terraform/README.md)의 `android_play_service_account` service account를 Play Console Users and permissions에 추가하고 `Release apps to testing tracks` 권한만 부여한다.
3. 기존 승인형 `prod` GitHub Environment에 다음 non-secret variable만 넣는다. 새 Environment는 만들지 않는다.

| 이름                             | 종류     | 값                                                              |
| -------------------------------- | -------- | --------------------------------------------------------------- |
| `GCP_SERVICE_ACCOUNT`            | variable | `terraform output -raw android_play_service_account`            |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | variable | `terraform output -raw android_play_workload_identity_provider` |
| `ANDROID_RELEASE_KEY_ALIAS`      | variable | upload key 생성 시 사용한 alias                                 |

4. upload keystore와 두 password는 GitHub에 저장하지 않고 Vault에 저장한다. 운영자가 Vault CLI/UI에서 사용하는 KV v2 logical path는 `secret/kosmo/prod/android-play`다. Workflow와 Vault ACL policy에서 사용하는 KV v2 API path는 `secret/data/kosmo/prod/android-play`이며, `/data/`는 CLI/UI logical path에 포함하지 않는다. 다음 field를 만들고, `kosmo-native-store-distribution` GitHub OIDC role이 이 API path를 읽도록 한다.

| Field                             | 값                                 |
| --------------------------------- | ---------------------------------- |
| `ANDROID_RELEASE_KEYSTORE_BASE64` | 줄바꿈 없는 upload keystore base64 |
| `ANDROID_RELEASE_STORE_PASSWORD`  | upload keystore password           |
| `ANDROID_RELEASE_KEY_PASSWORD`    | upload key password                |

`Native Store Distribution`의 Android job은 조직 수준 `VAULT_ADDR`와 `VAULT_GITHUB_ACTIONS_AUDIENCE`, 저장소 수준 `TAILSCALE_OAUTH_CLIENT_ID`와 `TAILSCALE_AUDIENCE`를 사용한다. Vault tailnet에 접속한 뒤 GitHub OIDC JWT로 `kosmo-native-store-distribution` role을 인증하고 실행 중에만 서명 값을 읽는다. Vault role과 policy는 `prod` Environment의 이 workflow만 해당 경로를 읽도록 제한해야 한다.

Internal track 변경은 먼저 별도 Play edit에서 commit되고, Alpha track 변경은 새 edit에서 같은 versionCode로 뒤이어 commit된다. Alpha commit이 실패해도 이미 commit된 Internal 변경은 남는다. 업로드가 반환한 versionCode를 두 track에 지정하므로 promote로 원본 track을 비활성화하지 않는다.

upload key 예시는 다음과 같다. password는 명령행이나 저장소에 넣지 말고 `keytool` prompt에서 입력한다.

```sh
umask 077
keytool -genkeypair -v \
  -keystore kosmo-android-upload.jks \
  -storetype JKS \
  -alias kosmo-upload \
  -keyalg RSA \
  -keysize 4096 \
  -validity 10000
keytool -list -v -keystore kosmo-android-upload.jks
base64 < kosmo-android-upload.jks | tr -d '\n'
```

base64 결과와 password는 shell history, 저장소, GitHub 로그에 남기지 말고 위 Vault field에만 기록한다. upload key를 바꿀 때는 Vault field만 교체하지 말고 Play Console의 upload key reset 절차를 먼저 완료한다. 실제 Play Store 설치·업데이트·실기기 launch와 native login/GraphQL 검증은 PROD-287의 책임이며, 이 workflow는 공개 client 설정을 주입하지 않는다.

## iOS App Store Connect upload

`Native Store Distribution`의 iOS job은 iOS의 유일한 native 배포 채널이다. `main`에서 수동 실행하는 protected workflow에서 `platform`이 `both`(기본값) 또는 `ios`일 때 시작한다. 필수 `app_version` 문자열 입력으로 이번 배포의 marketing version(예: `0.4.6`)을 지정하며, iOS `buildNumber`는 GitHub Actions run ID와 attempt로 자동 생성한다. 기존 `prod` GitHub Environment의 승인을 거쳐 clean Expo CNG iOS project를 만들고, App Store 배포용 profile과 Apple Distribution certificate로 서명한 archive를 검증·업로드한다. 네이티브 모듈 변경이 없는 업데이트는 OTA로 배포한다. 앱은 `expo-secure-store`의 Keychain 저장소를 사용하지만 현재 비면제 암호화를 사용하지 않으므로 `ios.config.usesNonExemptEncryption`을 `false`로 설정한다. 이후 별도 암호화 기능이나 암호화 라이브러리를 추가하면 이 판단과 App Store Connect 수출 규정 응답을 다시 검토해야 한다.

### One-time administrator setup

첫 실행 전에 브라우저에서 다음 순서로 Apple Developer와 App Store Connect를 준비한다.

1. Apple Developer의 Certificates, Identifiers & Profiles에서 팀의 App ID/Bundle ID `moe.kos`를 확인하거나 만든다.
2. App Store Connect의 Apps에서 `moe.kos` 앱 레코드를 확인하거나 만들고 Bundle ID를 `moe.kos`로 연결한다. 계약 동의나 세금·은행 정보가 미완료라면 Account Holder가 먼저 처리한다.
3. Apple Developer에서 Apple Distribution certificate를 만들고, 관리자 장비에서 서명된 `.p12`와 password를 준비한다.
4. 같은 App ID에 대한 App Store 배포용 provisioning profile을 만든 뒤 다운로드한다. Ad Hoc profile은 사용하지 않는다. workflow가 profile에서 Team ID를 추출하므로 `APPLE_DEVELOPER_TEAM_ID` GitHub variable은 추가하지 않는다.
5. App Store Connect의 Users and Access → Integrations → App Store Connect API → Team Keys에서 App Manager 권한의 Team API key를 만든다. P8 파일은 생성 시 한 번만 다운로드할 수 있으므로 즉시 Vault에 넣고, 저장소·로그·artifact에는 남기지 않는다.
6. 앱의 TestFlight → Internal Testing에서 정확히 `Internal Testers` group을 만들고 `Enable automatic distribution`을 끈 manual distribution group으로 설정한 뒤, 해당 그룹에 App Store Connect 사용자 tester를 추가한다. workflow가 build를 이 그룹에 명시적으로 할당하므로 자동 배포 group으로 설정하지 않는다. 외부 tester나 Firebase group은 이 workflow의 대상이 아니다.

Kubernetes의 `kosmo-native-store-distribution` role과 read-only policy가 적용된 뒤, Vault 관리자 UI/CLI에서 다음 six fields를 KV v2 logical path `secret/kosmo/prod/ios-signing`에 기록한다. workflow와 ACL이 사용하는 API path는 `secret/data/kosmo/prod/ios-signing`이며, `/data/`는 UI/CLI logical path에 쓰지 않는다.

| Field                                       | 값                                |
| ------------------------------------------- | --------------------------------- |
| `IOS_DISTRIBUTION_CERTIFICATE_BASE64`       | password로 보호한 `.p12`의 base64 |
| `IOS_DISTRIBUTION_CERTIFICATE_PASSWORD`     | 해당 `.p12` password              |
| `IOS_APP_STORE_PROVISIONING_PROFILE_BASE64` | App Store profile의 base64        |
| `APPLE_API_KEY_ID`                          | App Store Connect Team API key ID |
| `APPLE_API_ISSUER_ID`                       | App Store Connect API issuer ID   |
| `APPLE_API_KEY_P8_BASE64`                   | Team API key `.p8` 파일의 base64  |

GitHub Actions에서는 새 environment를 만들지 않고 기존 `prod`를 사용한다. `VAULT_ADDR`와 `VAULT_GITHUB_ACTIONS_AUDIENCE`는 organization variable, `TAILSCALE_OAUTH_CLIENT_ID`와 `TAILSCALE_AUDIENCE`는 repository variable로 둔다. iOS signing 값과 API key는 GitHub variable/secret이 아니라 Vault에서 job 실행 중에만 읽는다.

### First upload and verification

새 unified workflow를 최초 실행하기 전 Kosmo GCP WIF provider의 exact `workflow_ref`와 Kubernetes의 Android/iOS Vault role·policy가 `.github/workflows/native-store-distribution.yml` 경로를 허용하도록 각각 적용되어야 하며, 실제 apply와 live JWT allow/deny는 별도 운영 gate에서 확인한다.

`main`에서 `Native Store Distribution` workflow를 dispatch할 때 `platform`을 `both`(기본값), `ios`, `android` 중에서 선택한다. 스토어 배포의 marketing version은 필수 `app_version` 입력으로 지정한다(예: `0.4.6`). 입력이 없는 local·web·OTA config는 개발용 기본값 `0.0.0`을 사용하며, 이 값은 store release에 사용하지 않는다. OTA 호환성 version은 별도 `runtimeVersion` 설정을 따른다. Workflow가 Android `versionCode`와 iOS `buildNumber`를 자동 생성한다. `ios` 또는 `android`를 고르면 해당 job만 시작하고, 시작한 job의 `prod` deployment를 승인한다. 첫 실행 전에 위의 Apple 계약·앱 레코드·서명 자산·App Manager API key·`Internal Testers` group과 Vault six fields가 준비되어 있어야 한다. 수출 규정 응답은 현재 설정(`ios.config.usesNonExemptEncryption: false`)에 맞춰 비면제 암호화를 사용하지 않는 것으로 확인한다. workflow의 iOS job은 bundle ID, profile의 Team ID, certificate, version/build metadata를 확인한 뒤 signed IPA 하나만 App Store Connect에 업로드하고, Actions summary에 revision, version/build, processing 상태와 `Internal Testers` group 결과를 남긴다. Android job과 iOS job은 서로 독립적이므로 함께 시작된 경우 한쪽 실패가 다른 쪽을 취소하지 않는다. App Store Connect에서 업로드한 build가 Processing을 끝내고 TestFlight 내부 그룹에 배포되는지 확인한다.

현재 확인되지 않은 운영 게이트는 live workflow JWT에 대한 Vault role/policy의 allow/deny와 첫 upload, App Store Connect processing/group assignment 결과다. 이 문서와 코드만으로 해당 게이트가 완료됐다고 간주하지 않는다.

### Rotation and revoke

새 certificate/profile/API key를 준비한 뒤 해당 Vault field만 교체하고 TestFlight upload와 processing을 확인한 다음 이전 asset을 revoke한다. API key는 수정할 수 없으므로 새 App Manager Team key를 만들고 세 ID/P8 field를 함께 교체한다. 노출이 의심되면 확인을 기다리지 말고 이전 API key와 certificate를 Apple에서 revoke하고, 필요하면 `kosmo-native-store-distribution` role/policy를 검토된 Terraform 변경으로 비활성화한다.

## APNs credential custody and operation

APNs Auth Key는 App Store Connect API key와 별도의 운영 자산이다. Vault KV v2 logical path는 `secret/kosmo/prod/apns`이고, Vault API와 policy에서 사용하는 path는 `secret/data/kosmo/prod/apns`다. 다음 field를 운영자가 수동으로 population한다.

| Field                     | 값                               |
| ------------------------- | -------------------------------- |
| `APNS_AUTH_KEY_P8_BASE64` | Apple APNs Auth Key `.p8` base64 |
| `APNS_KEY_ID`             | Apple Developer APNs Key ID      |
| `APNS_TEAM_ID`            | Apple Developer Team ID          |

이 field는 `secret/kosmo/prod/ios-signing`의 `APPLE_API_KEY_ID`, `APPLE_API_ISSUER_ID`, `APPLE_API_KEY_P8_BASE64`와 섞지 않는다. 현재 Native Store workflow, build environment, VSO와 앱 runtime은 `secret/kosmo/prod/apns`를 읽지 않는다. APNs 값은 Terraform state/output, repository, build artifact, 일반 log 또는 client bundle에 기록하지 않는다.

운영자는 Apple Developer에서 APNs Auth Key를 만든 뒤 위 Vault field를 수동으로 채우고, Firebase Console의 iOS Cloud Messaging 설정에 같은 `.p8`, Key ID와 Team ID를 수동으로 업로드한다. 이 절차는 workflow 자동화나 Vault consumer 생성으로 대체하지 않는다. Apple App ID의 Push Notifications capability, `aps-environment` entitlement와 해당 provisioning profile을 설정한 뒤, signed Android·iOS 기기에서 FCM부터 APNs를 거쳐 OS 알림이 실제로 도착하는 것을 확인해야 APNs 연동을 완료한 것으로 본다.

Credential을 교체할 때는 새 key를 준비하고 Vault와 Firebase Console에 반영한 뒤 signed-device delivery를 확인할 때까지 이전 credential을 유지한다. 새 credential의 도착이 확인된 후에만 이전 key를 revoke하고 이전 값을 제거한다.

## Validation

```sh
pnpm --filter @kosmo/app check
pnpm --filter @kosmo/app test:unit
pnpm --filter @kosmo/app export:web
pnpm --filter @kosmo/app build-storybook
pnpm --filter @kosmo/app test:storybook
```

The workspace enforces a seven-day `minimumReleaseAge`. Until the latest Expo SDK 58 patch releases age into that window, the dependency-version recommendation is checked separately from the other Expo Doctor diagnostics:

```sh
cd apps/app
pnpm dlx expo-doctor@1.20.0 .
EXPO_DOCTOR_SKIP_DEPENDENCY_VERSION_CHECK=1 pnpm dlx expo-doctor@1.20.0 .
```

Run the unfiltered check first and verify that only age-window package recommendations remain before using the qualified command. Do not bypass the workspace age policy to silence the recommendation. Upgrade the Expo patch set together after pnpm accepts it, then return to the unfiltered check.
