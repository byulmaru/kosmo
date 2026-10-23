# Notification 객체

## 정의

Notification은 도메인 활동의 결과 또는 운영 안내를 Recipient Account에게 직접 전달하는 개별 알림이다.
Profile 범위 알림은 대상 Profile을 함께 가지며, Operational 알림은 Account만 대상으로 한다.

## 상태

### Read State

| 값     | 의미           |
| ------ | -------------- |
| Unread | 아직 읽지 않음 |
| Read   | 읽음 처리됨    |

### Notification Type

| 값             | 의미                                                   |
| -------------- | ------------------------------------------------------ |
| Mention        | Recipient Profile이 Post에 멘션됨                      |
| Reply          | Recipient Profile의 Post에 Reply가 작성됨              |
| Reaction       | Recipient Profile의 Post에 Reaction이 생성됨           |
| Repost         | Recipient Profile의 Post가 Repost됨                    |
| Quote          | Recipient Profile의 Post가 Quote됨                     |
| Post Edited    | Recipient Profile과 관계된 Post가 작성자에 의해 수정됨 |
| Follow         | Recipient Profile이 팔로우됨                           |
| Follow Request | Recipient Profile에 Follow Request가 생성됨            |
| Followee Post  | 알림 Preference 대상 Followee가 Post를 작성함          |
| Operational    | Recipient Account 대상 운영 알림                       |

## 속성

| 속성      | 타입/nullability | 검증 정책                                                 | 존재 조건          | 조회 조건        | 조회 권한                |
| --------- | ---------------- | --------------------------------------------------------- | ------------------ | ---------------- | ------------------------ |
| 생성 시각 | 시각, 필수       | 생성 결과로 기록하며 변경 불가                            | 항상               | Recipient만 조회 | `Notification.Recipient` |
| 읽음 시각 | 시각, nullable   | Read 전이 결과로 기록하며 변경 불가                       | Read State가 Read  | Recipient만 조회 | `Notification.Recipient` |
| 운영 제목 | 문자열, 필수     | Operational 알림 제목                                     | Type이 Operational | Recipient만 조회 | `Notification.Recipient` |
| 운영 본문 | 문자열, 선택     | 본문이 제공되면 해당 본문                                 | Type이 Operational | Recipient만 조회 | `Notification.Recipient` |
| 운영 링크 | 문자열, 필수     | 내부 경로 또는 HTTP(S) 외부 링크; 실행 가능한 scheme 거부 | Type이 Operational | Recipient만 조회 | `Notification.Recipient` |

## 관계

| 관계                        | 대상                                            | 방향                                | cardinality | 존재 조건                                                       | 조회 조건        | 조회 권한                                            |
| --------------------------- | ----------------------------------------------- | ----------------------------------- | ----------- | --------------------------------------------------------------- | ---------------- | ---------------------------------------------------- |
| Recipient Account           | [Account](./account.md)                         | Notification -> Account             | 1 -> 1      | 항상                                                            | Recipient만 조회 | `Notification.Recipient`                             |
| Recipient Profile (대상)    | [Profile](./profile.md)                         | Notification -> Profile             | 1 -> 0..1   | Type이 Operational이 아님                                       | Recipient만 조회 | `Notification.Recipient`                             |
| Related Post                | [Post](./post.md)                               | Notification -> Post                | 1 -> 0..1   | Mention/Reply/Reaction/Repost/Quote/Post Edited/Followee Post   | Recipient만 조회 | `Notification.Recipient`, 대상 객체의 일반 조회 권한 |
| Related Profile             | [Profile](./profile.md)                         | Notification -> Profile             | 1 -> 0..1   | Operational을 제외한 Type                                       | Recipient만 조회 | `Notification.Recipient`, 대상 객체의 일반 조회 권한 |
| Source Reaction             | [Reaction](./reaction.md)                       | Notification -> Reaction            | 1 -> 0..1   | Type이 Reaction                                                 | Recipient만 조회 | `Notification.Recipient`, 대상 객체의 일반 조회 권한 |
| Source Repost               | [Post](./post.md)                               | Notification -> Post                | 1 -> 0..1   | Type이 Repost, Content와 Reply Parent 없이 Repost Source가 있음 | Recipient만 조회 | `Notification.Recipient`, 대상 객체의 일반 조회 권한 |
| Related Follow Request      | [Follow Request](./follow-request.md)           | Notification -> Follow Request      | 1 -> 0..1   | Type이 Follow Request                                           | Recipient만 조회 | `Notification.Recipient`, 대상 객체의 일반 조회 권한 |
| Related Follow Relationship | [Follow Relationship](./follow-relationship.md) | Notification -> Follow Relationship | 1 -> 0..1   | Type이 Follow 또는 Followee Post                                | Recipient만 조회 | `Notification.Recipient`, 대상 객체의 일반 조회 권한 |

