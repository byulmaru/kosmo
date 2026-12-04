# GraphQL 코딩 스타일: Query And Error

## Error

GraphQL로 노출되는 도메인 에러는 `packages/core/error`에 GraphQL 독립 class로 정의하고, Yoga error plugin에서 GraphQL `errors[]`로 변환한다.
