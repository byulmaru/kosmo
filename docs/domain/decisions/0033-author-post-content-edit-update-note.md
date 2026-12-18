# ADR 0033: Author Post Content Edit and Update Note Delivery

## 상태

Accepted

## 날짜

2026-12-03

## 근거

- [GitHub #1563](https://github.com/byulmaru/kosmo/issues/1563): 작성자 Post 수정의 전달 범위와 완료 조건.
- 2026-12-03 제품 결정: 작성자용 Post Content 수정을 제공하고, 첫 전달 범위와 원격 전달 수신 범위를 확정했다.
- [Post](../objects/post.md)의 `Post Content 수정` 행동과 [ADR 0022](./0022-post-content-revision-media-nodes.md)의
  revision 모델, [ADR 0032](./0032-current-post-mentions-from-body-nodes.md)의 현재 Mentioned Profile 소유 규칙을 전제로 한다.

## 결정

- 작성자용 Post Content 수정을 제공한다. 행동 주체는 Local Author Profile이며 대상은 Lifecycle이 Active이고 Content가
  있는 Post(일반 Post, Reply, Quote)다. Repost와 Remote Post는 대상이 아니다.
- 이번 전달에서 수정할 수 있는 입력은 본문(Mention 포함), Content Warning, Sensitive Media와 현재 revision이 참조하는
  기존 Media의 제거·순서 변경이다. 새 Media 추가는 [ADR 0035](./0035-post-edit-new-media.md)에서 정의하며, Alt Text 수정은 포함하지 않는다. 현재 revision이 이미 참조하는
  Media는 업로드한 Account가 요청 Account와 달라도 계속 참조할 수 있다.
- Post Visibility, Reply Parent, Quote Source와 인용 허용 정책은 수정으로 바뀌지 않는다.
- 수정은 저장 시점의 현재 Post Content를 기준으로 새 revision을 만든다. 수정을 시작한 뒤 다른 수정이 먼저 저장되었더라도
  나중에 저장한 수정이 현재 Post Content가 된다. 저장 시점에 Post가 Tombstone이면 수정을 거부한다.
- 새 document가 현재 Post Content와 같으면 새 revision을 만들지 않고 마지막 수정 시각과 원격 전달도 바뀌지 않는다.
- 수정이 새 revision을 만들면 Post의 현재 Mentioned Profile 집합을 새 본문의 검증된 Mention node로 다시 정한다.
  집합에서 빠진 Profile은 그 Mention으로 얻던 접근(DIRECT Post 열람 포함)을 잃고, 새로 들어온 Profile은 접근을 얻는다.
  수정은 새 Mention 알림을 만들지 않고, 수정 사실은 `POST_EDITED` 알림으로 전달한다. 이미 보낸 알림은 집합에서 빠져도
  회수하지 않는다.
- 수정으로 접근을 잃은 Profile의 Home 캐시에 남은 Post는 제거한다. 수정으로 새로 접근을 얻은 Profile의 Home 캐시에는
  Post를 밀어 넣지 않는다. 제거가 끝나기 전이라도 Home 캐시 읽기는 DIRECT Post마다 현재 Mention으로 열람 권한을 다시 확인하므로
  접근을 잃은 Profile에게 그 Post를 보여 주지 않는다.
- Post는 nullable 마지막 수정 시각을 가진다. 작성자 수정으로 새 revision이 생길 때만 기록하며 내부 Hashtag 재처리처럼
  내용을 보존하는 revision은 기록하지 않는다. 값이 있으면 Post를 '수정됨'으로 표시한다. 과거 revision 조회·복원은
  제공하지 않는다.
- 수정 commit 뒤 Local Note의 갱신된 표현을 같은 Note identity의 `Update(Note)`로 원격 수신자에게 전달한다.
  - 수신 범위는 기존 outbound `Create(Note)`와 같은 Post Visibility audience와, Post의 모든 revision(수정 전 revision과
    현재 revision 포함)에서 Mention된 원격 Profile의 합집합이다. 현재 revision에서 빠진 Profile도 이전 revision에서
    Mention되었다면 수신 범위에 남는다.
  - 수정으로 Mention에서 빠진 원격 Profile의 서버도 Mention이 제거된 표현을 받는다. 접근을 잃은 쪽 서버에 수정된 본문이
    전달되는 것을 감수한다. Delete는 같은 서버의 다른 정당한 수신자에게서도 Note를 지울 수 있어 사용하지 않는다.
  - 수정으로 처음 수신 범위에 들어온 원격 Profile에도 `Update(Note)`만 보낸다. 서버에 없는 Note의 Update는 받는 구현에
    따라 무시될 수 있다. 예를 들어 Mastodon은 published가 1일 이내인 Note만 Update로 새로 만든다. 그래서 오래된 Post에
    새로 Mention된 원격 Profile은 수정된 Note를 받지 못할 수 있으며, 이 한계는 감수한다(2026-12-03 제품 결정).
  - Note 표현은 마지막 수정 시각이 있으면 `updated`로 제공한다. 수정마다 별도의 Activity identity를 사용한다.
- Quote의 수정 전달은 기존 Quote federation 표현(`quote`·승인 참조)을 유지한다.

## 범위 밖

- 수정 중 새 Media 업로드. ([ADR 0035](./0035-post-edit-new-media.md)에서 대체되었다.)
- Alt Text 수정.
- 과거 revision 목록·조회·복원과 수정 이력 표시. (목록, 조회, 수정 이력 표시는 [ADR 0036](./0036-post-content-revision-history.md)에서 대체되었다. 복원은 여전히 범위 밖이다.)
- inbound `Update(Note)`로 Remote Post 내용을 갱신하는 것. ([ADR 0034](./0034-remote-post-content-edit-update-note.md)에서 대체되었다.)
- 다른 viewer 화면에 수정 내용을 실시간으로 반영하는 것.

## 대체 범위

- [ADR 0022](./0022-post-content-revision-media-nodes.md)와 [ADR 0032](./0032-current-post-mentions-from-body-nodes.md)가
  범위 밖으로 둔 작성자 수정 UI와 outbound `Update(Note)` lifecycle을 이 ADR이 정의한다. 두 ADR의 나머지 결정은 유지한다.
- [ADR 0022](./0022-post-content-revision-media-nodes.md)의 revision 생성 시 Upload Account 권한 검증은 새로 참조하는
  Media에만 적용한다. 현재 revision이 이미 참조하는 Media에는 다시 적용하지 않는다.

## 문서 반영

- [Post](../objects/post.md)는 마지막 수정 시각, `Post Content 수정` 행동의 조건·결과와 Local Note 수정 전달을 정의한다.
- 첫 전달의 수정 UI는 기존 Media를 읽기 전용으로 보여 주었다. 기존 Media 제거와 새 Media 첨부 UI는 [GitHub #1587](https://github.com/byulmaru/kosmo/issues/1587)에서 추가되었고([ADR 0035](./0035-post-edit-new-media.md)), 순서 변경 UI는 아직 제공하지 않는다(2026-12-08 결정). 이 UI 제한은 위 도메인 규칙을 바꾸지 않는다.
- [Post Content](../objects/post-content.md)는 수정 전달과 이번 전달 범위를 반영한다.
