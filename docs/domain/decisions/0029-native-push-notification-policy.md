# ADR 0029: Native Push Notification Policy

## 상태

Accepted — PROD-875 요구사항 정리에서 사용자가 권한 요청 흐름, 현재 Push 대상 범위, 잠금 화면 기본 표시와
본문 예외, foreground OS 배너, Account의 Profile 수신 범위, Push 탭의 cross-profile 처리, 다중 설치 fan-out,
Push 만료와 첫 릴리스의 in-app 설정 부재를 확정했다. PROD-912에서
사용자가 해제·로그아웃·무효화된 installation과 token의 즉시 삭제, 삭제 뒤 재등록의 신규 수신 시작
시각과 동일 Account의 재설치 중복 정리를 확정했다. 2026-09-29 사용자 승인으로 사전 안내 모달을 제거하고 앱
설정에서 OS 권한을 직접 요청하도록 변경했다. 2026-09-29 사용자 승인으로 Push 탭은 Push에 담긴 내부 앱 경로로
직접 이동하도록 변경했고, registration 이후 전달 경계는 best-effort로 정리했다.
2026-10-14 사용자 승인으로 PROD-1061의 Profile Notification Push title/body를 행위자와 수신 Profile의 이름·핸들, 행동
종류, Reaction 실제 emoji와 수신자가 조회 가능하고 sensitive 또는 Content Warning이 아닌 게시글 본문으로
공통 구성하며, 줄 수·줄바꿈·자름·접힘·펼침은 OS가 소유하도록 정렬했다. 묶인 알림은 후속 결정으로 남긴다.

2026-10-16 사용자의 승인으로 Profile Notification Push는 저장된 Recipient Account와 대상 Profile의
현재 Membership을 함께 확인하도록 정했다. 기존 경로, Profile 전환, payload privacy, Push 만료와 Provider의
전달·회수 경계는 변경하지 않는다.

2026-10-24 사용자 정정으로 로그인한 Native 앱에서 OS 권한이 미결정이면 권한을 요청하고, 이미 허용되거나
거부된 권한은 로그인 때 자동 재요청하지 않도록 갱신했다. 신규 설치는 최초 로그인 때 요청하며, 기존 설치도
다음 로그인된 앱 시작 때 권한이 미결정이면 요청한다. Guest·인증 중·Web에서는 요청하지 않는다.

2026-12-28 소유자 결정으로 첫 릴리스에 두지 않았던 in-app 설정을 추가했다. Account는 Profile과 알림 Type별로 Push를
끄고, 설치마다 Push 수신을 끌 수 있다.

## 날짜

2026-09-10

## 맥락

현재 Notification 도메인은 Profile 또는 Account를 Recipient로 하는 인앱 Notification의 생성, 조회와
읽음 상태를 소유한다. FCM native push transport, device token lifecycle과 OS 권한 요청은 기존
Notification 계약에 포함되어 있지 않다. PROD-875에서 FCM native push를 도입하고 PROD-912에서
installation token lifecycle을 고정하므로 앱 설정의 권한 처리와 token 동기화,
잠금 화면 기본 정보, Account의 Profile 수신 범위와 첫 릴리스의 preference 경계를 별도의 제품 계약으로
고정해야 한다.

## 결정

- 로그인한 Native 앱은 OS 알림 권한이 미결정이면 권한을 요청한다. 신규 설치에서는 최초 로그인 때 요청하며,
  기존 설치도 다음 로그인된 앱 시작 때 미결정이면 요청한다. Guest, 인증 진행 중, Web에서는 요청하지 않는다.
  이미 허용되거나 거부된 권한은 로그인 때 자동 재요청하지 않는다. 요청이 허용되면 FCM token을 즉시 동기화한다.
  알림 설정 화면의 Push action은 권한이 미결정이면 OS 권한 요청을 시작하고, 거부된 경우 OS 알림 설정을 연다. 권한을 허용한 로그인 세션은 로그인·앱 활성화와 token 갱신 때 FCM token을 동기화한다.
- Profile Notification Push의 title/body는 행위자와 수신 Profile의 이름·핸들, 행동 종류를 공통 정보로 구성한다.
  Reaction은 실제 Reaction emoji를 사용한다. Recipient가 조회할 수 있고 sensitive 또는 Content Warning이 아닌
  게시글 본문도 포함하며, 줄 수·줄바꿈·자름·접힘·펼침은 OS가 소유한다. 플랫폼별 별도 표시, 아바타, 수신자
  전용 행, Reaction 배지는 요구하지 않는다.
