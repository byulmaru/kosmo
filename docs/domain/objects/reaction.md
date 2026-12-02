# Reaction 객체

## 정의

Reaction은 Profile이 Post에 남기는 유니코드 이모지 반응이다.

## 상태

이 객체는 별도 상태 차원을 가지지 않는다. 객체의 존재가 현재 Reaction을 뜻한다.

## 속성

| 속성          | 타입/nullability | 검증 정책                      | 존재 조건 | 조회 조건           | 조회 권한 |
| ------------- | ---------------- | ------------------------------ | --------- | ------------------- | --------- |
| Reaction Type | 문자열, 필수     | 허용 Reaction Type 중 하나     | 항상      | Post 조회 정책 통과 | 없음      |
| 생성 시각     | 시각, 필수       | 생성 결과로 기록하며 변경 불가 | 항상      | Post 조회 정책 통과 | 없음      |

## 관계

| 관계    | 대상                    | 방향                | cardinality | 존재 조건 | 조회 조건           | 조회 권한 |
| ------- | ----------------------- | ------------------- | ----------- | --------- | ------------------- | --------- |
| Profile | [Profile](./profile.md) | Reaction -> Profile | 1 -> 1      | 항상      | Post 조회 정책 통과 | 없음      |
| Post    | [Post](./post.md)       | Reaction -> Post    | 1 -> 1      | 항상      | Post 조회 정책 통과 | 없음      |

같은 Profile/Post/Reaction Type 조합에는 Reaction이 하나만 존재한다.

## 허용 Reaction Type

Reaction Type은 Emoji 16.0의 완전 수식 Unicode emoji 3,781개를 허용한다. 이 범위는 유한한 허용 목록이며,
그 밖의 Unicode 문자열과 사용자 정의 이모지는 허용하지 않는다.

다음 여섯 Type은 전체 허용 목록 중 빠른 반응 선택지다.

- `🥹` (`U+1F979`)
- `❤️` (`U+2764 U+FE0F`)
- `🎉` (`U+1F389`)
- `👀` (`U+1F440`)
- `☘️` (`U+2618 U+FE0F`)
- `🌈` (`U+1F308`)

빠른 반응 목록의 나열 순서는 Reaction Type 표시 순서를 정의하지 않는다.

## 행동

| 행동          | 행동 주체 Profile | 대상 객체 | 입력값              | 권한                                                 | 조건                                                                                          | 결과                                                                                              |
| ------------- | ----------------- | --------- | ------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Reaction 추가 | Profile           | Reaction  | Post, Reaction Type | Account 요청일 때 `Account.Active`, `Profile.Member` | 행동 주체가 Active/Normal Profile이고 Instance Service가 Active이며 Post 조회 정책을 통과한다 | 같은 조합의 Reaction이 없으면 생성하고, 이미 있으면 기존 Reaction을 유지한 채 멱등 성공한다       |
| Reaction 삭제 | Profile           | Reaction  | Post, Reaction Type | Account 요청일 때 `Account.Active`, `Profile.Member` | 행동 주체가 Active/Normal Profile이고 Instance Service가 Active이다                           | 같은 Profile/Post/Type의 Reaction이 존재하면 제거하고, 없으면 상태를 바꾸지 않은 채 멱등 성공한다 |

Reaction 추가는 Post 조회 정책과 별도로 행동 주체 Profile과 Post Author Profile 사이에 Profile Block이 없어야
한다. 이 상호작용 조건은 양방향 적용한다.

Reaction 삭제는 입력한 Post와 Reaction Type에서 행동 주체 Profile의 현재 관계만 식별한다. 다른 Profile이
소유한 Reaction은 변경하지 않는다. 오래 지연된 삭제 요청이 그 사이 같은 조합으로 다시 생성된 현재 Reaction을
제거할 수 있으며, selected Profile이 즉시 같은 Reaction을 다시 생성할 수 있는 낮은 위험의 소셜 상호작용으로
이 가능성을 수용한다.

## ActivityPub 수신 투영

- Remote `Like`와 `EmojiReact`를 보낸 원격 Profile이 아직 저장되어 있지 않으면 그 원격 Profile을 확인·등록한 뒤
  기존 Reaction 추가 조건을 적용한다. 확인할 수 없거나 사용할 수 없는 원격 Profile로는 Reaction을 만들지 않는다.
  대상은 파생 Local Note URI 또는 저장된 Remote Post URI로 식별되는 기존 Post다.
