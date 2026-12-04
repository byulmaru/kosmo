# Database Design Memory

Use this memory when designing or reviewing the kosmo PostgreSQL/Drizzle database schema, especially for UUIDv7 ID strategy, GraphQL Relay ID separation, naming conventions, media/file table boundaries, post content versioning, soft deletes, ActivityPub/AT Protocol data boundaries, and MVP versus follow-up migrations.

## Topic files

- [Review posture, checklist, and response shape](database/review.md) — use when reviewing a schema proposal or writing the review response.
- [Schema direction, naming, IDs, and table responsibilities](database/schema.md) — use when designing tables, names, identifiers, or base table ownership.
- [Relationships, projections, and locking](database/relationships.md) — use when adding relationships, projections, or application concurrency rules.
- [Media, external storage, and cleanup](database/media.md) — use when deciding media storage, representation, or deletion lifecycle.
