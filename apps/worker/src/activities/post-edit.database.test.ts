import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import {
  AccountProfiles,
  Accounts,
  db,
  firstOrThrow,
  Instances,
  Media,
  pg,
  PostContentHashtags,
  PostContents,
  PostMentions,
  Posts,
  Profiles,
} from '@kosmo/core/db';
import {
  AccountProfileRole,
  AccountState,
  InstanceKind,
  InstanceState,
  MediaSource,
  MediaState,
  PostState,
  PostVisibility,
  ProfileFollowPolicy,
  ProfileState,
} from '@kosmo/core/enums';
import { getPostContentMediaIds, readPostContentDocumentV1 } from '@kosmo/core/post-content';
import { postContentDocumentFromTextAndMedia } from '@kosmo/core/post-content/server';
import { currentPostMentionWhere, visiblePostWhere } from '@kosmo/core/visibility';
import { and, eq, sql } from 'drizzle-orm';
import { editPostTransitionActivity, readPostEditBaseActivity } from './post-edit';
import type { PostContentMentionReference } from '@kosmo/core/post-content/server';

after(async () => pg.end());

const createAuthor = async (name: string) => {
  const suffix = `${name}-${crypto.randomUUID()}`;
  const account = await db
    .insert(Accounts)
    .values({ displayName: suffix, oidcSubject: suffix, state: AccountState.ACTIVE })
    .returning()
    .then(firstOrThrow);
  const instance = await db
    .insert(Instances)
    .values({ domain: `${suffix}.example`, kind: InstanceKind.LOCAL, state: InstanceState.ACTIVE })
    .returning()
    .then(firstOrThrow);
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
  await db.insert(AccountProfiles).values({
    accountId: account.id,
    profileId: profile.id,
    role: AccountProfileRole.MEMBER,
  });
  return { account, profile };
};

const mentionFor = (profile: { handle: string; id: string }, bodyText: string) => {
  const relativeHandle = `@${profile.handle}`;
  const start = bodyText.indexOf(relativeHandle);
  return {
    end: start + relativeHandle.length,
    handle: relativeHandle,
    profileId: profile.id,
    relativeHandle,
    start,
  } satisfies PostContentMentionReference;
};

const createReadyMedia = async (accountId: string, profileId: string) =>
  db
    .insert(Media)
    .values({
      accountId,
      mediaType: 'image/webp',
      profileId,
      readyAt: Temporal.Now.instant(),
      source: MediaSource.LOCAL,
      state: MediaState.READY,
      storageReference: `test-media:${crypto.randomUUID()}`,
      uploadExpiresAt: Temporal.Now.instant().add({ minutes: 5 }),
      url: `https://media.example/${crypto.randomUUID()}.webp`,
    })
    .returning()
    .then(firstOrThrow);

// Fixture rows are written directly so each test controls the starting revision,
// mention rows, and media, independent of the create path.
const createEditablePost = async (
  author: { account: { id: string }; profile: { id: string } },
  bodyText: string,
  options: {
    readonly mentions?: readonly PostContentMentionReference[];
    readonly mediaIds?: readonly string[];
    readonly visibility?: PostVisibility;
  } = {},
) => {
  const mentions = options.mentions ?? [];
  const post = await db
    .insert(Posts)
    .values({
      currentContentId: null,
      profileId: author.profile.id,
      replyParentId: null,
      repostSourceId: null,
      state: PostState.ACTIVE,
      visibility: options.visibility ?? PostVisibility.PUBLIC,
    })
    .returning()
    .then(firstOrThrow);
  const content = await db
    .insert(PostContents)
    .values({
      document: postContentDocumentFromTextAndMedia(
        bodyText,
        (options.mediaIds ?? []).map((mediaId) => ({ mediaId })),
        false,
        null,
        mentions,
        [],
      ),
      postId: post.id,
    })
    .returning()
    .then(firstOrThrow);
  await db.update(Posts).set({ currentContentId: content.id }).where(eq(Posts.id, post.id));
  if (mentions.length > 0) {
    await db.insert(PostMentions).values(
      mentions.map(({ profileId }) => ({
        postContentId: content.id,
        postId: post.id,
        profileId,
      })),
    );
  }
  return { postId: post.id, contentId: content.id };
};

