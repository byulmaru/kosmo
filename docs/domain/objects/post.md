# Post 객체

## 정의

Post는 Profile이 작성하고 배포하는 짧은 게시 단위다. 현재 Post Content, 현재 Mentioned Profile 집합,
Post Visibility, Reply Parent와 Repost Source 관계, Tombstone, Post Eligibility 정책을 소유한다. 작성 내용의
revision과 그 안의 Content Warning, 본문 Mention identity, Sensitive Media, Media 구성은
[Post Content](./post-content.md)가 소유한다.

## 상태

### Post Lifecycle State

| 값        | 의미                                 |
| --------- | ------------------------------------ |
| Active    | 조회와 전파 후보가 될 수 있는 상태   |
| Tombstone | 삭제된 Post를 나타내는 terminal 상태 |

### Post Visibility

| 값                 | 의미                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------- |
| Public             | 모든 viewer가 볼 수 있고 검색/Hashtag Post List 후보가 된다                                         |
| Unlisted           | 모든 viewer가 볼 수 있고 Hashtag Post List 후보가 되지만 검색 후보는 아니다                         |
| Followers Only     | 작성자, 작성자를 팔로우한 Profile, 현재 Post의 Mentioned Profile 관계에 포함된 Profile이 볼 수 있다 |
| Mentioned Profiles | 작성자와 현재 Post의 Mentioned Profile 관계에 포함된 Profile만 볼 수 있다                           |

이 조회 규칙에서 Author Profile과 Mentioned Profile의 `Origin`은 조건이 아니다. Local Post 작성에서
`Mentioned Profiles`는 작성자가 명시적으로 선택하는 Visibility이며, Mentioned Profile 관계는 선택 사항이다. 관계가
없으면 작성자만 읽을 수 있다. ActivityPub Local Note는 이 visibility로 역참조하거나 Featured에 포함하지 않으며,
outbound Create와 Delete addressing은 아래 Local Note 표현 계약을 따른다.

### Remote Quote Approval

원격 Note의 인용도 Post의 공통 동의 상태를 사용한다. Post Lifecycle State, Post Visibility와 Source의
조회 가능성은 독립적이며, 원격 전용 동의 상태나 별도 Quote 객체를 만들지 않는다.

| 값       | 의미                                                                      |
| -------- | ------------------------------------------------------------------------- |
| Pending  | 아직 승인을 검증하지 못했다. 신규 입력의 승인서 부재·검증 실패도 포함한다 |
| Approved | 현재 유효한 승인 또는 자기 인용·레거시 호환 조건을 충족했다               |
| Rejected | 명시적인 인용 거절을 확인했다                                             |
| Revoked  | 앞서 확인한 인용 승인이 철회되었으며 현재 재승인을 확인하지 못했다        |

검증 실패를 명시적 거절로 해석하지 않는다. 철회 뒤 재승인은 아래 공통 Quote Source 승인 조건과
[ADR 0029](../decisions/0029-quote-consent-and-federation.md)를 따른다.

## 속성

| 속성             | 타입/nullability            | 검증 정책                                                                                                                           | 존재 조건                                                          | 조회 조건           | 조회 권한 |
| ---------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------- | --------- |
| 생성 시각        | 시각, 필수                  | 생성 결과로 기록하며 변경 불가                                                                                                      | 항상                                                               | Post 조회 정책 통과 | 없음      |
| 삭제 시각        | 시각, nullable              | Tombstone 전이 결과로 기록하며 변경 불가                                                                                            | Lifecycle이 Tombstone                                              | Tombstone 조회 정책 | 없음      |
| 마지막 수정 시각 | 시각, nullable              | 작성자 Post Content 수정 또는 수신한 `Update(Note)`로 새 revision이 생길 때 기록한다. 내용을 보존하는 내부 재처리는 기록하지 않는다 | 작성자 수정 또는 Update 수신으로 새 revision이 생긴 적이 있는 Post | Post 조회 정책 통과 | 없음      |
| 인용 허용 정책   | Quote Approval Policy, 필수 | 모두, 팔로워, 본인만 중 하나                                                                                                        | Content가 있는 Local Post                                          | Post 조회 정책 통과 | 없음      |

ActivityPub Note 수신으로 생성한 Post는 `published`가 있고 수신 시각 이하일 때 그 값을 생성 시각으로 사용한다.
`published`가 없거나 수신 시각보다 미래이면 수신 시각을 사용한다. 신규 Note의 ID 정렬 시점도 이 생성 시각을
따른다. ID에 표현할 수 없는 날짜이면 ID는 기본 생성 시점을 따르고 Post 생성 시각은 유지한다. 기존 Post ID와
Content가 없는 Announce/Repost ID는 이 규칙으로 바꾸지 않는다.

인용 허용 정책은 Content가 있는 Local Post에 적용하며, `모두`, `팔로워`, `본인만` 중 하나다.
새 Post와 정책 도입 전 작성한 Local Post의 초기값은 `모두`다. 이 값은 이후 인용 요청을 판단하는 기준이며
이미 발급한 인용 승인을 변경하지 않는다.

Local Post의 ActivityPub Note는 이 정책을 `interactionPolicy.canQuote`에 광고한다. `모두`는
`automaticApproval`에 ActivityStreams Public collection을, `팔로워`는 Author의 followers collection과
Author Profile의 canonical ActivityPub URI를, `본인만`은 Author Profile의 canonical ActivityPub URI만 제공한다. Kosmo는 건별 수동 승인 기능을 제공하지 않으므로 세
정책 모두 `manualApproval`을 제공하지 않는다. 이 광고는 원격 서버의 예상 eligibility를 위한 힌트이며 개별
QuoteAuthorization을 대신하지 않는다. 정책 변경 뒤에는 같은 Note identity의 갱신된 표현을 전달한다.

## 관계

| 관계                  | 대상                              | 방향                                  | cardinality | 존재 조건                                             | 조회 조건                                                                   | 조회 권한        |
| --------------------- | --------------------------------- | ------------------------------------- | ----------- | ----------------------------------------------------- | --------------------------------------------------------------------------- | ---------------- |
| Author Profile        | [Profile](./profile.md)           | Post -> Profile                       | 1 -> 1      | 항상                                                  | Post 조회 정책 통과                                                         | 없음             |
| Current Content       | [Post Content](./post-content.md) | Post -> Post Content                  | 1 -> 0..1   | Repost가 아닐 때                                      | Post 조회 정책 통과                                                         | 없음             |
| Reply Parent          | [Post](./post.md)                 | Post -> Post                          | 1 -> 0..1   | Post와 Parent에 Content가 있을 때                     | Post와 Parent가 각각 조회 정책을 통과할 때 표시                             | 없음             |
| Repost Source         | [Post](./post.md)                 | Post -> Post                          | 1 -> 0..1   | Source에 Content가 있고 Post가 Repost 또는 Quote일 때 | Post와 Source를 독립 판정해 조회 가능한 Source만 표시                       | 없음             |
| Repost Author Profile | [Profile](./profile.md)           | Post -> Profile (via Repost)          | 1 -> 0..N   | Post를 직접 Repost한 Active pure Repost가 있을 때     | Post Author가 조회할 때, 각 Repost와 Author Profile의 조회 정책을 독립 적용 | `Post.Author`    |
| Mentioned Profile     | [Profile](./profile.md)           | Post -> Profile                       | 1 -> 0..N   | Post에 Content가 있을 때                              | Post 조회 정책 통과                                                         | 없음             |
| Hashtag               | [Hashtag](./hashtag.md)           | Post -> Hashtag (via Current Content) | 1 -> 0..N   | Current Post Content에 Hashtag가 있을 때              | Post 조회 정책 통과                                                         | 없음             |
| Reaction              | [Reaction](./reaction.md)         | Post <- Reaction                      | 1 -> 0..N   | Reaction이 존재할 때                                  | Post 조회 정책 통과                                                         | 없음             |
| Bookmark              | [Bookmark](./bookmark.md)         | Post <- Bookmark                      | 1 -> 0..N   | Bookmark가 존재할 때                                  | 저장한 Profile의 개인 조회                                                  | `Bookmark.Owner` |

Reply Parent가 Tombstone으로 전이되어도 저장된 직접 관계를 유지한다. 현재 Parent Post를 물리적으로
제거하는 행동은 제공하지 않지만, 향후 Parent Post가 실제로 제거되면 Reply Post는 함께 삭제되지 않고
Reply Parent 관계만 사라진다.

Post의 현재 Mentioned Profile 집합은 Post가 소유한다. 새 Local Post·Reply·Quote, 새 Remote Note 수신과 작성자 Post Content 수정은 실제 검증된
Mention node가 가리키는 Profile만 현재 집합에 포함한다. 반복 node는 본문에 각각 남고 현재 집합에서는 중복을 제거한다.
기존 Post의 현재 집합은 저장된 관계 그대로 유지하며 기존 본문에서 다시 계산하지 않는다. 세부 계약은
[ADR 0032](../decisions/0032-current-post-mentions-from-body-nodes.md)를 따른다.

Post에서 조회되는 Hashtag는 Current Post Content가 소유한 revision 관계의 projection이다. Post가 새로 작성될 때는 첫
Post Content와 그 Hashtag 관계를 함께 확정한다.

Post의 게시 구조는 다음 관계 조합으로 정의한다.

| Content | Reply Parent | Repost Source | 구조              |
| ------- | ------------ | ------------- | ----------------- |
| 있음    | 없음         | 없음          | 일반 Post         |
| 있음    | 있음         | 없음          | Reply             |
| 있음    | 없음         | 있음          | Quote             |
| 있음    | 있음         | 있음          | Reply이면서 Quote |
| 없음    | 없음         | 있음          | Repost            |

Content와 Repost Source가 모두 없는 Post, 또는 Content 없이 Reply Parent가 있는 Post는 생성할 수 없다. 같은
Author Profile/Repost Source 조합에는 Lifecycle State가 Active이고 Content와 Reply Parent가 없는 Repost가
하나만 존재한다.

### Profile 고정 대상 자격

- Local Profile 고정 행동은 해당 Post가 Active이고 Current Content가 있으며 Visibility가
  Public, Unlisted 또는 Followers Only인지와 Author Profile 관계를 Post에서 확인한다.
