# Follow Relationship 객체

## 정의

Follow Relationship은 Profile 간 성립된 follower/followee 방향 관계다. 승인 대기는
[Follow Request](./follow-request.md)가 소유하고, 승인·거절 처리 결과는 Follow Request에 보존하지 않는다. 같은
방향의 Follower/Followee pair에 대한 Follow 생성과 승인 대기 행동은 한 번에 하나씩 순서대로 처리된다. 수신한
ActivityPub `Move`로 Followee Profile이 바뀔 때 새 관계나 요청을 만드는 것도 이 객체의 현재 생명주기를 따른다.

## 상태

이 객체는 별도 상태 차원을 가지지 않는다. 객체의 존재가 성립된 팔로우 관계를 뜻한다.

## 속성

| 속성                           | 타입/nullability | 검증 정책                      | 존재 조건 | 조회 조건            | 조회 권한            |
| ------------------------------ | ---------------- | ------------------------------ | --------- | -------------------- | -------------------- |
| 생성 시각                      | 시각, 필수       | 생성 결과로 기록하며 변경 불가 | 항상      | 관계 당사자          | `Follow.Participant` |
| 관계별 새 Post 알림 Preference | boolean, 필수    | 생성 시 기본값은 false다       | 항상      | follower의 개인 설정 | `Follow.Follower`    |

## 관계

| 관계             | 대상                    | 방향                           | cardinality | 존재 조건 | 조회 조건   | 조회 권한            |
| ---------------- | ----------------------- | ------------------------------ | ----------- | --------- | ----------- | -------------------- |
| Follower Profile | [Profile](./profile.md) | Follow Relationship -> Profile | 1 -> 1      | 항상      | 관계 당사자 | `Follow.Participant` |
| Followee Profile | [Profile](./profile.md) | Follow Relationship -> Profile | 1 -> 1      | 항상      | 관계 당사자 | `Follow.Participant` |

같은 follower/followee 조합에는 Follow Relationship이 하나만 존재한다.

## 행동

| 행동                         | 행동 주체 Profile | 대상 객체           | 입력값           | 권한                                | 조건                                                                                                                                                                                                                            | 결과                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | ----------------- | ------------------- | ---------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Follow Relationship 생성     | Follower Profile  | Follow Relationship | Followee Profile | `Account.Active`, `Profile.Member`  | 두 Profile이 다르고 Active/Normal이며 Followee의 Approval Policy가 Open이다. 양방향 Profile Block, Profile Domain Block, 기존 관계가 없다                                                                                       | 새 Post 알림 Preference=false인 Follow Relationship이 생성된다. 같은 조합의 Pending Follow Request가 있으면 제거되고, 대응 Notification 생성·정리는 생성이 확정된 뒤 비동기로 이루어진다                                                                                                                                                                                                        |
| Unfollow                     | Follower Profile  | Follow Relationship | 없음             | `Account.Active`, `Follow.Follower` | 관계가 존재한다                                                                                                                                                                                                                 | Follow Relationship이 제거되고 이 관계를 원인으로 가진 Notification은 제거가 확정된 뒤 비동기로 정리된다                                                                                                                                                                                                                                                                                        |
| 새 Post 알림 Preference 변경 | Follower Profile  | Follow Relationship | boolean          | `Account.Active`, `Follow.Follower` | 관계가 존재한다                                                                                                                                                                                                                 | Preference가 바뀐다                                                                                                                                                                                                                                                                                                                                                                             |
| inbound Move Follow 이전     | 시스템            | Follow Relationship | target Profile   | `System.RemoteProfileSource`        | source Followee가 검증된 inbound Move의 Remote Profile이고 Follower가 Local Profile이며 target Profile identity와 source alias의 정확한 일치가 확인된다. Local·Remote target 모두 target의 기존 Follow Approval Policy를 따른다 | 실행 시작 시 target Follow Relationship 또는 Pending Follow Request가 없으면 target 관계 또는 요청을 먼저 생성한 뒤 기존 source Follow Relationship을 제거한다. 이미 target 관계 또는 Pending Follow Request가 있으면 source 관계를 유지한다. Follower가 target Profile 자신이면 target→target 관계를 만들 수 없으므로 이전 대상에서 제외하고 기존 target→source Follow Relationship을 유지한다 |