- Operational Notification은 저장된 운영 제목·선택적 운영 본문·운영 링크를 기존 Account target route 계약으로 전달한다.
- Follow와 FollowRequest처럼 게시글 본문이 없는 알림은 본문 미리보기를 생략한다.
- 공통 Notification 생성 처리는 도메인 행동의 Notification 생성 요청을 받아 기존 Notification 생성 규칙대로 저장한다. Notification이 저장되면 그
  Notification으로 기존 Push 전달을 시작하고 전달 시작이 접수될 때까지만 기다린다. Notification이 만들어지지
  않거나 생성이 실패하면 Push를 시작하지 않는다. Notification 저장이 확정된 뒤 Push 전달 시작이 실패해도 저장된
  Notification을 유지하며, Push 전달 시작만을 위해 Notification 생성 처리를 재시도하지 않는다.
- Push transport는 canonical Notification이 저장 성공한 결과를 받는 공통 전달 flow를 소유한다. 현재
  Notification runtime이 생성·제공하는 모든 알림은 이 flow에서 같은 수신 대상 fan-out, 권한·visibility 억제,
  preview privacy, 24시간 expiry, no-backlog, retry·dedup와 원본 실패 격리 계약을 적용한다. 현재 runtime의
  유형 범위는 이 계약의 검증 inventory이지 닫힌 type whitelist가 아니다.
- 향후 canonical Notification type도 해당 도메인 owner가 생성 권한·source semantics·유형별 표시와 필요한
  target 정보를 공통 flow에 연결한 저장 성공 결과로 같은 공통 Push flow를 거치며, 새 type을 추가할 때 Push
  transport 전체나 생성 경로별 전달 lifecycle을 복제하지 않는다. 미래 generator 자체의 구현·통합은 이
  ADR에서 확정하지 않는다.
- 현재 Account는 자신이 Recipient Account이고 대상 Profile의 현재 Membership을 가진 Profile Notification의
  Push를 받는다. 각 Push에는 어느 대상 Profile의 알림인지 식별할 수 있는 정보가 포함되며, 선택한 Profile만을
  기준으로 Push 수신 범위를 줄이지 않는다.
- 현재 Account에 로그인되어 있고 OS 알림을 허용한 모든 앱 설치를 Push 대상으로 한다. 가장 최근 설치 하나만
  대상으로 선택하지 않는다.
- Profile Notification Push를 Provider에 보내기 직전에 최종 수신 자격을 확인한다. Recipient Account가 Active이고,
  해당 installation과 등록 당시 연결된 Session이 기존 lifecycle 조건을 충족하며, Account가 대상 Profile의 현재
  Membership을 가지고, 기존 알림 privacy와 24시간 만료 조건을 통과해야 전송을 시도한다. 어느 조건이든 충족하지
  않으면 전송 시도를 생략한다. Operational Notification은 Account 단독이므로 대상 Profile Membership 없이
  Recipient Account와 installation 조건을 따른다. Membership을 잃은 Account에 과거 Push를 재생하지 않는다.
  이 최종 점검은 상태 변경과 Provider 전달 사이의 취소나 Provider가 받은 Push의 회수를 보장하지 않는다.
- Active installation만 opaque FCM token을 보관한다. 최초 등록은 외부 installation ID를 받지 않고 서버가
  새 installation ID를 발급해 반환한다. 갱신은 반환된 installation ID와 인증된 현재 Account 소유권만 확인하며,
  알 수 없거나 삭제된 ID와 다른 Account 소유 ID는 installation 존재 여부를 노출하지 않는 동일한
  권한 거부 오류로 실패한다. 명시적 해제는 반환된 installation ID와
  인증된 현재 Account 소유권만 확인해 해당 installation을 삭제하며, 알 수 없거나 삭제된 ID와 다른 Account 소유 ID는
  installation 존재 여부를 노출하지 않고 성공으로 멱등 완료한다. 등록 당시 연결된 Session은
  lifecycle association으로 유지하며 현재 인증 Session과 비교하거나 요청 Session으로 재바인딩하지 않는다.
  따라서 같은 Account의 다른 Session도 해당 installation을 관리할 수 있지만, 등록 당시 연결된 Session의 로그아웃·폐기와
  Account 삭제에 따른 기존 cleanup은 유지한다. Provider가 invalid 또는 unregistered 결과를 반환해도 Account,
  installation ID와 현재 token이 모두 일치하는 installation만 즉시 삭제한다. 늦게 도착한 이전 token 결과는 갱신된 현재 token을
  삭제하지 않는다.