- Activity의 `actor`는 저장된 Remote Profile actor URI와 일치해야 하고, `object`는 대상 Post의 ActivityPub
  identity와 일치해야 한다. `Like`와 `EmojiReact`의 `to`·`cc` 등 audience는 Post Visibility를 정의하지 않으며,
  대상 Post Author를 포함하지 않거나 생략되어도 수신 Reaction의 유효성 또는 권한 증거로 사용하지 않는다.
  personal inbox와 shared inbox는 같은 actor·object·Post 조회 검증을 사용한다.
- `content`가 허용 Reaction Type과 정확히 일치하면 해당 Type을 사용한다. `content`가 없거나 지원하지 않는
  Unicode, custom emoji shortcode 또는 tag를 사용하면 `❤️`로 투영하며 custom emoji 객체를 만들지 않는다.
- `Like(content)`와 `EmojiReact(content)`는 같은 규칙을 사용한다. Legacy `EmojiReaction`과 Misskey
  `_misskey_reaction`은 수신 계약에 포함하지 않는다.
- 수신한 Activity의 URI와 그로 생성된 Reaction은 ActivityPub 전용 1:1 관계로 연결해 원자적으로 함께 저장한다.
  같은 URI로 같은 원격 Profile, 대상 Post, Type을 다시 전달하면 기존 관계를 유지한 채 멱등 성공한다. 같은 URI를
  다른 원격 Profile, 대상 Post 또는 Type으로 재사용한 전달은 기존 관계를 바꾸지 않는다.
- `Undo`는 저장된 Activity URI를 직접 가리키거나 같은 URI의 `Like` 또는 `EmojiReact`를 내장할 수 있다.
  `Undo`를 보낸 원격 Profile이 원래 Reaction을 보낸 원격 Profile과 일치할 때만, 저장된 연결로 찾은 정확한
  Reaction과 그 연결을 원자적으로 함께 제거한다. `Undo` 대상을 원격 서버에서 다시 가져와 확인하지 않는다.
- 새 Reaction이 실제 생성되거나 `Undo`로 실제 제거된 경우 기존 Reaction Notification 생성·정리 생명주기를
  적용한다. Notification 실패는 Reaction과 ActivityPub 연결 결과를 바꾸지 않는다.

## ActivityPub 발신 투영

- Local Profile의 application action으로 실제 생성된 `❤️` Reaction은 `content: "❤️"`를 가진 `Like`로
  전달한다. 실제 생성된 나머지 허용 Type은 정확한 Type을 `content`에 가진 `EmojiReact`로 전달한다.
  `Like`는 별도 canonical 좋아요 객체가 아니라 기본 Reaction인 `❤️`의 호환 표현이다.
- Local Reaction activity URI는 immutable Reaction ID에서 `/ap/reaction/{reactionId}`로 파생한다. 같은 Reaction의 반복 직렬화는 activity type과 관계없이 같은 URI를 사용한다.
- Activity의 `actor`는 행동 주체 Local Profile의 canonical actor URI이고, `object`는 대상 Post의
  ActivityPub identity다. Local Post는 파생 Note URI를, 저장된 Remote Post는 기존 ActivityPub Post URI를
  사용한다. 행동 주체 Profile의 ActivityPub identity와 Activity URI, 서명 키 identity는 행동 주체 Profile이
  속한 Local Instance의 canonical origin에서 정해지며, 서버에 설정된 단일 Instance와 일치하는지로 발신을
  제한하지 않는다.
- 발신 대상은 저장된 Remote Post Author다. 대상 Post Author를 `to`에 포함하고, 저장된 shared inbox가 있으면
  이를 우선하며 없으면 personal inbox로 직접 전달한다. 행동 주체의 followers collection에는 전달하지 않는다.
  Local Post 대상 Reaction과 Local ActivityPub identity를 소유하지 않는 Profile의 application action에는 원격으로
  보낼 Activity를 만들지 않는다.
- Remote Post Author의 Profile과 Instance가 available하고 Instance State가 `Active`일 때만 전달을
  시도한다. `Unresponsive` 대상에는 현재 상태를 유지한 채 전달을 시도하지 않으며 `Suspended` 대상은
  기존 Post 조회 정책에 따라 Reaction 추가 대상이 아니다.
