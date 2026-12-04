# GraphQL subscriptions

GraphQL Yoga sends subscriptions to clients over Server-Sent Events (SSE).

The shared API Yoga plugin wraps every authenticated async GraphQL subscription result. Session and Profile end signals therefore close any matching stream; the Home timeline below is one consumer of this common lifecycle.

Before consuming the first source event, the wrapper registers local Session and Profile end-signal listeners, then checks the current Session and Account once against the primary database. This catches a revocation or deactivation committed before the check even when the operation's auth context came from a lagging replica. It does not refresh the rest of the auth context or query the primary for each event.

Return each subscription iterator when its consumer finishes to remove that consumer's topic listener.

The worker publishes `homeTimelinePostAdded` to the topic scoped to the recipient Profile after either of the two Home insertion paths creates a new entry. The subscription uses the operation's selected Profile to choose the same Home topic and authorizes at start with the same Member permission used for Home. On each event, the API resets Pothos's context cache before resolving the current Post while preserving the operation's trusted context fields. This prevents the long-lived SSE operation from reusing stale related Profile, PostContent, or Media records; ordinary current Post visibility and lifecycle checks run, and `TimelinePostAdded.post` can be `null` when the Post cannot be resolved. The Redis event payload still contains only `postId`; it does not carry a Post snapshot or bypass those checks.

The Worker publishes `notificationAdded` to the topic scoped to the recipient Account only for rows returned by the Notification insert, after the owning transaction commits. An Account topic is filtered to that Profile for social Notifications while Account Operational events remain available across Profile selection. The API resets Pothos's context cache for each emitted event. This subscription is login-only and preserves the Profile list's Account membership access without adding the Home timeline's Member role gate.

The client prepends an emitted Notification to the loaded selected Profile connection and applies the emitted Profile's absolute `unreadNotificationCount`; it does not fetch the Notification for each event. No read or delete events are streamed. A Notification event publish is best effort over transient Redis Pub/Sub: messages missed while disconnected are not replayed or caught up by this subscription.

The API captures the authenticated Session for each operation when the subscription starts. A matching Session end signal completes that SSE operation normally, without a GraphQL error, and cleans up both the source and signal iterators. Other Session IDs do not match, so their streams are unaffected.

After a successful Profile disable, including an idempotent retry, the core service best-effort publishes one Profile end signal. The API captures the selected Profile when the subscription starts. A matching Profile signal completes that SSE operation normally and cleans up the source and all signal iterators, even when the operation uses another Session. A Profile signal leaves subscriptions for other Profiles on the same Session running, and it does not revoke the Session. A Session-only subscription listens only for Session end.

When a `TimelinePostAdded` event resolves to an actual Post, the client prepends it to the already loaded Home connection; direct `createPost` success and `PUBLISHED` request results do not add Home edges. It does not refetch the full Home list for each event. Since Redis delivery can be missed, a latest Home read on app resume or subscription reconnection reconciles gaps. If the reader is below the newest position, the client keeps the reading position and defers lifecycle revalidation until the reader naturally returns to the top. The prepended Post is visible there, and any pending lifecycle revalidation runs after reaching the top.

When logout replaces the actor Environment, the client disposes its current SSE subscription operation.

Redis Pub/Sub is transient, and every GraphQL subscription built on this foundation tolerates event loss. A publish issued while the publisher is disconnected is dropped and is not queued for later delivery. Subscribers reconnect and restore their active topic listeners, but messages published while disconnected are not replayed. Registering local termination listeners does not wait for Redis to acknowledge the remote subscription, so a logout committed after the primary startup check but before that subscription is active can still be missed. The transport does not provide persistence, event IDs, cursors, or replay. The Home timeline reconciles possible gaps with a latest read on app resume or subscription reconnection.

Session end uses this same transient delivery path: a missed logout signal is not replayed, so an already-open operation that misses it may remain open. A newly created operation performs the startup check above.

Profile disable uses the same transient delivery limit: a missed signal is not replayed, so an already-open operation that misses it may remain open. A newly created operation must pass the normal selected Profile authorization and lifecycle checks.

For Home timeline events, recipient eligibility and direct Post/PostContent reads continue to apply the current viewer Profile and Instance visibility checks. Missing the close signal does not preserve access to Followers Only content after Profile disable.

Event details cross Redis as JSON, so payloads must be JSON serializable.