- 이전 문서의 `현재 Account·Session` 일치 조건은 이 Account 소유권 및 lifecycle association 규칙으로 대체한다.
- 삭제된 installation을 다시 등록하면 서버가 새로 발급한 installation ID를 사용한다. 이전 ID는 재사용하지 않으며, 늦게
  도착한 이전 ID의 unregister가 새로 등록한 installation을 삭제하지 않는다. registration과 Notification 생성 시각의
  엄격한 cut-off나 epoch recovery는 요구하지 않으며, 신규 수신은 일반 전달 flow에서 best-effort로 시작한다.
  이미 생성된 unread Notification을 별도 backlog로 재생하지 않는다.
- 같은 Account가 새 registration으로 현재 active token을 다시 등록하면 기존 중복 installation을 새 등록과 함께
  원자적으로 삭제하고 새 installation ID로 등록한다. 다른 Account가 소유한 active token은 삭제하거나
  탈취하지 않고 등록을 거부한다.
- Profile과 알림 Type별 Push 수신은 [Notification Preference](../objects/notification-preference.md)를 따르며, 전달
  직전에 현재 값을 확인한다. 기존 Notification의 Mute·Block·visibility 억제 정책도 Push에 그대로 적용한다.
- 이 기기의 Push 수신을 끄면 해당 installation을 해제하고, 다시 켤 때까지 로그인, 앱 활성화, token 갱신으로
  재등록하지 않는다. 이 선택은 기기에만 저장하며 다른 설치에는 영향을 주지 않는다. 해제에 실패하면 켜진 상태를
  유지한다. OS 또는 브라우저의 권한을 새로 허용하면 이 선택도 켜짐으로 돌아간다.
- Profile Notification Push에 포함하는 게시글 본문은 Recipient가 조회할 수 있고 sensitive 또는 Content Warning이
  아닌 경우에만 허용한다. 이 예외는 본문에만 적용하며, 발신자·행동 종류·Recipient Profile 식별은 유지한다.
- 앱이 foreground인 경우에도 OS 알림 배너를 표시한다. 별도의 custom in-app Push banner를 추가하지
  않는다.
- Profile Notification Push는 Notification ID, 수신 Profile ID, 내부 앱 경로를
  route data로 제공한다. Push를 탭하면 native client가 내부 앱 경로가 현재 Profile 경로(하위 경로 포함)와
  `/follow-requests` 중 하나인지 검증한다. 경로가 없거나 유효하지 않으면 Profile을 전환하지 않고
  일반 알림 목록을 연다. 유효하면 현재 선택된 Profile이 수신 Profile과 다를 때 기존 Profile 전환 흐름에서
  현재 Account의 Profile membership를 확인해 전환한 뒤 그 경로로 직접 이동한다. Notification ID로 목적지를
  조회하지 않는다. 실제 목적지가 없거나 삭제됐거나 접근할 수 없는 경우는 해당 화면의 기존 처리를 따른다.
- Operational Notification Push는 저장된 운영 링크로 직접 이동한다. 내부 앱 경로는 앱에서 열고 HTTP(S) 외부 링크는
  브라우저에서 연다. 이 경로는 Profile을 전환하지 않는다. 안전한 내부 경로 또는 HTTP(S) 주소가 없으면 Profile을
  전환하지 않고 일반 알림 목록을 연다. 로그인되지 않은 상태에서 Push를 탭하면 원래 target을 버리고 일반 로그인
  흐름을 따르며, 로그인 뒤 Push target으로 자동 복귀하지 않는다. Push tap은 canonical Read State를 바꾸지 않는다.
- Notification 생성 시각부터 24시간이 지나면 해당 Push의 전달을 시도하지 않는다. 이 24시간은 최초
  Notification 생성 시각을 기준으로 하며, 재시도나 token refresh로 연장하거나 다시 시작하지 않는다. 이
  만료는 원래 인앱 Notification lifecycle을 변경하지 않는다.
- 최초 registration·새 device·OS 권한 허용 뒤 신규 Notification 전달은 일반 flow에서 best-effort로 시작한다.
  registration 시각과 Notification 생성 시각의 엄격한 cut-off는 요구하지 않으며, 이미 생성된 unread Notification을
  별도 backlog로 재생하지 않는다. OS 상태 변화의 정확한 감지 시점은 이 ADR에서 고정하지 않으며, client는
  관찰 가능한 OS 상태를 동기화한다.