Notification은 Recipient Account를 항상 하나 가진다. Operational Notification에는 대상 Profile이 없고,
나머지 Type에는 Recipient Profile을 대상 Profile로 둔다.
Operational Notification은 Related Post·Related Profile이나 별도의 원인 객체 관계를 갖지 않으며,
운영 링크가 활성화할 목적지다.
Reply Notification의 Related Post는 원인 행동으로 생성된 Reply Post이고 Related Profile은 Reply Author
Profile이다.
Reaction Notification의 Source Reaction은 알림을 만든 원인 Reaction이다. Related Post와 Related Profile은
각각 Source Reaction의 Post와 Profile에 일치해야 한다.
Repost Notification의 Source Repost는 알림을 만든 원인 Repost Post다. Related Post와 Related Profile은
각각 Source Repost의 Repost Source와 Author Profile에 일치해야 한다.
Quote Notification의 Related Post는 원인 Quote Post이고 Related Profile은 Quote Author Profile이다.
Quote Notification의 Recipient Profile은 Related Post의 direct Repost Source Author Profile이다. 원문은 이 Post 관계에서
식별하며 Notification을 위해 별도의 Post 구조 관계를 만들지 않는다.

## 행동

| 행동                                       | 행동 주체 | 대상 객체                     | 입력값                                                                  | 권한                                       | 조건                                                                                                                                                                                 | 결과                                                                                                          |
| ------------------------------------------ | --------- | ----------------------------- | ----------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Notification 생성                          | 시스템    | Notification                  | Type, Recipient Account, 대상 Profile, Type별 데이터와 필요한 원인 객체 | `System.NotificationSource`                | Profile 범위는 생성 시 대상 Profile의 현재 Membership으로 수신 집합을 정하고 Type별 억제 정책을 적용한다                                                                             | 입력 Notification Type과 Read State=Unread인 Notification이 생성된다                                          |
| Post 삭제 후 Notification 정리             | 시스템    | Notification                  | 삭제가 확정된 Post                                                      | `System.NotificationSource`                | 삭제 Post가 Notification의 원인 Post 또는 상호작용 대상 Post다                                                                                                                       | 삭제 확정 뒤 대응 Notification을 정리한다                                                                     |
| 상호작용 Notification 정리                 | 시스템    | Notification                  | 정리 대상 Notification                                                  | `System.NotificationSource`                | Post 삭제 정리 대상 외에 원인 객체가 있는 Type의 필수 관계 결손·원인 Recipient 불일치·Recipient 기준 Related Post/Profile 비가용 (Recipient 자체의 복구 가능한 비활성화·정지는 제외) | 시점과 성공을 보장하지 않고 Notification 제거를 Best Effort로 시도한다                                        |
| Profile Notification 지정 읽음 처리        | Account   | Notification 목록             | Notification ID 목록                                                    | `Account.Active`, `Notification.Recipient` | Type이 Operational이 아닌 입력 항목 중 요청 Account가 현재 조회할 수 있는 Notification이다                                                                                           | 처리 가능한 입력 항목은 Read가 되고 읽음 시각이 최초 기록된다. 이미 Read이면 상태와 읽음 시각을 바꾸지 않는다 |
| Account Operational Notification 읽음 처리 | Account   | Operational Notification 목록 | Notification ID 목록                                                    | `Account.Active`, `Notification.Recipient` | 요청 Account의 Operational Notification이다                                                                                                                                          | 처리 가능한 입력 항목은 Read가 되고 최초 읽음 시각을 보존한다                                                 |

작성자 Post Content 수정이 새 revision을 만들면 Post Edited Notification을 현재 revision과 관계가 있는 Local Profile에게 생성한다.
관계는 새 revision의 Mention, Post의 direct Repost, Reaction, Quote(승인되었거나 승인이 필요 없는 Quote)다. 작성자 자신, 비활성 Profile, Remote Profile은 제외하고, 같은 Profile은 한 번만 받는다.
각 Recipient에게는 Post Edited 조회·생성 억제 정책과 Post 조회 권한을 적용한다. Post Edited Notification은 push를 보내지 않는다.
Source는 새 Post Content이므로 같은 revision을 여러 번 저장해도 Recipient별로 한 행만 남는다. 수정으로 관계가 바뀌어도 이미 생성된 알림은 회수하지 않는다.

Local Post 작성과 ActivityPub Post 수신은 각 Type의 생성 조건에 따라 Reply, Quote, Mention Notification을 기본
생성한다. 과거 게시물 가져오기로 명시된 저장 요청은 Post와 그 관계를 유지하면서 새 Reply, Quote, Mention
Notification과 그에 따른 push를 생성하지 않는다. 일반 Post 게시의 기존 Notification 생성 동작은 유지한다. 작성자 Post Content 수정이 새 revision을 만들면 현재 Mentioned Profile 집합에 새로 들어온 Profile에게 Mention Notification 생성 조건을 적용한다. 집합에서 빠진 Profile의 기존 Mention Notification은 제거하지 않는다.

