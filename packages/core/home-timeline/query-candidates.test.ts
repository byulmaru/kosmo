import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { eq } from 'drizzle-orm';
import {
  db,
  firstOrThrow,
  Instances,
  pg,
  PostContents,
  PostMentions,
  Posts,
  ProfileBlocks,
  ProfileFollows,
  ProfileMutes,
  Profiles,
} from '../db';
import {
  InstanceKind,
  InstanceState,
  PostState,
  PostVisibility,
  ProfileFollowPolicy,
  ProfileState,
} from '../enums';
import { postContentDocumentFromText } from '../post-content/server';
import { queryHomeTimeline, queryHomeTimelineByCandidates } from './query';
import type { PostContentDocumentV1 } from '../post-content';

after(async () => pg.end());

type PostRow = typeof Posts.$inferSelect;
type PostInsert = typeof Posts.$inferInsert;
type ExplainPlan = { readonly 'Shared Hit Blocks': number; readonly 'Shared Read Blocks': number };

const createProfile = async ({
  instanceState = InstanceState.ACTIVE,
}: { readonly instanceState?: InstanceState } = {}) => {
  const suffix = crypto.randomUUID();
  const instance = await db
    .insert(Instances)
    .values({ domain: `${suffix}.example`, kind: InstanceKind.LOCAL, state: instanceState })
    .returning()
    .then(firstOrThrow);
  return db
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
};

const createPost = async ({
  authorProfileId,
  visibility = PostVisibility.PUBLIC,
  state = PostState.ACTIVE,
  repostSourceId = null,
  mentions = [],
}: {
  readonly authorProfileId: string;
  readonly visibility?: PostVisibility;
  readonly state?: PostState;
  readonly repostSourceId?: string | null;
  readonly mentions?: readonly string[];
}): Promise<PostRow> => {
  const post = await db
    .insert(Posts)
    .values({ profileId: authorProfileId, state, visibility, repostSourceId })
    .returning()
    .then(firstOrThrow);
  if (repostSourceId !== null) {
    return post;
  }
  const { body, ...rest } = postContentDocumentFromText(post.id);
  const document: PostContentDocumentV1 = {
    ...rest,
    body: {
      ...body,
      content: [
        ...mentions.map((profileId) => ({
          type: 'paragraph' as const,
          content: [{ type: 'mention' as const, attrs: { profileId } }],
        })),
        ...body.content,
      ],
    },
  };
  const content = await db
    .insert(PostContents)
    .values({ postId: post.id, document })
    .returning()
    .then(firstOrThrow);
  await db.update(Posts).set({ currentContentId: content.id }).where(eq(Posts.id, post.id));
  const mentionedProfileIds = [...new Set(mentions)];
  if (mentionedProfileIds.length > 0) {
    await db
      .insert(PostMentions)
      .values(mentionedProfileIds.map((profileId) => ({ postContentId: content.id, profileId })));
  }
  return { ...post, currentContentId: content.id };
};

const insertBarePosts = async (count: number, values: PostInsert) => {
  for (let offset = 0; offset < count; offset += 1_000) {
    await db
      .insert(Posts)
      .values(Array.from({ length: Math.min(1_000, count - offset) }, () => values));
  }
};

const follow = async (followerProfileId: string, followeeProfileIds: readonly string[]) => {
  if (followeeProfileIds.length > 0) {
    await db
      .insert(ProfileFollows)
      .values(
        followeeProfileIds.map((followeeProfileId) => ({ followerProfileId, followeeProfileId })),
      );
  }
};

const pageIds = async ({
  profileId,
  limit,
  after,
  before,
  inverted = false,
}: {
  readonly profileId: string;
  readonly limit: number;
  readonly after?: string;
  readonly before?: string;
  readonly inverted?: boolean;
}) =>
  (await queryHomeTimelineByCandidates({ profileId, limit, after, before, inverted })).map(
    ({ id }) => id,
  );

const referenceIds = async (profileId: string, inverted = false) =>
  (await queryHomeTimeline({ profileId, limit: 100_000, inverted })).map(({ id }) => id);

const walk = async (profileId: string, pageSize: number, inverted: boolean) => {
  const ids: string[] = [];
  for (;;) {
    const cursor = ids.at(-1);
    const page = await pageIds({
      profileId,
      limit: pageSize,
      inverted,
      ...(cursor === undefined ? {} : inverted ? { before: cursor } : { after: cursor }),
    });
    ids.push(...page);
    if (page.length < pageSize) {
      return ids;
    }
  }
};

