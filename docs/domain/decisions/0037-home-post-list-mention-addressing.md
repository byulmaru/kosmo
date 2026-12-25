# ADR 0037: Home Post List Mention Addressing

## 상태

Accepted

## 날짜

2026-12-25

## 근거

- [GitHub #1748](https://github.com/byulmaru/kosmo/issues/1748): 팔로우하지 않는 사람에게 보내는 글이 Home에 보이는 문제.
- 2026-12-25 제품 결정: Reply Parent 작성자 규칙을 없애고 Mention으로 통일한다. viewer Profile의 Post에 단 Reply도 예외로 두지 않는다.

## 결정

- Home은 글이 누구에게 보내는 것인지를 Mention으로만 판정한다. 후보 규칙은 [Post List Policy](../policies/post-list.md#home-post-list)가 정의한다.
- 원격 Reply는 Reply Parent가 저장되지 않을 수 있어 Reply Parent를 기준으로 삼으면 같은 글도 저장 상태에 따라 다르게 보인다. Mention은 본문과 함께 저장되므로 그런 차이가 없다.
- 팔로우하지 않는 Profile이 viewer Profile의 Post에 단 Reply는 Home에 넣지 않는다. 이 예외를 위한 별도 조회를 두지 않아 규칙과 코드를 단순하게 유지한다. Reply Notification은 바뀌지 않는다.

## 대체 범위

- [ADR 0004](./0004-review-consistency-clarifications.md)의 Home Post List에서 제한된 Reply 후보를 구분하는 결정을 대체한다.
- [2026-06-29 결정 반영 기록](../records/2026-06-29-decision-round.md)의 Home Post List 답글 포함 조건을 대체한다.