Post 삭제 후 정리는 Local·Remote 여부와 관계없이 Mention·Reply·Quote·Repost를 직접 일으킨 Post와 Reaction 대상
Post, Reply Parent Post, Quote의 direct Repost Source Post, Repost의 Source Post를 대상으로 한다. Reply Parent만
삭제되어도 그 Reply Post를 원인으로 하는 Mention Notification은 이 정리로 제거하지 않는다. 삭제 후속 처리에서
정리 실패는 Post 삭제 결과를 바꾸지 않으며 정리를 재시도한다. 완료 전까지 Notification은 목록과 Unread 개수에
나타날 수 있고, 정리 완료 후 다음 조회부터 제외된다.

### Profile Notification 지정 읽음 처리

- Account는 한 요청에 0개 이상의 Notification ID를 지정할 수 있다.
- 시스템은 입력 ID 중 Recipient Account가 요청 Account와 같고, 대상 Profile이 있으면 요청 Account가 현재 그
  Profile의 Membership을 가지며 현재 조회 정책을 통과하는 서로 다른 Profile Notification만 Read 처리한다.
- 존재하지 않거나 Notification이 아니거나 Recipient Account가 요청 Account와 다르거나 요청 Account가 대상
  Profile의 Membership을 가지지 않거나 현재 조회할 수 없는 입력 ID는
  조용히 제외하며, 존재 여부나 제외 이유를 응답으로 노출하지 않는다.
- 빈 목록이거나 모든 입력 ID가 제외돼도 성공한 no-op이다.
- 중복 ID와 이미 Read인 Notification은 멱등적으로 처리하며 최초 읽음 시각을 보존한다.
- 입력에 없는 Notification은 요청 처리 중 새로 생성된 항목을 포함해 변경하지 않는다. 시스템은 입력 목록을
  요청 시점에 조회할 수 있는 Unread Notification 전체로 확장하지 않는다.
- 처리 실패 시 입력 목록의 일부 Notification만 변경된 상태를 남기지 않는다.

### Reaction 묶음 읽음 처리 · PROD-1207

- Reaction 묶음의 읽음 대상은 조회 당시 그 묶음에 포함된 Notification 전체다. 대표 Profile 사진으로
  표시되지 않은 구성원도 포함하며, 조회 이후 새로 도착한 Notification은 포함하지 않는다.
- 이미 Read인 구성원의 최초 읽음 시각은 유지하고, 이후 도착한 구성원은 Unread로 남긴다.
- 모두 읽음은 현재 로드된 Reaction 묶음의 조회 당시 구성원과 로드된 일반 Notification만 대상으로 한다.
  아직 불러오지 않은 묶음이나 일반 Notification까지 확장하지 않는다.
