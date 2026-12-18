# ADR 0034: Remote Post Content Edit via Update(Note)

## 상태

Accepted

## 날짜

2026-12-06

## 근거

- [GitHub #1634](https://github.com/byulmaru/kosmo/issues/1634): 수신한 `Update(Note)`로 저장된 Remote Post 내용을 갱신하는 범위와 완료 조건.
- 2026-12-06 제품 결정: 원격 작성자의 Note 수정을 저장된 Remote Post에 반영하고, 적용 조건과 접근, 알림 규칙을 확정했다.
- [ADR 0033](./0033-author-post-content-edit-update-note.md)의 작성자 수정과 outbound `Update(Note)` 규칙, [ADR 0022](./0022-post-content-revision-media-nodes.md)의 revision 모델, [ADR 0032](./0032-current-post-mentions-from-body-nodes.md)의 현재 Mentioned Profile 소유 규칙을 전제로 한다.

## 결정

- 수신한 `Update(Note)`는 이미 저장된 Remote Post의 Post Content를 갱신한다. 행동 주체는 Remote Profile이며, Update의 행위자와 Note의 작성자가 저장된 Remote Post의 Author와 같을 때만 적용한다. 저장된 Remote Post의 Author도 Create 수신과 같은 Author 조건(저장된 Active 원격 Profile이고 그 Instance를 사용할 수 있음)을 만족해야 한다. Update는 Note를 담고 와야 하며, kosmo는 Update를 위해 원격 서버에서 Note를 다시 가져오지 않는다. 다른 Profile이 보낸 Update는 무시한다.
- Update가 담은 Note는 Create 수신과 같은 Note 검증을 통과해야 하며 저장된 Remote Post의 원격 Note identity와 일치해야 한다. 저장하지 않은 Note의 Update는 무시하며 Remote Post를 새로 만들지 않는다. Tombstone인 Post에 대한 Update도 무시한다.
- 갱신 입력은 본문(Mention 포함), Content Warning과 Media다. Media는 최대 4개 이미지까지 Create 수신과 같은 방식으로 해석한다. Hashtag는 기존 Remote Note 수신의 연결 규칙을 그대로 따른다.
- Post Visibility, Reply Parent와 Quote Source는 Update로 바뀌지 않는다. DIRECT Post라도 현재 Local Mention이 남아 있을 것을 갱신 조건으로 요구하지 않는다.
- 새 document가 현재 Post Content와 같으면 새 revision을 만들지 않고 마지막 수정 시각도 바꾸지 않는다. 이미지는 주소, 대체 텍스트, 형식이 모두 같으면 기존 Media를 그대로 참조하므로, 재전송된 같은 Note는 새 revision을 만들지 않으며 알림도 만들지 않는다.
- Quote Post에 대한 Update는 먼저 이 ADR의 내용 갱신 규칙을 적용하고, 이어서 [ADR 0027](./0027-activitypub-remote-quote-approval.md)의 인용 승인 참조 갱신을 기존대로 적용한다. 내용이 같고 인용 승인만 바뀐 Update는 새 revision을 만들지 않는다.
- 새 revision이 생기면 Post의 현재 Mentioned Profile 집합을 새 본문의 검증된 Mention node로 다시 정한다. 집합에서 빠진 로컬 Profile은 그 Mention으로 얻던 접근(DIRECT Post 열람 포함)을 잃고, 새로 들어온 로컬 Profile은 접근을 얻는다. 이 갱신은 새 Mention 알림을 만들지 않는다.
- 접근을 잃은 Profile의 Home 캐시에 남은 Post는 제거한다. 새로 접근을 얻은 Profile의 Home 캐시에는 Post를 밀어 넣지 않는다. 제거가 끝나기 전이라도 Home 캐시 읽기는 DIRECT Post마다 현재 Mention으로 열람 권한을 다시 확인한다.
- 새 revision이 생기면 수정 사실을 `POST_EDITED` 알림으로 전달하며, 수신자 규칙은 작성자의 로컬 수정과 같다.
- 마지막 수정 시각은 새 revision이 생길 때 기록한다. Note의 `updated` 값을 쓰되, 값이 없거나 받은 시각보다 미래면 받은 시각을 쓴다. 이미 기록된 마지막 수정 시각과 같거나 그보다 앞선 시각의 Update는 순서가 뒤바뀌었거나 이미 반영된 것으로 보고 무시한다.
- Remote Post 갱신은 기능 플래그 없이 제공한다.

## 범위 밖

- 저장하지 않은 Note의 `Update(Note)`로 Remote Post를 새로 만드는 것.
- Remote `sensitive` 값을 Content Warning이나 표시 상태에 반영하는 것.
- 다른 viewer 화면에 수정 내용을 실시간으로 반영하는 것.
- 과거 revision 조회, 복원과 수정 이력 표시([GitHub #1577](https://github.com/byulmaru/kosmo/issues/1577)). (조회와 수정 이력 표시는 [ADR 0036](./0036-post-content-revision-history.md)에서 대체되었다. 복원은 여전히 범위 밖이다.)

## 대체 범위

- [ADR 0033](./0033-author-post-content-edit-update-note.md)의 범위 밖 항목 `inbound Update(Note)로 Remote Post 내용을 갱신하는 것`을 이 ADR이 정의한다. ADR 0033의 나머지 결정은 유지한다.

## 문서 반영

- [Post](../objects/post.md)는 마지막 수정 시각의 기록 조건과 Remote Post 갱신 범위를 반영한다.
- [Post Content](../objects/post-content.md)는 Update 수신으로 만드는 revision, 같은 내용의 no-op, 중복 Create 규칙의 적용 범위를 반영한다.
- [Notification](../objects/notification.md)의 `Post Edited` 행은 원격 작성자의 수정에도 그대로 적용되므로 변경하지 않는다.
- [Post Content Mention 디자인](../../design/post-content-mentions.md)의 제외 범위 표기를 이 ADR에 맞춘다.
