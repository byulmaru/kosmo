# Database Design: Schema

## General Conventions

- Use `snake_case` for PostgreSQL tables and columns.
- Keep singular/plural table naming consistent across the project.
- Give every major table a separate surrogate `id` primary key.
- Do not use business identifiers such as email, OIDC subject, handle, or URL as primary keys. Protect them with unique constraints instead.
- Prefer enum/status columns over booleans when states are likely to expand.
- Add `created_at` and `updated_at` to mutable domain tables.
- Add `deleted_at` only when deletion is part of the lifecycle.
- Design foreign key indexes around real join, filtering, pagination, and cleanup paths.

## Kosmo Schema Direction

- Reflect expensive-to-change boundaries early: account-profile N:N, post content versioning, profile-follow directionality, and separation between established follows and follow requests.
- Keep DB internal IDs, external API IDs, Object Storage keys, and CDN URLs as separate responsibilities.

## Naming

- Document table, column, enum, foreign key, and index naming rules.
- Prefer names that reveal the target, such as `profile_follow`, over broad names such as `follow`.
- Make relationship direction explicit in column names, for example `follower_profile_id` and `followee_profile_id`.

## ID Strategy

Prefer standard UUIDv7 stored as PostgreSQL `uuid` for new database primary keys. Reconsider table-prefix text IDs such as `PRFL0...`.

Recommended direction:

- Do not store string prefixes in DB primary keys.
- Prefer PostgreSQL native `uuid` over text IDs for joins, index size, cache locality, and throughput.
- Standard UUIDv7 provides time grouping without coupling DB identity to a table registry.
- Generate new primary keys with the PostgreSQL built-in `uuidv7()` function as the column default. Do not duplicate UUID bit layout code in the application.
- PostgreSQL UUIDv7 IDs are time-grouped but are not treated as monotonic within the same millisecond.
- Keep DB UUID and GraphQL Relay global ID as separate responsibilities. GraphQL ID contains the concrete typename and DB UUID as an opaque value.
- Do not reserve or decode table discriminator bits for GraphQL type routing.
- Existing kosmo UUIDv8 primary keys and foreign keys remain valid permanently. Do not delete, backfill, or rewrite them to UUIDv7.
- Existing UUIDv8 and new UUIDv7 share the same 48-bit millisecond timestamp position and can coexist in PostgreSQL `uuid` columns, relations, loaders, and time-grouped ordering.
- Changing the column default requires a schema migration, but it must not rewrite existing primary or foreign key values.
- An ID-only keyset is valid when arbitrary ordering and page placement within the same millisecond are acceptable.
  When persisted timestamp ordering matters, use an immutable timestamp plus an ID tie-breaker. When insertion order
  must also be monotonic for identical timestamps, use a database ordering key or change the generator in a separately
  reviewed platform change.

Relay global ID policy:

- Encode the concrete GraphQL typename and underlying DB UUID in the opaque global ID.
- Route directly to the concrete Node loader selected by the decoded typename.
- Do not accept raw DB UUID as a legacy GraphQL Node ID input.
- Do not retry another loader when the typename and underlying row do not match.
- Clients must not depend on typename, UUID, or encoding structure.

## Base Table Responsibilities

- `account`: maps an OIDC account to a kosmo internal account. Authentication secrets remain owned by the OIDC server.
- `application_secret`: supports secret rotation/revocation as 1:N. Do not store plaintext secrets.
- `profile_follow_request`: pending follower/followee request direction before a follow relationship is established. The row itself means the request is pending; accepted or rejected requests are removed instead of stored with a state.