- 기존 Recipient 권한과 지정 읽음 처리의 멱등성·실패 원자성을 유지한다. 읽음의 입력 시점과 이동은
  [Notification presentation](../../design/notifications.md#reaction-묶음-표시--prod-1207)을 따른다.

### Reaction/Repost 목록의 이동 · PROD-1078

- 반응·재게시 알림의 프로필 사진을 활성화하면 사진에 표시된 행위자의 Profile로 한 번 이동한다.
- 사진 외의 게시글 이동 영역은 기존 Related Post로 이동하며, 사진 활성화가 게시글 이동을 함께 실행하지 않는다.
- 각 이동에서 지정된 Notification의 Best Effort Read를 한 번 시작한다. 읽음 요청의 지연이나 실패는 이동을 막지 않는다.
- 사진을 여러 개 표시하는 경우 각 사진의 프로필을 독립적으로 선택할 수 있어야 한다. 이 표시 계약은 알림 집계나 생성 정책을 바꾸지 않는다.
- 다른 알림 유형의 기존 이동과 읽음 처리는 유지한다. 사진 배치와 입력 영역은 [Notification presentation](../../design/notifications.md#반응재게시-사진의-독립-이동--prod-1078)을 따른다.

### Operational Notification 조회와 읽음 처리

- Recipient Account가 Active이고 해당 Profile의 Membership을 가지면 그 Profile의 Notification 목록과 Unread
  개수는 요청 Account와 대상 Profile이 모두 일치하는 Profile Notification과 해당 Account의 Operational
  Notification을 함께 포함한다. Account 단독 Operational Notification은 Account가 Membership을 가진 각 Profile의
  Notification 목록에 같은 Notification ID와 Read State로 나타난다.
- Notification 읽음 처리는 요청에 지정된 ID 중 각 권한 범위에서 현재 조회 가능한 항목만 읽음 처리한다.
  Active Account는 자신의 Recipient Account와 현재 Membership이 일치하는 Profile Notification 및 자신의
  Operational Notification을 지정할 수 있다. 존재하지 않거나 다른 Recipient에게 속하거나 현재 조회할 수 없는 ID는
  조용히 제외한다.
- 빈 ID 목록, 중복 ID와 이미 Read인 항목은 성공한 멱등 처리다. 최초 읽음 시각을 보존하며, 입력에 없는 항목을
  요청 중 새로 생성된 알림까지 확장해 읽음 처리하지 않는다.
- Operational Notification 목록에서 항목을 활성화하면 이동을 기다리게 하지 않고 Best Effort Read를 시작한다.
  Push를 탭해 목적지로 이동하는 동작은 Read State를 바꾸지 않는다.

### Operational Notification 수동 발송과 재시도

- 각 수동 발송은 고유한 발송 식별자로 식별한다. 최초 수신자 집합을 성공적으로 확정한 시점에 Active인 Account를
  대상으로 고정하며, 그 뒤 가입하거나 Active가 된 Account를 같은 발송의 재시도에 추가하지 않는다.
- Operational Notification Push는 최초 수신자 확정 뒤에도 전달 시점에 Account State가 Active인 설치만 대상으로 한다.
- 같은 발송 식별자와 제목·본문·링크로 재시도해도 기존 Notification과 그 데이터, 읽음 시각을 바꾸지 않는다.
  같은 발송 식별자를 다른 제목·본문·링크와 함께 재사용하면 발송을 실패 처리한다.

### Profile 범위 Notification 수신 Account

- 각 Profile 범위 Notification 생성 시도는 대상 Profile의 현재 Membership을 가진 Account를 기준으로 수신자를
  정한다. Owner와 Member 역할은 수신 자격을 바꾸지 않는다. 지연되거나 실제 재시도된 생성 시점에 원인 행동 뒤 합류한
  Account도 수신자가 될 수 있다. Membership 변경만으로 Notification 생성이나 재시도를 시작하지 않으며, 이후 생성
  시도의 수신 집합도 고정하지 않는다.
- 원래 행동을 한 Account를 확인할 수 있으면 그 Account는 대상 Profile의 수신 집합에서 제외하며, 같은 Account가 속한
  다른 대상 Profile에도 동일하게 적용한다. Follow Request의 원래 행동 Account는 요청자이며, 승인된 Follow도 이 Account를
  유지하고 승인 Account로 바꾸지 않는다. Remote·legacy 원인에서 행동 Account를 알 수 없으면 Profile Membership만으로
  추정하지 않는다. CSV following import는
  원래 행동 Account를 전달하지 않으므로 같은 Account의 다른 Local Profile이 Follow 또는 Follow Request 알림을 받을
  수 있다. 이 경우에도 기존 Membership 조회 권한은 바뀌지 않는다.
- Reply, Reaction, Repost, Quote에서 원인 행동 Profile과 대상 Profile이 같아 기존 정책상 자기 행동을 억제하는
  경우에는 그 대상 Profile의 모든 Account 수신자를 억제한다. Profile이 다르면 원래 행동 Account만 제외하고
  다른 대상 Profile Membership Account는 수신 자격을 유지한다.
- 같은 Profile 범위 Notification의 각 Recipient Account는 해당 Profile과 묶인 별도 Notification, ID, Read State를
  가진다. 재시도 때 같은 원인·Account·대상 Profile의 Notification이 남아 있으면 중복 생성하지 않고 기존 ID, Read
  State와 최초 읽음 시각을 유지한다. Account 단독 Operational Notification은 하나의 Notification과 Read State를
  Account의 모든 Profile Notification 목록에서 공유한다.
- Membership이 없어지면 해당 Profile Notification은 현재 조회할 수 없고, 다시 Membership을 얻으면 아직 남아 있는
  자기 Account·Profile의 Notification만 기존 ID와 Read State로 조회할 수 있다. Membership 변경만으로 이미 저장된
  Notification을 다른 Account에게 복사하거나 소급 생성·재구성하지 않는다. 기존 Best Effort 정리 정책은 그대로 적용하며,
  이력·보존·복구는 그 범위를 넘어 보장하지 않는다. Followee Post는 기존의 독립 정책을 따른다.

### Type별 생성 관계

| Notification Type | Recipient                                                                             | 필수 원인 관계                                                                           |
| ----------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Mention           | Mentioned Profile                                                                     | Related Post, Related Profile                                                            |
| Reply             | Reply Parent의 Author Profile                                                         | Related Post, Reply Author인 Related Profile                                             |
| Reaction          | Post Author Profile                                                                   | Source Reaction, Related Post, Reaction Owner인 Related Profile                          |
| Repost            | Source Post Author Profile                                                            | Source Repost, Related Post, Repost Author인 Related Profile                             |
| Quote             | direct Repost Source Author Profile                                                   | Quote인 Related Post, Quote Author인 Related Profile, Quote의 direct Repost Source       |
| Follow            | Followee Profile                                                                      | Follower인 Related Profile, Related Follow Relationship                                  |
| Post Edited       | 수정 시점에 Post와 관계가 있는 Local Active Profile(Mention, Repost, Reaction, Quote) | Source Post Content(수정으로 생긴 현재 revision), Related Post, 작성자인 Related Profile |
| Follow Request    | Followee Profile                                                                      | Related Follow Request, Follower인 Related Profile                                       |
| Followee Post     | Follower Profile                                                                      | Related Post, Followee인 Related Profile, Related Follow Relationship                    |
| Operational       | Account                                                                               | 제목, 선택적 본문, 내부·외부 링크                                                        |

### Reply/Mention 수신자별 분류와 중복 처리

2026-09-08 사용자 승인으로 확정한 정책이다. 알림 생성은 저장된 유효 Mention 관계에 대해 출처
종류를 제한하지 않는다.

- 분류 기준은 해당 Post가 답글인지 여부만이 아니라 각 Recipient와 원인 Post의 관계다.
- Mention의 원인과 Related Post는 Recipient를 멘션한 원인 Post이며, Related Profile은 그 Post의
  Author Profile이다. 같은 원인 Post에서 같은 Recipient를 여러 번 멘션해도 원인은 하나이며,
  동일 원인·Recipient 쌍에 Mention Notification은 최대 하나만 존재한다.
- Recipient의 Post에 답하면서 같은 Recipient를 멘션한 경우, 같은 원인 Post에 대해 해당 Recipient에게
  Reply Notification 하나만 생성하고 Mention Notification을 중복 생성하지 않는다.
- 타인의 Post에 답하면서 Recipient를 멘션한 경우, 해당 Recipient에게는 Mention Notification이다.
  그 글이 Reply라는 이유만으로 해당 Recipient의 Mention을 Reply로 바꾸거나 제외하지 않는다.
- 여러 Profile이 멘션되면 각 Recipient별로 분류한다. 같은 Post가 원글 작성자에게는 Reply,
  다른 Mentioned Profile에게는 Mention의 원인이 될 수 있다. 각 Recipient의 조회·생성 억제 정책은
  그대로 적용한다.
- Mention 대상이 원인 Post 작성자와 Profile Block 관계(어느 방향이든)에 있으면 그 Recipient에게 Mention
  Notification과 push를 만들거나 보내지 않는다. Block은 Mention 작성 자체를 막지 않으므로 이 억제만 적용한다.

표시 문구와 원글 미리보기 여부는 [Notification presentation](../../design/notifications.md)이
소유하며, 알림 UI의 구성만으로 Related Post나 Recipient 관계를 바꾸지 않는다.

## 권한

| 권한                        | 종류      | 성립 조건                                                                                               |
| --------------------------- | --------- | ------------------------------------------------------------------------------------------------------- |
| `Notification.Recipient`    | 객체 종속 | Recipient Account가 요청 Account와 같고, 대상 Profile이 있으면 현재 Account-Profile Membership을 가진다 |
| `System.NotificationSource` | 독립      | 시스템이 Notification 생성 원인의 반영 주체다                                                           |

## 조회 정책

### Reaction 알림 묶음 · PROD-1207

[PROD-1207](https://linear.app/byulmaru/issue/PROD-1207)에서 확정한 인앱 목록 정책이다.
정책 확정은 서버·앱 구현이나 배포 완료를 의미하지 않는다.

- 같은 Recipient Account·Recipient Profile·대상 Post의 Reaction Notification을 이모지 종류와 관계없이
  묶는다. 묶음의 첫 반응부터 48시간으로 제한하고 이후 반응은 새 묶음으로 구분한다. 달력 날짜별 또는
  무기한 묶음으로 바꾸지 않는다. 다른 Notification Type의 묶음이나 Push에는 적용하지 않는다.
- 묶음의 인원은 서로 다른 반응 Profile 수이며, 이모지별 수는 해당 묶음의 Reaction 수다. 같은 Profile의
  서로 다른 이모지는 인원으로 한 번만 세고 이모지별로 각각 센다.
- 목록을 새로 조회할 때 묶음은 남아 있는 최신 반응 시각순으로 정렬한다. 새 구성원이 Unread이면 기존 구성원의 Read 여부와
  관계없이 묶음은 미확인이다. 미확인 수는 Unread 구성원이 있는 Reaction 묶음 수와 다른 Type의 개별
  Unread Notification 수를 합산한다. Recipient 범위와 원본 객체의 조회 권한을 우회하지 않는다.
- 반응 취소 후 해당 Notification을 제외하고 인원·이모지별 수·미확인 수를 다시 계산한다. 빈 묶음은 제거하고
  남은 구성원의 Read State는 유지한다. 최신 반응이 취소되면 남은 최신 반응 시각을 사용한다.
  기존 비동기 정리 경계를 유지하며 취소 직후 모든 화면에 즉시 반영되는 보장은 추가하지 않는다.
- 기존에 남아 있는 Reaction Notification에도 같은 정책을 적용하는 것을 우선한다. 기존 Read State와
  최초 읽음 시각을 보존하며, Notification 재생성이나 Push 재전송을 하지 않는다. 삭제된 원본을 복원하는
  요구는 아니다. 조건부 전환 대안은 아래 제외/보류에 기록한다.
- 묶음의 모든 반응이 취소되어 비면 그 묶음은 종료한다. 이후 같은 수신 범위·게시글에 새 반응이 도착하면 새 반응부터 새 48시간 묶음을 시작한다. 일부 반응만 취소되면 기존 묶음의 기준 시각과 식별은 유지한다.
- 기존 개별 알림 조회·미확인 수·읽음 계약은 유지하고 묶음 목록과 묶음 기준 미확인 수를 추가로 제공한다. 앱은 PROD-1209에서 새 묶음 계약으로 전환한다.
- 묶음과 일반 알림이 섞인 목록의 연속 페이지 조회는 첫 조회 때 정한 항목 순서를 유지한다. 페이지 사이 반응 추가·취소로 아직 조회하지 않은 항목이 빠지거나 이미 조회한 항목이 다시 나오지 않는다. 새 항목은 재진입·새로고침 때 반영하며, 삭제된 항목·빈 묶음·현재 조회 권한이 없는 항목은 건너뛴다.
- 순서 고정은 구성원·집계·읽음 상태를 과거 값으로 고정하지 않는다. 각 페이지는 현재 조회 가능한 내용을 반환하고, 그 페이지에서 받은 구성원 ID가 읽음 대상이다. 연속 조회의 유효기간이 끝나면 이전 결과에 새 순서를 이어 붙이지 않고 첫 페이지부터 새 목록으로 교체한다.

### 공통 조회 정책

- Recipient가 Related Post 또는 Related Profile을 볼 수 없는 경우 새 Notification을 생성하지 않는다.
- Reply, Reaction, Repost, Quote의 Recipient Profile과 원인 행동의 Related Profile이 같으면 새 Notification을
  생성하지 않는다.
- Recipient의 Profile Mute, Profile Block, Profile Domain Block을 적용한다.
- Profile Mute는 Recipient가 Owner이고 Related Profile이 Target인 관계 중 만료 시각이 없거나
  현재 시각보다 미래인 관계를 적용한다. 만료 시각이 현재 시각과 같거나 과거이면 그 Mute로
  새 Notification을 억제하지 않는다. 만료만으로 과거에 억제한 Notification을 소급 생성하지 않는다.
- Notification Scope를 포함한 Word Mute Rule과 Hashtag Mute Rule이 일치하면 새 Notification을
  생성하지 않는다.
- Hashtag Mute Rule의 Profile Tag 기준은 새 생성 판단 시점에 저장된 원인 행동자 Related Profile의
  구조화된 Profile Tag를 검사한다. Recipient Profile이 Owner인 적용 중인 Notification Scope Rule의
  Target Hashtag와 canonical identity가 하나라도 일치하면 Exclude·Collapse 모두 생성을 억제한다.
  게시물에 해당 Hashtag가 없어도 적용하며, Related Profile을 가진 Profile 대상 알림에 적용한다.
- Profile Tag 기준과 게시물 Hashtag 기준은 독립적인 억제 사유이며 어느 하나가 일치하면 생성하지 않는다.
  Operational 알림에는 Profile Tag 기준을 적용하지 않고, 이후 태그·Rule 변경으로 기존 Notification의
  존재와 Read State를 바꾸거나 기존 알림을 다시 판정하지 않는다.
- Post Notification Mute의 Root Post thread에 속한 Reply, Reaction, Repost Notification은 생성하지
  않는다.
- Domain Block Instance에서 온 원인 객체는 새 Notification을 만들지 않는다.
- Followee Post는 Follow Relationship의 새 Post 알림 Preference가 true일 때만 생성한다.
- Follow Request Notification은 Related Follow Request가 존재하는 동안만 유지한다.
- Follow Request가 승인, 거절 또는 취소되면 대응하는 Follow Request Notification을 제거한다.
- Follow Request 또는 Follow Relationship이 제거되면 이를 직접 원인으로 가진 Notification도 제거한다.
- Notification 직접 조회, 목록, Unread 개수와 읽음 처리는 정확한 Recipient Account를 기준으로 한다. 대상 Profile이
  있는 Notification은 요청 Account가 그 Profile의 현재 Membership을 가진 경우에만 접근할 수 있다. Related
  Post/Profile의 현재 조회 가능성은 저장된 Notification의 접근 권한과 별개다. Related Post/Profile과 원인 객체는 각각
  현재 요청의 일반 객체 조회 권한을 적용하며, 조회할 수 없으면 값 없음 또는 unavailable로 반환한다. Recipient
  권한으로 원본 객체 접근을 우회하지 않는다.
- 원인 Follow 관계, Follow Request, Reaction 또는 Post를 조회할 수 없다는 이유만으로 같은 Notification의 독립적으로 조회할 수 있는 Related Profile/Post를 숨기지 않는다. Follow Request와 Reaction 원본은 각 원본 객체의 조회 권한을 따른다.
- Post 삭제 정리 대상 외의 필수 원인 관계 결손·Recipient 불일치·Related Post/Profile 비가용에 따른 기존 비동기 Best Effort 정리 정책을 유지한다. 이미 남아 있는 legacy unavailable Notification도 이 정책을 따른다. 정리 전까지 Notification이 남아 있으면 Recipient는 그 Notification을 조회할 수 있으며, 정리 뒤까지 보존하는 계약은 아니다.
- 기존 Profile Notification을 Account 수신으로 전환할 때 Membership이 하나인 Profile의 Notification은 그 Account에
  기존 ID, 생성 시각, Read State와 읽음 시각을 유지해 연결한다. 내부 공유 Profile의 기존 Notification은 현재
  Membership Account마다 복사하며 원래 생성 시각과 Read State·읽음 시각을 유지하고 새 Push를 보내지 않는다. 이 전환
  뒤의 Membership 변경은 이전 Notification의 복사나 재구성을 시작하지 않으며 기존 Best Effort 정리 정책은 그대로
  적용한다.
- Profile Block pair 정책은 Related Post/Profile과 그 속성의 기존 접근 조건에 적용한다. Profile Block 생성은 새 Profile Block 관계를 만들면서 함께 제거한 Follow 객체를 직접 원인으로 가진 Notification을 그 관계 생성과 함께 원자적으로 제거한다. 다른 Notification은 원인 객체를 조회할 수 없다는 이유만으로 숨기지 않으며 기존 비동기 정리 정책은 유지한다. 이미 있는 Block의 생성 재요청이나 Block 해제의 보상 정리로 확장하지 않는다. 생성이 확정된 뒤 별도 후속 효과의 성공·실패는 이미 성공한 Profile Block 관계와 그 원자적 결과를 바꾸지 않는다.
- Mute가 나중에 생성되어도 기존 Notification의 존재와 Read State는 바꾸지 않는다.

### Quote Notification

- Local 작성과 Remote 수신에서 발생한 Quote 모두 별도 Quote Notification Type으로 제공한다.
- Quote Notification을 선택하면 Related Post인 Quote 자체의 canonical 상세로 이동한다. 인용된 Source의
  상세로 직접 이동하지 않는다.
- Quote 자기 행동 억제와 원래 행동 Account 제외는 위 Profile 범위 Notification 수신 정책을 따른다.
- Recipient가 Quote와 direct Repost Source를 각각 조회할 수 있어야 새 Quote Notification을 생성한다.
  저장된 Notification의 조회는 Recipient 권한을 따른다. Related Post와 direct Source는 현재 요청의 일반 Post 조회
  권한을 적용하며, 조회할 수 없어도 Notification이나 다른 접근 가능한 Post의 정책을 바꾸지 않는다.
- 같은 Quote Post가 같은 대상 Profile에 Reply, Mention, Quote Notification 후보를 만들면 각 Type의 생성·Mute
  조건을 먼저 적용하고, 최초 선택에서 남은 후보 중 Reply, Mention, Quote 순서로 한 유형을 선택해 해당 Profile의
  수신 Account 집합에 적용한다. Account마다 서로 다른 대표 Type을 고르지 않는다. Followee Post는 독립적이다.
- 우선순위는 최초 대표 Notification 선택에만 적용한다. 이미 저장된 대표 Notification은 ID, Type, Read State와
  최초 읽음 시각을 유지하며, 이후 더 높은 우선순위 Type이 생성 가능해져도 추가·교체하거나 소급 생성하지 않는다.
  따라서 Quote 승인 전에 Mention 또는 Reply가 먼저 생성된 경우 승인으로 Quote Notification을 추가하거나 기존
  Notification의 Type을 바꾸지 않는다. 이 승인 처리로 기존 Notification과 Read State·최초 읽음 시각을 변경하지
  않으며, 다른 사유에 따른 조회·정리는 해당 Type의 기존 정책을 따른다. 이 선택의 근거는
  [ADR 0028](../decisions/0028-quote-notification-policy.md#2026-10-12-사용자-지정-우선순위)에 기록한다.
- Followee Post Notification은 이 중복 제거 대상에 포함하지 않고 기존 독립 정책을 따른다.
- Profile Mute는 Quote Author를 대상으로 검사한다. Notification Scope의 Word Mute Rule과 Hashtag Mute Rule은
  게시물 기준으로 Quote의 내용과 Hashtag를 검사하며, direct Source의 내용과 Hashtag를 다시 검사하지 않는다.
  Hashtag Mute의 Profile Tag 기준은 Quote Author의 Profile Tag를 검사하고 Source Author의 태그로 대신
  판정하지 않는다.
- Post Notification Mute는 direct Repost Source가 속한 원문 Root Post thread를 기준으로 검사한다.
  Quote 자체가 다른 thread에 속하더라도 이 기준은 바뀌지 않는다. Reply 후보는 자신의 Parent thread 기준을
  따르며, Quote의 thread Mute를 Mention 후보에 적용하지 않는다.
- Remote Quote Notification은 승인이 확인된 뒤 최초 한 번만 생성한다. 미승인·무효·철회 상태에서는
  생성하지 않는다. 같은 Quote의 재처리나 재승인으로 새 Notification을 만들지 않는다.
- Local 작성에서도 인용 관계가 승인되어 Source를 정상 표시할 수 있는 시점에 최초 생성 여부를 판단한다.
  Remote Source의 승인 대기 중이거나 거절된 상태에서는 Quote Notification을 생성하지 않는다.
- 최초 생성 판단에서 Mute·조회 권한 때문에 억제된 Quote는 나중에 조건이 풀려도 소급 생성하지 않는다.
  기능 도입 전의 Quote에도 소급 알림을 만들지 않는다. 이 정책이 적용되는 Remote Quote의 최초 승인 시점은
  생성 판단 시점으로 인정한다. 저장된 Notification의 Quote와 direct Source가 다시 조회 가능해지는 것은 새 알림 생성과 구분한다.
- Post 삭제를 동반하지 않는 Block·공개 범위 변경 등으로 Quote 또는 direct Source를 현재 조회할 수 없어도 저장된 Notification은 Recipient
  권한으로 조회한다. Related Post와 direct Source는 현재 요청의 일반 Post 조회 권한을 적용해 값 없음 또는 unavailable이 될 수 있다.
  이와 같은 다른 unavailable 사유의 Best Effort 비동기 정리는 기존 정책을 따른다.
- Post 삭제 이외의 비동기 정리 전에 조회 제한이 풀리면 저장된 Notification의 Quote와 direct Source가 다시 조회 가능해질 수 있다. 이때 Notification ID,
  Read State와 최초 읽음 시각은 유지된다. 물리 정리 뒤 보존이나 복원을 보장하는 계약은 아니다.
- 승인 철회에 따른 정리는 기존 Best Effort 정책을 따른다. Quote Post나 direct Source Post가 삭제되면 삭제 확정 뒤 위 Post 삭제 정리 정책을 따른다. 정리가 완료될 때까지 대응 Notification이 조회될 수 있으며, 정리된 Notification은 같은 Quote의 재처리·재승인으로 새로 만들거나 복원하지 않는다.
- Quote 전용 보존 예외는 두지 않는다. Recipient 자체의 일시 비활성화·정지만으로 제거하지 않는 공통
  정책은 그대로 적용하며, 이를 Quote나 direct Source 조회 불가 전반의 보존 보장으로 확대하지 않는다.

## 확정 용어

- 알림: Notification
- 읽음 상태: Read State
- 알림 유형: Notification Type
- 수신자: Recipient

## 제외/보류

- PROD-1207의 기존 알림 적용은 우선안이다. PROD-1208에서 과거 데이터 처리·48시간 경계 보존·전환 비용을
  검증하고 큰 부담이 확인되면 승인된 대안인 출시 이후 생성 알림부터 적용하는 방식을 근거와 함께 기록한다.
  검증 없이 기존 알림을 제외하지 않는다.
- 반응 취소 기록 유지 대안은 취소 제외 방식이 너무 복잡한 경우에만 허용된 조건부 대안이다. 현재 선택은
  기존 삭제 흐름을 따르는 취소 제외이며, 대안 채택 시 이 문서와 표시 계약을 함께 정렬한다.

- Remote Quote의 승인 판정 자체는 원격 인용 관계 계약을 따르며 이 문서에서 legacy 승인을 추정하지 않는다.
- Post 삭제 정리 대상 이외의 조회 불가 Notification 비동기 제거를 event-driven 처리로 전환하거나 현재 범위를 넘어 대량 처리하는 방식은
  후속 capability에서 결정한다.
- Recipient Profile의 일시 비활성화·정지는 비동기 물리 제거 원인에서 제외한다.