inbound Move에서 follower와 target 사이의 양방향 Active Profile Block으로 target Follow가 거절되면 해당 follower만 정상적으로 건너뛴다. 이때 target 관계는 만들지 않고 source Follow Relationship을 유지하며, 나머지 follower 처리는 계속한다. 그 밖의 예상하지 못한 오류는 기존 재시도·실패 처리를 따르고 target 관계 또는 요청이 새로 생성되기 전에는 source 관계를 제거하지 않는다.

Approval Policy가 Approval Required인 Followee에는 Follow Relationship을 직접 생성하지 않고 Follow Request를 생성한다.
Approval Policy 변경만으로 기존 Pending Follow Request를 승인하거나 제거하지 않는다.

Following CSV 가져오기는 `Account address` 열의 계정만 현재 선택한 Local Profile의 Follow 대상으로 추가한다.
`Show boosts`, `Notify on new posts`, `Languages` 같은 내보내기 설정 열은 무시한다. 각 주소는 기존 Profile
조회와 Follow lifecycle을 거치므로 대상의 eligibility, Profile Block, Follow Approval Policy, 기존 관계의
멱등성은 일반 Follow와 동일하다. 가져오기는 기존 관계를 제거하거나 설정을 변경하지 않는다. 요청이 접수되면
앱을 닫은 뒤에도 백그라운드에서 계속 처리되며, 접수 응답은 작업 시작을 뜻하고 모든 대상 처리가 끝났음을
뜻하지 않는다. 같은 Local Profile의 가져오기가 진행 중이면 새 요청은 거절되며, 진행 중인 가져오기가 종료된 뒤에는
새 요청을 시작할 수 있다.

Follow 생성은 권한 검증 뒤 Approval Policy 확인과 저장을 원자적으로 적용한다. Open이면 Follow Relationship을
저장하고, 저장 결과는 Notification과 ActivityPub 전달 같은 후속 효과를 기다리지 않고 먼저 반환되며, 후속 효과는
정해진 순서대로 처리된다. Approval Required면 Follow Request를 저장하고 같은 pair의 처리는 Pending으로 남는다. 승인
또는 원격 수락이 Request를 제거하고 Follow Relationship을 원자적으로 생성하면 그 결과를 먼저 반환한 뒤 남은 후속
효과를 정해진 순서대로 처리한다.

같은 pair의 Follow와 Follow Request 행동은 한 번에 하나씩 처리된다. Pending 중 Request의 후속 효과가 최종 실패해도
Pending 대기는 끝나지 않는다. 승인, 원격 수락, 거절, 취소가 확정된 뒤에는 남은 후속 효과를 정해진 순서대로 모두
처리한다. 후속 효과의 실패는 이미 확정된 Follow Relationship을 되돌리지 않는다.

거절·취소 뒤 새 Follow를 시도하면 같은 pair의 이전 처리가 모두 끝난 뒤 새 처리로 시작한다. 같은 pair의 처리가
진행 중일 때 들어온 요청은 새 처리를 시작하지 않고 진행 중인 처리가 받는다. 처리 결과 응답이 유실되어 재시도하면 Follow
Relationship이나 Follow Request를 중복 생성하지 않지만, 기존 관계나 요청이 이번 시도로 만들어졌다고 추론해 생성 후속
효과를 다시 만들지도 않는다. 승인 또는 원격 수락을 재시도할 때 같은 pair에 남은 Request가 없고 같은
pair의 Follow Relationship이 있으면 관계가 성립한 것으로 수렴하되, 누락된 후속 효과는 다시 만들지 않는다.

Unfollow는 제거 전에 대상 Follow Relationship이 요청한 방향의 pair에 속하는지 먼저 확인하고 그 확인 결과를
보존한다. 확인되지 않은 요청은 관계나 후속 효과를 바꾸지 않는다. 확인된 관계(F1)의 제거 결과 응답이 유실되어
재시도하면, 그 사이 다시 Follow해 생긴 새 관계(F2)는 보존하고 F1 제거에 따른 후속 효과만 다시 만든다. 같은 pair의
Follow와 Follow Request 처리는 진행 중인 Unfollow를 기다리지 않는다.

원격 서버에서 받은 ActivityPub `Follow`의 발신자·대상·수신자 검증과 `Accept`의 직접 전달은 그 수신 처리가 맡으며, pair 처리의 후속 효과로 옮기지 않는다. Follow 후속 효과는 원격 서버에서 시작된 행동을 다시
ActivityPub `Follow`로 원격 서버에 보내지 않는다.

