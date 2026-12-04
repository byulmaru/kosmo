# Follow Request 객체

## 정의

Follow Request는 Follower Profile이 승인제 Followee Profile에게 보낸 팔로우 요청이다. 성립된 관계는
[Follow Relationship](./follow-relationship.md)이 소유한다. Request는 방향성을 가진 Follower/Followee pair의
Pending 상태를 나타내며, 같은 pair의 Follow 생성과 Follow Request의 생성·승인·원격 수락·거절·취소는 한 번에 하나씩 순서대로 처리된다.

## 상태

이 객체는 별도 상태 차원을 가지지 않는다. 객체의 존재가 Followee Profile의 처리를 기다리는 Pending 요청을
뜻한다. 승인, 거절 또는 취소로 대기가 끝나면 객체를 제거한다.

## 속성

| 속성      | 타입/nullability | 검증 정책                      | 존재 조건 | 조회 조건   | 조회 권한                   |
| --------- | ---------------- | ------------------------------ | --------- | ----------- | --------------------------- |
| 생성 시각 | 시각, 필수       | 생성 결과로 기록하며 변경 불가 | 항상      | 요청 당사자 | `FollowRequest.Participant` |

## 관계

| 관계             | 대상                    | 방향                      | cardinality | 존재 조건 | 조회 조건   | 조회 권한                   |
| ---------------- | ----------------------- | ------------------------- | ----------- | --------- | ----------- | --------------------------- |
| Follower Profile | [Profile](./profile.md) | Follow Request -> Profile | 1 -> 1      | 항상      | 요청 당사자 | `FollowRequest.Participant` |
| Followee Profile | [Profile](./profile.md) | Follow Request -> Profile | 1 -> 1      | 항상      | 요청 당사자 | `FollowRequest.Participant` |

같은 Follower/Followee 조합에는 Pending Follow Request가 하나만 존재한다.

## 행동

| 행동                | 행동 주체 Profile | 대상 객체      | 입력값           | 권한                                       | 조건                                                                                                                                              | 결과                                                                                                                                                       |
| ------------------- | ----------------- | -------------- | ---------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Follow Request 생성 | Follower Profile  | Follow Request | Followee Profile | `Account.Active`, `Profile.Member`         | 두 Profile이 다르고 Active/Normal이며 Followee의 Approval Policy가 Approval Required다. 양방향 Block, Domain Block, 기존 관계/Pending 요청이 없다 | Pending Follow Request가 생성되고 대응 Notification은 생성이 확정된 뒤 비동기로 생성된다                                                                   |
| Follow Request 승인 | Followee Profile  | Follow Request | 없음             | `Account.Active`, `FollowRequest.Followee` | Follow Request가 존재하고 두 Profile이 Active/Normal이며 차단 관계와 기존 Follow Relationship이 없다                                              | Follow Request를 제거하고 새 Post 알림 Preference=false인 Follow Relationship을 원자적으로 생성하며 요청 Notification은 승인이 확정된 뒤 비동기로 정리된다 |
| Follow Request 거절 | Followee Profile  | Follow Request | 없음             | `Account.Active`, `FollowRequest.Followee` | Follow Request가 존재한다                                                                                                                         | Follow Request를 제거하고 Notification은 제거가 확정된 뒤 비동기로 정리된다                                                                                |
| Follow Request 취소 | Follower Profile  | Follow Request | 없음             | `Account.Active`, `FollowRequest.Follower` | Follow Request가 존재한다                                                                                                                         | Follow Request를 제거하고 Notification은 제거가 확정된 뒤 비동기로 정리된다                                                                                |

승인과 거절 결과는 Follow Request 상태로 보존하지 않는다. 거절 또는 취소 뒤 다시 요청하려면 새 Follow Request를
생성하며, 새 요청은 같은 pair의 이전 요청 처리가 모두 끝난 뒤 처리된다. 원격 요청의 승인과 거절도 같은 저장 생명주기를
적용한 뒤 그 결과의 전달을 ActivityPub `Follow` 연합 규칙에 맡긴다.