- Notification이 현재 읽음 상태라는 이유만으로 Push 전송·재시도를 제외하거나 취소하지 않는다. 다른 표면에서
  읽어도 Push를 취소하지 않으며, 최초 Notification 생성 시각부터 24시간인 만료는 그대로 유지한다. Push
  전달 자체는 canonical read state를 변경하지 않는다.
- Provider의 accepted 응답은 기기 도착을 증명하지 않으며, Provider에 큐잉된 Push를 절대적으로 회수할 수
  있다는 보장도 없다. 이는 Provider·플랫폼의 관찰 가능한 경계다.
- 이 결정은 공통 Notification 생성 처리가 저장된 Notification을 기존 Push 전달에
  연결하고, Push flow가 이후 수신 대상 fan-out과 전달 lifecycle을 소유한다는 경계와 로그인 시 OS 권한 요청,
  앱 설정의 권한 상태별 동작, 현재 Push 대상 검증 범위, 공통 title/body 정보 구성과 본문 예외,
  foreground OS 배너, OS 설정 이동과 token 동기화,
  Profile 및 Operational target 처리, 다중 설치 fan-out, Push 만료와 read state 독립성을 고정한다.
  PROD-912가 소유하는 installation token의 저장·폐기 lifecycle은 위와 같이 정한다. Provider SDK,
  정확한 retry/backoff 정책과 route data 및 OS 표시용 title/body 밖의 provider payload는 이 ADR에서 정하지 않는다.

## Web Push 확장 · PROD-1215

- Web Push는 Web Push를 지원하는 Android·Desktop browser/PWA와 iOS/iPadOS 홈 화면 앱에서 제공한다. 지원 여부는
  OS, browser와 설치 방식이 지원하는 조건을 따른다.
- Web에서는 앱 시작이나 로그인 때 권한을 자동 요청하지 않는다. 사용자가 앱 설정의 알림 action을 직접 활성화할
  때만 OS 권한 요청을 시작한다. Foreground와 background 모두 OS 알림으로 표시하며 custom in-app Push banner는
  추가하지 않는다.
- Web Push도 위의 Recipient 자격과 현재 Profile membership 확인, 설치별 fan-out, visibility·Mute·Block 및
  preview privacy, no-backlog, Notification 생성 시각 기준 24시간 만료, read state 독립성을 따른다.
- Web Push target은 실제 browser notification click에서만 유래해야 하며, 임의 URL 입력으로 Profile을 선택하거나
  외부 주소를 열지 않는다.
- 탭한 target은 현재 인증 상태와 기존 route 규칙으로 검증한다. Guest는 target을 버리고 일반 로그인 흐름으로
  이동하며, 로그인 뒤 target으로 복귀하지 않는다. Social Push의 Recipient Profile이 현재 Profile과 다르면 현재
  Account의 membership를 확인하고 기존 Profile 전환을 거쳐 검증된 내부 경로를 연다. Operational Push는 Profile을
  전환하지 않고 기존 Account target 규칙에 따라 안전한 내부 경로나 HTTP(S) 외부 주소를 연다.
- Browser와 설치된 앱의 링크 열기는 OS·browser의 기본 동작을 따른다. Desktop은 새 탭을 열 수 있고 Android의
  설치 앱은 기존 앱을 재사용할 수 있다.

## 남은 결정

- OS가 소유하는 줄 수·줄바꿈·자름·접힘·펼침의 구체 규칙은 정하지 않는다.
- PROD-911이 소유하는 향후 Mention 생성·통합과 유형별 source·표시 계약. 해당 type이 canonical Notification으로
  저장되면 공통 Push flow를 사용하며, 미래 generator 자체 구현은 이 ADR 범위가 아니다.

## 문서 반영

- [Notification presentation](../../design/notifications.md#native-fcm-push-권한-요청과-잠금-화면-미리보기--prod-875)은
  앱 설정의 권한 처리, 알림 대상 범위, 잠금 화면과 foreground OS 표시를 정의한다.
- [Notification presentation](../../design/notifications.md)은 Web Push의 지원 플랫폼, 권한 요청과 OS 표시 범위를 정의한다.
- [Notification 객체](../objects/notification.md)는 Recipient와 인앱 Notification lifecycle을 계속 소유하며,
  native transport와 device token은 이 결정의 후속 구현 범위에서 별도로 다룬다.
