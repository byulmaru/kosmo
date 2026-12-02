# GraphQL 코딩 스타일: Query And Error

## Query

Query는 필드별로 분리한다.

- `query/index.ts`는 query field 파일 import만 나열한다.
- 각 query 파일은 자기 `builder.queryField` 항목만 정의한다.
- Node 타입을 반환하는 query는 이미 row를 조회했다면 row를 반환해도 된다. 단, 이미 ID를 알고 있는 상황에서 Node 전체를 만들기 위한 추가 조회는 피한다.
- 인증이 필요한 query는 `t.withAuth(...)`를 사용하고, null 반환이 기대되는 경우 `unauthorizedResolver`를 명시한다.

## Error

GraphQL로 노출되는 도메인 에러는 `packages/core/error`에 GraphQL 독립 class로 정의하고, Yoga error plugin에서 GraphQL `errors[]`로 변환한다.

- `FieldError.field`는 optional이다. 특정 input field에 귀속되는 validation/conflict일 때만 채운다.
