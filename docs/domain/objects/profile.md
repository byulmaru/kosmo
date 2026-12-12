# Profile 객체

## 정의

Profile은 공개적으로 보이는 소셜 정체성이며 게시, 팔로우, 상호작용, 소셜 알림의 기본 행동 주체다.
Local Profile과 Remote Profile은 Profile Origin 상태 차원으로 구분한다. Profile Migration은 target Profile과 이전
원본인 Remote Profile을 연결하는 관계이며, inbound ActivityPub Move의 source·target 검증에 사용한다.

## 상태

### Profile Lifecycle State

| 값          | 의미                                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------------------ |
| Active      | Profile을 사용할 수 있는 상태                                                                                |
| Deactivated | Owner가 Profile 삭제를 요청했거나 원격 서버의 삭제가 확인되어 소프트 딜리트된 상태. Profile을 사용할 수 없다 |
| Deleted     | 되돌릴 수 없는 terminal 상태                                                                                 |

### Profile Suspension State

| 값        | 의미                                       |
| --------- | ------------------------------------------ |
| Normal    | 운영자 정지가 적용되지 않은 상태           |
| Suspended | 운영자 정지로 사용과 공개 표시가 막힌 상태 |

### Profile Origin

| 값     | 의미                                                     |
| ------ | -------------------------------------------------------- |
| Local  | 이 서버에서 생성되고 Account membership으로 운영된다     |
| Remote | 원격 Instance에서 왔으며 원격 식별자와 원본 URL을 가진다 |

### Follow Approval Policy

| 값                | 의미                                            |
| ----------------- | ----------------------------------------------- |
| Open              | 조건을 통과한 Follow Relationship을 즉시 만든다 |
| Approval Required | Follow Request 승인을 거쳐 관계를 만든다        |

## 속성

| 속성                 | 타입/nullability                  | 검증 정책                                                                                                       | 존재 조건       | 조회 조건                  | 조회 권한        |
| -------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------- | -------------------------- | ---------------- |
| handle               | 문자열, 필수                      | Local은 3-30자 영문/숫자/밑줄이며 아래 Local handle 생성 정책을 통과해야 한다. Remote는 원격 원본 값을 보존한다 | 항상            | Profile 조회 정책 통과     | 없음             |
| 표시 handle          | 문자열, 필수                      | 같은 Host 안에서 유일하다                                                                                       | 항상            | Profile 조회 정책 통과     | 없음             |
| qualified handle     | 문자열, 필수                      | `@handle@host` 형식이며 Host는 연결된 Instance Domain에서 파생한다                                              | 항상            | Profile 조회 정책 통과     | 없음             |
| 표시 이름            | 문자열, 필수                      | 1-40자                                                                                                          | 항상            | Profile 조회 정책 통과     | 없음             |
| bio                  | 표시 가능한 평문 문자열, nullable | 앞뒤 공백 제거 후 500자 이하. Remote 원본 markup은 비표시 내용을 제외하고 의미 있는 평문으로 정규화한다         | 항상            | Profile 조회 정책 통과     | 없음             |
| 팔로워 수            | 0 이상 정수, 필수                 | 저장된 best-effort Follow Relationship 수다                                                                     | 항상            | Profile 조회 정책 통과     | 없음             |
| 팔로잉 수            | 0 이상 정수, 필수                 | 저장된 best-effort Follow Relationship 수다                                                                     | 항상            | Profile 조회 정책 통과     | 없음             |
| 생성 시각            | 시각, 필수                        | 생성 결과로 기록하며 변경 불가                                                                                  | 항상            | Profile 조회 정책 통과     | 없음             |
| 기본 Post Visibility | Post Visibility, 필수             | Public, Unlisted, Followers Only 중 하나이며 값이 없으면 Unlisted로 해석한다                                    | Origin이 Local  | Account가 Profile Member다 | `Profile.Member` |
| Remote URL           | URL, 필수                         | 원격 원본 Profile URL                                                                                           | Origin이 Remote | Profile 조회 정책 통과     | 없음             |
| Profile Link         | URL 목록, nullable                | 각 항목은 유효한 URL이다                                                                                        | Origin이 Local  | Profile 조회 정책 통과     | 없음             |

표시 이름과 bio의 길이 제한은 Unicode code point 기준으로 센다.