승인·거절·취소의 행동 주체가 해당 역할의 Profile이 아니면 Follow Request가 존재하지 않는 경우와 구분하지 않고
같은 결과로 거부한다. 이 행동은 비참여자나 반대 역할의 Profile에게 Request 존재 여부를 노출하지 않는다.

Follow Request 생성은 권한 검증 뒤 Approval Required 확인과 Request 저장을 원자적으로 적용한다. 생성 결과는
Notification과 원격 전달 같은 후속 효과를 기다리지 않고 먼저 반환되며, 후속 효과는 정해진 순서대로 처리되고
실패하면 재시도된다. Request는 승인, 원격 수락, 거절 또는 취소 중 하나로 끝날 때까지 Pending으로 남는다.

승인, 원격 수락, 거절, 취소는 같은 pair의 다른 행동과 순서대로 처리된다. 각 행동의 저장 결과는 확정 즉시 반환되며,
Request 정리, Follow Relationship 생성, Notification 정리에 따른 후속 효과는 그 뒤 정해진 순서대로 처리된다.
Pending 중 Request의 후속 효과가 최종 실패해도 Request는 Pending으로 남고 이후의 승인·원격 수락·거절·취소를 계속
처리한다. 후속 효과의 실패는 이미 확정된 Request나 Follow Relationship을 되돌리지 않는다.

처리 결과 응답이 유실되어 재시도하면 Request나 Follow Relationship을 중복 생성하지 않지만, 기존 Request나 관계가 이번
시도로 만들어졌다고 추론해 생성 후속 효과를 다시 만들지도 않는다. 승인 또는 원격 수락을 재시도할 때 같은 pair에 남은 Request가 없고 같은 pair의 Follow Relationship이 있으면 승인이 성립한 것으로 수렴하되, 누락된 후속
효과는 다시 만들지 않는다. 같은 pair의 처리가 진행 중일 때 들어온 요청은 새 처리를 시작하지 않고 진행 중인 처리가 받으며, 이전 처리가
끝난 뒤의 새 요청은 새 처리로 시작한다. Initial `FOLLOW`는 실행 중인 run의 중복 admission을 합치지만, PENDING을 유지한 terminal no-op 뒤에는 participant
복구 후 같은 exact-row command를 다시 실행할 수 있도록 별도 호출이 새 transport Update ID를 사용한다.

원격 서버에서 받은 ActivityPub `Follow`의 발신자·대상·수신자 검증과 `Accept`의 직접 전달은 그 수신 처리가 맡으며, pair 처리의 후속 효과로 옮기지 않는다. 원격 서버에서 시작된 행동의 후속 효과는 그 행동을 다시 ActivityPub
`Follow`로 원격 서버에 되돌려 보내지 않는다.

## 권한

| 권한                        | 종류      | 성립 조건                                                 |
| --------------------------- | --------- | --------------------------------------------------------- |
| `FollowRequest.Follower`    | 객체 종속 | 행동/요청 Profile이 Follow Request의 Follower Profile이다 |
| `FollowRequest.Followee`    | 객체 종속 | 행동/요청 Profile이 Follow Request의 Followee Profile이다 |
| `FollowRequest.Participant` | 객체 종속 | 요청 Profile이 Follower 또는 Followee Profile이다         |

## 조회 정책

- Follow Request는 Followers Only Post 접근 권한이나 Follow Relationship을 만들지 않는다.
- 처리 이력과 원격 delivery 상태 보존 방식은 Follow Request가 소유하지 않는다.

## 확정 용어

- 팔로우 요청: Follow Request

## 제외/보류

- 원격 follow delivery 실패, 재시도, 동기화 상태는 구현/연합 스펙으로 분리한다.
- Profile 삭제 행동은 이 객체를 직접 삭제하는 생명주기로 정의하지 않는다. 운영자가 저장소에서 직접 삭제해 진행
  중인 pair 처리와 저장된 Request가 어긋나는 경우는 알려진 운영 위험이며, 도메인 계약에 일반적인 고아 객체
  정리를 추가하지 않는다.
