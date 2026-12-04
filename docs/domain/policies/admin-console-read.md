# Admin Console Read Policy

## 정의

Admin Console Read Policy는 durable 객체가 아니라 Tailscale 접근 제어를 통과한 Admin Console Viewer와
Account, Profile, Instance, Account-Profile Membership, Profile authored Post를 함께 소비해 운영자용 읽기 결과의 노출
필드를 결정하는 교차 객체 조회 정책이다. 이 정책은 Local Profile 기본 게시 공개 범위 변경과 Profile·원격 Instance
정지 및 해제를 허용한다. Admin Console Viewer의 Account 인증과 `Account.Operator` 권한은 별도 정책을 따른다.

## Admin Console Viewer

Admin Console Viewer는 Tailscale 접근 정책에 따라 Admin Console 진입이 허용된 요청 주체다. 애플리케이션은
별도의 app capability나 객체별 action을 계산하지 않는다. 진입이 허용된 Viewer는 이 정책의 읽기 projection과
Local Profile 기본 게시 공개 범위 변경, Profile·원격 Instance 정지 및 해제를 사용할 수 있다.

Tailscale proxy가 제공하는 login, display name과 같은 identity header는 현재 Viewer를 화면에 표시하기 위한
선택적 metadata일 뿐이며 애플리케이션 인가의 근거가 아니다.

- identity header가 없어도 Tailscale 접근 경계를 통과한 요청에는 읽기를 허용한다.
- identity header가 없으면 화면에는 `식별 정보 없는 Admin Console Viewer`로 표시한다.
- Tailscale identity를 표시할 때는 login과 display name만 사용하며 profile picture header는 사용하지 않는다.
- ingress 정규화에 실패한 identity metadata는 없는 것으로 취급하며 접근 결과를 바꾸지 않는다.
- identity header의 Account 일치 여부나 표시 이름은 추가 권한을 부여하지 않는다.
- Admin Console Viewer는 이 정책에서 허용한 작업을 사용할 수 있으며, Account 인증, Profile Owner/Member 관계,
  `Account.Operator` 사실을 획득하지 않는다.

## 접근 계약

Admin Console v1은 객체별 권한을 나누지 않는 all-or-nothing 접근 모델을 사용한다.

| 요청 경계                                                  | Account | Profile | Instance | Account-Profile Membership | Profile authored Post |
| ---------------------------------------------------------- | :-----: | :-----: | :------: | :------------------------: | :-------------------: |
| Tailscale 접근 정책과 신뢰 경계를 통과함                   |  허용   |  허용   |   허용   |            허용            |         허용          |
| 허용되지 않은 tailnet 주체 또는 일반 workload의 proxy 우회 |  금지   |  금지   |   금지   |            금지            |         금지          |

Tailscale 접근 정책은 누가 Admin Console entry에 연결할 수 있는지를 결정한다. 애플리케이션은 그 결정을
Account 읽기, Profile 읽기 같은 객체별 action으로 다시 나누거나 identity header에서 추론하지 않는다. 신뢰된
proxy를 우회한 일반 workload의 ClusterIP, Pod IP 또는 공개 ingress 경로는 Admin Console 읽기 경계가 아니다.
Kubernetes node 자체와 kubelet을 포함한 node-origin 연결은 이미 node 권한을 가진 신뢰된 인프라 주체로 보고
이번 위협 모델의 차단 대상에서 제외한다.

각 projection은 같은 Viewer에게 열리지만 결과 구조에서는 분리한다. 한 projection에 다른 객체나 관계를
`null`, `0`, 빈 placeholder로 암시하거나 편의상 합치지 않는다.

## Account 조회

Admin Console Viewer의 Account 조회 결과는 다음 필드만 사용한다.

### 목록

- Account ID
- Account 표시 이름
- Account State
- 생성 시각

OIDC subject는 목록 결과에 포함하지 않는다.

### 상세

단독 Account 상세 projection은 목록 필드와 전체 OIDC subject를 반환한다. 이 projection 안에서는 다음을 함께
탐색하거나 노출하지 않는다.

- Profile 또는 Account-Profile Membership
- selected Profile과 Session 상태
- Session credential, token, OIDC session key
- private key와 그 밖의 credential 값

Profile과 Membership은 아래의 별도 projection으로만 제공한다.

## Profile 조회