수신한 ActivityPub `Move`를 보낸 원격 Profile과 이동하는 원격 Profile은 같은 canonical ActivityPub URI여야 하며, target도
canonical ActivityPub identity로 해석한다. source가 아직 저장되지 않았으면 검증된 source Remote Profile을 구체화한 뒤 Follow 이전을
시작한다. 동일 Move가 재시도되면 이미 존재하는 source·target identity와 현재 Follow/Follow Request lifecycle의
멱등성·재시도 규칙으로 수렴한다.

각 source Remote Profile의 기존 established Follow Relationship 중 Follower가 Local Profile인 관계만, Follower가
target Profile 자신인 경우를 제외하고 이전한다. 실행 시작 시 같은 follower와 target 사이에 Follow Relationship 또는
Pending Follow Request가 없으면 target Follow Relationship 또는 Follow Request를 성공적으로 저장한 뒤 source Follow
Relationship을 제거한다. 이미 target Follow Relationship 또는 Pending Follow Request가 있으면 기존 lifecycle에
수렴시키고 source Follow Relationship을 유지한다. Follower가 target Profile 자신이면 target→target 관계를 만들 수
없으므로 해당 관계를 이전 대상에서 제외하고 기존 target→source Follow Relationship을 유지한다. target을
먼저 만들고 source를 제거하는 순서는 target이 Local Profile이든 Remote Profile이든 동일하게 적용한다. target 생성 뒤 source 제거 전에
처리가 중단되어 재시도하더라도 이전 진행 기록을 따로 두지 않으므로 재시도 시 이미 존재하는 target 상태로 관찰되면
source 관계가 남을 수 있다. 서버 간 수신 순서는 보장하지 않으며 동시 Follow/Unfollow race는 허용한다.
중단된 이전은 일반 재시도로 재개하며, 이전 전용 세대 구분 규칙은 이 문서에서 정하지 않는다.

## 권한

| 권한                 | 종류      | 성립 조건                                                      |
| -------------------- | --------- | -------------------------------------------------------------- |
| `Follow.Follower`    | 객체 종속 | 행동/요청 Profile이 Follow Relationship의 Follower Profile이다 |
| `Follow.Followee`    | 객체 종속 | 행동/요청 Profile이 Follow Relationship의 Followee Profile이다 |
| `Follow.Participant` | 객체 종속 | 요청 Profile이 Follower 또는 Followee Profile이다              |

## 조회 정책

- Follower/Followee 목록은 Active/Normal Profile 사이의 현재 Follow Relationship을 기준으로 한다.
- Profile에 저장된 Follower/Followee 수는 best-effort projection이며, visible 목록의 정확한 edge
  수를 보장하는 membership source of truth가 아니다.
- Profile 비활성화 전이는 관계를 보존하면서 남은 Active 상대 Profile의 저장 count를 조정한다.
- Profile Block과 Domain Block은 Follow Relationship보다 우선한다.
- Follow Relationship은 Follower와 Followee Profile 사이의 현재 established 관계다. 원격에서 받은 Followers Only
  Post의 수신 관련성은 이 관계와 함께 Follower가 Active local Profile·Active local Instance에 연결되어 있는지
  확인한다. 조회 access는 기존 established 관계와 Profile/Instance eligibility 정책을 사용하며, pending·rejected·removed
  Follow Request 또는 unfollow 뒤에는 현재 관계가 없다.
- 팔로워/팔로잉 목록 공개 정책의 구체 값이 확정되기 전에는 관계 당사자 외 공개 범위를 확장하지 않는다.

## 확정 용어

- 팔로우: Follow
- 팔로워: Follower
- 팔로잉 대상: Followee
- 관계별 설정: Relationship Preference
- Profile Migration으로 인한 Follow 이전: Inbound Move Follow Transfer

## 제외/보류

- Follow CSV 내보내기, 계정 이동·서버 이전 UI, outgoing Kosmo Move와 백업은 현재 범위에서 제외한다.
- Profile Migration으로 인한 Follow 이전은 검증된 inbound Move에 따른 Local Follower의 기존 Follow 이전(새 target 요청
  생성 포함)으로 한정한다.
- List, 추천 팔로우, Followed Hashtag, 가까운 친구 또는 서클은 현재 범위에서 제외한다.
- 원격 follow delivery 실패, 재시도, 동기화 상태는 구현/연합 스펙으로 분리한다.