const editInput = (
  author: { account: { id: string }; profile: { id: string } },
  postId: string,
  expectedContentId: string,
  overrides: {
    readonly bodyText?: string;
    readonly contentId?: string;
    readonly mediaIds?: readonly string[];
    readonly mentions?: readonly PostContentMentionReference[];
    readonly actorProfileId?: string;
  } = {},
) => ({
  accountId: author.account.id,
  actorProfileId: overrides.actorProfileId ?? author.profile.id,
  bodyText: overrides.bodyText ?? 'edited body',
  contentId: overrides.contentId ?? crypto.randomUUID(),
  contentWarning: null,
  editId: crypto.randomUUID(),
  expectedContentId,
  mediaIds: overrides.mediaIds ?? [],
  mentions: overrides.mentions ?? [],
  postId,
  sensitiveMedia: false,
});

const visibleMentionProfileIds = async (postId: string, postContentId: string) =>
  (
    await db
      .selectDistinct({ profileId: PostMentions.profileId })
      .from(PostMentions)
      .where(currentPostMentionWhere({ postId, postContentId }))
  )
    .map(({ profileId }) => profileId)
    .sort();

// Uses the same visibility predicate the API read path applies to a viewer Profile.
const canViewPost = async (postId: string, viewerProfileId: string) =>
  (
    await db
      .select({ id: Posts.id })
      .from(Posts)
      .where(
        and(
          eq(Posts.id, postId),
          visiblePostWhere({
            post: Posts,
            profileVisible: sql<boolean>`true`,
            viewerProfileId,
            db,
          }),
        ),
      )
  ).length === 1;

const contentCount = async (postId: string) =>
  (
    await db
      .select({ id: PostContents.id })
      .from(PostContents)
      .where(eq(PostContents.postId, postId))
  ).length;

test('Post edit는 새 revision을 만들고 currentContentId, lastEditedAt, hashtag를 갱신한다', async () => {
  const author = await createAuthor('edit-revision');
  const { postId, contentId } = await createEditablePost(author, 'before');
  const input = editInput(author, postId, contentId, { bodyText: 'after #edittag' });

  const result = await editPostTransitionActivity(input);
  assert.deepEqual(result, { ok: true, result: { status: 'updated', contentId: input.contentId } });

  const post = await db.select().from(Posts).where(eq(Posts.id, postId)).then(firstOrThrow);
  assert.equal(post.currentContentId, input.contentId);
  assert.notEqual(post.lastEditedAt, null);
  assert.equal(await contentCount(postId), 2);
  assert.ok(
    (
      await db
        .select()
        .from(PostContentHashtags)
        .where(eq(PostContentHashtags.postContentId, input.contentId))
    ).length > 0,
  );
});

test('Post edit는 같은 contentId로 재시도해도 revision을 중복 생성하지 않는다', async () => {
  const author = await createAuthor('edit-retry');
  const { postId, contentId } = await createEditablePost(author, 'before');
  const input = editInput(author, postId, contentId, { bodyText: 'retried body' });

  const first = await editPostTransitionActivity(input);
  const retry = await editPostTransitionActivity(input);

  assert.deepEqual(retry, first);
  assert.equal(first.ok, true);
  assert.equal(await contentCount(postId), 2);
});

test('Post edit는 내용이 같으면 unchanged를 반환하고 아무것도 쓰지 않는다', async () => {
  const author = await createAuthor('edit-unchanged');
  const { postId, contentId } = await createEditablePost(author, 'same body');

  const result = await editPostTransitionActivity(
    editInput(author, postId, contentId, { bodyText: 'same body' }),
  );

  assert.deepEqual(result, { ok: true, result: { status: 'unchanged', contentId } });
  assert.equal(await contentCount(postId), 1);
  const post = await db.select().from(Posts).where(eq(Posts.id, postId)).then(firstOrThrow);
  assert.equal(post.currentContentId, contentId);
  assert.equal(post.lastEditedAt, null);
});

