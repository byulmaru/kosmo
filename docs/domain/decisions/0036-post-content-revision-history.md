# ADR 0036: Post Content Revision History

## 상태

Accepted

## 날짜

2026-12-11

## 근거

- [GitHub #1577](https://github.com/byulmaru/kosmo/issues/1577): 과거 Post Content revision의 열람 범위와 수정 이력 표시.
- 2026-12-11 제품 결정: Post를 볼 수 있는 사람은 그 Post의 과거 content revision을 읽을 수 있다. Post를 볼 수 없는 사람은 어떤 revision도 읽을 수 없다.
- [ADR 0033](./0033-author-post-content-edit-update-note.md)의 작성자 수정 규칙, [ADR 0034](./0034-remote-post-content-edit-update-note.md)의 원격 수정 수신 규칙, [ADR 0035](./0035-post-edit-new-media.md)의 새 Media 첨부 규칙, [ADR 0022](./0022-post-content-revision-media-nodes.md)의 revision 모델을 전제로 한다.

## 결정

- 과거 revision은 Post의 현재 Visibility를 따른다. 요청자가 Post를 볼 수 있으면 그 Post의 과거 revision을 읽을 수 있다. 요청자가 Post를 볼 수 없으면 PostContent node id를 직접 지정해도 어떤 revision도 읽지 못한다.
- DIRECT Post의 열람은 현재 revision의 Mention만 따른다. 과거 revision에서만 Mention되었고 이후 수정으로 빠진 Profile은 과거 revision을 포함한 Post 전체에 대한 접근을 잃는다. 이는 의도된 개인정보 보호 성질이다.
- API는 Post의 연결 필드 `Post.contentRevisions`로 PostContent node 목록을 제공한다. 순서는 최신순이며, 첫 항목은 항상 현재 버전을 나타낸다.
- 열람자에게 같은 내용으로 보이는 revision은 인접한 구간에서 하나로 접는다. 같은 내용이란 문단 구성과 줄바꿈, 본문 텍스트와 링크 대상, Content Warning, Sensitive Media 표시, Media 순서, 각 자리의 Mention 대상 Profile이 모두 같은 경우다. Hashtag는 표시 글자로만 비교하고 Mention의 표시 handle은 비교하지 않는다. 저장된 revision을 읽을 수 없으면 접지 않고 남기며, 문서를 해석하는 필드(bodyText)를 조회할 때 그 항목만 오류로 처리한다. 접힌 구간은 그 구간에서 가장 이른 revision을 남긴다. 그래서 Hashtag 재처리처럼 내용을 바꾸지 않는 revision은 수정 이력에 나타나지 않는다.
- 인접하지 않은 같은 내용(A, B, A)은 접지 않는다. 가장 오래된 revision은 원본으로 표시한다.
- 각 revision의 시각은 PostContent의 `createdAt`이다.
- 원격 Post의 과거 revision은 2026-12-06 이후 ADR 0034에 따라 수신한 수정에 대해서만 존재한다. 이 revision의 시각은 kosmo가 수정을 수신한 시각이며 Note의 `updated` 값이 아니다. Post에는 가장 최근 `updated` 값만 마지막 수정 시각으로 보관한다.
- 클라이언트는 가장 최신 항목에 `Post.lastEditedAt`을, 원본 항목에 `Post.createdAt`을 표시한다.
- 과거 revision은 공유된 Media row를 통해 Media를 보여 준다. 이후 수정으로 제거된 이미지도 수정 이력에서 계속 읽을 수 있다. 수정은 Media row를 삭제하지 않는다.
- Alt Text는 Media row에 저장되므로 과거 revision도 현재 Alt Text를 보여 준다. 이는 수용한 제한이다([ADR 0035](./0035-post-edit-new-media.md)와 [GitHub #1656](https://github.com/byulmaru/kosmo/issues/1656) 참고). Media 권리와 AI 학습 방지 표시도 Media row 단위다.

## 범위 밖

- 과거 revision으로 복원하는 것.
- revision 사이의 diff 또는 비교 화면.
- revision별 permalink를 제품 표면으로 제공하는 것.
- 원격 Post의 과거 revision을 소급해서 가져오는 backfill.
- revision 번호.

## 대체 범위

- [ADR 0033](./0033-author-post-content-edit-update-note.md)의 범위 밖 항목 `과거 revision 목록, 조회, 복원과 수정 이력 표시` 중 목록, 조회, 수정 이력 표시 부분을 이 ADR이 정의한다. 복원은 여전히 범위 밖이다. ADR 0033의 나머지 결정은 유지한다.
- [ADR 0034](./0034-remote-post-content-edit-update-note.md)의 범위 밖 항목 `과거 revision 조회, 복원과 수정 이력 표시`에서 조회와 수정 이력 표시 부분을 이 ADR이 정의한다. 복원과 원격 revision backfill은 여전히 범위 밖이다.
- [ADR 0035](./0035-post-edit-new-media.md)의 범위 밖 항목 `과거 revision 조회와 복원과 수정 이력 표시`에서 조회와 수정 이력 표시 부분을 이 ADR이 정의한다. 복원은 여전히 범위 밖이다.
- [Post Content](../objects/post-content.md)의 과거 revision 조회 제외 문장(조회 제외 부분)은 이 ADR로 대체된다. 복원 UI 제외는 유지한다. revision 번호와 Media 물리 삭제 정책은 후속 계약으로 남는다.

## 문서 반영

- [Post](../objects/post.md)는 `Post.contentRevisions` 조회 규칙, DIRECT 열람 규칙과 제외 범위의 변경을 반영한다.
- [Post Content](../objects/post-content.md)는 revision 접기 규칙, 원격 revision 시각과 과거 Media와 Alt Text 표시 규칙을 반영한다.
- 수정 이력 화면의 배치와 표시 세부는 제품 UI 설계 문서에서 다루며 이 ADR의 범위가 아니다. 상세 화면의 `마지막 수정` 표시에서 수정 이력 화면으로 진입한다.