- Followers Only Remote Post의 새 `Like` 또는 `EmojiReact`는 전달 시점에도 행동 주체가 Post Author를 Follow할
  때만 전달한다. 이전에 전달된 Reaction을 실제 삭제하는 `Undo`는 그 사이 Follow 관계가 사라져도 원격 상태를
  철회하기 위해 전달한다.
- 같은 Profile/Post/Type의 멱등 추가는 기존 Reaction을 유지하고 새 Activity 전달을 만들지 않는다.
  Reaction이 실제 제거된 경우에만 원본 `Like` 또는 `EmojiReact`를 내장한 `Undo`를 전달한다. `Undo` URI는 원본 activity URI에 `#undo`를 결합하고, 원본 activity URI를 생성과 취소 delivery의 같은 ordering key로 사용한다.

## ActivityPub emojiReactions collection projection

- Local Note가 광고한 FEP-c0e0 `emojiReactions` collection은 대상 Local Post에 현재 존재하는 Reaction 중
  ActivityPub identity로 표현할 수 있는 Local Profile과 Remote Profile의 Reaction을 모두 포함한다. 삭제되어
  현재 존재하지 않는 Reaction, Profile이나 Activity의 ActivityPub identity를 표현할 수 없는 Reaction과
  unavailable Post의 Reaction은 item으로 노출하지 않는다.
- `❤️` Reaction은 `content: "❤️"`를 가진 `Like` item으로, 나머지 허용 Reaction Type은 정확한 Type을
  `content`에 가진 `EmojiReact` item으로 표현한다. 각 item의 `object`는 대상 Local Note URI다.
- Local Reaction item의 `actor` URI와 `/ap/reaction/{reactionId}` activity URI는 Reaction Profile이 속한 LOCAL Instance의 canonical origin에서 파생한다. Remote Reaction item은 저장된 ActivityPub actor URI와 activity URI를 그대로 재사용하며, collection을 채우기 위해 Remote Profile이나 Note를 새로 fetch하거나 backfill하지 않는다.
- collection은 대상 Local Note와 동일한 Post Visibility, Post Eligibility와 Author Profile/Instance availability
  조회 조건을 적용한다. Mentioned Profiles처럼 Note 자체를 제공하지 않는 Visibility에는 collection도 제공하지 않는다.

## 권한

| 권한             | 종류      | 성립 조건                                  |
| ---------------- | --------- | ------------------------------------------ |
| `Reaction.Owner` | 객체 종속 | 행동 주체 Profile이 Reaction의 Profile이다 |

## 조회 정책

- Reaction은 대상 Post 조회 정책을 그대로 따른다.
- Post의 Reaction 조회 결과는 Reaction Type별 개수와 Reaction을 남긴 Profile 목록을 제공한다.
- Post를 조회하는 현재 selected Profile에는 자신이 남긴 현재 Reaction 목록을 제공한다. guest 또는 selected
  Profile이 없는 viewer에게 이 목록은 비어 있다.
- Reaction Type별 개수는 대상 Post에 현재 존재하는 모든 Reaction을 포함하며, Post를 조회할 수 있는
  viewer 사이에서 달라지지 않는다.
- Profile 목록에는 viewer가 조회할 수 있는 Profile의 Reaction만 포함한다.
- Post의 Reaction Type 요약은 각 Type에 현재 존재하는 Reaction 중 가장 이른 생성 시각 오름차순으로
  표시한다. 같은 가장 이른 생성 시각에는 제품상 Type 우선순위를 뜻하지 않는 결정적 최종 순서를 적용한다.
  한 Type의 현재 Reaction이 모두 제거됐다가 다시 생성되면 새로 존재하는 Reaction의 가장 이른 생성
  시각으로 순서를 정한다.

## 확정 용어

- 반응: Reaction

## 제외/보류

- 좋아요, 부스트 같은 별도 canonical term은 사용하지 않는다.
- 허용 목록 밖 Unicode와 custom emoji Reaction 저장, legacy `EmojiReaction`, Misskey `_misskey_reaction`
  확장은 지원하지 않는다.
- `emojiReactions` collection은 custom emoji, legacy `EmojiReaction`, Misskey extension 또는 Remote Note를 새로
  가져오거나 소급 수집하는 것을 지원하지 않으며, Reaction API 계약을 변경하지 않는다.