test('Post edit는 제거된 Mention의 가시성을 새 revision에서 닫는다', async () => {
  const author = await createAuthor('edit-mention-removal');
  const recipient = await createAuthor('edit-mention-recipient');
  const bodyText = `Hi @${recipient.profile.handle}`;
  const mentions = [mentionFor(recipient.profile, bodyText)];
  const { postId, contentId } = await createEditablePost(author, bodyText, { mentions });
  assert.deepEqual(await visibleMentionProfileIds(postId, contentId), [recipient.profile.id]);

  const input = editInput(author, postId, contentId, { bodyText: 'Hi without mention' });
  assert.equal((await editPostTransitionActivity(input)).ok, true);

  assert.deepEqual(await visibleMentionProfileIds(postId, input.contentId), []);
  const oldRows = await db
    .select()
    .from(PostMentions)
    .where(and(eq(PostMentions.postContentId, contentId), eq(PostMentions.postId, postId)));
  assert.equal(oldRows.length, 0);
});

test('DIRECT Post edit는 제거된 수신자의 읽기 권한을 닫고 추가된 수신자에게 여는 것을 새 revision 기준으로 적용한다', async () => {
  const author = await createAuthor('edit-direct-author');
  const removed = await createAuthor('edit-direct-removed');
  const added = await createAuthor('edit-direct-added');
  const bodyText = `Hi @${removed.profile.handle}`;
  const { postId, contentId } = await createEditablePost(author, bodyText, {
    mentions: [mentionFor(removed.profile, bodyText)],
    visibility: PostVisibility.DIRECT,
  });

  const beforeVisibility = await db
    .select({ visibility: Posts.visibility })
    .from(Posts)
    .where(eq(Posts.id, postId))
    .then(firstOrThrow);
  assert.equal(beforeVisibility.visibility, PostVisibility.DIRECT);
  assert.equal(await canViewPost(postId, author.profile.id), true);
  assert.equal(await canViewPost(postId, removed.profile.id), true);
  assert.equal(await canViewPost(postId, added.profile.id), false);

  const nextBodyText = `Hi @${added.profile.handle}`;
  const input = editInput(author, postId, contentId, {
    bodyText: nextBodyText,
    mentions: [mentionFor(added.profile, nextBodyText)],
  });
  assert.equal((await editPostTransitionActivity(input)).ok, true);

  const post = await db.select().from(Posts).where(eq(Posts.id, postId)).then(firstOrThrow);
  assert.equal(post.currentContentId, input.contentId);
  assert.equal(post.visibility, PostVisibility.DIRECT);
  assert.equal(await canViewPost(postId, author.profile.id), true);
  assert.equal(await canViewPost(postId, removed.profile.id), false);
  assert.equal(await canViewPost(postId, added.profile.id), true);
});

test('Post edit는 새로 추가된 Mention을 현재 revision의 post_id 행으로 기록한다', async () => {
  const author = await createAuthor('edit-mention-add');
  const recipient = await createAuthor('edit-mention-added');
  const { postId, contentId } = await createEditablePost(author, 'plain body');

  const bodyText = `plain body @${recipient.profile.handle}`;
  const input = editInput(author, postId, contentId, {
    bodyText,
    mentions: [mentionFor(recipient.profile, bodyText)],
  });
  assert.equal((await editPostTransitionActivity(input)).ok, true);

  assert.deepEqual(await visibleMentionProfileIds(postId, input.contentId), [recipient.profile.id]);
});

test('Post edit는 hashtag 재처리로 post_id가 null인 Mention도 이전 revision에서 제외한다', async () => {
  const author = await createAuthor('edit-reprocessed');
  const recipient = await createAuthor('edit-reprocessed-recipient');
  const bodyText = `Hi @${recipient.profile.handle}`;
  const mentions = [mentionFor(recipient.profile, bodyText)];
  const { postId, contentId } = await createEditablePost(author, bodyText, { mentions });
  // Simulates reprocessing: the current revision keeps the Mention with post_id null.
  await db.update(PostMentions).set({ postId: null }).where(eq(PostMentions.postId, postId));
  assert.deepEqual(await visibleMentionProfileIds(postId, contentId), [recipient.profile.id]);

  const input = editInput(author, postId, contentId, { bodyText: 'Hi without mention' });
  assert.equal((await editPostTransitionActivity(input)).ok, true);

  assert.deepEqual(await visibleMentionProfileIds(postId, input.contentId), []);
});

