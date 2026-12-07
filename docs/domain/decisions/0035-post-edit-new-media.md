# ADR 0035: Post Edit New Media Attachment

## 상태

Accepted

## 날짜

2026-12-08

## 근거

- [GitHub #1587](https://github.com/byulmaru/kosmo/issues/1587): 작성자 Post 수정에서 제거와 순서 변경, 새 Media 첨부의 범위와 완료 조건.
- 2026-12-08 제품 결정: 작성자 Post 수정에서 새 이미지를 첨부할 수 있게 하되, 수정으로 첨부하는 이미지에는 AI 학습 방지 픽셀 필터를 적용하지 않는다.
- [ADR 0033](./0033-author-post-content-edit-update-note.md)의 작성자 수정 규칙, [ADR 0022](./0022-post-content-revision-media-nodes.md)의 revision 모델과 Media 업로드 권한 규칙을 전제로 한다.

## 결정

- 작성자 Post 수정은 새 Local Media를 첨부할 수 있다. 새로 첨부하는 Media는 요청 Account가 업로드했고, Source가 Local이며, State가 Ready여야 한다. 새 Post 작성의 Media 조건과 같다.
- 현재 revision이 이미 참조하는 Media에는 Upload Account 조건을 다시 적용하지 않는다. Upload Account 조건은 새로 첨부하는 Media에만 적용한다([ADR 0033](./0033-author-post-content-edit-update-note.md)과 같다).
- 수정으로 새로 첨부하는 Media에는 AI 학습 방지 픽셀 필터를 적용하지 않는다. 수정 입력에는 필터 선택이 없으며 새 Media는 항상 필터 없이 게시한다. AI 학습 거부 file metadata와 Use Rights publication metadata는 새 Post 작성과 같이 적용한다.
- 새로 첨부한 Media 중 게시 처리 결과가 아직 처리 중인 것이 있으면 수정을 거부하고 `MEDIA_PROCESSING` 오류를 반환한다. 처리가 끝난 뒤 자동으로 수정을 이어 가지 않으며, 사용자가 잠시 뒤 다시 수정을 요청한다.
- 이 처리 중 거부는 2026-12-08 결정의 임시 조치다. 나중에 비동기 수정 요청이 도입되면 이 거부 방식을 대체할 수 있다.
- 새로 첨부하는 Media의 Alt Text는 새 revision 저장과 같은 트랜잭션에서 Media에 저장한다. 현재 revision이 이미 참조하는 Media의 Alt Text 수정은 이 ADR의 범위 밖이다.
- 수정 입력의 Media 목록은 기존과 같이 최종 순서 전체를 뜻하며, 현재 revision의 Media와 새로 첨부하는 Media를 함께 담는다.

## 범위 밖

- 현재 revision이 이미 참조하는 Media의 Alt Text 수정.
- 수정 요청에서 AI 학습 방지 픽셀 필터를 선택하는 것.
- 처리 중인 새 Media가 끝나기를 기다렸다가 수정을 자동으로 완료하는 것.
- 과거 revision 조회와 복원과 수정 이력 표시.

## 대체 범위

- [ADR 0033](./0033-author-post-content-edit-update-note.md)의 결정 항목 `새 Media 추가`와 범위 밖 항목 `수정 중 새 Media 업로드`를 이 ADR이 정의한다. ADR 0033의 나머지 결정은 유지하며, Alt Text 수정 제외도 그대로 유지한다.

## 문서 반영

- [Post](../objects/post.md)는 수정으로 새 Media를 첨부하는 조건과 처리 중 거부 규칙을 반영한다.
- [Post Content](../objects/post-content.md)는 수정으로 새 Media를 참조하는 revision과 필터 미적용 규칙을 반영한다.
- [Media](../objects/media.md)는 수정으로 첨부하는 Local Media에 AI 학습 방지 필터 선택이 없음을 반영한다.
