# Post Content Hashtag renderer

Local Post·Reply·Quote 본문에서 서버가 확인한 Hashtag를 원래 등장 위치에 inline으로 표시한다. 서버가 확인해 준
Hashtag만 Hashtag로 표시하며, 본문 글자를 다시 해석해 대상을 추측하지 않는다.

## 표시

- 작성된 `#` 표기, 대소문자, 등장 순서와 반복 occurrence를 유지한다. Hashtag 이름을 chip이나 별도 목록으로 분리하지 않는다.
- Hashtag는 기존 본문 typography와 text layout을 사용한다. 앞뒤 문장과 같은 inline text로 줄바꿈한다.
- 대화형 게시물 본문에서 Hashtag는 그 Hashtag의 공개 게시물 목록으로 이동한다. 원래 표기를 inline link로
  표시하고, link를 실행해도 부모 게시물 이동이 함께 일어나지 않는다.
- 미리보기 등 비대화형 본문에서는 Hashtag를 원래 표기의 일반 텍스트로 유지한다.
- Web·Android·iOS에서 대화형 본문은 inline link 의미를, 비대화형 미리보기는 일반 텍스트 의미를 사용한다.

## 범위

- Post Content 표시와 Hashtag 관계는 현재 revision을 따른다.
- Composer의 입력·validation·draft 동작은 [Post Composer](./post-composer.md)가 소유한다.
- Hashtag 작성·identity와 Profile Tag entry는 별도 계약을 따른다. 공개 게시물 목록은 PROD-827이 소유한다.