test('Post edit는 기대 revision이 바뀌었으면 쓰지 않고 raced를 반환한다', async () => {
  const author = await createAuthor('edit-raced');
  const { postId, contentId } = await createEditablePost(author, 'current');
  const staleExpectedContentId = crypto.randomUUID();

  const input = editInput(author, postId, staleExpectedContentId, { bodyText: 'stale write' });
  const result = await editPostTransitionActivity(input);

  assert.deepEqual(result, {
    ok: true,
    result: { status: 'raced', contentId: staleExpectedContentId },
  });
  assert.equal(await contentCount(postId), 1);
  const post = await db.select().from(Posts).where(eq(Posts.id, postId)).then(firstOrThrow);
  assert.equal(post.currentContentId, contentId);
});

test('Post edit는 작성자가 아닌 Profile의 요청을 PERMISSION_DENIED로 거부한다', async () => {
  const author = await createAuthor('edit-permission');
  const other = await createAuthor('edit-permission-other');
  const { postId, contentId } = await createEditablePost(author, 'owned');

  const result = await editPostTransitionActivity(
    editInput(author, postId, contentId, {
      actorProfileId: other.profile.id,
      bodyText: 'hijack',
    }),
  );

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, 'PERMISSION_DENIED');
  }
  assert.equal(await contentCount(postId), 1);
});

test('Post edit와 base read는 삭제된 Post를 NOT_FOUND로 거부한다', async () => {
  const author = await createAuthor('edit-tombstone');
  const { postId, contentId } = await createEditablePost(author, 'gone soon');
  await db.update(Posts).set({ state: PostState.DELETED }).where(eq(Posts.id, postId));

  const edited = await editPostTransitionActivity(
    editInput(author, postId, contentId, { bodyText: 'too late' }),
  );
  assert.equal(edited.ok, false);
  if (!edited.ok) {
    assert.equal(edited.error.code, 'NOT_FOUND');
  }

  const base = await readPostEditBaseActivity({ postId });
  assert.equal(base.ok, false);
  if (!base.ok) {
    assert.equal(base.error.code, 'NOT_FOUND');
  }
});

test('Post edit는 Post에 없던 Media를 붙이면 VALIDATION으로 거부한다', async () => {
  const author = await createAuthor('edit-missing-media');
  const { postId, contentId } = await createEditablePost(author, 'no media');

  const result = await editPostTransitionActivity(
    editInput(author, postId, contentId, {
      bodyText: 'with media',
      mediaIds: [crypto.randomUUID()],
    }),
  );

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, 'VALIDATION');
    assert.equal(result.error.field, 'media');
  }
  assert.equal(await contentCount(postId), 1);
});

test('Post edit는 기존 Media 순서 변경을 새 revision 문서에 반영한다', async () => {
  const author = await createAuthor('edit-media-order');
  const first = await createReadyMedia(author.account.id, author.profile.id);
  const second = await createReadyMedia(author.account.id, author.profile.id);
  const { postId, contentId } = await createEditablePost(author, 'gallery', {
    mediaIds: [first.id, second.id],
  });

  const input = editInput(author, postId, contentId, {
    bodyText: 'gallery',
    mediaIds: [second.id, first.id],
  });
  assert.deepEqual(await editPostTransitionActivity(input), {
    ok: true,
    result: { status: 'updated', contentId: input.contentId },
  });

  const stored = await db
    .select({ document: PostContents.document })
    .from(PostContents)
    .where(eq(PostContents.id, input.contentId))
    .then(firstOrThrow);
  const document = readPostContentDocumentV1(stored.document);
  assert.ok(document);
  assert.deepEqual(getPostContentMediaIds(document), [second.id, first.id]);
});