- Mentioned Profiles Visibility, Content 없는 pure Repost와 다른 Profile이 작성한 Post는 Local Profile 고정 대상이
  아니다. 고정 cardinality·Member 권한·행동 결과는 [Profile 객체](./profile.md)의 행동 표가
  소유하며, 이 문서는 Post의 고정 대상 자격 사실만 정의한다.

## 행동

| 행동                                | 행동 주체 Profile     | 대상 객체   | 입력값                                                                                                           | 권한                               | 조건                                                                                                                                                                                                                                                                                                                                                                | 결과                                                                                                                                                                                                                                                                                                                |
| ----------------------------------- | --------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Post 작성                           | Profile               | Post        | 본문, Post Visibility, Content Warning, Sensitive Media, Media 목록, typed handle·선택 Mention 대상              | `Account.Active`, `Profile.Member` | 행동 주체는 선택된 Active/Normal Profile이며 이 행동은 Session의 active Profile을 변경하지 않는다. 본문과 Media가 모두 비어 있을 수 없으며 Media는 최대 4개다                                                                                                                                                                                                       | Lifecycle=Active이고 Current Content가 있으며 Reply Parent와 Repost Source가 없는 Post, 첫 Post Content, Author 관계와 첫 revision의 Hashtag 관계, 본문 Mention node에서 파생된 현재 Mentioned Profile 집합이 원자적으로 생성된다                                                                                   |
| Reply 작성                          | Profile               | Post        | Parent Post, 본문, Post Visibility, Content Warning, Sensitive Media, Media 목록, typed handle·선택 Mention 대상 | `Account.Active`, `Profile.Member` | 행동 주체는 선택된 Active/Normal Profile이고 Content가 있는 Parent를 볼 수 있다. Post Visibility는 Parent와 독립적으로 선택한다. 본문/Media 조건은 Post 작성과 같다                                                                                                                                                                                                 | Lifecycle=Active이고 Current Content와 입력 Reply Parent가 있으며 Repost Source가 없는 Post, 첫 Post Content, Author 관계와 첫 revision의 Hashtag 관계, 본문 Mention node에서 파생된 현재 Mentioned Profile 집합이 원자적으로 생성된다                                                                              |
| Quote 작성                          | Profile               | Post        | Source Post, 본문, Post Visibility, Content Warning, Sensitive Media, Media 목록, typed handle·선택 Mention 대상 | `Account.Active`, `Profile.Member` | 행동 주체는 선택된 Active/Normal Profile이고 Content가 있는 Source를 볼 수 있다. Source는 아래 Quote Source 조건을 통과하며, 인용 정책이 자동 승인하거나 원격 승인 요청을 허용한다. 원격 승인 대기는 작성 거부 조건이 아니다. Post Visibility는 Source와 독립적으로 선택하되 원문 접근 범위를 넓히지 않으며 본문/Media 조건은 Post 작성과 같다                      | Lifecycle=Active이고 Current Content와 입력 Source의 인용 정보를 기록하며 Reply Parent가 없는 Post, 첫 Post Content, Author 관계와 첫 revision의 Hashtag 관계, 본문 Mention node에서 파생된 현재 Mentioned Profile 집합이 원자적으로 생성된다. 승인이 필요한 Source 관계는 승인 전까지 표시하지 않는다              |
| 인용 허용 정책 변경                 | Author Profile        | Post        | 모두, 팔로워 또는 본인만                                                                                         | `Account.Active`, `Post.Author`    | Content가 있는 Active Local Post다                                                                                                                                                                                                                                                                                                                                  | 이후 요청에 적용할 정책이 변경된다. 기존 QuoteAuthorization은 유지한다                                                                                                                                                                                                                                              |
| 인용 승인 철회                      | Source Author Profile | Source Post | 승인을 철회할 Quote                                                                                              | `Account.Active`, `Post.Author`    | 해당 Source를 대상으로 발급한 인용 승인이 존재한다                                                                                                                                                                                                                                                                                                                  | 해당 승인을 무효로 만들고 Quote 자체 Content를 유지한 채 Source를 비노출한다. 원격에는 승인 철회를 전달한다                                                                                                                                                                                                         |
| Post Content 수정                   | Author Profile        | Post        | 본문, Content Warning, Sensitive Media, Media 목록                                                               | `Account.Active`, `Post.Author`    | Lifecycle State가 Active이고 Content가 있는 Local Post다. 새 document와 참조 Media가 [Post Content](./post-content.md)의 검증을 통과한다. 현재 revision이 이미 참조하는 Media는 Upload Account 조건 없이 유지할 수 있다. 새로 참조하는 Media는 Upload Account와 Ready 조건을 따르며 게시 처리 중이면 거부한다([ADR 0035](../decisions/0035-post-edit-new-media.md)) | 새 document가 현재와 같으면 아무것도 바뀌지 않는다. 다르면 변경할 수 없는 새 revision, 본문 node에서 파생한 현재 Mentioned Profile 집합, Current Content 관계와 마지막 수정 시각이 원자적으로 함께 반영되고 수정 전·후 수신 범위에 대한 `Update(Note)` 전달이 예약된다. Post Visibility와 구조 관계는 바뀌지 않는다 |
| Repost 작성                         | Profile               | Post        | Source Post                                                                                                      | `Account.Active`, `Profile.Member` | 행동 주체는 선택된 Active/Normal Profile이고 Content가 있는 입력 Source를 볼 수 있다. Source Visibility는 Public, Unlisted, Followers Only 중 하나이며 같은 Author Profile/Source 조합의 Active Repost가 없다. Followers Only Source는 Source Author만 Repost할 수 있다                                                                                             | Lifecycle=Active이고 Content와 Reply Parent 없이 입력 Repost Source를 직접 참조하는 Post와 Author 관계가 생성된다. Visibility는 Public/Unlisted Source이면 Unlisted, Followers Only Source이면 Followers Only가 된다                                                                                                |
| Post 삭제 (Account 요청)            | Author Profile        | Post        | 없음                                                                                                             | `Account.Active`, `Post.Author`    | Lifecycle State가 Active다                                                                                                                                                                                                                                                                                                                                          | Lifecycle State가 Tombstone이 되고 삭제 시각이 기록된다                                                                                                                                                                                                                                                             |
| Post 삭제 (검증된 ActivityPub 요청) | Author Profile        | Post        | 없음                                                                                                             | `Post.Author`                      | Lifecycle State가 Active이고 Author Profile Origin이 Remote다. 서명으로 검증된 요청 발신자가 Author Profile에 연결된 저장 ActivityPub URI와 같고, 삭제 요청 대상이 Current Content를 가진 Post의 저장된 ActivityPub identity와 정확히 일치한다                                                                                                                      | Lifecycle State가 Tombstone이 되고 삭제 시각이 기록된다                                                                                                                                                                                                                                                             |

Post/Reply/Quote 작성과 Post Content 수정에서 Media node는 입력 순서를 유지한다. Post Content가 참조하는 Media는
Source=Local, State=Ready이고 Media의 Upload Account가 행동을 요청한 Account와 같아야 한다. Post Content 수정에서 현재 revision이 이미 참조하는 Media에는 이 Upload Account 조건을 다시 적용하지 않는다. Media의 Profile은
Author Profile과 달라도 같은 Upload Account를 가지면 참조할 수 있다. Local Post·Reply·Quote 작성은 업로드 중인 유효한
Media도 받을 수 있지만, 모든 Media publication이 완료되기 전에는 Post나 Post Content를 만들지 않는다. Tombstone Post에는
다른 상태 전이를 적용하지 않는다.

Local Post·Reply·Quote 작성은 실제 Media publication 결과에 따라 동기 또는 비동기로 진행한다. Media가 없거나 모든
publication이 완료되면 Post를 생성해 반환한다. 하나라도 처리 중이면 게시 요청으로 접수하고 Media 처리가 끝난 뒤 Post를
생성한다. 필터 선택만으로 비동기 접수 여부를 결정하지 않는다. Media 처리 실패로 작성에 이르지 못하면 Post나 Post Content를
만들지 않는다. 실제 Post를 생성할 때는 생성과 같은 원자적 처리 안에서 당시 Account가 Active이고 행동 주체 Profile의 Member 권한과 Profile 사용
조건이 유효한지 다시 확인한다. 확인할 수 없으면 Post를 생성하지 않는다. 작성자의 취소는 publication이 시작되기 전에만
확정할 수 있다. publication 시작 뒤 저장 결과가 확인되지 않으면 취소를 확정하지 않고, 생성 결과를 확인한 뒤 성공 또는
실패를 반환한다.

과거 게시물 가져오기로 명시된 저장 요청은 일반 작성과 같은 Post Content 및 구조 관계를 보존한다. 이러한 요청은 새
상호작용이 아니므로 Reply·Quote·Mention Notification과 그에 따른 push를 생성하지 않으며, Local Post의 outbound
ActivityPub Create를 전달하거나 게시 생성 분석 기록을 남기지 않는다. 일반 Post 게시의 기존 동작은 유지한다.

`PostRequest`는 `id`, `requestId`, `status`, `authorProfile`, `bodyText`, `contentWarning`, `media`,
`sensitiveMedia`, `post`만 공개한다. 이 요약은 요청 당시 전체 입력을 복원하지 않으며, 사용할 수 없는 Media는
nullable list item으로 반환한다. Profile의 게시 요청 목록은 현재 상태가 Published인 요청을 제외한다.
목록은 현재 선택한 Profile의 역할이 Member 이상인 세션에서 읽을 수 있으며, 조회한 Profile에 속하고 해당 세션 Account가 소유한 요청만 반환한다.
Reply·Quote·Repost 작성은 각 입력 Parent·Source Post의 Author Profile과 행동 주체 Profile 사이에 Profile Block이
없어야 한다. 이 상호작용 조건은 Post Visibility·Post Eligibility와 별도로 양방향 적용한다.

