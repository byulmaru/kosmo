# Notification Preference 객체

## 정의

Notification Preference는 Account가 [Notification](./notification.md) Type별로 알림과 Push를 받을지 정한 개인
설정이다. Profile 범위 Type은 Account와 대상 Profile의 조합마다 따로 정하고, Operational은 Account에 하나만 둔다.
새 Post 알림 여부는 [Follow Relationship](./follow-relationship.md)이 소유하며 이 객체에 포함하지 않는다.

## 상태

이 객체는 별도 상태 차원을 가지지 않는다.

## 속성

| 속성              | 타입/nullability        | 검증 정책                                                                  | 존재 조건 | 조회 조건     | 조회 권한                          |
| ----------------- | ----------------------- | -------------------------------------------------------------------------- | --------- | ------------- | ---------------------------------- |
| Notification Type | Notification Type, 필수 | Followee Post를 제외한 Type                                                | 항상      | 소유자의 설정 | `NotificationPreference.Recipient` |
| 알림 받기         | boolean, 필수           | 기본값은 true다. Operational은 항상 true다                                 | 항상      | 소유자의 설정 | `NotificationPreference.Recipient` |
| Push 받기         | boolean, 필수           | 기본값은 true다. Post Edited는 Push를 보내지 않으므로 값을 제공하지 않는다 | 항상      | 소유자의 설정 | `NotificationPreference.Recipient` |

바꾼 적이 없는 설정은 기본값으로 조회한다.

## 관계

| 관계              | 대상                    | 방향                               | cardinality | 존재 조건                 | 조회 조건     | 조회 권한                          |
| ----------------- | ----------------------- | ---------------------------------- | ----------- | ------------------------- | ------------- | ---------------------------------- |
| Recipient Account | [Account](./account.md) | Notification Preference -> Account | 1 -> 1      | 항상                      | 소유자의 설정 | `NotificationPreference.Recipient` |
| 대상 Profile      | [Profile](./profile.md) | Notification Preference -> Profile | 1 -> 0..1   | Type이 Operational이 아님 | 소유자의 설정 | `NotificationPreference.Recipient` |

같은 Account, 대상 Profile, Type 조합에는 Notification Preference가 하나만 존재한다. 같은 Profile을 함께 쓰는 다른
Account의 설정에는 영향을 주지 않는다.

## 행동

| 행동                         | 행동 주체 | 대상 객체               | 입력값                                               | 권한                                                     | 조건                                                                                      | 결과                                 |
| ---------------------------- | --------- | ----------------------- | ---------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------ |
| Notification Preference 변경 | Account   | Notification Preference | Type, 대상 Profile, 알림 받기 또는 Push 받기의 새 값 | `Account.Active`, Profile 범위 Type이면 `Profile.Member` | Operational의 알림 받기와 Post Edited의 Push 받기는 바꿀 수 없다. 값을 하나 이상 입력한다 | 입력한 값만 바뀌고 나머지는 유지된다 |

알림 받기를 false로 바꿔도 Push 받기의 값은 유지되며, 다시 true로 바꾸면 이전 Push 받기 값이 적용된다.

## 권한

| 권한                               | 사실                                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------- |
| `NotificationPreference.Recipient` | 요청 Account가 Recipient Account이고, 대상 Profile이 있으면 그 Profile의 현재 Membership을 가진다 |

## 조회 정책

- 알림 받기가 false인 Type은 그 Account에게 새 Notification을 만들지 않으며 Push도 보내지 않는다.
- Push 받기가 false이면 Notification은 만들고 Push만 보내지 않는다.
- 변경은 이후의 생성과 전달에만 적용한다. 이미 저장된 Notification과 Read State를 바꾸지 않고, 꺼 둔 동안
  만들지 않은 Notification을 소급 생성하지 않는다.
- 같은 Post가 여러 Type에 해당할 때의 선택은 [Notification](./notification.md)의 대표 Type 정책을 따른다.

## 확정 용어

- Notification Preference: Account가 Type별로 정한 알림과 Push 수신 설정.

## 제외/보류

- 팔로우하는 Profile이 보낸 알림만 받는 조건은 현재 범위에서 제외한다.
