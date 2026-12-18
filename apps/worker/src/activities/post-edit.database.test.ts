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
  Notifications,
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
  NotificationKind,
  PostState,
  PostVisibility,
  ProfileFollowPolicy,
  ProfileState,
} from '@kosmo/core/enums';
import { getPostContentMediaIds, readPostContentDocumentV1 } from '@kosmo/core/post-content';
import { postContentDocumentFromTextAndMedia } from '@kosmo/core/post-content/server';
import { currentPostMentionWhere, visiblePostWhere } from '@kosmo/core/visibility';
import { and, eq, sql } from 'drizzle-orm';
import { deletePostRelatedNotificationsActivity } from './delete-post-related-notifications';
import { createPostEditedNotificationsActivity } from './notification';
import { editPostTransitionActivity } from './post-edit';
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
  overrides: {
    readonly bodyText?: string;
    readonly contentId?: string;
    readonly mediaIds?: readonly string[];
    readonly mentions?: readonly PostContentMentionReference[];
    readonly actorProfileId?: string;
    readonly newMedia?: readonly { readonly mediaId: string; readonly altText: string | null }[];
  } = {},
) => ({
  accountId: author.account.id,
  actorProfileId: overrides.actorProfileId ?? author.profile.id,
  bodyText: overrides.bodyText ?? 'edited body',
  contentId: overrides.contentId ?? crypto.randomUUID(),
  contentWarning: null,
  editId: crypto.randomUUID(),
  mediaIds: overrides.mediaIds ?? [],
  ...(overrides.newMedia === undefined ? {} : { newMedia: overrides.newMedia }),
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
  const recipient = await createAuthor('edit-revision-recipient');
  const beforeBody = `before @${recipient.profile.handle}`;
  const { postId } = await createEditablePost(author, beforeBody, {
    mentions: [mentionFor(recipient.profile, beforeBody)],
  });
  const input = editInput(author, postId, { bodyText: 'after #edittag' });

  const result = await editPostTransitionActivity(input);
  assert.deepEqual(result, {
    ok: true,
    result: {
      status: 'updated',
      contentId: input.contentId,
    },
  });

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
  const { postId } = await createEditablePost(author, 'before');
  const input = editInput(author, postId, { bodyText: 'retried body' });

  const first = await editPostTransitionActivity(input);
  const retry = await editPostTransitionActivity(input);

  assert.deepEqual(first, {
    ok: true,
    result: {
      status: 'updated',
      contentId: input.contentId,
    },
  });
  assert.deepEqual(retry, {
    ok: true,
    result: { status: 'updated', contentId: input.contentId },
  });
  assert.equal(await contentCount(postId), 2);
});