const measureBlocks = async (run: () => Promise<unknown>): Promise<number> => {
  const captured: { readonly text: string; readonly parameters: unknown[] }[] = [];
  const previousDebug = pg.options.debug;
  Object.assign(pg.options, {
    debug: (_connection: number, text: string, parameters: unknown[]) => {
      captured.push({ text, parameters });
    },
  });
  try {
    await run();
  } finally {
    Object.assign(pg.options, { debug: previousDebug });
  }
  const selects = captured.filter(({ text }) => /^\s*select\b/i.test(text));
  assert.ok(selects.length > 0, 'no SELECT was captured');
  let blocks = 0;
  for (const { text, parameters } of selects) {
    const [row] = await pg.unsafe(
      `explain (analyze, buffers, format json) ${text}`,
      parameters as never[],
    );
    const plan = (row?.['QUERY PLAN'] as readonly { readonly Plan: ExplainPlan }[])[0]!.Plan;
    blocks += plan['Shared Hit Blocks'] + plan['Shared Read Blocks'];
  }
  return blocks;
};

test('Home pages keep the reference exposure rules across forward and backward walks', async () => {
  let seed = 1565;
  const random = () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)]!;

  const viewer = await createProfile();
  const followed = await Promise.all(Array.from({ length: 3 }, () => createProfile()));
  const outsiders = await Promise.all(Array.from({ length: 2 }, () => createProfile()));
  const mutedFollowed = await createProfile();
  const viewerBlockedFollowed = await createProfile();
  const blocksViewerFollowed = await createProfile();
  const suspendedFollowed = await createProfile({ instanceState: InstanceState.SUSPENDED });
  const mentionTarget = await createProfile();
  await follow(viewer.id, [
    ...followed.map(({ id }) => id),
    mutedFollowed.id,
    viewerBlockedFollowed.id,
    blocksViewerFollowed.id,
    suspendedFollowed.id,
    mentionTarget.id,
  ]);
  await db.insert(ProfileBlocks).values([
    { ownerProfileId: viewer.id, targetProfileId: viewerBlockedFollowed.id },
    { ownerProfileId: blocksViewerFollowed.id, targetProfileId: viewer.id },
  ]);
  await db
    .insert(ProfileMutes)
    .values({ ownerProfileId: viewer.id, targetProfileId: mutedFollowed.id });

  const authors = [
    viewer,
    ...followed,
    ...outsiders,
    mutedFollowed,
    viewerBlockedFollowed,
    blocksViewerFollowed,
    suspendedFollowed,
    mentionTarget,
  ];
  const visibilities = [
    PostVisibility.PUBLIC,
    PostVisibility.PUBLIC,
    PostVisibility.UNLISTED,
    PostVisibility.FOLLOWERS,
    PostVisibility.DIRECT,
  ];
  const posts: PostRow[] = [];
  const reposted = new Set<string>();
  for (let index = 0; index < 200; index += 1) {
    const author = pick(authors);
    const roll = random();
    const source = posts.length > 0 ? pick(posts) : undefined;
    if (roll < 0.15 && source && !reposted.has(`${author.id}:${source.id}`)) {
      reposted.add(`${author.id}:${source.id}`);
      posts.push(await createPost({ authorProfileId: author.id, repostSourceId: source.id }));
      continue;
    }
    posts.push(
      await createPost({
        authorProfileId: author.id,
        visibility: pick(visibilities),
        state: random() < 0.05 ? PostState.DELETED : PostState.ACTIVE,
        mentions: random() < 0.3 ? [pick(authors).id, pick(authors).id] : [],
      }),
    );
  }

  const reference = await referenceIds(viewer.id);
  assert.ok(reference.length > 20, `reference has ${reference.length} posts`);
  assert.ok(reference.length < posts.length, `reference has ${reference.length} posts`);
  for (const pageSize of [1, 7, 21]) {
    assert.deepEqual(await walk(viewer.id, pageSize, false), reference, `forward ${pageSize}`);
    assert.deepEqual(
      await walk(viewer.id, pageSize, true),
      [...reference].reverse(),
      `backward ${pageSize}`,
    );
  }
});