Post·Reply·Quote 작성에서 bare `@handle`과 configured Local domain으로 적은 qualified handle은 configured Local Instance에, 다른 domain의
qualified `@handle@domain`은 저장된 eligible ActivityPub Profile에 정확히 일치할 때 Mention 대상이 된다. 작성 중 remote Profile을 resolve하지 않는다.
Unknown, malformed, ineligible token은 일반 text로 남긴다.
작성자가 같은 범위를 명시적으로 선택하면 selected target이 typed token보다 우선하고, selected target의 현재 handle, 본문 범위와 visibility 검증을 유지한다. 이 검증은 실제 작성 Profile 기준이다. 명시적으로 선택했지만 본문이 일치하지 않거나 target을 이용할 수 없으면
전체 작성 요청을 거부한다. Local Mention 자체는 Post Visibility를 선택하지 않는다. Public·Unlisted는 기존 조회 범위를
유지하고 Followers Only는 기존 Mentioned Profile 조회 권한을 유지한다. `Mentioned Profiles` Post의 제한 조회 범위와 Local Post
작성 시 최소 관계 조건은 위 Post Visibility 정의를 따른다. Local Mention은 outbound ActivityPub Mention이나
Notification 정책을 바꾸지 않는다.

Block 관계(어느 방향이든)만으로는 Mention 생성과 글 수정을 거부하거나 일반 text로 낮추지 않으며, 작성과 수정에 같은 규칙을 쓴다.
Block 관계인 Mention 대상에게는 Mention Notification과 push를 보내지 않는다. 열람은 Mention과 무관하게 기존 Profile Block 조회 규칙을 따르며,
Mention은 열람 권한을 새로 만들거나 없애지 않는다. 원격 전달과 DIRECT 열람의 세부 규칙은 [ADR 0030](../decisions/0030-post-content-mention-identity.md)의 2026-12-04 결정을 따른다.

새 Local 작성과 새 Remote Note 수신의 현재 Mentioned Profile 집합은 본문의 실제 검증된 Mention node에서만 파생한다. 입력 token이나
ActivityPub typed Mention identity만으로는 집합에 추가하지 않는다. inbound identity 확인과 body 변환은 [ADR 0030](../decisions/0030-post-content-mention-identity.md)의 기존 검증을 따르며, 현재 집합의 소유권과 Mentioned Profiles Note의 body node 조건은 [ADR 0032](../decisions/0032-current-post-mentions-from-body-nodes.md)를 따른다.