test('Post edit는 내용이 같으면 unchanged를 반환하고 아무것도 쓰지 않는다', async () => {
  const author = await createAuthor('edit-unchanged');
  const { postId, contentId } = await createEditablePost(author, 'same body');

  const result = await editPostTransitionActivity(
    editInput(author, postId, { bodyText: 'same body' }),
  );

  assert.deepEqual(result, {
    ok: true,
    result: { status: 'unchanged', contentId },
  });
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

  const input = editInput(author, postId, { bodyText: 'Hi without mention' });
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
  const { postId } = await createEditablePost(author, bodyText, {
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
  const input = editInput(author, postId, {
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
  const { postId } = await createEditablePost(author, 'plain body');

  const bodyText = `plain body @${recipient.profile.handle}`;
  const input = editInput(author, postId, {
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
  await db.update(PostMentions).set({ postId: null }).where(eq(PostMentions.postId, postId));
  assert.deepEqual(await visibleMentionProfileIds(postId, contentId), [recipient.profile.id]);

  const input = editInput(author, postId, { bodyText: 'Hi without mention' });
  assert.equal((await editPostTransitionActivity(input)).ok, true);

  assert.deepEqual(await visibleMentionProfileIds(postId, input.contentId), []);
});

test('Post edit는 작성자가 아닌 Profile의 요청을 PERMISSION_DENIED로 거부한다', async () => {
  const author = await createAuthor('edit-permission');
  const other = await createAuthor('edit-permission-other');
  const { postId } = await createEditablePost(author, 'owned');

  const result = await editPostTransitionActivity(
    editInput(author, postId, {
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

test('Post edit는 삭제된 Post를 NOT_FOUND로 거부한다', async () => {
  const author = await createAuthor('edit-tombstone');
  const { postId } = await createEditablePost(author, 'gone soon');
  await db.update(Posts).set({ state: PostState.DELETED }).where(eq(Posts.id, postId));

  const edited = await editPostTransitionActivity(
    editInput(author, postId, { bodyText: 'too late' }),
  );
  assert.equal(edited.ok, false);
  if (!edited.ok) {
    assert.equal(edited.error.code, 'NOT_FOUND');
  }
});

test('Post edit는 같은 기준 상태에서 만든 입력으로 연속 호출돼도 마지막 쓰기가 이긴다', async () => {
  const author = await createAuthor('edit-sequential');
  const { postId } = await createEditablePost(author, 'base');
  const firstInput = editInput(author, postId, { bodyText: 'first edit' });
  const secondInput = editInput(author, postId, { bodyText: 'second edit' });

  assert.deepEqual(await editPostTransitionActivity(firstInput), {
    ok: true,
    result: {
      status: 'updated',
      contentId: firstInput.contentId,
    },
  });
  assert.deepEqual(await editPostTransitionActivity(secondInput), {
    ok: true,
    result: {
      status: 'updated',
      contentId: secondInput.contentId,
    },
  });

  const post = await db.select().from(Posts).where(eq(Posts.id, postId)).then(firstOrThrow);
  assert.equal(post.currentContentId, secondInput.contentId);
  assert.equal(await contentCount(postId), 3);
});

test('Post edit는 Post에 없던 Media를 붙이면 VALIDATION으로 거부한다', async () => {
  const author = await createAuthor('edit-missing-media');
  const { postId } = await createEditablePost(author, 'no media');

  const result = await editPostTransitionActivity(
    editInput(author, postId, {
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

test('Post edit는 같은 Account의 READY 로컬 Media를 새로 붙이고 Alt Text를 저장한다', async () => {
  const author = await createAuthor('edit-new-media');
  const existing = await createReadyMedia(author.account.id, author.profile.id);
  const added = await createReadyMedia(author.account.id, author.profile.id);
  const { postId } = await createEditablePost(author, 'gallery', {
    mediaIds: [existing.id],
  });

  const input = editInput(author, postId, {
    bodyText: 'gallery with new media',
    mediaIds: [existing.id, added.id],
    newMedia: [{ mediaId: added.id, altText: '새 이미지 설명' }],
  });
  assert.deepEqual(await editPostTransitionActivity(input), {
    ok: true,
    result: {
      status: 'updated',
      contentId: input.contentId,
    },
  });

  const post = await db.select().from(Posts).where(eq(Posts.id, postId)).then(firstOrThrow);
  const content = await db
    .select()
    .from(PostContents)
    .where(eq(PostContents.id, input.contentId))
    .then(firstOrThrow);
  assert.equal(post.currentContentId, input.contentId);
  const document = readPostContentDocumentV1(content.document);
  assert.ok(document);
  assert.deepEqual(getPostContentMediaIds(document), [existing.id, added.id]);
  const savedMedia = await db.select().from(Media).where(eq(Media.id, added.id)).then(firstOrThrow);
  assert.equal(savedMedia.altText, '새 이미지 설명');
  assert.equal(await contentCount(postId), 2);
});

test('Post edit는 다른 Account가 올린 Media를 새로 붙이면 VALIDATION으로 거부한다', async () => {
  const author = await createAuthor('edit-new-media-owner');
  const other = await createAuthor('edit-new-media-other');
  const foreign = await createReadyMedia(other.account.id, other.profile.id);
  const { postId } = await createEditablePost(author, 'no media');

  const result = await editPostTransitionActivity(
    editInput(author, postId, {
      bodyText: 'with foreign media',
      mediaIds: [foreign.id],
      newMedia: [{ mediaId: foreign.id, altText: null }],
    }),
  );

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, 'VALIDATION');
    assert.equal(result.error.field, 'media');
  }
  assert.equal(await contentCount(postId), 1);
});

test('Post edit는 아직 업로드 중인 Media를 새로 붙이면 VALIDATION으로 거부한다', async () => {
  const author = await createAuthor('edit-new-media-uploading');
  const uploading = await db
    .insert(Media)
    .values({
      accountId: author.account.id,
      profileId: author.profile.id,
      source: MediaSource.LOCAL,
      state: MediaState.UPLOADING,
      storageReference: `nexus:v1:${crypto.randomUUID()}`,
      uploadExpiresAt: Temporal.Now.instant().add({ minutes: 10 }),
    })
    .returning({ id: Media.id })
    .then(firstOrThrow);
  const { postId } = await createEditablePost(author, 'no media');

  const result = await editPostTransitionActivity(
    editInput(author, postId, {
      bodyText: 'with uploading media',
      mediaIds: [uploading.id],
      newMedia: [{ mediaId: uploading.id, altText: null }],
    }),
  );

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, 'VALIDATION');
    assert.equal(result.error.field, 'media');
  }
  assert.equal(await contentCount(postId), 1);
});

test('Post edit는 이미 Post에 붙어 있는 Media를 newMedia로 보내면 VALIDATION으로 거부한다', async () => {
  const author = await createAuthor('edit-new-media-existing');
  const existing = await createReadyMedia(author.account.id, author.profile.id);
  const { postId } = await createEditablePost(author, 'gallery', {
    mediaIds: [existing.id],
  });

  const result = await editPostTransitionActivity(
    editInput(author, postId, {
      bodyText: 'gallery again',
      mediaIds: [existing.id],
      newMedia: [{ mediaId: existing.id, altText: '덮어쓰기 시도' }],
    }),
  );

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, 'VALIDATION');
    assert.equal(result.error.field, 'media');
  }
  const saved = await db.select().from(Media).where(eq(Media.id, existing.id)).then(firstOrThrow);
  assert.equal(saved.altText, null);
  assert.equal(await contentCount(postId), 1);
});

test('Post edit는 기존 Media 순서 변경을 새 revision 문서에 반영한다', async () => {
  const author = await createAuthor('edit-media-order');
  const first = await createReadyMedia(author.account.id, author.profile.id);
  const second = await createReadyMedia(author.account.id, author.profile.id);
  const { postId } = await createEditablePost(author, 'gallery', {
    mediaIds: [first.id, second.id],
  });

  const input = editInput(author, postId, {
    bodyText: 'gallery',
    mediaIds: [second.id, first.id],
  });
  assert.deepEqual(await editPostTransitionActivity(input), {
    ok: true,
    result: {
      status: 'updated',
      contentId: input.contentId,
    },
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

const postEditedRecipientProfileIds = async (contentId: string) =>
  (
    await db
      .select({ profileId: Notifications.recipientProfileId })
      .from(Notifications)
      .where(
        and(
          eq(Notifications.kind, NotificationKind.POST_EDITED),
          eq(Notifications.sourceId, contentId),
        ),
      )
  )
    .map(({ profileId }) => profileId)
    .sort();

test('Post edit 알림은 수정 시점에 Post와 관계된 Local Profile에게 POST_EDITED로 만들고 push를 시작하지 않는다', async (t) => {
  const { temporalClient } = await import('@kosmo/core/temporal/client');
  const author = await createAuthor('edit-notify-author');
  const existing = await createAuthor('edit-notify-existing');
  const added = await createAuthor('edit-notify-added');
  const reposter = await createAuthor('edit-notify-reposter');
  const beforeBody = `Hi @${existing.profile.handle}`;
  const { postId } = await createEditablePost(author, beforeBody, {
    mentions: [mentionFor(existing.profile, beforeBody)],
  });
  await db.insert(Posts).values({
    currentContentId: null,
    profileId: reposter.profile.id,
    replyParentId: null,
    repostSourceId: postId,
    state: PostState.ACTIVE,
    visibility: PostVisibility.PUBLIC,
  });

  const afterBody = `Hi @${existing.profile.handle} @${added.profile.handle}`;
  const input = editInput(author, postId, {
    bodyText: afterBody,
    mentions: [mentionFor(existing.profile, afterBody), mentionFor(added.profile, afterBody)],
  });
  assert.equal((await editPostTransitionActivity(input)).ok, true);

  const start = t.mock.method(temporalClient.workflow, 'start', async () => undefined as never);
  await createPostEditedNotificationsActivity({
    accountId: input.accountId,
    contentId: input.contentId,
  });

  assert.deepEqual(
    await postEditedRecipientProfileIds(input.contentId),
    [existing.profile.id, added.profile.id, reposter.profile.id].sort(),
  );
  assert.equal(start.mock.callCount(), 0);
});

test('Post edit 알림은 작성자와 비활성 Profile을 수신자에서 제외한다', async () => {
  const author = await createAuthor('edit-exclude-author');
  const disabled = await createAuthor('edit-exclude-disabled');
  const active = await createAuthor('edit-exclude-active');
  await db
    .update(Profiles)
    .set({ state: ProfileState.DISABLED })
    .where(eq(Profiles.id, disabled.profile.id));
  const { postId } = await createEditablePost(author, 'plain');

  const bodyText = `@${author.profile.handle} @${disabled.profile.handle} @${active.profile.handle}`;
  const input = editInput(author, postId, {
    bodyText,
    mentions: [author.profile, disabled.profile, active.profile].map((profile) =>
      mentionFor(profile, bodyText),
    ),
  });
  assert.equal((await editPostTransitionActivity(input)).ok, true);

  await createPostEditedNotificationsActivity({
    accountId: input.accountId,
    contentId: input.contentId,
  });

  assert.deepEqual(await postEditedRecipientProfileIds(input.contentId), [active.profile.id]);
});

test('Post edit 알림은 이미 다른 revision이 현재가 된 contentId로는 만들지 않는다', async () => {
  const author = await createAuthor('edit-stale-author');
  const recipient = await createAuthor('edit-stale-recipient');
  const firstBody = `first @${recipient.profile.handle}`;
  const { postId } = await createEditablePost(author, 'base');
  const first = editInput(author, postId, {
    bodyText: firstBody,
    mentions: [mentionFor(recipient.profile, firstBody)],
  });
  assert.equal((await editPostTransitionActivity(first)).ok, true);
  const second = editInput(author, postId, { bodyText: 'second' });
  assert.equal((await editPostTransitionActivity(second)).ok, true);

  await createPostEditedNotificationsActivity({
    accountId: first.accountId,
    contentId: first.contentId,
  });

  assert.deepEqual(await postEditedRecipientProfileIds(first.contentId), []);
});

test('Post edit 알림은 같은 revision을 다시 처리해도 Recipient별로 한 번만 남는다', async () => {
  const author = await createAuthor('edit-idempotent-author');
  const recipient = await createAuthor('edit-idempotent-recipient');
  const bodyText = `Hi @${recipient.profile.handle}`;
  const { postId } = await createEditablePost(author, 'base');
  const input = editInput(author, postId, {
    bodyText,
    mentions: [mentionFor(recipient.profile, bodyText)],
  });
  assert.equal((await editPostTransitionActivity(input)).ok, true);

  await createPostEditedNotificationsActivity({
    accountId: input.accountId,
    contentId: input.contentId,
  });
  await createPostEditedNotificationsActivity({
    accountId: input.accountId,
    contentId: input.contentId,
  });

  assert.deepEqual(await postEditedRecipientProfileIds(input.contentId), [recipient.profile.id]);
});

test('Post edit 알림은 원작성 Account가 아니라 수정한 Account를 actor로 제외한다', async () => {
  const creator = await createAuthor('edit-actor-creator');
  const author = await createAuthor('edit-actor-author');
  const editor = await createAuthor('edit-actor-editor');
  const recipient = await createAuthor('edit-actor-recipient');
  await db.insert(AccountProfiles).values([
    { accountId: editor.account.id, profileId: author.profile.id, role: AccountProfileRole.MEMBER },
    {
      accountId: editor.account.id,
      profileId: recipient.profile.id,
      role: AccountProfileRole.MEMBER,
    },
  ]);
  const bodyText = `Hi @${recipient.profile.handle}`;
  const { postId } = await createEditablePost(author, 'base');
  await db.update(Posts).set({ actorAccountId: creator.account.id }).where(eq(Posts.id, postId));
  const input = {
    ...editInput(author, postId, {
      bodyText,
      mentions: [mentionFor(recipient.profile, bodyText)],
    }),
    accountId: editor.account.id,
  };
  assert.equal((await editPostTransitionActivity(input)).ok, true);

  await createPostEditedNotificationsActivity({
    accountId: editor.account.id,
    contentId: input.contentId,
  });

  const recipientAccountIds = await db
    .select({ accountId: Notifications.recipientAccountId })
    .from(Notifications)
    .where(
      and(
        eq(Notifications.kind, NotificationKind.POST_EDITED),
        eq(Notifications.sourceId, input.contentId),
        eq(Notifications.recipientProfileId, recipient.profile.id),
      ),
    )
    .then((rows) => rows.map(({ accountId }) => accountId));
  assert.deepEqual(recipientAccountIds, [recipient.account.id]);
});

test('Post 삭제 정리는 Post의 revision에 붙은 POST_EDITED 알림을 제거한다', async () => {
  const author = await createAuthor('edit-cleanup-author');
  const recipient = await createAuthor('edit-cleanup-recipient');
  const bodyText = `Hi @${recipient.profile.handle}`;
  const { postId } = await createEditablePost(author, 'base');
  const input = editInput(author, postId, {
    bodyText,
    mentions: [mentionFor(recipient.profile, bodyText)],
  });
  assert.equal((await editPostTransitionActivity(input)).ok, true);
  await createPostEditedNotificationsActivity({
    accountId: input.accountId,
    contentId: input.contentId,
  });
  assert.deepEqual(await postEditedRecipientProfileIds(input.contentId), [recipient.profile.id]);

  await deletePostRelatedNotificationsActivity(postId);

  assert.deepEqual(await postEditedRecipientProfileIds(input.contentId), []);
});

const waitForPostLockWaiter = async (queryPattern: string) => {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const [row] = await db.execute<{ count: number }>(sql`
      SELECT count(*)::integer AS count
      FROM pg_stat_activity
      WHERE datname = current_database()
        AND pid <> pg_backend_pid()
        AND wait_event_type = 'Lock'
        AND query ILIKE ${queryPattern}
    `);
    if ((row?.count ?? 0) > 0) {
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }
  assert.fail('Post edit should wait behind the test row lock');
};

test('Post edit는 Post 잠금을 기다린 revision의 createdAt을 잠금 해제 뒤 시각으로 남긴다', async () => {
  const author = await createAuthor('edit-lock-order');
  const { postId } = await createEditablePost(author, 'before');
  const input = editInput(author, postId, { bodyText: 'after' });

  const locked = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let releasedAt = '';
  const lockHolder = db.transaction(async (tx) => {
    await tx.execute(sql`SELECT 1 FROM "post" WHERE "id" = ${postId} FOR UPDATE`);
    locked.resolve();
    await release.promise;
    const [row] = await tx.execute<{ t: string }>(sql`SELECT clock_timestamp()::text AS t`);
    releasedAt = row?.t ?? '';
  });
  await locked.promise;
  const edit = editPostTransitionActivity(input);
  try {
    await waitForPostLockWaiter('update "post" set%');
  } finally {
    release.resolve();
    await lockHolder;
  }

  assert.deepEqual(await edit, {
    ok: true,
    result: { status: 'updated', contentId: input.contentId },
  });
  assert.notEqual(releasedAt, '');
  const [row] = await db.execute<{ later: boolean }>(sql`
    SELECT "created_at" > ${releasedAt}::timestamptz AS later
    FROM "post_content"
    WHERE "id" = ${input.contentId}
  `);
  assert.equal(row?.later, true);
});