test('Home pages end, underfill, and continue across filtered candidate batches', async () => {
  const viewer = await createProfile();
  const followee = await createProfile();
  const outsider = await createProfile();
  const emptyViewer = await createProfile();
  const shortViewer = await createProfile();
  await follow(viewer.id, [followee.id]);
  await follow(shortViewer.id, [followee.id]);

  await insertBarePosts(500, {
    profileId: outsider.id,
    state: PostState.ACTIVE,
    visibility: PostVisibility.PUBLIC,
  });
  assert.deepEqual(await pageIds({ profileId: emptyViewer.id, limit: 21 }), []);

  const roots = [];
  for (let index = 0; index < 5; index += 1) {
    roots.push(await createPost({ authorProfileId: followee.id }));
  }
  await insertBarePosts(150, {
    profileId: followee.id,
    state: PostState.DELETED,
    visibility: PostVisibility.PUBLIC,
  });

  const shortReference = await referenceIds(shortViewer.id);
  assert.equal(shortReference.length, 5);
  assert.deepEqual(await pageIds({ profileId: shortViewer.id, limit: 21 }), shortReference);

  const fourRoots = await pageIds({ profileId: viewer.id, limit: 4 });
  assert.deepEqual(
    fourRoots,
    roots
      .slice(1)
      .map(({ id }) => id)
      .reverse(),
  );
  assert.deepEqual(fourRoots, (await referenceIds(viewer.id)).slice(0, 4));

  await insertBarePosts(1_100, {
    profileId: followee.id,
    state: PostState.DELETED,
    visibility: PostVisibility.PUBLIC,
  });
  assert.deepEqual(
    await pageIds({ profileId: viewer.id, limit: 2 }),
    (await referenceIds(viewer.id)).slice(0, 2),
  );

  const reference = await referenceIds(viewer.id);
  for (const pageSize of [1, 2, 3]) {
    const forward = await walk(viewer.id, pageSize, false);
    assert.deepEqual(forward, reference, `forward ${pageSize}`);
    assert.equal(new Set(forward).size, forward.length);
    assert.deepEqual(await walk(viewer.id, pageSize, true), [...reference].reverse());
  }
  assert.deepEqual(
    await pageIds({ profileId: viewer.id, limit: 21, after: reference.at(-1)! }),
    [],
  );

  await insertBarePosts(3_600, {
    profileId: followee.id,
    state: PostState.DELETED,
    visibility: PostVisibility.PUBLIC,
  });
  assert.deepEqual(
    await pageIds({ profileId: viewer.id, limit: 2 }),
    (await referenceIds(viewer.id)).slice(0, 2),
  );
  assert.deepEqual(
    await pageIds({ profileId: viewer.id, limit: 2, inverted: true }),
    (await referenceIds(viewer.id, true)).slice(0, 2),
  );

  const backwardViewer = await createProfile();
  const backwardFollowee = await createProfile();
  await follow(backwardViewer.id, [backwardFollowee.id]);
  await insertBarePosts(3_700, {
    profileId: backwardFollowee.id,
    state: PostState.DELETED,
    visibility: PostVisibility.PUBLIC,
  });
  const backwardRoots = [
    await createPost({ authorProfileId: backwardFollowee.id }),
    await createPost({ authorProfileId: backwardFollowee.id }),
  ];
  const backwardReference = await referenceIds(backwardViewer.id, true);
  assert.deepEqual(
    backwardReference,
    backwardRoots.map(({ id }) => id),
  );
  assert.deepEqual(
    await pageIds({ profileId: backwardViewer.id, limit: 2, inverted: true }),
    backwardReference,
  );
  assert.deepEqual(await walk(backwardViewer.id, 1, true), backwardReference);
});

test('Home page database work does not grow with unrelated Posts', async () => {
  const unrelatedAuthor = await createProfile();
  const zeroFollowViewer = await createProfile();
  const fewFollowViewer = await createProfile();
  const manyFollowViewer = await createProfile();
  const followees = await Promise.all(Array.from({ length: 30 }, () => createProfile()));
  for (const followee of followees) {
    for (let index = 0; index < 3; index += 1) {
      await createPost({ authorProfileId: followee.id });
    }
  }
  await follow(
    fewFollowViewer.id,
    followees.slice(0, 2).map(({ id }) => id),
  );
  await follow(
    manyFollowViewer.id,
    followees.map(({ id }) => id),
  );
  const viewers = [zeroFollowViewer, fewFollowViewer, manyFollowViewer];
  const unrelatedPost: PostInsert = {
    profileId: unrelatedAuthor.id,
    state: PostState.ACTIVE,
    visibility: PostVisibility.PUBLIC,
  };

  const measure = async () => {
    await pg.unsafe('analyze post, profile_follow');
    const results: { readonly ids: string[]; readonly blocks: number }[] = [];
    for (const viewer of viewers) {
      const ids = await pageIds({ profileId: viewer.id, limit: 21 });
      const firstPage = await measureBlocks(() => pageIds({ profileId: viewer.id, limit: 21 }));
      const cursorPage = await measureBlocks(() =>
        pageIds({ profileId: viewer.id, limit: 21, after: ids[0] }),
      );
      results.push({ ids, blocks: firstPage + cursorPage });
    }
    return results;
  };

  await insertBarePosts(2_000, unrelatedPost);
  const small = await measure();
  await insertBarePosts(18_000, unrelatedPost);
  const large = await measure();

  for (const [index, viewer] of viewers.entries()) {
    const smallResult = small[index]!;
    const largeResult = large[index]!;
    assert.ok(smallResult.blocks > 0, `${viewer.id}: no shared blocks measured`);
    assert.deepEqual(largeResult.ids, smallResult.ids, viewer.id);
    assert.ok(
      largeResult.blocks <= smallResult.blocks * 1.5 + 64,
      `${viewer.id}: ${smallResult.blocks} -> ${largeResult.blocks} shared blocks`,
    );
  }
});