Local 작성과 Remote 수신의 Quote는 direct Repost Source Author를 수신자로 하는
[Quote Notification](./notification.md#quote-notification)의 원인이다. 알림의 생성 조건과 중복 처리는
Notification이 소유하며, Quote·Reply Parent·Repost Source의 구조와 독립적인 조회 정책은 바뀌지 않는다.

로컬 Quote의 같은 작성 시도를 재제출하면 실행 중인 생성을 이어받거나 기존 생성 결과를 반환한다.
작성 시도의 identity는 Profile·본문·Source·Media 등의 입력에 결속하며 다른 입력으로 재사용할 수 없다.
요청 timeout은 저장 실패 확정이 아니다. 호출자는 결과 미확정으로 표시하고 초안과 작성 identity를
보존한다. 서버의 결과 보존 기간을 지난 작성 시도는 새 게시물로 재생성하지 않고 안전하게 거절할 수 있다.
일반 Post·Reply의 기존 응답 유실에 따른 중복 가능성은 이 Quote 작성 보장에 포함하지 않는다.

### Quote Source 조건과 승인

- 타인의 Source는 Public 또는 Unlisted이고 Content와 조회 권한이 있어야 한다. 타인의 Followers Only
  Source는 established Follower라도 Quote 대상으로 선택할 수 없다. 이 조건은 Local·Remote Source에
  모두 적용한다.
- Source Author와 Quote Author가 같으면 자기 인용이다. 자신의 Followers Only Source는 인용할 수 있지만
  Source의 기존 접근 범위를 넓히지 않는다. Direct에 해당하는 Mentioned Profiles Source와 조회 불가
  Source는 인용할 수 없다.
- 로컬 Quote 작성은 Reply Parent 없이 Source를 선택한다. Reply+Quote 동시 작성 UI·API와 본문 링크의
  인용 카드 전환은 제공하지 않는다. 기존 저장 데이터와 원격 수신에서의 독립 관계 조합·조회·표시는 유지한다.
- `모두`는 위 조건을 통과한 Profile의 요청을 자동 승인하고, `팔로워`는 established Follower와 Source
  Author의 요청을 자동 승인하며, `본인만`은 Source Author만 허용한다. 차단과 Source 조회 제한이 모든
  허용 선택지에 우선한다.
- Kosmo 원문의 건별 수동 승인 설정·승인 UI는 제공하지 않는다.
- 자기 인용은 QuoteRequest 없이 허용한다. 타인의 원격 Source는 원문이 광고한 인용 정책이 자동 또는
  수동 승인을 광고하거나, 정책이 없거나 유효하게 해석되지 않는 경우에도 QuoteRequest를 보낸다.
  원문의 인용 정책 광고는 작성 전 UI·정책 힌트로만 사용하고 승인 근거로 사용하지 않는다.
- 타인의 원격 Quote는 자체 Content를 먼저 로컬에 게시하고 기존 Visibility에 따른 일반 전달도 수행한다.
  승인 전에는 Source를 정상 인용으로 노출하지 않고 원문 서버에 QuoteRequest를 별도로 전달한다.
- 검증된 승인을 받으면 승인과 Source 관계를 연결하고 이미 전달한 Quote를 갱신한다. 거절·승인 철회 또는
  Source 삭제 시에는 Quote 자체 Content를 유지하고 Source 카드·관계는 비노출한다. 비노출을 위해 저장
  관계를 물리적으로 제거해야 하는지는 도메인 계약으로 고정하지 않는다.
- 철회 뒤에는 현재 승인이 확인될 때까지 Quote를 미승인으로 취급하고 Source를 숨긴다. 같은 Quote는 Local
  Source Author의 현재 승인 결정이나 Remote Source Author의 현재 승인으로 검증된 QuoteAuthorization을 받아
  다시 승인할 수 있다. 승인 URI는 재사용하거나 새로 발급할 수 있으며, URI가 같거나 다르다는 사실만으로
  현재 승인을 판단하지 않는다. 재승인 뒤에도 Source 조회·차단 조건은 그대로 적용한다.
- Local Source가 삭제되면 그 Source에 발급된 모든 유효한 QuoteAuthorization을 철회한다. Local·Remote Quote로의
  전달은 아래 Quote federation 정책을 따른다.
- 전송 실패나 응답 부재를 승인으로 간주하지 않는다. 이전 승인을 위한 뒤늦은 응답이나 오래된 중복 전달은 더
  최근의 거절·철회를 무효화하지 않도록 한다. 세부 재시도와 전달 순서는 해당 lifecycle의 구현 계약에서 정한다.
- 게시글별 인용 허용 설정의 변경은 이후 요청에만 적용한다. 기존 승인을 없애려면 별도 인용 승인 철회를
  사용하며, 설정 변경 자체로 기존 Quote의 Source를 일괄 숨기지 않는다.
- 차단은 새 인용 요청·승인을 양방향으로 막지만 기존 승인을 자동 철회하지 않는다. 기존 승인 Source 표시는
  Viewer별 방향별 Post 조회 정책을 적용하며, 제3자에게도 Source를 숨기려면 원문 작성자가 별도 승인 철회를
  사용한다.

### 원격 인용 정보 반영

- 행동 주체는 원격 Note의 Author Profile이다. ActivityPub 수신 경계에서 발신 주체, Note identity와
  attribution이 일치하는지 검증한 뒤 인용 정보를 반영한다.
- FEP-044f의 `quote`를 우선한다. 이 속성이 없을 때만 `quoteUrl`, `quoteUri`, `_misskey_quote`의 레거시
  인용 참조를 사용한다. FEP 인용이 존재하지만 잘못된 경우 레거시 인용으로 바꾸지 않는다.
- 원격 인용 대상 참조와 형식, 승인 참조와 상태를 보존한다. 원문이 아직 저장되지 않아도 인용 작성자의
  Content를 보존하며, 원문을 확보하면 승인 여부와 별개로 기존 Repost Source 관계에 연결한다.
- FEP 인용은 인용 작성자와 Source Author가 같거나 유효한 `QuoteAuthorization`을 확인한 경우에만
  Approved가 된다. 승인서는 해당 인용, 직접 Source, Source Author에 정확히 대응하고 진본임을 검증해야 한다.
- 레거시 인용은 FEP `quote`가 없고 유효한 원문을 확인하면 별도 `QuoteAuthorization` 없이 Approved가 된다.
  이 호환 정책은 원문 작성자의 명시적 동의를 확인했다는 뜻이 아니며 Source 조회 권한을 넓히지 않는다.
- 인용 작성자의 검증된 embedded `Update(Note)`에 승인 참조가 추가·교체되면 승인 상태를 다시 판정한다. 승인서가
  필요한 FEP 인용은 새 승인서 검증이 끝나기 전에 Source를 표시하지 않는다. 승인 참조가 누락된 Update만으로
  이미 검증된 승인과 승인 참조를 제거하지 않으며, 기존 승인은 검증된 거절·철회 근거가 확인될 때 변경한다.
  이 행동은 일반 Note의 Content·Media·Visibility 수정이나 인용 대상 변경을 정의하지 않는다.
- 식별자만 담은 `Update(Note)`를 받은 뒤 원격 Note를 추가로 가져오는 경로와 승인 정보만 담은 Update
  표현은 이 계약에 포함하지 않는다.
- 같은 수신을 반복하거나 동시에 처리해도 하나의 현재 상태로 수렴한다. 이전 인용 정보에 대한 늦은 처리
  결과가 현재 승인 상태나 Source 관계를 되돌리지 않는다.

### 원격 인용 승인 철회 반영

- 행동 주체는 Source Author다. 저장된 승인 참조에 대한 `Delete(QuoteAuthorization)`이 해당 Source Author의
  유효한 철회임을 확인한 경우 Remote Quote Approval을 Revoked로 바꾼다.
- 다른 인용·Source·발급자의 승인에 대한 삭제는 현재 인용의 승인을 철회하지 않는다.
- 승인 철회는 인용 작성자의 Content와 이미 연결된 Repost Source 관계를 보존한다. 같은 승인에 대한
  중복 철회와 철회 이전의 늦은 검증 결과가 철회를 취소하지 않는다. 현재 issuer의 승인을 새로 검증한 경우에는
  공통 Quote 동의 계약에 따라 같은 URI 또는 새 URI로 다시 승인할 수 있다.

## 권한

| 권한                    | 종류      | 성립 조건                                               |
| ----------------------- | --------- | ------------------------------------------------------- |
| `Post.Author`           | 객체 종속 | 행동 주체 Profile이 Post의 Author Profile이다           |
| `Post.MentionedProfile` | 객체 종속 | 요청 Profile이 Post의 Mentioned Profile 관계에 포함된다 |

## 조회 정책

### Post Visibility

| Visibility         | viewer 조건                                                     |
| ------------------ | --------------------------------------------------------------- |
| Public             | 추가 관계 조건 없음                                             |
| Unlisted           | 추가 관계 조건 없음                                             |
| Followers Only     | Author, Mentioned Profile 또는 Author를 팔로우하는 Profile      |
| Mentioned Profiles | Author 또는 현재 Post의 Mentioned Profile 관계에 포함된 Profile |

### Post Eligibility

- Lifecycle State가 Active여야 한다.
- Author Profile의 Lifecycle State가 Active이고 Suspension State가 Normal이어야 한다.
- 현재 Post Content가 참조하는 Media가 Media 조회 정책을 통과해야 한다.
- viewer Profile과 Author Profile 사이의 Profile Block은 조회 방향에 따라 적용한다. viewer가 Profile Block의
  Owner이고 역방향 Block이 없으면 기존 Post Visibility·Post Eligibility에 따라 Post를 조회할 수 있다. viewer가
  Profile Block의 Target이면 Post를 조회할 수 없으며, 양방향 Block이면 이 제한을 양쪽 viewer에 적용한다.
- viewer가 Author Profile의 Instance를 Profile Domain Block한 경우 없는 것처럼 취급한다.
- Author Profile의 Instance Safety State가 Domain Block이면 없는 것처럼 취급한다.
- Content 없는 Repost는 Repost Source가 Tombstone이거나 조회 정책을 통과하지 못하면 후보가 아니다.
- Quote와 Reply이면서 Quote인 Post는 Repost Source가 Tombstone이거나 조회 정책을 통과하지 못해도 자체
  Content, Visibility와 Eligibility를 기준으로 후보를 유지하며 `Repost Source` 관계만 표시하지 않는다.
- 승인 대기·거절·철회된 Source도 같은 비노출 원칙을 적용한다. 유효한 인용 승인이나 자기 인용이라는 사실은
  viewer별 Source Visibility·Eligibility·Profile Block 검사를 대신하지 않는다.
- Reply Parent가 Tombstone이거나 조회 정책을 통과하지 못해도 Reply 자체의 Post Eligibility는 바뀌지 않는다.
- Post Eligibility는 Post Visibility가 허용하지 않은 viewer에게 접근 범위를 넓히지 않는다.
- 본문의 canonical Mention은 [Post Content Mention 표시 규칙](../../design/post-content-mentions.md)에 따라 현재 revision의
  Profile 관계로 표시하고 기존 KOSMO Profile 화면으로 이동한다. Profile이 저장 후 unavailable 또는 deleted가 되면
  `@알 수 없는 사용자`를 표시하고 link 없이 유지하며, Profile의 ActivityPub URI·외부 Profile URL로 우회하지 않는다. unresolved·malformed·
  identity mismatch가 안전한 link/text fallback으로 저장된 경우 Profile 이동 affordance를 만들지 않는다. Mention된 Profile 조회는
  기존 Profile 조회 조건과 Post 조회 정책을 따르며 viewer별 Profile Domain Block 정책을 Mention 표시에서 새로 조합하지 않는다.
  Profile Block 관계(어느 방향이든)도 Mention 표시 조건이 아니므로, 조회할 수 있는 Profile은 Block 관계여도 `@이름`으로 표시한다.

### Post 상세

- 모든 Post 상세는 조회할 수 있는 모든 하위 Reply를 제공한다.
- Reply 상세는 조회할 수 있는 Reply Parent의 조상 경로를 함께 제공한다.
- 조상 경로는 조회할 수 없는 Parent에서 중단하고, 하위 Reply는 각 Reply의 Post Visibility와 Post
  Eligibility를 독립적으로 적용한다.
- Reply는 입력 Parent를, Repost와 Quote는 입력 Repost Source를 직접 참조하며 다른 Post로 평탄화하지 않는다.
- Content와 Reply Parent가 없고 Repost Source가 있는 순수 Repost의 상세 affordance와 순수 Repost ID의 직접
  상세 URL은 Repost Source Author의 `relativeHandle`과 Source Post ID를 사용하는 canonical Post 경로로
  이동하거나 현재 방문 기록을 대체해 redirect한다. Repost 자체의 별도 상세 화면은 표시하지 않는다.
- Content와 Repost Source가 있는 Quote는 Quote 자체의 canonical Post 상세를 유지하고, Quote 안의 Source
  preview를 활성화했을 때만 Source의 canonical Post 경로로 이동한다.
- 순수 Repost의 직접 Repost Source가 Quote이면 재게시한 Quote의 Author와 Content를 주된 표시 대상으로
  유지하고, 그 Quote가 직접 참조한 조회 가능한 Source를 preview로 함께 표시한다. Content 없는 Repost를
  거치는 것만으로 Quote의 Source preview를 생략하지 않는다.
- Quote의 Source preview는 표시 중인 Content Post를 기준으로 한 단계까지만 제공한다. preview 대상이
  Quote여도 그 대상의 Author와 Content까지만 표시하고, 그 아래 Source나 이를 대신하는 placeholder·별도
  진입 안내를 추가하지 않는다. 각 Source의 조회 정책은 독립적으로 적용한다.
- 이 표시 깊이와 이동 대상의 구분은 [ADR 0027](../decisions/0027-repost-of-quote-source-presentation.md)과
  [Post Action Bar의 Source가 Quote인 순수 Repost](../../design/post-action-bar.md#source가-quote인-순수-repost)를
  따른다. PROD-828의 Domain Gate 전환 승인은 해당 ADR에서 별도로 추적한다.
- Post의 Repost 수는 해당 Post를 Repost Source로 직접 참조하면서 Content와 Reply Parent가 없는 eligible
  Active Repost만 포함하고 Quote는 포함하지 않는다.
- Post Author만 자신의 Post를 직접 Repost한 Profile 목록을 조회할 수 있다. 인증되지 않은 viewer, 현재
  선택된 Profile이 없는 viewer, Post Author가 아닌 Profile(같은 Account의 다른 Profile 포함)은 이 목록을
  조회할 수 없다. 조회 권한이 있는 Author에게 직접 Repost가 없으면 빈 목록을 제공한다.
- 후보는 현재 Post를 직접 Repost Source로 참조하고 Content와 Reply Parent가 모두 없으며 Lifecycle State가
  Active인 Post다. 후보 Post의 조회 정책과 후보 Author Profile/Instance의 visibility를 적용하고, Source
  Post와 후보 Author Profile은 서로 독립적으로 조회 가능해야 한다. Remote Profile도 같은 정책을 통과하면
  포함한다.
- Repost 수와 Repost Author Profile 목록은 서로 다른 조회 의미를 가지므로 결과 수가 다를 수 있다. Repost
  Author Profile 목록은 Repost 수를 변경하거나 재집계하지 않는다.

### Reply 수

- Post의 Reply 수는 해당 Post를 Reply Parent로 직접 참조하는 Reply 중 현재 viewer의 Post Visibility와
  Post Eligibility를 통과하는 수다. 손자 이후의 Reply는 포함하지 않으며, 상세가 제공하는 전체 하위 Reply
  범위와 구분한다.
- Reply이면서 Quote인 Post도 직접 Reply로 포함한다. Quote의 Repost Source 관계만으로는 Reply로
  집계하지 않으며, Quote의 Reply 수는 Quote 자신의 직접 Reply를 기준으로 한다.
- 부모를 조회할 수 있다는 사실은 Reply의 조회 권한을 부여하지 않는다. 각 Reply에 기존 조회 정책을
  독립적으로 적용하고, 조회할 수 없는 Reply의 존재를 숫자로 드러내지 않는다. 목록 전용 필터를 Post의
  직접 조회 권한으로 취급하지 않는다.
- Local Reply와 실제 수신·저장되어 Reply Parent가 연결된 Remote Reply를 같은 기준으로 집계한다.
  아직 수신하지 않았거나 Reply Parent가 연결되지 않은 Remote Post까지 포함하는 전 연합우주 수치는
  제공하지 않는다.
- 본인이 Reply를 작성하거나 삭제한 뒤에는 서버가 확정한 결과를 바탕으로 해당 직접 Parent의 현재 viewer
  수치를 갱신한다. 손자 Reply의 작성·삭제는 원글 수치를 바꾸지 않는다. 실패한 변경이나 확인하지 못한
  조회 결과를 임의의 증감 또는 0으로 대신하지 않는다.
- 다른 Profile의 행동이나 원격 수신으로 바뀐 수치는 해당 데이터를 다시 조회할 때 반영한다. 이 계약은 실시간
  구독을 요구하지 않는다.

### Post 공유 참조

- Content가 있는 Post의 공유 참조는 Web에서 현재 browser origin, Android와 iOS에서 configured Local
  Instance의 canonical origin과 `/{relativeHandle}/{postId}` 경로를 결합한 절대 URL이다.
- Content 없는 Repost의 공유 참조는 Repost 자신의 식별자가 아니라 조회 가능한 직접 Repost Source의 공유
  참조다. 클라이언트는 Repost 자신의 상세 참조를 노출하지 않고, 그 식별자로 직접 진입해도 Source 공유
  참조로 canonicalize한다.
- Repost Source가 조회 정책을 통과하지 못하면 Content 없는 Repost 자체도 후보가 아니므로 공유 참조를
  제공하지 않는다.
- 공유 참조에는 현재 화면의 query와 hash를 포함하지 않고 API origin이나 플랫폼 전용 native deep link를
  사용하지 않는다.
- Web은 현재 접속한 deployment의 origin을 유지하고 Android와 iOS는 configured Web origin을 사용하되, 같은
  Post 공유 경로 선택 규칙을 적용한다.
- 인증하지 않은 guest도 조회할 수 있는 Post의 공유 참조를 복사할 수 있다.
- 공유 참조는 Post Visibility와 Post Eligibility가 허용하지 않은 viewer에게 조회 범위를 넓히지 않는다.

### Post 외부 공유 미리보기

- 외부 공유 미리보기는 위 공유 참조와 같은 Post를 대표한다. Content가 있는 Post·Reply·Quote는 자체
  Author Profile과 현재 Content를 사용하고 Parent나 Quote Source로 대체하지 않는다. 순수 Repost는 조회
  가능한 직접 Source를 사용하며, Source가 Quote이면 그 Quote 자체를 대표한다.
- guest에게 조회 가능한 Post는 Author Profile의 닉네임과 표시용 핸들, 현재 Content의 Plain Text와 공개
  가능한 첨부 이미지를 제공한다. 제목은 `닉네임(@핸들) on KOSMO` 형식으로 표시한다.
  닉네임이 없으면 핸들로 식별하며 Remote 핸들은 domain 구분을 유지한다.
  본문의 한글·이모지·줄바꿈·link·Mention의 읽을 수 있는 표현을 보존하고 내부 식별자나 과거 revision은
  노출하지 않는다. 복수 이미지는 현재 Content의 순서를 유지하고 첫 이미지를 대표 후보로 제공한다.
- Content Warning이 있으면 설명에는 `열람 주의 문구:` 접두어와 경고문만 제공하고 가려진 본문·첨부 이미지·Alt Text는 노출하지 않는다.
  Content Warning 없이 Sensitive Media가 있으면 본문은 제공하되 이미지와 Alt Text를 사이트 기본 자산으로
  대체한다. 이미지가 없거나 사용할 수 없으면 기본 이미지를 쓰고 본문도 없으면 중립적인 안내를 제공한다.
- 비공개·삭제·조회 불가·없는 Post는 개별 작성자·본문·Content Warning·Media 정보를 포함하지 않는 일반
  안내와 기본 이미지를 제공한다. 이 제한은 미리보기 제목·설명·이미지·Alt Text와 문서에 함께 제공하는
  모든 정보에 적용한다.
- 미리보기 공개 범위는 항상 guest 기준이다. 로그인 상태, 선택 Profile과 crawler 식별 때문에 Post
  Visibility·Eligibility, Author Profile·Instance와 Media의 조회 범위가 넓어지지 않는다. Unlisted의 직접
  URL 조회는 검색·발견 범위를 넓히지 않는다. 미리보기 조회를 이유로 원격 Post나 Profile을 새로 수집하거나
  갱신하지 않는다.
- 2026-10-12에 확정한 [PROD-1107](https://linear.app/byulmaru/issue/PROD-1107)의 전달 범위는 현재 guest 조회
  정책을 적용하는 외부 미리보기다. Instance Domain Block의 저장 모델과 공통 조회 정책 도입은 별도
  moderation 작업으로 남기며 이번 미리보기의 선행 조건으로 두지 않는다. 현재의 비공개·삭제된 Post,
  조회 불가 Profile·Instance와 Media에 대한 제한은 유지한다. 이는 외부 미리보기에 한정한 단계적 범위이며 최종
  Domain Block 비노출 정책을 폐기하거나 구현된 것으로 간주하지 않는다. 해당 모델과 공통 정책을 도입하는
  후속 작업에서 미리보기에도 같은 정책을 적용한다.
- 공유 URL을 조회하면 JavaScript 실행·로그인·특정 crawler 식별 없이도 미리보기 정보를 읽을 수 있고,
  사람이 같은 URL을 열면 기존 Post 상세로 진입할 수 있어야 한다. 공개 이미지도 인증 없이 조회할 수 있어야
  하며 이를 위해 제한된 Media의 권한을 풀지 않는다. ActivityPub 표현과 기존 인증·오류 응답은 유지한다.
- 일시적인 미리보기 실패는 기존 앱 진입을 불필요하게 막지 않으며, 다른 Post나 공개할 수 없는 정보를 대신
  제공하지 않는다. 삭제·조회 불가 전환 뒤 새로 생성하거나 재검증한 응답은 이전 콘텐츠를 재사용하지 않는다.
  다른 Post·deployment·표현의 응답이 섞여서는 안 된다.
- 외부 서비스의 카드 배치, 본문 잘림과 이미지 선택·장수는 해당 서비스가 결정한다. 이미 저장된 외부 카드의
  즉시 철회나 일괄 갱신은 보장하지 않으며, Kosmo의 응답 갱신과 외부 서비스의 재조회 결과를 구분한다.

### 원격 Note의 최초 materialization과 Reply Parent

- 검증된 원격 Note는 답글 대상 지정 유무와 관계없이 최초 저장한다. 요청 URI와 Note identity, 단일
  attribution과 작성자 검증, 지원되는 Content 및 수신 한계를 통과해야 한다. 수신 `Create(Note)`의 Note와 지원되는 원문 조회로
  가져온 Note는 모두 아래 [수신 규칙](#activitypub-local-note-표현)에 따라 분류한다. 따라서 Public/Unlisted marker가 없고
  검증된 작성자의 canonical followers URI가 audience에 있는 Note는 원문 조회에서도 Followers Only로 저장한다.
- Reply Parent는 이미 저장된 Post에서만 찾으며, Local Post는 canonical identity로, Remote Post는 저장된 ActivityPub Post identity와의 정확한 URI 일치로만 찾는다.
  Parent identity가 모호하거나 지원되지 않거나, Parent가 없거나 기존 Post 생성 계약상 부적합하면
  Reply Parent 없이 Note 자체를 저장한다. 저장소 장애와 예상하지 못한 오류는 Reply Parent 없이 저장하는 조건이 아니다.
- 최초 수신·저장은 Parent를 원격에서 가져오거나 재귀적으로 저장하지 않는다. 중복 입력은 기존
  Reply Parent 관계를 변경하지 않으며, Reply Parent 없이 저장된 Post의 후속 Parent 연결·갱신·일괄 보정은 별도 생명주기다.
- Quote Source가 Reply이면 Source Note 자체의 identity·author·audience를 기준으로 처리한다. Parent나 Parent
  작성자로 대체하지 않는다. Source 저장은 Quote 승인이나 viewer의 Source 조회 권한을 부여하지 않는다.
- 현재 원문이 지정한 답글 대상을 별도로 보존하지 않으므로 Reply Parent 없이 저장된 Reply의 자동 관계 복구를 보장할 수
  없다. 후속 복구는 대상 식별·검증 근거·재조회 가능성 및 과거 데이터 일괄 보정의 한계를 먼저 확정해야 한다.
  이 후속 과제는 현재 최초 저장의 완료 조건이 아니다.

### 원격 원문의 Media와 작성자 저장 경계

- Public/Unlisted 신규 원문 조회는 기존 [원격 Media 계약](./media.md)을 그대로 적용한다. embedded Image와
  지원되는 image Document 중 원래 순서의 앞 4개 후보만 선택한다. 식별자만 있는 attachment·지원하지 않는 attachment와
  초과분은 추가로 가져오지 않고 제외한다. 선택된 후보의 필수 URL 검증이 실패하면 Note 전체를 거부하며 본문이나
  일부 유효 이미지로 축소 저장하지 않는다. nullable Media Type·Alt Text와 attachment별 Media identity를 보존한다.
- attachment-only Note는 하나 이상의 유효한 이미지가 있으면 허용한다. 신규 원문 조회에서 본문과 유효한
  이미지가 모두 없는 Note는 저장하지 않는다. 이 조건을 기존 Create에 일괄 적용해 기존 동작을 바꾸지 않는다.
- Note identity·작성자 지정 검증은 신규 작성자 저장보다 먼저 수행한다. Note가 지정한 작성자와 실제 저장할
  원격 Profile의 ActivityPub URI가 정확히 일치하는지는 그 원격 Profile을 저장하기 전에 검증한다. 불일치한 원격 Profile을 저장하거나 기존 Profile을 그 ActivityPub URI에
  재연결한 뒤 실패 처리하지 않는다.
- 원격 작성자 Profile과 Post는 서로 독립적으로 원자적으로 저장된다. 원격 작성자의 Profile·ActivityPub 식별 정보·Profile 표현은
  함께 원자적으로 저장된다. Audience나 content/media 검증이 Note를 거부하더라도 이미 저장된 작성자와 그 표현은
  유지한다. 해당 Note의 ActivityPub Post identity 연결, Post, Post Content와 Post 후속 효과는 생성하지 않는다. 유효한 작성자 저장이
  확정된 뒤 Post 저장이 실패하거나 중복으로 끝나도 작성자와 그 표현을 되돌려 삭제하지 않는다. Instance 확보도
  기존처럼 독립적으로 저장되며 Note/Post 실패를 이유로 삭제하지 않는다.
- Post·Post Content·Current Content 관계·ActivityPub Post identity 연결·첨부 Media·최초 Reply Parent 관계는 원자적으로
  함께 확정되거나 함께 되돌려진다. 저장소 장애와 예상하지 못한 오류는 전파한다. Post 후속 효과는 Post 저장이 성공적으로
  확정된 뒤에만 실행하고, 실패·중복에서는 시작하지 않는다. 확정 뒤 후속 효과의 실패는 저장 결과를 되돌리지 않는다.

### ActivityPub Local Note 표현

- Content가 있는 Local Post의 ActivityPub identity는 Author Profile이 연결된 Local Instance의 canonical
  origin과 `/ap/note/{postId}` 경로를 결합한 절대 URI다. `postId`는 Post의 변경되지 않는 식별자이며 Author
  Profile의 handle이나 API가 노출하는 전역 식별자를 사용하지 않는다. Activity를 실행하는 deployment에 설정된
  Local Instance가 다르더라도 이 identity를 대체하지 않는다.
- 같은 Local Post는 프로세스 재시작, 역참조 요청 경로와 후속 Activity 종류에 관계없이 같은 Note URI를
  가진다. Local Post를 위해 remote ActivityPub Post mapping을 만들지 않는다.
- ActivityPub `Note`는 위 URI를 `id`, Author Profile의 canonical ActivityPub URI를 `attributedTo`, Post
  생성 시각을 `published`, Post 공유 참조를 `url`로 제공한다.
- Post에 마지막 수정 시각이 있으면 Note는 그 값을 `updated`로 제공한다.
- Post Content 수정이 새 revision을 만들면 [ADR 0033](../decisions/0033-author-post-content-edit-update-note.md)에 따라 같은 Note
  identity의 `Update(Note)`를 수정마다 별도의 Activity identity로 전달한다. 수신 범위는 outbound `Create(Note)`와 같은
  Post Visibility audience와 Post의 모든 revision에서 Mention된 원격 Profile의 합집합이다. 수정으로 처음 수신 범위에 들어온 원격 Profile에도
  `Update(Note)`만 보내며, 서버에 없는 Note의 Update를 무시하는 구현에서는 받지 못할 수 있다(2026-12-03 제품 결정).
  Quote는 기존 Quote federation 표현을 유지한다.
- canonical Post Content 계약이 정의한 paragraph, text, hard break와 안전한 link 의미를 ActivityPub HTML
  `content`에 투영한다. Content Warning은 있으면 안전한 `summary`로 투영한다. Media node는 HTML에 `<img>`로
  중복하지 않고 document 순서대로 `attachment` Image에 투영하며 Alt Text와 조회 시점의 접근 가능한 URL·MIME
  type을 제공한다. document root의 Sensitive Media는 지원하는 ActivityPub sensitive 속성으로 투영한다. 이
  Local Note 계약은 Post Content node, mark, canonicalization 또는 validation을 다시 정의하지 않는다. Custom
  emoji는 이 표현에 포함하지 않는다. Quote 전용 표현은 아래 Quote federation 정책을 따른다.
- Local Note 역참조, Featured collection, 발신 `Create`와 `Update`는 같은 Current Content의 Mention 본문·tag 표현을
  사용한다. ActivityPub 본문·tag 표현은 Current Content Mention node가 가리키는 Profile 집합과 Post의 현재 Mentioned Profile
  집합의 교집합 중 기존 Profile 조회 조건을 통과해 Profile이 ACTIVE이고 연결 Instance가 SUSPENDED가 아닌 Profile만 본문 link와
  ActivityPub `Mention` tag를 제공한다. Local Profile의 본문 label은 실제 `@handle`이고 link는 설정된 Local
  Instance의 Profile 웹 주소를 사용한다. Remote Profile의 label은 실제 `@handle@domain`이며 link는 저장된
  Profile 웹 주소가 유효한 HTTP(S) URL일 때만 이를 사용하고, 아니면 canonical ActivityPub URI를 사용한다. `Mention` tag의 `href`는
  항상 canonical ActivityPub URI이고 `name`은 본문 label과 같다. 본문에 같은 Profile이 여러 번 나타나면 각
  occurrence를 유지하고 tag는 target당 하나만 제공한다.
- 그 교집합에 Profile이 없거나 target을 resolve할 수 없거나, 조회 조건을 통과하지 못하거나, target이
  지원되지 않거나 malformed이면 본문에는 비링크 `@알 수 없는 사용자`를 표시하고 ActivityPub `Mention` tag를
  생략한다. 이는 ActivityPub 표현의 fallback이다. API와 Web 표시는 표시 대상 revision의 document에서 identity를 해석하며
  같은 revision의 관계를 요구하지 않는다. 기존 Profile 조회 조건은 적용하고 Post 접근은 현재 Post 정책을 따른다. 새 Local 작성과 새 Remote Note 수신에서는 body node identity와 현재 Post의 Mentioned Profile 집합이 일치한다.
  표현을 만드는 중 Remote Profile을 다시 가져오거나 갱신하지 않는다. Mentioned Profiles Post의 발신 `Create(Note)`는
  현재 Post의 Mentioned Profile 관계 중 eligible Remote Profile의 canonical ActivityPub URI만 `to`에 사용하고 `cc`, Public,
  followers collection을 넣지 않는다. 해당 Post의 발신 `Delete`도 같은 remote Mentioned Profiles에게만 전달한다.
  eligible Remote Profile이 없으면 두 Activity 모두 전달 대상이 없다. 이 규칙은 Mentioned Profiles Note 역참조, Featured
  포함, signed fetch 권한, 수신 Mentioned Profiles Note 처리나 Notification을 추가하지 않는다. Canonical Mention node는
  Profile identity만 저장한다. 기존 글 일괄 보정은 이 계약에 포함하지 않는다.
- Public·Unlisted Post의 게시·삭제는 현재 Post의 Mentioned Profile 관계 중 eligible Remote Profile을 기존 수신자에 포함하며, 같은 수신자에는 중복 전달하지 않는다.
  Followers Only와 Mentioned Profiles의 수신 범위는 기존 정책을 유지한다.
- Reply Parent 관계가 있으면 Parent의 ActivityPub Post identity를 `inReplyTo`로 제공한다. Local Parent는
  같은 local Note URI 규칙을 사용하고 remote Parent는 저장된 ActivityPub Post URI를 사용한다. `inReplyTo`는
  requester별 Parent 조회 가능성에 따라 달라지지 않으며, Parent의 실제 표현은 Parent 자체의 역참조 권한으로
  보호한다. Tombstone Parent도 저장 관계가 유지되는 동안 같은 identity를 제공하며, Parent의 물리적
  제거로 Reply Parent 관계가 사라진 뒤에는 `inReplyTo`를 제공하지 않는다.
- Content와 Reply Parent 없이 Repost Source만 있는 Repost는 Note로 표현하지 않는다. 후속 Announce와
  Reaction Activity는 대상 Post의 같은 ActivityPub Post identity를 `object`로 재사용한다.
- 검증된 inbound ActivityPub `Announce`의 발신 계정이 아직 저장되어 있지 않으면 해당 원격 계정을 확인·등록한 뒤
  기존 재게시 조건을 적용한다. 계정을 확인할 수 없거나 사용 불가능한 상태이면 재게시를 만들지 않는다.
- Local Note는 FEP-c0e0 `emojiReactions` collection URI를 광고한다. collection projection은 현재 Note에
  연결된 Reaction 중 ActivityPub identity로 표현할 수 있는 Local Profile과 Remote Profile의 Reaction을 포함하며,
  collection 접근은 Note 역참조와 같은 Post Visibility, Post Eligibility와 Author Profile/Instance availability
  조건을 따른다. Tombstone, Content가 없는 Post 또는 unavailable Post는 Note와 collection을 제공하지 않는다.
- collection item의 `object`는 항상 대상 Local Note URI다. Reaction별 ActivityPub item identity와 `Like`·`EmojiReact`
  투영은 [Reaction](./reaction.md)의 collection projection 계약을 따른다. Remote Note를 새로 가져오거나
  collection을 일괄 보정해 item을 만들지 않는다.

ActivityPub audience는 Post Visibility에서 다음과 같이 투영한다.

| Post Visibility    | `to`                                       | `cc`                        | Note 역참조 조건                                       |
| ------------------ | ------------------------------------------ | --------------------------- | ------------------------------------------------------ |
| Public             | ActivityStreams Public                     | Author followers collection | 인증 없이 허용                                         |
| Unlisted           | Author followers collection                | ActivityStreams Public      | 인증 없이 허용                                         |
| Followers Only     | Author followers collection                | 없음                        | Author 또는 established Follower의 signed fetch만 허용 |
| Mentioned Profiles | Remote Mentioned Profile의 ActivityPub URI | 없음                        | 제공하지 않음                                          |

- 수신 `Create(Note)`는 Note의 `to`·`cc`에서 인식 가능한 audience marker를 다음 우선순위로 분류한다. `to`에
  ActivityStreams Public이 있으면 Public, `to`에는 없고 `cc`에 Public이 있으면 Unlisted, 둘 다 없고 검증된
  remote author의 canonical followers URI가 `to` 또는 `cc`에 있으면 Followers Only다. Public/Unlisted는
  canonical followers URI의 존재를 요구하지 않으며, 이 분류는 Note가 personal/shared inbox로 전달된 경로와
  독립적이다.
- 인식된 marker가 있으면 그 밖의 구문상 유효하게 해석된 Profile·collection URI(공식 ActivityPub/Mastodon
  addressing으로 추가된 Mention addressee 포함), URI의 순서·중복과 foreign/unknown/spoofed-looking followers URI는
  audience를 바꾸거나 Note 전체를 무효화하지 않는다. author canonical followers URI가 있는 경우 foreign
  collection을 분류하려고 원격 조회하거나 `/followers` 경로 휴리스틱을 사용하지 않고 추가 addressee로
  무시한다. 구문이 잘못된 audience는 기존 ActivityPub 어휘 해석과 최상위 Note 기본 검증에서
  처리하며, 이 무시 규칙은 구문상 유효하게 해석된 추가 주소에만 적용한다.
- Public marker와 author canonical followers marker가 모두 없으면 Mentioned Profiles 후보로 분류한다. 수신 `Create(Note)`의 Note와 원격 원문에서
  가져온 Note는 Activity가 도착한 inbox의 종류나 그 inbox의 Profile과 관계없이, 기존 대상 자격을 만족하는
  실제 body Mention node가 하나 이상 ACTIVE Local Profile과 ACTIVE Local Instance를 가리킬 때 저장한다. 검증된 `Mention` tag의 `href`만으로는
  충분하지 않으며, Post의 현재 Mentioned Profile 집합은 실제 검증된 body node identity에서만 만든다. Local Follow는 요구하지 않고, Mention되지 않은 inbox
  recipient는 읽을 수 없다. `to`/`cc`는 기존 Public/Unlisted/Followers marker 우선순위 분류에만 사용하며,
  `to`/`cc`/`bto`/`bcc` 주소만으로 Mention 관계나 Mentioned Profiles 조회 권한을 만들지 않는다. audience 주소가 없거나 Mention과 달라도 검증된
  Mention 수신을 허용한다. Note Update와 과거 Note 복구는 포함하지 않는다.
- 발신자·object·작성자 지정과 최상위 Note의 기본 검증은 여전히 저장 전에 통과해야 한다. 이 검증은
  audience marker가 인식된 Note의 추가 수신 주소를 근거 없이 거부하기 위한 검사가 아니라 저장할 Post Visibility를
  결정하기 위한 경계다.
- 검증된 Followers Only Note의 수신·저장은 Kosmo에 해당 Author를 현재 팔로우하는 Local Profile이 있는지와 무관하다.
  발신자·object·작성자 지정·audience·서명 검증은 그대로 적용하며, 저장된 Post의 viewer 조회는 기존 Post Visibility와
  Post Eligibility를 따른다.
- 수신 `Delete(Note)`는 삭제 대상이 저장된 ActivityPub Post identity와 정확히 일치하고 발신자가 Author Profile에 연결된
  ActivityPub URI와 일치할 때만 기존 Post 삭제 행동으로 해당 remote Post를 Tombstone 전이한다.
  그 identity의 Post는 Current Content가 있는 Note 구조여야 하며, Content 없는 Repost의 Announce identity는
  `Delete(Note)` 대상이 아니다.
  object는 직접 IRI 또는 같은 `id`의 embedded `Tombstone`만 지원하며, 삭제 처리를 위해 원격 object를
  역참조하지 않는다. 일치하는 저장 identity가 없거나 발신자·object·작성자가 일치하지 않으면 아무 상태도 만들거나 변경하지
  않는다.
- remote Post의 Tombstone 전이는 Post, Current Content, 모든 Post Content revision과 ActivityPub Post
  identity 연결을 보존한다. 반복·동시 Delete는 최초 삭제 시각을 보존하고, 이후 같은 object의 중복 `Create(Note)`는
  Tombstone을 다시 Active로 만들지 않는다. 수신 원격 Delete는 Local `Delete` 발신, Repost `Undo` 또는
  Local Notification 정리의 원인이 아니다.

- Followers Only signed fetch는 서명으로 검증된 요청 Profile이 Author이거나 저장된 established Follow 관계의
  Follower일 때만 허용한다. 인증되지 않았거나 식별되지 않은 요청 주체와 Follower가 아닌 Profile에게는 Post가
  없는 것처럼 응답한다.
- Post가 Tombstone이거나 Content가 없거나, Author Profile 또는 Author Profile이 연결된 Local Instance가
  unavailable이거나, 지원하지 않는 Visibility이면 Note를 제공하지 않는다. Author Local Instance의
  origin에서 그 Author Profile과 Note를 역참조할 수 있어야 한다. 이 unavailable 응답은 Post의
  존재를 노출하지 않는다.
- Local Note의 ActivityPub Tombstone, `Delete`, `Create`, `Announce`, `Like`, `EmojiReact`, `Undo` delivery와
  `emojiReactions` collection projection은 각 lifecycle과 delivery 계약이 소유한다.

### ActivityPub Profile Featured collection

- Local ActivityPub Profile은 자신의 canonical 표현에 `featured` URI를 광고한다. Featured collection은
  순서가 있는 0..N 목록이며 기존 Local Note 표현과 Note 역참조 권한 조건을 그대로 따른다. Local KOSMO 화면은
  서버가 정한 순서로 조회 가능한 고정 Post 전체를 표시하고, Remote는 검증된 Featured collection을 원격 순서로 표시한다.
  새 pin은 기존 pin의 상대 순서를 보존해 추가하며 앞·뒤 배치는 이 계약에서 고정하지 않는다. Local Profile의 수동 순서 변경은
  [Profile 객체](./profile.md)의 행동을 따르며, Local Featured collection도 저장된 순서에서 조회 가능한 항목의 상대 순서를 유지한다.
- Public와 Unlisted Post는 공개 Featured collection과 Note 역참조에서 제공한다. Followers Only Post는 Author 또는
  established Follower의 signed fetch에서만 collection membership과 Note를 제공하며, 인증되지 않은 요청·비팔로워
  요청·Mentioned Profiles Post(ActivityPub Direct projection)는 제공하지 않는다. Post의 존재나 private membership을 URI, count 또는 빈 collection 외의 오류로
  추론할 수 있게 해서는 안 된다.
- Local 고정·고정 해제 또는 고정 순서 변경이 확정된 뒤에는 최신 `featured` 표현을 반영하는 Profile `Update(Person)` 전달을 예약한다.
  연속된 변경은 최신 현재 표현 하나의 전달로 병합할 수 있으며 변경별 1:1 전달이나 완료 시간 보장을
  요구하지 않는다. 전달 수단은 이 계약에서 고정하지 않으며, 전달 실패가 이미 확정된 Local 고정 상태를 되돌리지는 않는다.
- Remote Featured collection은 원격 ActivityPub Profile이 광고한 collection을 페이지를 차례로 따라가며 동기화한다. 각 Note가 지정한 canonical
  작성자는 해당 collection을 광고한 원격 Profile의 canonical ActivityPub URI와 일치해야 하며, audience는 기존 Note 검증을 통과해야
  한다. Public/Unlisted는 공개 조회를 지원하고, Followers Only Note는 원격 서버가 요구하는 인증으로 가져온다. 검증된 inbound Add/Remove는 target이 저장된 광고 Featured collection URI와 정확히 일치할 때만 같은 Featured sync를 시작한다. 광고 URI가 아직 저장되지 않은 Remote Profile의 Add/Remove는 다음 refresh까지 무시한다.
  Note 수신·저장은 Kosmo의 현재 Local Follow를 요구하지 않으며, 저장된 Post의 viewer 조회는 기존 Post Visibility와 Post
  Eligibility를 따른다. 다음 페이지 순환을 검출하고 구현이 정한 페이지·항목·크기 한도를 적용한다. 전체 순서 목록을
  가져와 검증한 성공 결과만 원자적으로 교체한다. 가져오기에 실패하면 새 목록을 쓰지 않으며 빈 collection의 근거가 아니다.
  검증된 Remote Profile 표현에 `featured` URI가 없으면 목록을 비운다.

### Quote federation 정책

- FEP-044f의 `quote`와 `QuoteAuthorization`을 정식 경로로 사용한다. 자기 인용 외에는 원문 작성자가 발급한
  유효한 개별 승인을 검증해야 하며, `interactionPolicy` 광고만으로 승인을 대체하지 않는다.
- `QuoteAuthorization` 역참조는 Source를 조회할 수 있는 요청자에게 승인 객체를 제공한다. 승인 객체의
  `interactingObject`는 URI 참조로만 제공하고 embed하지 않는다. 요청자의 Source 조회 권한이 없거나 이를
  확인할 수 없으면 승인 객체 자체를 제공하지 않는다.
- Kosmo 원문에 들어오는 `QuoteRequest`는 요청 주체·인용 Post·Source의 대응과 원문 정책·조회·차단 조건을
  확인해 자동 승인하거나 거절한다. 승인에는 `Accept`와 해당 `QuoteAuthorization`을 연결하고 거절에는
  `Reject`를 사용한다.
- 자기 인용은 QuoteRequest 없이 허용한다. 타인의 원격 Source를 인용하면 `interactionPolicy`의
  automatic/manual 여부, 정책 부재 또는 해석 실패와 관계없이 원문 서버에 `QuoteRequest`를 보낸다.
  본문만 먼저 전달한 뒤 검증된 `Accept`와 유효한 승인 객체를 받으면
  `quote`·`quoteAuthorization`을 반영한 `Update`를 전달한다.
- 원문 작성자의 승인이 필요한 Quote에서 승인 증거가 없거나 유효하지 않거나 검증되지 않으면 승인 대기 상태로
  두고 Source를 노출하지 않는다. 이를 원문 작성자의 거절로 해석하지 않으며, 원격 조회 실패도 승인이 아니다.
  승인 대기 상태에서는 새 `Update(Note)`나 `Accept` 등 상대 서버에서 받은 이벤트를 계기로 다시 검증한다.
  수신 처리가 끝난 뒤에는 원문과 승인 객체를 주기적으로 조회하지 않는다.
- `interactionPolicy`는 작성 전 UI·eligibility 힌트로 사용할 수 있다. 요청자가
  `automaticApproval`과 `manualApproval` 어느 쪽에도 명백히 포함되지 않으면 승인되지 않을 것으로
  예상된다는 정보를 제공할 수 있지만, 정책 자체를 승인 증거로 사용하지 않는다.
- 승인 전·거절·철회 상태에서는 일반 Note 표현이나 자동 생성한 레거시 호환 표현을 통해 정상 인용인 것처럼
  Source 관계를 노출하지 않는다. Quote 작성자가 직접 작성한 Content를 Source lifecycle 때문에 삭제하지
  않는다.
- Remote Source Author가 보낸 `Delete(QuoteAuthorization)`은 발신자가 해당 승인 발급자이고 승인·Source·Quote가
  서로 결속됨을 확인한 뒤 Local Quote의 승인을 철회하고 Source를 숨긴다. 이 수신자는 원본 `Delete`를 Quote
  audience에 중계하거나 대체 `Delete`를 만들지 않는다. 대신 기존 Quote audience에 Source와 승인 참조 및
  자동 생성한 FEP·legacy Quote 표현을 제외한 `Update(Note)`를 전달한다. Quote 작성자가 직접 작성한 본문과
  링크, Quote identity와 공개 범위는 유지되며, 전달 실패가 로컬 철회를 되돌리지 않는다.
- Local Source 삭제 뒤에는 Local Quote에도 같은 `Update(Note)` 표현을 기존 audience에 전달한다. Remote Quote owner에게는
  Source Author가 `Delete(QuoteAuthorization)`을 직접 전달한다. 이 Kosmo 정책은 FEP-044f의 Quote owner가 원본
  Delete를 forwarding해야 한다는 요구와 다르며, 그 forwarding 요구를 준수한다고 주장하지 않는다.
- Source Author가 직접 발신하는 `Delete(QuoteAuthorization)`의 `object`와 `target`에는 객체를 embed하지 않고
  URI 참조만 제공한다.
- 레거시 Quote 속성의 상호운용을 지원하되 FEP 형식이 존재하지만 유효하지 않은 경우 레거시 형식으로
  강등하지 않는다. 승인된 인용에는 `quoteUrl`, `quoteUri`, `_misskey_quote`와 원문 링크의 본문 fallback을
  발신 표현으로 제공한다. 승인 전·거절·철회 상태에서는 자동 생성한 이 표현을 숨기되 직접 작성한 본문은
  유지한다. PROD-902의 OpenSpec을 따라 PROD-924가 구현하고, 기존 원격 Quote 수신 책임은 PROD-792가 유지한다.
- 기존 저장·원격 수신의 Reply+Quote는 `inReplyTo`와 Quote 관계를 독립적으로 표현한다. Source의 승인은
  Parent 또는 다른 Source의 조회 권한이나 인용 승인을 부여하지 않는다.

### 원격 Quote Source 표시

- Remote Quote Approval이 Approved이고 viewer가 Source의 Post Visibility와 Post Eligibility를 모두
  통과할 때만 목록·상세의 기존 Quote 카드에 Source를 표시한다. 승인 자체는 Source 조회 권한이 아니다.
- Pending, Rejected, Revoked이거나 Source가 없거나 조회 불가하면 Source 카드만 숨긴다. 인용 작성자의
  Content, Reply Parent와 자체 Post Eligibility는 독립적으로 유지한다.
- 미저장 Public·Unlisted 원문은 기존 원격 Note 저장 경계를 통해 확보할 수 있다. Followers Only 원문은
  이미 저장된 경우에만 연결하며, 조회 시점에는 현재 viewer의 권한을 다시 적용한다.
- Source가 Reply여도 Source 자체의 identity·Author·Visibility로 판정한다. Parent가 없거나 조회 불가하다는
  이유로 Source를 Parent로 바꾸거나 Source 자체의 조회 권한을 제한하지 않는다.
- 미저장 Followers Only Source의 후속 인증 조회는 인증된 선행 처리에서 검증한 Source URI와
  저장된 Source Author의 대응을 전제로 한다. Quote 작성자·Activity를 전달한 발신자나 URI 형식으로 작성자를 추론하지
  않는다. 이 연결과 조회·저장 직전 권한 재검증은 PROD-793 범위이며 PROD-792에서 private 원문을 새로 저장하지 않는다.
- Local Quote 작성의 Source 제한을 원격 수신에 확대 적용하지 않는다. Profile Block은 현재 Source 조회
  정책의 방향을 따르고, 인용 승인 철회는 별도의 검증된 철회 행동으로 반영한다.
- 이 수신 계약은 직접 Source를 표시하며 재귀적으로 인용을 펼치거나 `quote-inline` 본문을 다시 쓰지 않는다.
- 이 계약의 근거와 후속 범위는 [ADR 0027](../decisions/0027-activitypub-remote-quote-approval.md)에 기록한다.

### 검색

- 검색 후보는 Post Visibility가 Public이고 Post Eligibility를 통과한 Post다.
- Unlisted, Followers Only, Mentioned Profiles Post는 검색 후보가 아니다.
- Domain Limit Instance의 Post는 공개 검색 후보에서 제외한다.
- Profile Block 관계에서 각 viewer의 상대 Profile이 작성한 콘텐츠는 viewer 방향에 관계없이 검색 후보에서
  제외한다.
- Word Mute Rule과 Hashtag Mute Rule은 Search Scope를 포함한 경우에만 viewer별 결과에 적용한다.

## 확정 용어

- 게시: Post
- Post Lifecycle State: Post Lifecycle State
- 답글: Reply
- 답글 부모: Reply Parent
- 재게시: Repost
- 인용 게시: Quote
- 재게시 원본: Repost Source
- 재게시·인용 원본: Repost Source
- 비목록 공개: Unlisted
- 공개 범위: Post Visibility
- 내용 경고: Content Warning
- 민감한 미디어: Sensitive Media
- Tombstone: Tombstone
- 게시 공유 참조: Post Share Reference
- ActivityPub 게시 정체성: ActivityPub Post Identity
- 로컬 Note 표현: Local Note Representation
- `emojiReactions` collection: Local Note가 광고하는 FEP-c0e0 Reaction collection projection
- 마지막 수정 시각: Last Edited At

## 제외/보류

- Repost 취소는 별도 행동이 아니라 Content와 Reply Parent 없이 Repost Source를 가진 Post에 대한 Post 삭제다.
- Mentioned Profiles Post는 Repost할 수 없다.
- 작성자 Post 수정은 [ADR 0033](../decisions/0033-author-post-content-edit-update-note.md)를 따른다. 새 Media 첨부는 [ADR 0035](../decisions/0035-post-edit-new-media.md)를 따른다. 현재 전달은 Alt Text 수정과 과거 revision 조회·복원을
  제공하지 않는다. Post Visibility 변경은 지원하지 않는다.
- 본문의 canonical 표현은 schema version이 식별된 document다. Plain Text는 작성 입력과 읽기·검색·접근성 projection이며 별도 canonical 저장값이 아니다.
- 현재 document V1은 paragraph, text, hard break, 안전한 HTTP(S) link와 Media node를 지원하며, 기존 identity 및 body 검증을 통과한 inbound
  typed Mention은 V1에 additive한 node로 보존한다. Mention node는 저장된 Profile의 stable identity만
  가진다. 수신한 `Mention` tag의 `href`는 이미 저장된 Profile과 ActivityPub URI의 대응을 먼저 확인하며, 알려진 Local/Remote
  Profile은 기존 대응을 그대로 사용한다. 알려지지 않은 원격 대상은 Note당 최대 32개의 고유 원격 ActivityPub URI까지 tag의 `href`로
  조회해 저장할 수 있다. 한도 내 대상의 원격 Profile 조회는 모두 동시에 시작하며, 각 조회는 Note별 하나의 공통 30초 제한을
  공유한다. 제한시간이 끝나면 진행 중인 원격 Profile 조회를 중단한다. 이미 시작한 remote Profile 저장은 제한시간 뒤에도 완료될 수 있다.
  Note 전체는 기존 정책에 따라 유지한다. 한도를 넘거나 개별 resolve가 실패한 target도 건너뛴다. 본문 anchor href나
  `Mention` tag의 `name`은 원격 Profile을 찾거나 가져오는 입력이 아니다. 확인된 typed identity는 body node 생성을 위한 검증 근거일 뿐이며,
  실제 검증된 node가 없으면 Post의 현재 Mentioned Profile 집합에 포함하지 않는다. 본문 anchor href가 확인된 ActivityPub URI, 기존 정상 원격 Profile 저장·갱신이 저장한 Profile URL alias 또는
  Local Profile의 신뢰된 웹 주소와 정확히 일치할 때만 Mention node로 표현할 수 있다. 알 수 없거나 불일치한 anchor는 tag `name`,
  handle 또는 visible label과 관계없이 안전한 일반 link 또는 표시 text로 보존한다. body anchor가 검증된 identity와 일치하지 않으면
  Mention node와 현재 Post 관계를 만들지 않는다. 일반
  link/text와 `to`/`cc` audience는 Mention 관계를 만들지 않는다. 이미 알려진 Remote Profile URL alias가 없으면 본문 대조는 ActivityPub URI만
  사용하며 Mention 수신은 그 원격 Profile을 다시 가져오거나 갱신해 저장된 Profile 웹 주소를 채우지 않는다. 별도의 기존 정상 갱신은 alias를
  갱신·제거할 수 있다. 기존 Post Content 수정, 운영자 또는 일괄 보정은 수행하지 않는다. 원문 anchor의 표시 문자열은 수신 중 자원
  한도 계산에만 사용하고 저장하지 않는다. 표시는 표시 대상 revision의 body node가 가리키는 Profile을 조회해 `relativeHandle`을 파생하며, Profile을
  조회할 수 없으면 비링크 `@알 수 없는 사용자`를 표시한다. `pre`와 일반 rich-text editor는 지원하지 않는다.
- ActivityPub Direct·limited audience 수신 Note의 저장은 [PROD-359](https://linear.app/byulmaru/issue/PROD-359) 계약을 따른다.
  현재 Mentioned Profile 집합과 body node 조건은 [ADR 0032](../decisions/0032-current-post-mentions-from-body-nodes.md)를, Local Note Mention body/tag projection은 [ADR 0030](../decisions/0030-post-content-mention-identity.md)과
  [PROD-1102](https://linear.app/byulmaru/issue/PROD-1102)를 따르며, Mentioned Profiles Post의 발신 `Create(Note)` 수신자 지정은 위 규칙을
  따른다. Custom emoji는 후속 계약에 남기고, inbound
  Note의 typed Mention 보존은 별도 수신 계약을 따른다.
- Quote 정책은 [ADR 0029](../decisions/0029-quote-consent-and-federation.md)과
  [PROD-902](https://linear.app/byulmaru/issue/PROD-902)를 따른다. 로컬 작성은 PROD-431,
  federation·승인 발급·철회는 PROD-924, 원격 Quote 수신·검증은 PROD-792가 구현한다.
- 이번 사이클에는 게시글별 인용 허용 설정만 제공한다. Profile의 새 Post 인용 허용 기본값 설정은
  [PROD-925](https://linear.app/byulmaru/issue/PROD-925)의 Backlog 범위이며 현재 출시를 막지 않는다.
- Local Quote 작성·발신, Kosmo Source용 QuoteRequest와 승인 발급, 미저장 Followers Only Source의
  인증 조회, 주기적 승인 재검증, 역방향 인용 목록과 Quote 알림은 원격 Quote 수신과 별도 계약이다.
- 수신한 `Update(Note)`로 Remote Post 내용을 갱신하는 것은 [ADR 0034](../decisions/0034-remote-post-content-edit-update-note.md)가 정의하며 이 제외 항목에서 대체되었다. 다른 viewer 화면에 수정을 실시간으로 반영하는 것은 포함하지 않는다.

### Quote의 비동기 처리와 동일 작성 시도 — 2026-11-16

Quote는 미디어 처리 중에도 같은 작성 시도의 재제출을 기존 게시 요청에 합류시킨다. 최초 입력의
Account·Profile·본문·Source·Media와 처리·이용 권한 선택을 결속하며 변경된 입력은 거절한다.
최초 접수 창은 이미 접수된 업로드·게시 처리 및 보관된 결과 회수의 기한과 구분한다. 긴 미디어 처리로
접수된 시도를 새 작성으로 바꾸거나 만료시키지 않는다. 결과를 확인할 수 없는 오래된 시도는 안전하게
거절하며 새 Post를 만들지 않는다. 일반 Post·Reply의 별도 재제출은 기존처럼 새 서버 요청이다.
