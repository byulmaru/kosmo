import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { and, eq, inArray } from 'drizzle-orm';
import {
  AccountProfiles,
  Accounts,
  db,
  firstOrThrow,
  HashtagMuteRules,
  Hashtags,
  Instances,
  NotificationPreferences,
  NotificationQuoteJudgments,
  NotificationRollouts,
  Notifications,
  pg,
  PostContents,
  Posts,
  ProfileBlocks,
  ProfileHashtags,
  ProfileMutes,
  Profiles,
} from '../db';
import {
  AccountProfileRole,
  AccountState,
  HashtagMuteDecision,
  HashtagMuteScope,
  InstanceKind,
  InstanceState,
  NotificationKind,
  PostVisibility,
  ProfileFollowPolicy,
  ProfileState,
} from '../enums';
import { createPost } from './post';
import { createPostPersisted } from './post-persistence';
import { createQuoteNotification } from './quote-notification';

const profileIds: string[] = [];
const instanceIds: string[] = [];
const postIds: string[] = [];
const accountIds: string[] = [];
const accountIdsByProfile = new Map<string, string>();
const hashtagIds: string[] = [];

const createProfile = async () => {
  const suffix = crypto.randomUUID();
  const instance = await db
    .insert(Instances)
    .values({
      domain: `${suffix}.example`,
      kind: InstanceKind.LOCAL,
      state: InstanceState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  instanceIds.push(instance.id);

  const profile = await db
    .insert(Profiles)
    .values({
      displayName: suffix,
      followPolicy: ProfileFollowPolicy.OPEN,
      handle: suffix,
      instanceId: instance.id,
      normalizedHandle: suffix,
      state: ProfileState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);

  profileIds.push(profile.id);
  const account = await db
    .insert(Accounts)
    .values({ displayName: suffix, oidcSubject: `subject-${suffix}`, state: AccountState.ACTIVE })
    .returning()
    .then(firstOrThrow);
  accountIds.push(account.id);
  accountIdsByProfile.set(profile.id, account.id);
  await db.insert(AccountProfiles).values({
    accountId: account.id,
    profileId: profile.id,
    role: AccountProfileRole.OWNER,
  });
  return profile;
};

const createContentPost = async (profileId: string, repostSourceId?: string) => {
  const result = await createPostPersisted({
    accountId: accountIdsByProfile.get(profileId)!,
    bodyText: crypto.randomUUID(),
    origin: 'LOCAL',
    profileId,
    repostSourceId,
    visibility: PostVisibility.PUBLIC,
  });
  postIds.push(result.post.id);
  return result.post;
};

const addAccountToProfile = async (profileId: string) => {
  const suffix = crypto.randomUUID();
  const account = await db
    .insert(Accounts)
    .values({ displayName: suffix, oidcSubject: `subject-${suffix}`, state: AccountState.ACTIVE })
    .returning()
    .then(firstOrThrow);
  accountIds.push(account.id);
  await db.insert(AccountProfiles).values({
    accountId: account.id,
    profileId,
    role: AccountProfileRole.MEMBER,
  });
  return account.id;
};

const createHashtag = async (name: string, displayName = name) => {
  const hashtag = await db
    .insert(Hashtags)
    .values({ name: `${name}-${crypto.randomUUID()}`, displayName })
    .returning()
    .then(firstOrThrow);
  hashtagIds.push(hashtag.id);
  return hashtag;
};

const createHashtagMuteRule = async ({
  ownerProfileId,
  targetHashtagId,
  decision = HashtagMuteDecision.EXCLUDE,
  expiresAt = null,
}: {
  readonly ownerProfileId: string;
  readonly targetHashtagId: string;
  readonly decision?: HashtagMuteDecision;
  readonly expiresAt?: Temporal.Instant | null;
}) =>
  db
    .insert(HashtagMuteRules)
    .values({
      ownerProfileId,
      targetHashtagId,
      scopes: [HashtagMuteScope.NOTIFICATION],
      decision,
      expiresAt,
    })
    .returning()
    .then(firstOrThrow);

before(async () => {
  await db
    .insert(NotificationRollouts)
    .values({ key: 'QUOTE_NOTIFICATION', activatedAt: Temporal.Now.instant(), enabled: true })
    .onConflictDoNothing();
});

test('generation ignores a missing or disabled rollout while preserving judgments and deduplication', async (t) => {
  const condition = eq(NotificationRollouts.key, 'QUOTE_NOTIFICATION');
  const rollout = await db.select().from(NotificationRollouts).where(condition).then(firstOrThrow);
  t.after(async () => {
    await db
      .insert(NotificationRollouts)
      .values(rollout)
      .onConflictDoUpdate({ target: NotificationRollouts.key, set: rollout });
  });
  const sourceAuthor = await createProfile();
  const quoteAuthor = await createProfile();
  const source = await createContentPost(sourceAuthor.id);
  const quoteWithoutRollout = await createContentPost(quoteAuthor.id, source.id);

  await db.delete(NotificationRollouts).where(condition);
  await createQuoteNotification(quoteWithoutRollout.id);
  assert.equal(
    await db.$count(Notifications, eq(Notifications.sourceId, quoteWithoutRollout.id)),
    1,
  );
  assert.equal(
    await db.$count(
      NotificationQuoteJudgments,
      eq(NotificationQuoteJudgments.quotePostId, quoteWithoutRollout.id),
    ),
    1,
  );
  await createQuoteNotification(quoteWithoutRollout.id);
  assert.equal(
    await db.$count(Notifications, eq(Notifications.sourceId, quoteWithoutRollout.id)),
    1,
  );

  await db.insert(NotificationRollouts).values({
    ...rollout,
    activatedAt: Temporal.Instant.from('2000-01-01T00:00:00Z'),
    enabled: false,
  });
  const quoteWithDisabledRollout = await createContentPost(quoteAuthor.id, source.id);
  await createQuoteNotification(quoteWithDisabledRollout.id);
  assert.equal(
    await db.$count(Notifications, eq(Notifications.sourceId, quoteWithDisabledRollout.id)),
    1,
  );
  assert.equal(
    await db.$count(
      NotificationQuoteJudgments,
      eq(NotificationQuoteJudgments.quotePostId, quoteWithDisabledRollout.id),
    ),
    1,
  );
  await createQuoteNotification(quoteWithDisabledRollout.id);
  assert.equal(
    await db.$count(Notifications, eq(Notifications.sourceId, quoteWithDisabledRollout.id)),
    1,
  );
});

test('the fixed DB cutoff excludes the preceding microsecond but includes equality and the next microsecond', async (t) => {
  const condition = eq(NotificationRollouts.key, 'QUOTE_NOTIFICATION');
  const rollout = await db.select().from(NotificationRollouts).where(condition).then(firstOrThrow);
  t.after(async () => {
    await db.update(NotificationRollouts).set(rollout).where(condition);
  });
  const cutoff = Temporal.Instant.from('2026-09-17T00:00:00.123456Z');
  await db
    .update(NotificationRollouts)
    .set({ activatedAt: cutoff, enabled: false })
    .where(condition);
  const sourceAuthor = await createProfile();
  const quoteAuthor = await createProfile();
  const source = await createContentPost(sourceAuthor.id);
  for (const [offset, expectedOutcome] of [
    [-1, 'EXCLUDED_PRELAUNCH'],
    [0, 'EMITTED'],
    [1, 'EMITTED'],
  ] as const) {
    const quote = await createContentPost(quoteAuthor.id, source.id);
    await db
      .update(Posts)
      .set({ createdAt: cutoff.add({ microseconds: offset }) })
      .where(eq(Posts.id, quote.id));
    await createQuoteNotification(quote.id);
    const judgment = await db
      .select()
      .from(NotificationQuoteJudgments)
      .where(eq(NotificationQuoteJudgments.quotePostId, quote.id))
      .then(firstOrThrow);
    assert.equal(judgment.outcome, expectedOutcome);
    assert.equal(
      await db.$count(Notifications, eq(Notifications.sourceId, quote.id)),
      offset < 0 ? 0 : 1,
    );
  }
});

after(async () => {
  try {
    if (postIds.length > 0) {
      await db
        .delete(NotificationQuoteJudgments)
        .where(inArray(NotificationQuoteJudgments.quotePostId, postIds));
      await db.delete(Notifications).where(inArray(Notifications.sourceId, postIds));
      await db
        .update(Posts)
        .set({ currentContentId: null, repostSourceId: null })
        .where(inArray(Posts.id, postIds));
      await db.delete(PostContents).where(inArray(PostContents.postId, postIds));
      await db.delete(Posts).where(inArray(Posts.id, postIds));
    }
    if (profileIds.length > 0) {
      await db.delete(ProfileBlocks).where(inArray(ProfileBlocks.ownerProfileId, profileIds));
      await db.delete(ProfileMutes).where(inArray(ProfileMutes.ownerProfileId, profileIds));
      await db.delete(Profiles).where(inArray(Profiles.id, profileIds));
    }
    if (accountIds.length > 0) {
      await db.delete(Accounts).where(inArray(Accounts.id, accountIds));
    }
    if (hashtagIds.length > 0) {
      await db.delete(Hashtags).where(inArray(Hashtags.id, hashtagIds));
    }
    if (instanceIds.length > 0) {
      await db.delete(Instances).where(inArray(Instances.id, instanceIds));
    }
  } finally {
    await pg.end();
  }
});

test('approved Local Quote notifies the Source Author once and keeps its first judgment after deletion', async () => {
  const sourceAuthor = await createProfile();
  const recipientAccountIds = [
    accountIdsByProfile.get(sourceAuthor.id)!,
    await addAccountToProfile(sourceAuthor.id),
  ];
  const quoteAuthor = await createProfile();
  const source = await createContentPost(sourceAuthor.id);
  const quote = await createContentPost(quoteAuthor.id, source.id);

  const notificationIds = await Promise.all([
    createQuoteNotification(quote.id),
    createQuoteNotification(quote.id),
  ]);

  const notifications = await db
    .select()
    .from(Notifications)
    .where(
      and(eq(Notifications.kind, NotificationKind.QUOTE), eq(Notifications.sourceId, quote.id)),
    );
  assert.equal(notifications.length, 2);
  assert.ok(
    notifications.every(({ recipientProfileId }) => recipientProfileId === sourceAuthor.id),
  );
  assert.deepEqual(
    notifications.map(({ recipientAccountId }) => recipientAccountId).sort(),
    [...recipientAccountIds].sort(),
  );
  const expectedIds = notifications.map(({ id }) => id).sort();
  assert.deepEqual(
    notificationIds.map((ids) => ids.slice().sort()),
    [expectedIds, expectedIds],
  );

  const [judgment] = await db
    .select()
    .from(NotificationQuoteJudgments)
    .where(eq(NotificationQuoteJudgments.quotePostId, quote.id));
  assert.equal(judgment?.outcome, 'EMITTED');
  assert.equal(judgment?.representativeNotificationId, notificationIds[0]?.[0]);

  const readAt = Temporal.Instant.from('2026-10-02T01:23:45.123456Z');
  await db.update(Notifications).set({ readAt }).where(inArray(Notifications.id, expectedIds));
  const responseLossRetryIds = await createQuoteNotification(quote.id);
  assert.deepEqual(responseLossRetryIds.slice().sort(), expectedIds);
  const retried = await db
    .select()
    .from(Notifications)
    .where(inArray(Notifications.id, expectedIds));
  assert.deepEqual(
    retried
      .map(({ id, createdAt, readAt: persistedReadAt }) => ({
        id,
        createdAt: createdAt.toString(),
        readAt: persistedReadAt?.toString(),
      }))
      .sort((left, right) => left.id.localeCompare(right.id)),
    notifications
      .map(({ id, createdAt }) => ({
        id,
        createdAt: createdAt.toString(),
        readAt: readAt.toString(),
      }))
      .sort((left, right) => left.id.localeCompare(right.id)),
  );

  const deletedId = expectedIds[0]!;
  const survivingId = expectedIds[1]!;
  await db.delete(Notifications).where(eq(Notifications.id, deletedId));
  assert.deepEqual(await createQuoteNotification(quote.id), [survivingId]);

  assert.equal(
    await db.$count(
      Notifications,
      and(eq(Notifications.kind, NotificationKind.QUOTE), eq(Notifications.sourceId, quote.id)),
    ),
    1,
  );
  assert.equal(
    await db.$count(
      NotificationQuoteJudgments,
      and(
        eq(NotificationQuoteJudgments.quotePostId, quote.id),
        eq(NotificationQuoteJudgments.outcome, 'EMITTED'),
      ),
    ),
    1,
  );
});

test('active Profile Mute and bidirectional Profile Block suppress the first Quote judgment', async () => {
  const sourceAuthor = await createProfile();
  const quoteAuthor = await createProfile();
  const mutedSource = await createContentPost(sourceAuthor.id);
  const mutedQuote = await createContentPost(quoteAuthor.id, mutedSource.id);

  await db.insert(ProfileMutes).values({
    ownerProfileId: sourceAuthor.id,
    targetProfileId: quoteAuthor.id,
  });
  await createQuoteNotification(mutedQuote.id);

  assert.equal(
    await db.$count(
      Notifications,
      and(
        eq(Notifications.kind, NotificationKind.QUOTE),
        eq(Notifications.sourceId, mutedQuote.id),
      ),
    ),
    0,
  );
  assert.equal(
    await db.$count(
      NotificationQuoteJudgments,
      and(
        eq(NotificationQuoteJudgments.quotePostId, mutedQuote.id),
        eq(NotificationQuoteJudgments.outcome, 'SUPPRESSED'),
      ),
    ),
    1,
  );

  const blockedSource = await createContentPost(sourceAuthor.id);
  const blockedQuote = await createContentPost(quoteAuthor.id, blockedSource.id);
  await db.insert(ProfileBlocks).values({
    ownerProfileId: quoteAuthor.id,
    targetProfileId: sourceAuthor.id,
  });
  await createQuoteNotification(blockedQuote.id);

  assert.equal(
    await db.$count(
      Notifications,
      and(
        eq(Notifications.kind, NotificationKind.QUOTE),
        eq(Notifications.sourceId, blockedQuote.id),
      ),
    ),
    0,
  );
  assert.equal(
    await db.$count(
      NotificationQuoteJudgments,
      and(
        eq(NotificationQuoteJudgments.quotePostId, blockedQuote.id),
        eq(NotificationQuoteJudgments.outcome, 'SUPPRESSED'),
      ),
    ),
    1,
  );
});

test('Profile Tag checks Quote Author, then keeps a suppressed first judgment after rule changes', async () => {
  const hashtag = await createHashtag('quote-author-topic', '별도 표시 이름');

  const sourceAuthorWithTag = await createProfile();
  const quoteAuthorWithoutTag = await createProfile();
  await createHashtagMuteRule({
    ownerProfileId: sourceAuthorWithTag.id,
    targetHashtagId: hashtag.id,
  });
  await db
    .insert(ProfileHashtags)
    .values({ profileId: sourceAuthorWithTag.id, hashtagId: hashtag.id });
  const sourceOnly = await createContentPost(sourceAuthorWithTag.id);
  const sourceOnlyQuote = await createContentPost(quoteAuthorWithoutTag.id, sourceOnly.id);
  await createQuoteNotification(sourceOnlyQuote.id);

  const [sourceOnlyNotification] = await db
    .select()
    .from(Notifications)
    .where(eq(Notifications.sourceId, sourceOnlyQuote.id));
  assert.equal(sourceOnlyNotification?.recipientProfileId, sourceAuthorWithTag.id);
  assert.equal(sourceOnlyNotification?.kind, NotificationKind.QUOTE);

  const sourceAuthorWithoutTag = await createProfile();
  const quoteAuthorWithTag = await createProfile();
  const rule = await createHashtagMuteRule({
    ownerProfileId: sourceAuthorWithoutTag.id,
    targetHashtagId: hashtag.id,
    decision: HashtagMuteDecision.COLLAPSE,
    expiresAt: Temporal.Now.instant().add({ minutes: 5 }),
  });
  await db
    .insert(ProfileHashtags)
    .values({ profileId: quoteAuthorWithTag.id, hashtagId: hashtag.id });
  const quoteAuthorMatchedSource = await createContentPost(sourceAuthorWithoutTag.id);
  const quoteReplyParent = await createContentPost(sourceAuthorWithoutTag.id);
  const quoteAuthorMatched = await createPost({
    accountId: accountIdsByProfile.get(quoteAuthorWithTag.id)!,
    bodyText: crypto.randomUUID(),
    origin: 'LOCAL',
    profileId: quoteAuthorWithTag.id,
    replyParentId: quoteReplyParent.id,
    visibility: PostVisibility.PUBLIC,
  }).then(({ post }) => post);
  postIds.push(quoteAuthorMatched.id);
  await db
    .update(Posts)
    .set({ repostSourceId: quoteAuthorMatchedSource.id })
    .where(eq(Posts.id, quoteAuthorMatched.id));

  await createQuoteNotification(quoteAuthorMatched.id);
  assert.equal(
    await db.$count(Notifications, eq(Notifications.sourceId, quoteAuthorMatched.id)),
    0,
  );
  const [firstJudgment] = await db
    .select()
    .from(NotificationQuoteJudgments)
    .where(eq(NotificationQuoteJudgments.quotePostId, quoteAuthorMatched.id));
  assert.equal(firstJudgment?.outcome, 'SUPPRESSED');

  await db
    .update(HashtagMuteRules)
    .set({ expiresAt: Temporal.Now.instant().subtract({ minutes: 5 }) })
    .where(eq(HashtagMuteRules.id, rule.id));
  await createQuoteNotification(quoteAuthorMatched.id);
  await db
    .delete(ProfileHashtags)
    .where(
      and(
        eq(ProfileHashtags.profileId, quoteAuthorWithTag.id),
        eq(ProfileHashtags.hashtagId, hashtag.id),
      ),
    );
  await db.delete(HashtagMuteRules).where(eq(HashtagMuteRules.id, rule.id));
  await createQuoteNotification(quoteAuthorMatched.id);

  assert.equal(
    await db.$count(Notifications, eq(Notifications.sourceId, quoteAuthorMatched.id)),
    0,
  );
  const [retainedJudgment] = await db
    .select()
    .from(NotificationQuoteJudgments)
    .where(eq(NotificationQuoteJudgments.quotePostId, quoteAuthorMatched.id));
  assert.equal(retainedJudgment?.quotePostId, firstJudgment?.quotePostId);
  assert.equal(retainedJudgment?.decidedAt.toString(), firstJudgment?.decidedAt.toString());
  assert.equal(retainedJudgment?.outcome, 'SUPPRESSED');
});

test('Profile Tag mute suppresses a standalone Quote for every recipient Account', async () => {
  const sourceAuthor = await createProfile();
  const recipientAccountIds = [
    accountIdsByProfile.get(sourceAuthor.id)!,
    await addAccountToProfile(sourceAuthor.id),
  ];
  const taggedAuthor = await createProfile();
  const hashtag = await createHashtag('standalone-quote-topic');
  await db.insert(ProfileHashtags).values({ profileId: taggedAuthor.id, hashtagId: hashtag.id });
  const rule = await createHashtagMuteRule({
    ownerProfileId: sourceAuthor.id,
    targetHashtagId: hashtag.id,
  });
  const source = await createContentPost(sourceAuthor.id);
  const mutedQuote = await createContentPost(taggedAuthor.id, source.id);

  assert.deepEqual(await createQuoteNotification(mutedQuote.id), []);
  assert.equal(await db.$count(Notifications, eq(Notifications.sourceId, mutedQuote.id)), 0);
  assert.equal(await db.$count(Posts, eq(Posts.id, mutedQuote.id)), 1);
  const judgment = await db
    .select()
    .from(NotificationQuoteJudgments)
    .where(eq(NotificationQuoteJudgments.quotePostId, mutedQuote.id))
    .then(firstOrThrow);
  assert.equal(judgment.outcome, 'SUPPRESSED');

  const untaggedAuthor = await createProfile();
  const allowedQuote = await createContentPost(untaggedAuthor.id, source.id);
  const allowedIds = await createQuoteNotification(allowedQuote.id);
  const allowedNotifications = await db
    .select()
    .from(Notifications)
    .where(eq(Notifications.sourceId, allowedQuote.id));
  assert.deepEqual(
    allowedNotifications.map(({ recipientAccountId }) => recipientAccountId).sort(),
    recipientAccountIds.sort(),
  );
  assert.deepEqual(allowedIds.sort(), allowedNotifications.map(({ id }) => id).sort());
  assert.ok(allowedNotifications.every(({ kind }) => kind === NotificationKind.QUOTE));

  await db.delete(HashtagMuteRules).where(eq(HashtagMuteRules.id, rule.id));
  assert.deepEqual(await createQuoteNotification(mutedQuote.id), []);
  assert.equal(await db.$count(Notifications, eq(Notifications.sourceId, mutedQuote.id)), 0);
});

test('Hashtag Mute lookup failure rolls back the Quote judgment and retry uses the stored Quote', async () => {
  const sourceAuthor = await createProfile();
  const quoteAuthor = await createProfile();
  const source = await createContentPost(sourceAuthor.id);
  const quote = await createContentPost(quoteAuthor.id, source.id);

  await pg.unsafe('ALTER TABLE hashtag_mute_rule RENAME TO hashtag_mute_rule_policy_failure');
  try {
    await assert.rejects(
      createQuoteNotification(quote.id),
      (error: unknown) => {
        assert.match(String(error), /hashtag_mute_rule/);
        return true;
      },
      'Quote Hashtag Mute policy SELECT failure should propagate',
    );
    assert.equal(await db.$count(Notifications, eq(Notifications.sourceId, quote.id)), 0);
    assert.equal(
      await db.$count(
        NotificationQuoteJudgments,
        eq(NotificationQuoteJudgments.quotePostId, quote.id),
      ),
      0,
    );
  } finally {
    await pg.unsafe('ALTER TABLE hashtag_mute_rule_policy_failure RENAME TO hashtag_mute_rule');
  }

  await createQuoteNotification(quote.id);
  assert.equal(await db.$count(Notifications, eq(Notifications.sourceId, quote.id)), 1);
  assert.equal(
    await db.$count(
      NotificationQuoteJudgments,
      and(
        eq(NotificationQuoteJudgments.quotePostId, quote.id),
        eq(NotificationQuoteJudgments.outcome, 'EMITTED'),
      ),
    ),
    1,
  );
});

for (const remoteParticipant of ['Quote', 'Source'] as const) {
  test(`a Remote ${remoteParticipant} relation alone cannot consume the first approval judgment`, async () => {
    const sourceAuthor = await createProfile();
    const quoteAuthor = await createProfile();
    const source = await createContentPost(sourceAuthor.id);
    const quote = await createContentPost(quoteAuthor.id, source.id);

    await db
      .update(Instances)
      .set({ kind: InstanceKind.ACTIVITYPUB })
      .where(
        eq(
          Instances.id,
          remoteParticipant === 'Quote' ? quoteAuthor.instanceId : sourceAuthor.instanceId,
        ),
      );

    await createQuoteNotification(quote.id);

    assert.equal(await db.$count(Notifications, eq(Notifications.sourceId, quote.id)), 0);
    assert.equal(
      await db.$count(
        NotificationQuoteJudgments,
        eq(NotificationQuoteJudgments.quotePostId, quote.id),
      ),
      0,
    );
  });
}

test('a Quote created before the fixed rollout cutoff is permanently excluded', async () => {
  const sourceAuthor = await createProfile();
  const quoteAuthor = await createProfile();
  const source = await createContentPost(sourceAuthor.id);
  const quote = await createContentPost(quoteAuthor.id, source.id);
  const cutoff = Temporal.Now.instant().add({ seconds: 1 });

  await db
    .update(NotificationRollouts)
    .set({ activatedAt: cutoff })
    .where(eq(NotificationRollouts.key, 'QUOTE_NOTIFICATION'));

  try {
    await createQuoteNotification(quote.id);

    assert.equal(
      await db.$count(
        Notifications,
        and(eq(Notifications.kind, NotificationKind.QUOTE), eq(Notifications.sourceId, quote.id)),
      ),
      0,
    );
    assert.equal(
      await db.$count(
        NotificationQuoteJudgments,
        and(
          eq(NotificationQuoteJudgments.quotePostId, quote.id),
          eq(NotificationQuoteJudgments.outcome, 'EXCLUDED_PRELAUNCH'),
        ),
      ),
      1,
    );
  } finally {
    await db
      .update(NotificationRollouts)
      .set({ activatedAt: Temporal.Now.instant() })
      .where(eq(NotificationRollouts.key, 'QUOTE_NOTIFICATION'));
  }
});

test('a quoting reply reaches the Source Author as a Quote only when Reply is turned off', async () => {
  const sourceAuthor = await createProfile();
  const replyOffAccountId = accountIdsByProfile.get(sourceAuthor.id)!;
  const defaultAccountId = await addAccountToProfile(sourceAuthor.id);
  await db.insert(NotificationPreferences).values({
    accountId: replyOffAccountId,
    enabled: false,
    kind: NotificationKind.REPLY,
    profileId: sourceAuthor.id,
  });
  const quoteAuthor = await createProfile();
  const source = await createContentPost(sourceAuthor.id);
  const quote = await createContentPost(quoteAuthor.id, source.id);
  await db.update(Posts).set({ replyParentId: source.id }).where(eq(Posts.id, quote.id));

  await createQuoteNotification(quote.id);
  await createQuoteNotification(quote.id);

  const notifications = await db
    .select()
    .from(Notifications)
    .where(eq(Notifications.sourceId, quote.id));
  assert.equal(notifications.length, 2);
  assert.equal(
    notifications.find(({ recipientAccountId }) => recipientAccountId === replyOffAccountId)?.kind,
    NotificationKind.QUOTE,
  );
  assert.equal(
    notifications.find(({ recipientAccountId }) => recipientAccountId === defaultAccountId)?.kind,
    NotificationKind.REPLY,
  );
});

test('a quoting reply suppressed by Profile Mute stays suppressed when retried after unmute', async () => {
  const sourceAuthor = await createProfile();
  const quoteAuthor = await createProfile();
  const source = await createContentPost(sourceAuthor.id);
  const quote = await createContentPost(quoteAuthor.id, source.id);
  await db.update(Posts).set({ replyParentId: source.id }).where(eq(Posts.id, quote.id));
  await db
    .insert(ProfileMutes)
    .values({ ownerProfileId: sourceAuthor.id, targetProfileId: quoteAuthor.id });

  await createQuoteNotification(quote.id);
  await db.delete(ProfileMutes).where(eq(ProfileMutes.ownerProfileId, sourceAuthor.id));
  await createQuoteNotification(quote.id);

  assert.equal(await db.$count(Notifications, eq(Notifications.sourceId, quote.id)), 0);
});

test('an existing Reply remains the representative and keeps its read state', async () => {
  const sourceAuthor = await createProfile();
  const quoteAuthor = await createProfile();
  const source = await createContentPost(sourceAuthor.id);
  const quote = await createContentPost(quoteAuthor.id, source.id);
  const readAt = Temporal.Now.instant();
  const reply = await db
    .insert(Notifications)
    .values({
      data: {},
      kind: NotificationKind.REPLY,
      recipientAccountId: accountIdsByProfile.get(sourceAuthor.id)!,
      recipientProfileId: sourceAuthor.id,
      sourceId: quote.id,
      readAt,
    })
    .returning()
    .then(firstOrThrow);

  await createQuoteNotification(quote.id);

  assert.equal(
    await db.$count(
      Notifications,
      and(eq(Notifications.kind, NotificationKind.QUOTE), eq(Notifications.sourceId, quote.id)),
    ),
    0,
  );
  const [judgment] = await db
    .select()
    .from(NotificationQuoteJudgments)
    .where(eq(NotificationQuoteJudgments.quotePostId, quote.id));
  assert.equal(judgment?.outcome, 'REPRESENTED_BY_EXISTING');
  assert.equal(judgment?.representativeKind, NotificationKind.REPLY);
  assert.equal(judgment?.representativeNotificationId, reply.id);
  const [preservedReply] = await db
    .select({ readAt: Notifications.readAt })
    .from(Notifications)
    .where(eq(Notifications.id, reply.id));
  assert.equal(preservedReply?.readAt?.toString(), readAt.toString());
});

test('an existing Mention remains the representative when Quote coordination runs', async () => {
  const sourceAuthor = await createProfile();
  const quoteAuthor = await createProfile();
  const source = await createContentPost(sourceAuthor.id);
  const quote = await createContentPost(quoteAuthor.id, source.id);
  const readAt = Temporal.Instant.from('2026-10-02T02:34:56.654321Z');
  const mention = await db
    .insert(Notifications)
    .values({
      data: {},
      kind: NotificationKind.MENTION,
      recipientAccountId: accountIdsByProfile.get(sourceAuthor.id)!,
      recipientProfileId: sourceAuthor.id,
      sourceId: quote.id,
      readAt,
    })
    .returning()
    .then(firstOrThrow);

  assert.deepEqual(await createQuoteNotification(quote.id), []);

  const notifications = await db
    .select()
    .from(Notifications)
    .where(eq(Notifications.sourceId, quote.id));
  assert.deepEqual(
    notifications.map(({ kind }) => kind),
    [NotificationKind.MENTION],
  );
  assert.equal(notifications[0]?.id, mention.id);
  assert.equal(notifications[0]?.readAt?.toString(), readAt.toString());

  const [judgment] = await db
    .select()
    .from(NotificationQuoteJudgments)
    .where(eq(NotificationQuoteJudgments.quotePostId, quote.id));
  assert.equal(judgment?.outcome, 'REPRESENTED_BY_EXISTING');
  assert.equal(judgment?.representativeKind, NotificationKind.MENTION);
  assert.equal(judgment?.representativeNotificationId, mention.id);
});