공개 Profile의 노출 조건과 별개로 Admin Console Viewer의 Profile 조회 결과는 운영에 필요한 Lifecycle State와
Suspension State를 포함할 수 있다.

### 목록

목록은 Profile ID, handle, 표시 handle, 표시 이름, avatar, Profile Origin, Lifecycle State, Suspension State,
Followers Count, Following Count, 작성한 Post의 수와 조회 대상 Post 중 가장 최근 시각을 반환한다. `handle`과
`표시 handle`은 서로 다른 필드이며 둘 다 목록 projection에 포함한다. 검색어는 handle 또는 표시 이름을 대상으로
하고 Origin, State, Instance Domain으로 필터링할 수 있다. Instance Domain 필터는 도메인이 일치하는 Instance에
속한 Profile을 반환한다. 기본 목록은 모든 Origin, State, Instance를 포함한다.

`Followers Count`와 `Following Count`는 저장된 best-effort Follow Relationship count다. Post 수와 가장 최근 시각은
해당 Profile이 작성한 모든 active Post에서 계산하며 Visibility와 무관하게 Reply, Quote, Content
없는 Repost도 포함하고 삭제된 Post는 제외한다. Lifecycle 또는 Suspension State는 Post count, 가장 최근 시각 또는
Profile Posts 목록의 필터가 아니다.

### 상세

상세는 다음 Profile의 공개 표현과 운영 필드를 반환한다.

- Profile ID
- handle, 표시 handle, qualified handle
- 표시 이름, bio
- Local Profile 기본 게시 공개 범위
- avatar, header
- Profile Link와 Remote URL
- Profile Tag
- Followers Count, Following Count
- Lifecycle State, Suspension State, Profile Origin
- 입력된 현재 정지 사유
- Instance Domain
- 작성한 Post의 수와 조회 대상 Post 중 가장 최근 시각
- 생성 시각

Profile 상세 projection에서 Instance 정보는 Domain을 제공한다.

단독 Profile projection은 다음을 반환하지 않는다.

- Account ID, Account 표시 이름, OIDC subject 등 Account 식별자
- Account-Profile Membership의 존재 여부, Role, count
- selected Profile, Session 상태 또는 credential

Followers Count와 Following Count는 Profile의 소셜 관계 count이며 Membership count와 다르다. Profile의
공개 조회에서 숨겨지는 상태를 Admin Console이 반환할 수 있다는 사실은 일반 공개 Profile 정책을 변경하지
않는다. Account와 Membership은 아래의 별도 projection으로만 제공한다.

### Local Profile 기본 게시 공개 범위 변경

