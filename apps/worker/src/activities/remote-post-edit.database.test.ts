import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import {
  db,
  firstOrThrow,
  Instances,
  Media,
  pg,
  PostContents,
  PostMentions,
  Posts,
  Profiles,
} from '@kosmo/core/db';
import {
  InstanceKind,
  InstanceState,
  PostState,
  PostVisibility,
  ProfileFollowPolicy,
  ProfileState,
} from '@kosmo/core/enums';
import { getPostContentMediaIds, readPostContentDocumentV1 } from '@kosmo/core/post-content';
import { postContentDocumentFromTextAndMedia } from '@kosmo/core/post-content/server';
import { and, eq, sql } from 'drizzle-orm';
import { editRemotePostActivity } from './remote-post-edit';
import type { PostContentMentionReference } from '@kosmo/core/post-content/server';
import type { RemotePostEditInput } from '@kosmo/core/temporal/workflows';

after(async () => pg.end());

const base = Temporal.Instant.from('2026-01-01T00:00:00Z');
const at = (seconds: number) => base.add({ seconds }).toString();

const createRemoteAuthor = async (name: string) => {
  const suffix = `${name}-${crypto.randomUUID()}`;
  const instance = await db
    .insert(Instances)
    .values({
      domain: `${suffix}.example`,
      kind: InstanceKind.ACTIVITYPUB,
      state: InstanceState.ACTIVE,
    })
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
  return { profile };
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

const documentFor = (bodyText: string, mentions: readonly PostContentMentionReference[] = []) =>
  postContentDocumentFromTextAndMedia(bodyText, [], false, null, mentions, []);

const createRemotePost = async (
  author: { profile: { id: string } },
  bodyText: string,
  mentions: readonly PostContentMentionReference[] = [],
) => {
  const post = await db
    .insert(Posts)
    .values({
      currentContentId: null,
      profileId: author.profile.id,
      replyParentId: null,
      repostSourceId: null,
      state: PostState.ACTIVE,
      visibility: PostVisibility.PUBLIC,
    })
    .returning()
    .then(firstOrThrow);
  const content = await db
    .insert(PostContents)
    .values({ document: documentFor(bodyText, mentions), postId: post.id })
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
  return { contentId: content.id, postId: post.id };
};

const editInput = (
  author: { profile: { id: string } },
  postId: string,
  overrides: Partial<RemotePostEditInput & { contentId: string }> & {
    readonly bodyText?: string;
    readonly mentions?: readonly PostContentMentionReference[];
  } = {},
): RemotePostEditInput & { contentId: string } => {
  const { bodyText = 'edited body', mentions = [], ...rest } = overrides;
  return {
    authorProfileId: author.profile.id,
    contentId: crypto.randomUUID(),
    document: documentFor(bodyText, mentions),
    editedAt: at(10),
    hashtagNames: [],
    media: [],
    mentionProfileIds: mentions.map(({ profileId }) => profileId),
    postId,
    requestId: crypto.randomUUID(),
    ...rest,
  };
};

const readPost = (postId: string) =>
  db.select().from(Posts).where(eq(Posts.id, postId)).then(firstOrThrow);

const readContentDocument = (contentId: string) =>
  db
    .select({ document: PostContents.document })
    .from(PostContents)
    .where(eq(PostContents.id, contentId))
    .then(firstOrThrow)
    .then(({ document }) => {
      const parsed = readPostContentDocumentV1(document);
      assert.ok(parsed, 'stored Post content document must be valid');
      return parsed;
    });

const mediaByUrl = (url: string) =>
  db.select({ altText: Media.altText, id: Media.id }).from(Media).where(eq(Media.url, url));

test('updates Remote Post content, replaces mentions, and detaches previous mention rows', async () => {
  const author = await createRemoteAuthor('author');
  const oldMentioned = await createRemoteAuthor('old');
  const newMentioned = await createRemoteAuthor('new');
  const oldText = `hi @${oldMentioned.profile.handle}`;
  const seed = await createRemotePost(author, oldText, [mentionFor(oldMentioned.profile, oldText)]);

  const newText = `hello @${newMentioned.profile.handle}`;
  const input = editInput(author, seed.postId, {
    bodyText: newText,
    contentId: crypto.randomUUID(),
    editedAt: at(10),
    mentions: [mentionFor(newMentioned.profile, newText)],
  });
  const result = await editRemotePostActivity(input);

  assert.deepEqual(result, { contentId: input.contentId, postId: seed.postId, status: 'updated' });
  const post = await readPost(seed.postId);
  assert.equal(post.currentContentId, input.contentId);
  assert.equal(post.lastEditedAt?.toString(), at(10));

  const detached = await db
    .select({ postId: PostMentions.postId })
    .from(PostMentions)
    .where(
      and(
        eq(PostMentions.postContentId, seed.contentId),
        eq(PostMentions.profileId, oldMentioned.profile.id),
      ),
    );
  assert.deepEqual(detached, [{ postId: null }]);

  const attached = await db
    .select({ postId: PostMentions.postId, profileId: PostMentions.profileId })
    .from(PostMentions)
    .where(eq(PostMentions.postContentId, input.contentId));
  assert.deepEqual(attached, [{ postId: seed.postId, profileId: newMentioned.profile.id }]);
});

test('leaves an identical resend with an image unchanged', async () => {
  const author = await createRemoteAuthor('author');
  const seed = await createRemotePost(author, 'photo');
  const media = [
    {
      altText: 'cat',
      mediaType: 'image/png',
      url: `https://remote.example/${crypto.randomUUID()}.png`,
    },
  ];
  const first = editInput(author, seed.postId, {
    bodyText: 'photo v2',
    editedAt: at(10),
    media,
  });
  assert.equal((await editRemotePostActivity(first)).status, 'updated');
  const afterFirst = await readPost(seed.postId);

  const resend = {
    ...first,
    contentId: crypto.randomUUID(),
    editedAt: at(20),
    requestId: crypto.randomUUID(),
  };
  assert.deepEqual(await editRemotePostActivity(resend), {
    postId: seed.postId,
    status: 'unchanged',
  });

  const post = await readPost(seed.postId);
  assert.equal(post.currentContentId, first.contentId);
  assert.equal(post.lastEditedAt?.toString(), afterFirst.lastEditedAt?.toString());
  assert.equal(
    (
      await db
        .select({ id: PostContents.id })
        .from(PostContents)
        .where(eq(PostContents.id, resend.contentId))
    ).length,
    0,
  );
  assert.equal((await mediaByUrl(media[0]!.url)).length, 1);
});

test('creates a new Media row when only altText changes and keeps the old row', async () => {
  const author = await createRemoteAuthor('author');
  const seed = await createRemotePost(author, 'photo');
  const url = `https://remote.example/${crypto.randomUUID()}.png`;
  const first = editInput(author, seed.postId, {
    bodyText: 'photo v2',
    editedAt: at(10),
    media: [{ altText: 'cat', mediaType: 'image/png', url }],
  });
  assert.equal((await editRemotePostActivity(first)).status, 'updated');
  const [oldMedia] = await mediaByUrl(url);
  assert.ok(oldMedia);

  const second = editInput(author, seed.postId, {
    bodyText: 'photo v2',
    editedAt: at(20),
    media: [{ altText: 'black cat', mediaType: 'image/png', url }],
  });
  assert.equal((await editRemotePostActivity(second)).status, 'updated');

  const rows = await mediaByUrl(url);
  assert.equal(rows.length, 2);
  const stillOld = rows.find((row) => row.id === oldMedia.id);
  assert.equal(stillOld?.altText, 'cat');
  const newMediaIds = getPostContentMediaIds(await readContentDocument(second.contentId));
  assert.equal(newMediaIds.length, 1);
  assert.notEqual(newMediaIds[0], oldMedia.id);
});

test('rejects a stale edit without writing', async () => {
  const author = await createRemoteAuthor('author');
  const seed = await createRemotePost(author, 'original');
  const newer = editInput(author, seed.postId, { bodyText: 'newer', editedAt: at(20) });
  assert.equal((await editRemotePostActivity(newer)).status, 'updated');

  const older = editInput(author, seed.postId, { bodyText: 'older', editedAt: at(10) });
  assert.deepEqual(await editRemotePostActivity(older), { postId: seed.postId, status: 'stale' });

  const post = await readPost(seed.postId);
  assert.equal(post.currentContentId, newer.contentId);
  assert.equal(post.lastEditedAt?.toString(), at(20));
});

test('reports tombstoned Remote Posts as inactive', async () => {
  const author = await createRemoteAuthor('author');
  const seed = await createRemotePost(author, 'original');
  await db
    .update(Posts)
    .set({ deletedAt: Temporal.Now.instant(), state: PostState.DELETED })
    .where(eq(Posts.id, seed.postId));

  const input = editInput(author, seed.postId, { bodyText: 'edited' });
  assert.deepEqual(await editRemotePostActivity(input), {
    postId: seed.postId,
    status: 'inactive',
  });

  const post = await readPost(seed.postId);
  assert.equal(post.currentContentId, seed.contentId);
  assert.equal(post.lastEditedAt, null);
});

test('reports edits from a profile that is not the stored author as inactive', async () => {
  const author = await createRemoteAuthor('author');
  const impostor = await createRemoteAuthor('impostor');
  const seed = await createRemotePost(author, 'original');

  const input = editInput(impostor, seed.postId, { bodyText: 'edited' });
  assert.deepEqual(await editRemotePostActivity(input), {
    postId: seed.postId,
    status: 'inactive',
  });

  const post = await readPost(seed.postId);
  assert.equal(post.currentContentId, seed.contentId);
});

test('applies a repeated contentId once without duplicate rows', async () => {
  const author = await createRemoteAuthor('author');
  const seed = await createRemotePost(author, 'original');
  const input = editInput(author, seed.postId, { bodyText: 'applied once', editedAt: at(10) });

  assert.deepEqual(await editRemotePostActivity(input), {
    contentId: input.contentId,
    postId: seed.postId,
    status: 'updated',
  });
  assert.deepEqual(await editRemotePostActivity({ ...input, requestId: crypto.randomUUID() }), {
    contentId: input.contentId,
    postId: seed.postId,
    status: 'updated',
  });

  const revisions = await db
    .select({ id: PostContents.id })
    .from(PostContents)
    .where(eq(PostContents.postId, seed.postId));
  assert.equal(revisions.length, 2);
  const post = await readPost(seed.postId);
  assert.equal(post.currentContentId, input.contentId);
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
  assert.fail('Remote Post edit should wait behind the test row lock');
};

test('records the revision time after the Post lock is released', async () => {
  const author = await createRemoteAuthor('lock-order');
  const { postId } = await createRemotePost(author, 'before');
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
  const edit = editRemotePostActivity(input);
  try {
    await waitForPostLockWaiter('%from "post"%for update%');
  } finally {
    release.resolve();
    await lockHolder;
  }

  assert.deepEqual(await edit, { status: 'updated', postId, contentId: input.contentId });
  assert.notEqual(releasedAt, '');
  const [row] = await db.execute<{ later: boolean }>(sql`
    SELECT "created_at" > ${releasedAt}::timestamptz AS later
    FROM "post_content"
    WHERE "id" = ${input.contentId}
  `);
  assert.equal(row?.later, true);
});