Admin Console에서 정지 중인 Profile의 현재 정지 사유를 확인할 수 있다. 사유 없이 정지할 수 있으며 정지 해제 시
사유를 지운다. [Admin Console 정지 정책](../policies/admin-console-read.md#모더레이션)을 따른다.

### Local handle 생성 정책

Local handle은 형식과 Local Instance 안의 유일성 외에 시스템 예약 식별자 정책을 통과해야 한다. 이 정책은
Remote Profile의 원격 handle에는 적용하지 않으며 원격 원본 값을 보존한다.

#### System Reserved Handle

시스템 예약 식별자는 앞뒤 공백을 제거하고 소문자로 바꾼 Local handle 전체가 아래 값 중 하나와 정확히 일치할
때 사용을 거부한다. 현재 앱의 최상위 정적 route namespace 중 Local handle 문자 형식으로 생성할 수 있는 값도
시스템 예약 식별자로 관리한다. 이미 retired된 `/compose`의 `compose` segment도 namespace 재사용을 막기 위해
영구 예약하며, 이를 현재 정적 route로 해석하지 않는다. 부분 문자열만 일치하는 `supporter`, `cybersecurity`,
`administrator_dev`는 이 정책만으로 거부하지 않는다.

- 운영 권한·공식 계정: `abuse`, `adm`, `admin`, `admins`, `administration`, `administrator`,
  `administrators`, `moderator`, `moderators`, `official`, `operator`, `owner`, `owners`, `root`, `security`,
  `staff`, `support`, `system`
- 인증·고객지원·정책: `api`, `auth`, `authentication`, `contact`, `contactus`, `copyright`, `dmca`, `help`,
  `hostmaster`, `legal`, `login`, `logout`, `oauth`, `policies`, `policy`, `postmaster`, `privacy`, `register`,
  `registration`, `report`, `reports`, `status`, `terms`, `tos`, `webmaster`
- Kosmo·연합·시스템 endpoint: `activitypub`, `actor`, `actors`, `ap`, `byulmaru`, `federation`, `fediverse`,
  `graphql`, `health`, `inbox`, `kosmo`, `nodeinfo`, `outbox`, `webfinger`
- 앱 최상위 정적 route namespace: `bookmarks`, `feedback`, `hashtags`, `home`, `local`,
  `notifications`, `search`, `settings`
- retired되어 namespace 재사용을 막기 위해 영구 예약된 route segment: `compose`
- 공식 계정으로 오인하기 쉬운 조합: `kosmo_admin`, `kosmo_moderator`, `kosmo_official`, `kosmo_security`,
  `kosmo_support`

`login`과 `privacy`는 현재 앱 route이면서 위 인증·고객지원·정책 목록에 이미 포함된다. `follow-requests`와
`profile-edit`처럼 하이픈을 포함한 route는 Local handle 문자 형식에서 먼저 거부되므로 예약 목록에 중복해서
넣지 않는다. 최상위 정적 route를 추가하거나 이름을 바꿀 때 새 segment가 Local handle 문자 형식으로 생성
가능하면 route 변경과 같은 배포 단위에서 이 목록과 공용 검증을 함께 갱신한다. Route를 retired할 때도 해당
segment의 영구 예약 여부를 함께 유지해 namespace를 재사용하지 않는다.

예약 식별자 목록은 Bluesky atproto의
[`reserved.ts`](https://github.com/bluesky-social/atproto/blob/main/packages/pds/src/handle/reserved.ts)를
2026-08-28에 검토해 Kosmo 경계에 맞게 선별했다.

목록의 출처와 검토 시점을 기록하고, 목록이나 비교 규칙을 바꿀 때는 Local Profile 생성 계약과 서버·클라이언트
검증을 함께 갱신한다. Profile Lifecycle State와 과거 handle 점유 여부는 이 정책에 우선하지 않으므로 삭제된
Profile의 handle 재사용을 별도로 허용하더라도 예약 식별자는 새 Local Profile에 사용할 수 없다.

#### 표현 모더레이션 경계

유해표현 판정은 시스템 예약 식별자와 별도 문제이며 이번 Local Profile 생성 정책에 포함하지 않는다. 신고,
맥락, 정체성, 제재, 이의제기와 정책 목록의 관리 주체는 별도 모더레이션 기능에서 다룬다. 이 문서는 그
기능의 목록, 판정 규칙, 결과와 집행을 정의하지 않는다. 이번 변경은 유해표현 handle을 영구적으로 허용한다는
뜻이 아니며, 별도 모더레이션 결과와 집행은 아직 정하지 않는다.

#### 적용 범위

예약 식별자 정책은 새 Local Profile 생성 요청에만 적용한다. 정책 도입 전에 생성된 Local
Profile은 현재 목록이나 비교 규칙과 충돌해도 기존 handle과 lifecycle을 그대로 유지한다. 기존 충돌은
PROD-816의 배포·완료를 막지 않으며, 이 범위에서는 운영 데이터 전체를 감사하거나 Profile을 자동
rename·disable·delete하지 않는다.

기존 충돌의 전체 현황 점검, 사용자·URL·연합 identity 영향 분석, 유지·정리 결정과 후속 cleanup은 PROD-878이
별도로 소유한다. 기존 데이터를 변경하기로 결정한다면 정확한 변경 방식, 사용자 안내, rollback과 재점검 완료
조건을 먼저 확정하고 승인된 forward data migration 또는 통제된 운영 절차로 수행한다.

## 관계

| 관계                | 대상                                                          | 방향                             | cardinality    | 존재 조건                                                         | 조회 조건                               | 조회 권한                                 |
| ------------------- | ------------------------------------------------------------- | -------------------------------- | -------------- | ----------------------------------------------------------------- | --------------------------------------- | ----------------------------------------- |
| Account membership  | [Account-Profile Membership](./account-profile-membership.md) | Profile <- Membership            | 1 -> 0..N      | 관계가 존재할 때                                                  | Membership 당사자 관계                  | `Profile.Owner` 또는 `Membership.Account` |
| Instance            | [Instance](./instance.md)                                     | Profile -> Instance              | 1 -> 1         | 항상                                                              | Profile 조회 정책 통과                  | 없음                                      |
| avatar Media        | [Media](./media.md)                                           | Profile -> Media                 | 1 -> 0..1      | 설정된 경우                                                       | Profile 조회 정책 통과                  | 없음                                      |
| header Media        | [Media](./media.md)                                           | Profile -> Media                 | 1 -> 0..1      | 설정된 경우                                                       | Profile 조회 정책 통과                  | 없음                                      |
| Profile Tag         | [Hashtag](./hashtag.md)                                       | Profile -> Hashtag               | 1 -> 0..N      | 설정된 경우                                                       | Profile 조회 정책 통과                  | 없음                                      |
| 작성 Post           | [Post](./post.md)                                             | Profile <- Post                  | 1 -> 0..N      | Post가 존재할 때                                                  | 각 Post 조회 정책 통과                  | 없음                                      |
| 고정 Post           | [Post](./post.md)                                             | Profile -> Post                  | 0..N (ordered) | Local 고정 행동 성공 또는 Remote Featured authoritative sync 성공 | 기존 Profile·Post 조회 정책과 원격 순서 | 없음                                      |
| Follow Relationship | [Follow Relationship](./follow-relationship.md)               | Profile <- Follow Relationship   | 1 -> 0..N      | 관계가 존재할 때                                                  | 관계 당사자                             | `Follow.Participant`                      |
| Follow Request      | [Follow Request](./follow-request.md)                         | Profile <- Follow Request        | 1 -> 0..N      | 요청이 존재할 때                                                  | 요청 당사자                             | `FollowRequest.Participant`               |
| Profile Migration   | Profile                                                       | target Profile -> Remote Profile | 1 -> 0..1      | 관계가 설정된 경우                                                | 관계 당사자                             | 없음                                      |

## 행동

| 행동                              | 행동 주체            | 대상 객체           | 입력값                                                                        | 권한                               | 조건                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 결과                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------- | -------------------- | ------------------- | ----------------------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local Profile 생성                | Account              | Profile             | handle, 선택적 표시 이름, Follow Approval Policy                              | `Account.Active`                   | 같은 Local handle이 없고 handle이 Local handle 생성 정책을 통과하며, 현재 Account의 Owner Membership이 있는 Profile 중 Lifecycle State가 Active인 Profile이 10개 미만이다. Suspension State가 Suspended인 Profile도 집계하고 Lifecycle State가 Deactivated 또는 Deleted인 Profile과 Member Membership은 제외한다                                                                                                                                                                                                                                                       | Origin=Local, Lifecycle=Active, Suspension=Normal인 Profile이 현재 Local Instance와 연결되고 Owner Membership이 생성된다. 표시 이름은 입력값이 없으면 handle이 되며 표시/qualified handle은 handle과 Instance에서 파생한다. 10개 이상이면 Profile과 Membership을 만들지 않고 거부한다. 이미 10개를 초과한 Account의 기존 Profile도 보존된다. Owner Profile 삭제 후 집계에서 빠져 슬롯을 재사용할 수 있다. 동시 생성도 10개를 넘지 않는다                                                                                                                                                                                                                                                                                                                                      |
| Remote Profile 등록               | 시스템               | Profile             | Instance, 원격 표현 속성, Follow Approval Policy                              | `System.RemoteProfileSource`       | Instance Type이 Remote이고 새 원격 요청 허용 상태이며 입력 qualified handle의 Profile이 없다                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Origin=Remote, Lifecycle=Active, Suspension=Normal인 Profile이 입력 Instance와 연결되고 원격 표현 속성/Policy가 생성된다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Remote Profile 갱신               | 시스템               | Profile             | 원격 표현 속성, Follow Approval Policy                                        | `System.RemoteProfileSource`       | 대상 Origin이 Remote이고 Lifecycle State가 Deleted가 아니다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 원격 표현 속성과 Policy가 바뀌며 Lifecycle/Suspension State는 유지된다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Remote Profile 삭제 반영          | 시스템               | Profile             | 수신한 Profile 자기 삭제 `Delete`                                             | `System.RemoteProfileSource`       | Origin이 Remote이고 Lifecycle State가 Active이며, 원 서버에 Profile을 다시 조회한 결과가 404/410 또는 Tombstone이다                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Lifecycle State가 Deactivated가 되며 관련 데이터는 보존된다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Profile 편집                      | Account              | 현재 선택된 Profile | 표시 이름, bio, avatar/header, 링크, Follow Approval Policy, Profile Tag 목록 | `Account.Active`, `Profile.Owner`  | Lifecycle State가 Active이며 Suspension State가 Normal이다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Profile 표현 속성, Policy, 선택된 Media 관계와 Profile Tag 목록이 원자적으로 바뀐다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 기본 Post Visibility 변경         | Account              | Local Profile       | Public, Unlisted 또는 Followers Only                                          | `Account.Active`, `Profile.Owner`  | Origin이 Local이고 Lifecycle State가 Active이며 Suspension State가 Normal이다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 이후 새 Post·Reply·Quote Composer가 사용할 Profile 기본값이 바뀐다. 이미 작성된 Post와 열려 있는 Composer의 개별 Visibility는 바뀌지 않는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Local Profile Post 고정           | Account              | Local Profile       | Post ID                                                                       | `Account.Active`, `Profile.Member` | Profile Origin이 Local이고 Lifecycle State가 Active이며 Suspension State가 Normal이다. 대상은 현재 Profile이 작성한 Active이며 Content가 있는 Post·Reply·Quote이고 Visibility가 Public, Unlisted 또는 Followers Only다. Mentioned Profiles, Content 없는 pure Repost와 타인 작성 Post는 제외한다                                                                                                                                                                                                                                                                       | 대상 Post를 서버가 정한 고정 Post 순서의 한 위치에 추가하고 기존 고정 Post의 상대 순서를 보존한다. 이미 같은 Post가 있으면 다른 관계와 순서를 바꾸지 않고 멱등하게 성공한다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Local Profile Post 고정 해제      | Account              | Local Profile       | Post ID                                                                       | `Account.Active`, `Profile.Member` | Profile이 Local이고 Active/Normal이다. 대상 Post가 고정 Post 순서에 있으면 해당 관계만 제거한다. 이미 없으면 다른 고정 관계를 바꾸지 않고 멱등하게 아무것도 하지 않는다                                                                                                                                                                                                                                                                                                                                                                                                | 지정한 Post 관계만 제거하고 다른 고정 관계와 그 순서는 보존한다. 이미 없으면 멱등하게 성공한다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Local Profile 고정 Post 순서 변경 | Account              | Local Profile       | 이미 고정한 Post의 새 표시 순서                                               | `Account.Active`, `Profile.Member` | Profile이 Local이고 Active/Normal이다. 기존 조회·고정 자격을 통과한 고정 Post 사이에서 순서를 변경한다                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 고정 관계를 추가하거나 해제하지 않고 순서만 원자적으로 저장한다. Owner와 Member 모두 변경할 수 있으며 이후 조회에서도 저장된 순서를 유지한다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Remote Featured collection 동기화 | 시스템               | Remote Profile      | 광고된 Featured collection URI, 원격 ActivityPub Profile 표현                 | `System.RemoteProfileSource`       | Remote Profile 등록, stale refresh 또는 검증된 inbound Profile Update에서 URI를 처리하고, 검증된 inbound Add/Remove는 target이 저장된 광고 Featured collection URI와 정확히 일치할 때만 같은 Featured sync를 시작한다. 광고 URI가 아직 저장되지 않은 Remote Profile의 Add/Remove는 다음 refresh까지 무시한다. Public/Unlisted는 공개 조회를 지원하고, Followers Only Note는 원격 서버가 요구하는 인증으로 가져온다. 각 Note의 canonical 작성자는 Featured collection을 광고한 Remote Profile의 canonical URI와 일치해야 하고 audience는 기존 Note 검증을 통과해야 한다 | 전체 ordered list를 가져와 검증한 성공 결과만 원자적으로 교체한다. 실패한 retrieval은 새 목록을 쓰지 않으며 빈 collection의 근거가 아니다. 검증된 Remote Profile 표현에 Featured collection URI가 없으면 목록을 비운다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Profile 삭제                      | Account              | Profile             | 없음                                                                          | `Account.Active`, `Profile.Owner`  | Origin이 Local이고 Suspension State가 Normal이며 Lifecycle State가 Active이거나 이미 Deactivated다                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Active Profile은 내부적으로 소프트 딜리트되어 Lifecycle State가 Deactivated가 된다. 이미 Deactivated인 Profile에 대한 권한 있는 재시도는 성공하며 상태 변경 효과를 반복하지 않는다. 현재 Session에서 이 Profile이 선택되어 있었다면, 요청 결과를 받은 클라이언트는 로그인 상태를 유지하고 사용 가능한 다른 Profile이 남아 있을 때 그중 하나를 자동 선택한다. 다른 Profile이 없으면 선택을 해제한다. 이 요청의 늦은 결과는 이후 선택된 Profile이나 Account를 덮어쓰지 않는다. Active에서 Deactivated로 전이한 요청과 이미 Deactivated인 Profile에 대한 재시도는 이 Profile의 원격 팔로워와 이 Profile이 팔로우하는 원격 Profile의 서버에 ActivityPub `Delete`(Actor)를 연합한다. 같은 알림의 반복은 원격에서 멱등이며, 연합은 best effort라 실패해도 삭제 결과를 바꾸지 않는다 |
| Profile 재활성화                  | Account              | Profile             | 없음                                                                          | `Account.Active`, `Profile.Owner`  | Origin이 Local이고 Lifecycle State가 Deactivated이며 Suspension State가 Normal이다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Lifecycle State가 Active가 된다. 삭제 때 연합한 `Delete`(Actor)로 원격 서버가 정리한 팔로우 관계는 복구하지 않는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Profile 정지                      | Admin Console Viewer | Profile             | 선택적 사유                                                                   | Admin Console 접근                 | 활성 Profile                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Profile이 정지되며 현재 정지 사유를 기록한다. Local Profile이면 원격 팔로워와 이 Profile이 팔로우하는 원격 Profile의 서버에 표시 정보를 뺀 `suspended` actor `Update`를 연합하며, Follow 관계는 보존하고 `Reject`(Follow)는 보내지 않는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Profile 정지 해제                 | Admin Console Viewer | Profile             | 없음                                                                          | Admin Console 접근                 | 정지된 Profile                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Profile이 활성 상태가 되며 현재 정지 사유를 지운다. Local Profile이면 같은 대상에 `suspended` 표시가 없는 전체 actor `Update`를 연합한다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Profile Migration source 지정     | Account              | 현재 선택된 Profile | source qualified handle                                                       | `Account.Active`, `Profile.Owner`  | 현재 선택된 Profile을 target으로 사용하고 현재 요청의 Owner 권한을 재사용한다. 별도 target eligibility는 적용하지 않는다. 같은 source·target pair면 no-op이고, 다른 pair와 충돌하면 거부한다. 다른 source로 변경하려면 현재 source를 먼저 해제해야 한다                                                                                                                                                                                                                                                                                                                | source Remote Profile이 materialize되고 현재 선택된 Profile에서 Remote source로 준비 관계가 생성된다. Local Profile의 ActivityPub alias는 이 관계에서 파생된다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Profile Migration source 해제     | Account              | 현재 선택된 Profile | 없음                                                                          | `Account.Active`, `Profile.Owner`  | 현재 선택된 Profile을 target으로 사용하고 현재 요청의 Owner 권한을 재사용한다. 준비 관계가 없어도 성공하는 idempotent no-op이다                                                                                                                                                                                                                                                                                                                                                                                                                                        | 준비 관계와 그로부터 파생되는 Local Profile의 ActivityPub alias를 제거한다. 이미 이전된 follower 관계나 request는 되돌리지 않는다. 해당 Local target pair의 source-target 검증을 통과한 현재 follower 처리는 끝날 수 있지만, 관계가 없거나 달라지면 그 pair의 이후 follower 처리와 inbound Move는 계속되지 않는다                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| inbound ActivityPub Move 처리     | 시스템               | Profile             | 인증된 source 발신자·이전 대상 URI, target canonical URI                      | `System.RemoteProfileSource`       | 인증된 발신자와 이전 대상이 같은 canonical URI이고 target의 ActivityPub `alsoKnownAs`에 source URI가 정확히 있으며 source는 Remote Profile이다                                                                                                                                                                                                                                                                                                                                                                                                                         | 검증된 remote-to-local 또는 remote-to-remote Move가 기존 Profile identity와 Follow lifecycle에 반영된다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

Profile Origin은 연결된 Instance Type과 같아야 한다. Follow Approval Policy 변경은 이미 존재하는 Pending Follow
Request의 상태나 존재를 바꾸지 않는다.

Account 삭제는 Active Account에 연결된 Profile 중 저장 State가 `ACTIVE`인 Profile이 하나도 없을 때만 가능하며,
Profile을 삭제하거나 비활성화하지 않는다. 따라서 `SUSPENDED` 또는 `DISABLED` Profile을 포함해 Profile의 상태·속성·관계는
삭제 후에도 보존된다.

Profile 편집의 전체 자격은 Account.Active, Profile.Owner와 대상 Profile의 Active/Normal lifecycle로 정한다.
기본 Post Visibility는 Local Profile에만 적용·변경하며, 다른 편집 항목은 selected Profile의 Origin 또는
Instance Type을 공통 조건으로 사용하지 않는다. avatar/header 관계는 별도의 Local Media source·소유권·Ready
조건을 따른다.

ActivityPub Remote Profile 검색은 qualified handle을 canonical URI로 먼저 해석한다. Remote Profile materialization은
canonical URI를 입력으로 받아 원격 identity 기록이나 Profile이 아직 저장되지 않은 새 원격 identity도 materialize할 수
있다. 원격 조회 결과의 canonical URI는 원격 identity 기록에 저장해 Remote Profile identity와 연결한다. 이후 stale
refresh는 저장된 canonical URI를 재사용해 같은 원격 identity를 갱신하며 qualified handle 조회를 다시 수행하지 않는다.
refresh 결과의 canonical URI가 저장된 원격 identity와 다르면 Profile 또는 원격 identity 기록을 저장하지 않는다.
canonical URI가 유지되는 동안 원격 handle이 바뀌어도 새 Profile을 만들지 않고 같은 Profile의 handle, normalized
handle과 qualified handle을 갱신한다.

Profile Migration 준비 관계는 target Profile에서 이전 원본인 Remote Profile source로 향한다. target Profile은
source를 하나만 가질 수 있고, 같은 Remote source는 하나의 target Profile에서만 준비할 수 있다. 이
관계는 inbound Move 처리 완료나 전체 migration 이력을 뜻하지 않는다. source가 아직 저장되지 않은 inbound Move는
검증된 원격 identity를 Remote Profile로 먼저 materialize한다. Local Profile의 ActivityPub `alsoKnownAs` alias는 이
관계의 Remote source canonical URI에서 파생하며 별도 Profile 속성이나 입력값으로 저장하지 않는다.

현재 요청에서 `Account.Active`를 만족하며 현재 선택된 target Profile의 `Profile.Owner`인 Account는 준비 관계의 존재 여부를
source Profile identity의 조회 가능성과 분리해 확인할 수 있다. 이 확인 권한은 `Profile.Member`나 비로그인 요청자에게
추가하지 않으며, source Profile identity에는 기존 조회 정책을 그대로 적용한다.

Settings의 `다른 서비스에서 이전` entry는 기능 공개 플래그와 관계없이 항상 표시한다. `계정 이전`의 source 준비
control은 현재 선택된 Profile을 target으로 사용하고 기존 `Account.Active`와 `Profile.Owner` 권한에 따라 제공한다.
별도 target Profile ID를 입력받지 않으며 Settings 노출 여부는 권한 증거가 아니다. Profile Owner에는 별도 target
eligibility를 적용하지 않는다. 이미 준비된 관계와 그로부터
파생된 alias, inbound Move 처리는 feature flag 상태로 중단하거나 제거하지 않는다. remote-to-local Move는 준비 관계의 target
Profile과 source 관계를 검증하고, 해당 target Profile의 기존 Follow Approval Policy에 따라 Follow Relationship 또는 Follow
Request를 선택한다. remote-to-remote Move는 준비 관계 없이 canonical target identity와 해당 target Profile의 기존 Follow
Approval Policy를 검증한다. Kosmo가 source가 되어 Move를 발행하는 동작은
이 범위에 포함하지 않는다.

Profile Owner는 이전 진행 중이나 완료 후에도 현재 source 준비 관계를 해제하고 다른 source를 다시 지정할 수 있다.
source를 해제하면 준비 관계와 Local Profile의 파생 ActivityPub alias만 제거하며, Profile이나 이미 이전된 Follow
Relationship 또는 Follow Request를 삭제하거나 되돌리지 않는다. 준비 관계를 사용하는 Local target의 source-target 검증을 이미 통과한 현재
follower 처리는 끝날 수 있지만, 관계가 없거나 다른 source로 바뀌면 해당 Local pair의 이후 follower 처리와 inbound
Move는 계속되지 않는다. 준비 관계와 독립적인 remote-to-remote Move는 이 해제의 영향을 받지 않는다. 새 source 지정에는
기존 Remote Profile 검증과 source·target 1:1 제약이 그대로 적용된다.

기본 Post Visibility는 Account 공통 설정이 아니라 Local Profile 설정이다.
[PROD-1226](https://linear.app/byulmaru/issue/PROD-1226)에 따라 별도 설정 없이도 공개로 글을 시작할 수 있도록
새 Local Profile의 기본값은 Public으로 정한다. 첫 Profile 온보딩과 기존 Account의 추가 Profile 생성에 같은
기본값을 적용한다. 기존 Local Profile의 저장된 기본값과 이미 작성한 Post는 일괄 변경하지 않는다.
저장값이 없는 Local Profile과 기본값을 조회하지 못한 경우의 Unlisted 대체 동작은 유지한다.
Profile Member는 새 Post·Reply·Quote Composer의 초기값으로 서버가 반환한 값을 사용하지만, Owner가 아니라면
이 설정을 변경할 수 없다. Reply의 초기 공개 범위는 기존처럼 직접 Parent보다 넓게 시작하지 않는다.
Composer에서 개별 Post Visibility를 바꾸는 동작은 기본값을 자동으로 갱신하지 않으며, 이미 열린 Composer의
선택도 덮어쓰지 않는다. Remote Profile에는 Kosmo Local 기본값을 만들거나 변경하지 않는다.

ActivityPub Remote Profile 등록·갱신에서 원격 Profile 표현에 embedded된 `icon`은 avatar Media, embedded `image`는
header Media 관계로 투영한다. 최초 원격 조회, stale refresh와 검증된 inbound Profile Update는 같은 표현 동기화 규칙을
사용한다. 원격 표현 URL이 바뀌면 해당 관계를 교체하고 표현이 사라지면 관계를 제거하되, 더 이상 참조하지
않는 Remote Media의 물리 삭제는 이 행동에 포함하지 않는다. IRI-only 또는 부적합한 표현은 Profile의 다른 속성과
원격 identity의 endpoint materialization을 막지 않고 해당 avatar/header가 없는 것으로 처리한다.

Remote Profile 등록, stale refresh와 검증된 inbound Profile Update에서 원격 표현이 광고한 Featured collection URI가
있으면 Featured sync를 실행하거나 별도 후속 효과로 예약한다. Sync 성공 여부는 Remote Profile 동작의 성공 여부에 영향을 주지 않는다. 검증된 inbound Add/Remove는 target이 저장된 광고 Featured collection URI와 정확히 일치할 때만 같은 Featured sync를 시작한다. 광고 URI가 아직 저장되지 않은 Remote Profile의 Add/Remove는 다음 refresh까지 무시한다.
Public/Unlisted는 공개 조회를 지원하고, Followers Only Note는 원격 서버가 요구하는 인증으로 가져온다. 각 Note의
canonical 작성자는 Featured collection을 광고한 Remote Profile의 canonical URI와 일치해야 하며 audience는 기존 Note
검증을 통과해야 한다.
next page 순환을 검출하고 구현이 정한 page·item·byte 예산을 적용한다. 전체 ordered list를 가져와 검증한 성공 결과만
원자적으로 교체한다. 실패한 retrieval은 새 목록을 쓰지 않으며 빈 collection의 근거가 아니다. 검증된 Remote Profile 표현에
Featured collection URI가 없으면 목록을 비운다.

표시 이름의 1-40자 정책은 Local Profile 편집에서 새로 입력하거나 기존 값을 변경할 때 적용한다. 이미 40자를
초과한 legacy Local 표시 이름은 원문을 변경하지 않고 다른 Profile 속성만 편집하는 동안 존속할 수 있다. 표시
이름 원문을 한 글자라도 변경하면 legacy 예외를 적용하지 않고 1-40자 정책을 다시 적용한다. Remote Profile
등록·갱신은 이 Local 편집 제한의 대상이 아니다.

Profile Tag는 Profile이 [Hashtag](./hashtag.md)를 참조하는 구조화 관계다. bio에서 파생하지 않으며 관계는
순서를 가지지 않는다. 제품상 Profile Tag 개수 상한은 두지 않는다. Profile 편집 입력은 각 이름을
[Hashtag](./hashtag.md)의 canonical Hashtag identity로 먼저 해석·생성한 뒤, 동일 Hashtag identity를 둘 이상
참조하는 목록은 거부한다. Deactivated 상태와 정지는 관계를 보존하지만 공개 조회에서는 Profile과 함께 숨긴다.
Lifecycle State가 Deleted로 전이됐다는 이유만으로 Profile Tag 관계를 제거하지 않는다. 관계 cleanup이 필요하다면
삭제 상태 전이와 분리된 canonical 보존·파기 정책에서 대상과 시점을 결정한다. 다른 Post 또는 Profile이 참조하는
Hashtag에는 영향을 주지 않는다.

## 권한

| 권한                         | 종류      | 성립 조건                                                 |
| ---------------------------- | --------- | --------------------------------------------------------- |
| `Profile.Member`             | 객체 종속 | Account가 Profile의 Owner 또는 Member Membership을 가진다 |
| `Profile.Owner`              | 객체 종속 | Account가 Profile의 Owner Membership을 가진다             |
| `System.RemoteProfileSource` | 독립      | 시스템이 Remote Profile 원본 정보를 반영하는 주체다       |

## 조회 정책

- 일반 공개 Profile 정보는 Lifecycle State가 Active이고 Suspension State가 Normal일 때 조회할 수 있다.
- 이미 알려진 Profile ID로 직접 조회한 Profile과 게시물 등에서 참조하는 Profile 객체는 현재 Profile 상태와
  관계없이 저장된 Profile을 반환한다.
  Active/Normal Profile은 각 속성의 기존 조회 권한을 적용하고, 그 외 상태의 Profile은 `id`, `handle`, `relativeHandle`
  만 제공한다. 나머지 Profile 속성은 요청자가 Owner여도 값 없이 반환하며, 이 제한 응답 때문에 조회를 오류로
  처리하지 않는다. 이 제한은 Profile 상태만으로 결정하며, 알려진 ID의 참조를 위해 연결된 Instance 상태를 별도로
  검사하지 않는다.
- handle 정확 조회, Profile 검색 후보와 Profile 목록은 기존 Active/lifecycle·membership·moderation
  조회 조건을 유지한다. 이 경로는 비활성 Profile을 새로 찾거나 검색하는 기능이 아니다. Profile이 기존 handle 정확 조회
  조건을 통과하지 못하면 기존의 없음 또는 사용 불가 결과를 유지하며 Block 전용 식별 정보를 만들지 않는다.
- 유효한 Account에 현재 selected Profile이 있으면 그 Profile을 viewer로 사용한다. Profile 검색이
  정확 일치 또는 부분 일치 후보를 반환할 때는 위 공개 조회 조건을 통과한 후보 중 viewer와 양방향 Active Profile
  Block 관계인 Profile을 페이지를 나누기 전에 제외한다.
- selected Profile이 없는 경우에는 기존 Account 인증과 공개 후보 결과를 유지하며 Profile Block 조회 조건을 적용하거나
  selected Profile을 새로 요구하지 않는다. viewer는 요청에 임의로 입력한 Profile이나 이전 selected Profile·클라이언트 캐시에서
  재사용하지 않고 현재 요청의 Account 상태에서만 결정한다.
- Local Profile Owner와 운영자 Account의 운영상 비공개 상태 조회는 기존 별도 운영 조회 경계에 따른다. 이는 공개
  Profile 조회 결과와 구분되며, 일반 Profile 조회에서 비활성 Profile의 나머지 속성을 허용하는 근거가 아니다.
- Remote Profile은 Instance의 Safety State가 Domain Block이 아니어야 한다.
- viewer Profile의 Profile Domain Block 대상 Instance에 속한 Remote Profile은 viewer에게 없는 것처럼 취급한다.
- 공개 검색 후보는 위 조회 조건을 통과해야 하며 Domain Limit Instance의 Remote Profile은 제외한다.
- Profile Tag는 해당 Profile이 위 공개 조회 조건을 통과할 때만 공개하며 독립적인 공개 범위를 가지지 않는다.
- Hashtag 관련 Profile 목록 탐색은 [ADR 0021](../decisions/0021-hashtag-related-profile-navigation.md)에 따라
  공개 조회 가능한 Active·Normal Profile 중 TagChip이 전달한 Hashtag identity 정확 일치를 후보로 사용한다. 유효한 Account에 selected
  Profile이 있으면 그 Profile과 양방향 Active Block 관계인 후보를 페이지를 나누기 전에 제외하고, selected Profile이 없으면 기존 Account 인증과
  공개 후보 결과를 유지한다.

위 Domain Limit 및 viewer Profile Domain Block 규칙은 공개 Profile 조회·검색의 최종 canonical moderation
정책이다. 다만 해당 정책을 handle 정확 조회와 Profile 검색의 부분 일치 후보에 함께 적용할 저장 모델과 공통 조회 조건이 아직 없는
현재 단계에서는 [ADR 0017](../decisions/0017-profile-search-staged-visibility.md)의 제한된 staged exception을
적용할 수 있다. 현재 저장된 Profile의 handle 정확 조회와 Profile 검색의 부분 일치 후보는 같은 visibility를
사용해 configured local Instance의 `Active` Profile과, 입력 domain의 ActivityPub Instance에 저장된 `Active`
Remote Profile 중 Service State가 Suspended인 Instance의 Profile은 제외한다. 이 예외는 최종 moderation 정책이
Domain Limit/Profile Domain Block을 허용하거나 생략하도록 바꾸지 않으며, 공통 조회 조건이 준비되면 정확 조회와
부분 일치 검색을 함께 전환해야 한다. 이 staged exception은 Profile Domain Block에 대한 기존 visibility 단계이며, Profile Block 정책과는
구별된다. Profile Block은 ID로 직접 조회와 handle 정확 조회의 기존 결과를 바꾸지 않고 Profile 검색의 정확 일치·부분 일치
후보에만 양방향 Active Block 필터를 적용한다.

인증된 Account가 Profile 검색에 명시적인 `@handle@instance` qualified handle 전체를 입력하고 해당 Remote
Profile이 아직 저장되지 않은 경우에만, [ADR 0017](../decisions/0017-profile-search-staged-visibility.md)에 따라
기존 원격 identity 조회와 Remote Profile 등록을 먼저 수행할 수 있다. 등록 뒤에도 기존 저장 Profile 검색과 같은
visibility를 통과한 Profile만 반환한다. 같은 명시적 qualified handle 검색에서 저장된 Remote Profile의 freshness는
Instance Reachability State가 Reachable 또는 Unreachable인 경우 모두 같다. 마지막 성공 조회·갱신 시각이 있고 현재까지
7일 미만인 저장 Profile은 fresh하며 기존 저장 Profile 검색과 visibility를 적용해 반환하고 원격 lookup이나 Instance Reachability
회복을 강제하지 않는다. 성공 시각이 없거나 7일 이상 지난 저장 Profile은 stale하며 기존 저장 Profile 검색과 visibility를 먼저
적용한 결과를 즉시 반환하고 결과를 기다리지 않는 기존 갱신을 시작한다. Qualified handle 조회와 일반 canonical
URI 조회는 이 같은 7일 freshness 기준을 사용하며, stale URI 조회도 저장 Profile ID를 반환하고 별도 refresh를 시작한다.
갱신 실패는 저장 Profile과 Instance
Reachability State를 바꾸지 않으며, 예상하지 못한 오류는 관측 가능하게 남긴다. 일반 텍스트, 부분 remote handle, local handle, malformed
handle은 원격 fetch·refresh를 시작하지 않는다. handle 정확 조회, Profile 화면 경로와 그 하위 경로도 원격
materialization이나 refresh 없이 저장된 Profile만 조회한다. 원격 lookup 실패, identity 충돌 또는 새 원격 요청을
보낼 수 없는 Instance는 Profile이 없는 검색 결과로 처리하며 Instance Reachability State를 바꾸지 않는다. 예상하지
못한 오류는 관측 가능하게 남긴다.

검증된 inbound 수신에 따른 reachability 복구는 canonical URI가 가리키는 기존 usable Remote Profile을 확인한 경우에만
수행하고, 그 자체로 원격 표현 freshness를 갱신하지 않는다. 원격 fetch만으로는 freshness가 바뀌지 않으며, 검증된 원격
표현 반영이 성공한 경우에만 조회 관측 시각으로 7일 기준을 갱신한다. 검증된 inbound Update의 원격 표현 반영이
성공하면 수신 시각으로 freshness를 갱신하며 Unresponsive Instance를 복구할 수 있다.

- 새 Remote Profile lookup 요청은 Instance의 Safety State가 Domain Block이 아니고 Service State가 Active여야 한다.
  Reachability State가 Reachable이면 새 원격 요청을 보낼 수 있다. Unreachable이면 Remote Profile materialization·갱신에
  필요한 해당 canonical URI의 정확한 조회를 시도할 수 있다. 이 원격 요청 조건은 이미 저장된 Profile ID로 직접
  조회에는 별도로 적용하지 않는다.

### Profile 고정 Post

- Profile의 고정 Post 관계와 그 조회 결과는 ordered 0..N collection이다. Local first-party UI는 서버가 정한
  순서로 조회 가능한 고정 Post 전체를 pinned segment에서 표시하고 개별 관리한다. Remote는 검증된 Featured collection
  전체를 원격 순서로 표시한다. 기존 ordered 0..N 관계와 일치하는 다중 고정이 더 단순하다. 단일 고정으로 제한하면 별도의
  교체 규칙과 그에 따른 부분 실패 처리가 필요하다. 이 별도 pinned segment는 기존 Profile chronology의 후보·순서·페이지 나누기를
  바꾸지 않으며, chronology에도 포함되는 Post는 pinned segment와 원래 위치에 모두 표시될 수 있다. Home·Local·Hashtag
  목록에는 pin 순서를 적용하지 않는다. Local은 현재 pin 관계가 있는 Post를 후보에서 제외하며, pin 해제 뒤 후속 조회는
  기존 Local 정책에 따라 다시 포함할 수 있다. 이는 Profile chronology, Home, Hashtag와 Post 직접 조회에는 영향을 주지 않는다.
- Local 고정 Post 순서 변경은 기존 고정 관계와 조회 권한을 유지한다. 성공하면 요청한 Profile의 현재 고정 목록에 저장된 순서를 반영하고 이후 조회에서도 같은 순서를 사용한다. 서버가 순서 변경을 거부하면 기존 고정 관계와 순서를 유지한다.
- 성공한 Local pin/unpin은 저장된 ordered relation을 바꾸지만, 이미 표시 중인 Profile pinned segment가 즉시 바뀔 필요는 없다.
  현재 목록은 이전 목록 구성과 순서를 유지할 수 있고, 이후 Profile 목록을 다시 조회할 때 서버에 저장된 목록과 순서를 확인한다.
- 기존 Profile/Post visibility, lifecycle, block/domain 정책으로 조회할 수 없는 Profile 또는 Post는 pinned segment와
  pinned count에서 숨긴다. Profile이 unavailable이면 기존 Profile 행동 권한·상태 규칙을 적용하고, Post가 Tombstone,
  unavailable, author 또는 visibility 자격을 잃은 경우 해당 관계를 제품상 visible pin으로 간주하지 않아 새 pin을 막지
  않는다. 물리 cleanup 방식은 기존 lifecycle 구현에 맡긴다. Deactivated·Suspended·unavailable Profile의 고정·고정 해제 행동은
  기존 Active/Normal 조건에 따라 거부한다.

## 확정 용어

- 프로필: Profile
- 로컬 프로필: Local Profile
- 원격 프로필: Remote Profile
- Profile Lifecycle State: Profile Lifecycle State
- Profile Suspension State: Profile Suspension State
- 표시 handle: Display Handle
- qualified handle: Qualified Handle
- 시스템 예약 식별자: System Reserved Handle
- 원격 원본 URL: Remote URL
- 팔로우 승인 정책: Follow Approval Policy
- 프로필 이전: Profile Migration
- 이전 source: Migration Source
- 이전 target: Migration Target
- ActivityPub 이전 활동: ActivityPub Move
- 팔로워 수: Followers Count
- 팔로잉 수: Following Count
- 프로필 태그: Profile Tag
- 기본 게시 공개 범위: Default Post Visibility
- 고정 Post: Pinned Post
- Featured collection: Featured Collection

## 제외/보류

- 팔로워/팔로잉 membership 목록 공개 범위의 구체 값은 확정 전이다.
- 다른 Profile의 Media를 avatar/header로 재사용할 수 있는지는 후속 결정 대상으로 둔다.
- active Profile 선택은 Profile 객체를 바꾸지 않는 세션 동작이므로 도메인 행동에서 제외한다.
- theme, 일반 계정 이동·서버 이전 UI, 게시물·미디어·팔로잉을 포함한 전체 데이터 이전과 outgoing Kosmo Move는
  현재 범위에서 제외한다. Profile Migration은 inbound ActivityPub Move에 한정한다.
- Remote Profile의 Profile Tag 수집·동기화와 ActivityPub 표현은 현재 범위에서 제외한다.
- 정지 actor `Update`를 받은 원격 서버가 배달을 멈추거나 팔로우를 정리하는지는 서버 구현에 따른다. 원격 쪽 결과를
  보장하는 추가 연합(`Reject`(Follow) 등)은 현재 범위에서 제외한다.

- Profile의 새 Post 인용 허용 기본값 설정은 [PROD-925](https://linear.app/byulmaru/issue/PROD-925) Backlog에서
  다룬다. 이번 사이클은 게시글별 설정만 제공하며 새 Post와 기존 Post의 초기값은 `모두`다.