Admin Console Viewer는 [PROD-1299](https://linear.app/byulmaru/issue/PROD-1299)에 따라 Local Profile의 기본 게시
공개 범위만 변경할 수 있다. 허용 값은 Public, Unlisted, Followers Only이며 Remote Profile에는 이 control을
제공하지 않는다. 기본 게시 공개 범위가 저장되지 않은 기존 Profile은 화면에서 Unlisted로 표시한다. 변경은 이후 새 Post의 기본 공개 범위에만
영향을 주며 이미 작성된 Post는 변경하지 않는다.

이 변경은 기존 Tailscale 접근 경계만 사용한다. Profile Owner/Member 관계나 `Account.Operator` 사실을
인가 근거로 삼거나 새로 만들지 않는다.

### Profile Posts 조회

Profile Posts 화면은 해당 Profile이 작성한 active public 또는 unlisted Post만 표시한다. 따라서 Post 수는 이 목록에
포함되지 않는 active followers-only/direct Post를 포함할 수 있다. 작성 Profile의 Lifecycle 또는 Suspension State는
목록 조건의 필터가 아니다. 현재 Post의 plain text, Content Warning, Sensitive Media 여부와 Media 개수는 해당 Post의
Current Content에서만 읽는다. Reply Parent나 Repost Source의 ID 또는 내용은 projection에 포함하지 않는다.

각 Post 결과는 Post ID, Visibility, 생성 시각, 유형, 현재 Content의 plain text, Content Warning, Sensitive Media
여부와 Media 개수만 제공한다. 유형은 일반 Post, Reply, Quote, Repost 또는 Reply와 Quote 관계를 함께 가진 Post를
구분한다. 삭제되었거나 비공개인 Post와 그 Content는 반환하지 않는다. Content 없는 Repost는 Repost 자체만
표시하며 Source 내용을 가져오지 않는다.

## Instance 조회

Admin Console Viewer는 [PROD-1352](https://linear.app/byulmaru/issue/PROD-1352)에 따라 코스모에 저장된
모든 Instance의 Domain, 저장 상태, 소속 Profile 수를 조회할 수 있다. Profile 수는 상태와 무관하게 해당
Instance에 속한 모든 저장 Profile을 세며, 0개인 Instance도 목록에 포함한다. 저장 상태는 조회 시점에 기록된
상태이며 목록 조회는 원격 연결을 확인하지 않는다.

Domain으로 검색하거나 저장 상태로 필터링할 수 있다. 기본 목록은 소속 Profile 수 내림차순으로 정렬하며,
수가 같으면 Instance ID 내림차순을 사용한다. 소속 Profile 수에서 Profile 목록으로 이동하면 해당 Instance의
Domain이 필터에 적용된다. Domain을 선택하면 해당 Instance의 상세 화면으로 이동한다.

Instance 상세에서는 Domain, 저장 상태, 소속 Profile 수와 입력된 현재 정지 사유를 확인할 수 있다.

## 모더레이션

[PROD-1355](https://linear.app/byulmaru/issue/PROD-1355)에 따라 기존 Tailscale 접근 경계를 통과한 모든 Admin
Console Viewer는 Profile과 원격 Instance를 정지하거나 해제할 수 있다. 정지 효과는 Profile·Instance 조회와
ActivityPub에서 기존에 저장된 정지 상태를 해석하는 규칙을 따른다.

- 정지와 해제는 대상의 상세 화면에서 확인 후 실행한다. 목록은 조회와 상세 이동을 제공한다.
- 활성 로컬·원격 Profile을 정지할 수 있다. 정지된 Profile을 해제하면 활성 상태가 된다.
- 활성 또는 응답 불가인 원격 Instance를 정지할 수 있다. 정지된 원격 Instance를 해제하면 활성 상태가 된다.
- 정지 시 사유를 선택적으로 입력할 수 있다. 현재 정지 사유는 상태와 함께 바뀌며, 정지를 해제하면 지운다.
- Instance 정지 전에 Home Post List에 들어간 Post는 Home 파생 목록의 기존 보존 정책에 따라 목록에서 빠질 때까지 노출될 수 있다.

## Account-Profile Membership 조회

Account-Profile Membership은 단독 Account/Profile projection과 분리된 relation projection이다.

Membership 결과는 다음을 제공한다.

- Account ID
- Profile ID
- Account Profile Role (`Owner` 또는 `Member`)
- 연결 시각
- 해당 Account의 Membership count
- 해당 Profile의 Membership count
- Membership에서 Account로, Account에서 Membership으로의 양방향 탐색
- Membership에서 Profile로, Profile에서 Membership으로의 양방향 탐색

양방향 탐색은 같은 Admin Console Viewer 정책 범위 안에서만 허용한다. 이 정책은 Membership의
`Profile.Owner`, `Profile.Member`, `Membership.Account` 사실을 새로 만들거나 변경하지 않는다.

## 민감 정보와 로깅

- credential, Session token, OIDC session key, private key와 같은 값은 마스킹해 반환하지 않고 조회 결과에서
  제외한다.
- Admin Console v1은 성공 조회, 상세, 관계 조회를 영속 감사하지 않는다.
- 접근 거부, trusted proxy 우회 또는 위조 identity header와 같은 Admin-specific security event도 이 정책에서
  기록·보존하지 않는다.
- identity header, 대상·결과와 보존 기간을 별도 계약으로 만들지 않는다.
- 기존 공통 runtime 오류·접근 로그의 생명주기는 이 정책에서 변경하지 않는다.

## 제외/보류

- Admin Console Viewer의 Account 자동 매핑과 `Account.Operator` 승격
- Admin Console을 통한 Account, Account-Profile Membership, Post Mutation
- 이 정책에 열거한 작업 외의 Profile·Instance Mutation
- 객체별 Admin Console action과 권한 위임
- selected Profile, Session, credential 정보
- Admin-specific audit, security-event, query logging과 별도 보존 정책

## 확정 용어

- Admin Console Viewer: Tailscale 접근 정책에 따라 Admin Console 진입이 허용된 요청 주체
- Admin Console Read Policy: Admin Console 교차 객체 읽기 정책
