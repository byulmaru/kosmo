import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { eq } from 'drizzle-orm';
import { projectRemoteNoteContent } from '../activitypub-note-content';
import {
  db,
  firstOrThrow,
  Instances,
  pg,
  PostContents,
  PostMentions,
  Posts,
  ProfileFollows,
  Profiles,
} from '../db';
import {
  InstanceKind,
  PostState,
  PostVisibility,
  ProfileFollowPolicy,
  ProfileState,
} from '../enums';
import { getPostContentMentionProfileIds } from '../post-content/server';
import { queryHomeTimeline } from './query';

after(async () => pg.end());

const createProfile = async () => {
  const handle = crypto.randomUUID();
  const instance = await db
    .insert(Instances)
    .values({ domain: `${handle}.example`, kind: InstanceKind.ACTIVITYPUB })
    .returning()
    .then(firstOrThrow);
  const profile = await db
    .insert(Profiles)
    .values({
      displayName: handle,
      followPolicy: ProfileFollowPolicy.OPEN,
      handle,
      instanceId: instance.id,
      normalizedHandle: handle,
      state: ProfileState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  const href = `https://${instance.domain}/@${handle}`;
  return {
    id: profile.id,
    candidate: {
      profileId: profile.id,
      relativeHandle: `@${handle}@${instance.domain}`,
      targetHref: href,
    },
    link: `<span class="h-card"><a href="${href}" class="u-url mention">@<span>${handle}</span></a></span>`,
  };
};

type Profile = Awaited<ReturnType<typeof createProfile>>;

const createRemotePost = async ({
  author,
  html,
  mentions,
  replyParentId = null,
}: {
  readonly author: Profile;
  readonly html: string;
  readonly mentions: readonly Profile[];
  readonly replyParentId?: string | null;
}) => {
  const document = projectRemoteNoteContent({
    content: html,
    mediaType: 'text/html',
    mentions: mentions.map(({ candidate }) => candidate),
    summary: null,
  });
  const post = await db
    .insert(Posts)
    .values({
      profileId: author.id,
      replyParentId,
      state: PostState.ACTIVE,
      visibility: PostVisibility.PUBLIC,
    })
    .returning()
    .then(firstOrThrow);
  const content = await db
    .insert(PostContents)
    .values({ document, postId: post.id })
    .returning()
    .then(firstOrThrow);
  await db.update(Posts).set({ currentContentId: content.id }).where(eq(Posts.id, post.id));
  const mentionProfileIds = getPostContentMentionProfileIds(document);
  assert.equal(mentionProfileIds.length, mentions.length);
  if (mentionProfileIds.length > 0) {
    await db.insert(PostMentions).values(
      mentionProfileIds.map((profileId) => ({
        postContentId: content.id,
        postId: post.id,
        profileId,
      })),
    );
  }
  return post.id;
};

const setup = async () => {
  const [viewer, author, friend, stranger, otherStranger] = await Promise.all(
    Array.from({ length: 5 }, () => createProfile()),
  );
  await db.insert(ProfileFollows).values([
    { followerProfileId: viewer!.id, followeeProfileId: author!.id },
    { followerProfileId: viewer!.id, followeeProfileId: friend!.id },
  ]);
  return {
    viewer: viewer!,
    author: author!,
    friend: friend!,
    stranger: stranger!,
    otherStranger: otherStranger!,
  };
};

const isInHome = async (viewer: Profile, postId: string) =>
  (await queryHomeTimeline({ profileId: viewer.id, postIds: [postId], limit: 1 })).length === 1;

test('Home hides a followed author post that starts by mentioning only strangers', async (context) => {
  const { viewer, author, stranger, otherStranger } = await setup();
  const cases = {
    'mention link first': `<p>${stranger.link} hello</p>`,
    'spaces and newlines before the mention': `\n  <p>\n   ${stranger.link} hello</p>`,
    'line break before the mention': `<p><br>${stranger.link}<br>hello</p>`,
    'empty paragraph before the mention': `<p></p><p>&nbsp;</p><p>${stranger.link} hello</p>`,
    'no-break and zero-width spaces before the mention': `<p>&nbsp;&#8203;${stranger.link} hello</p>`,
    'full-width space before the mention': `<p>&#12288;${stranger.link} hello</p>`,
    'direction mark and word joiner before the mention': `<p>&#8206;&#8288;${stranger.link} hello</p>`,
    'mention without a paragraph': `${stranger.link} hello`,
    'mention only': `<p>${stranger.link}</p>`,
  };
  for (const [name, html] of Object.entries(cases)) {
    await context.test(name, async () => {
      const postId = await createRemotePost({ author, html, mentions: [stranger] });
      assert.equal(await isInHome(viewer, postId), false);
    });
  }
  await context.test('several strangers', async () => {
    const postId = await createRemotePost({
      author,
      html: `<p>${stranger.link} ${otherStranger.link} hello</p>`,
      mentions: [stranger, otherStranger],
    });
    assert.equal(await isInHome(viewer, postId), false);
  });
});

test('Home keeps a post starting with a stranger when the viewer or a followee is also mentioned', async (context) => {
  const { viewer, author, friend, stranger } = await setup();
  for (const [name, known] of [
    ['viewer', viewer],
    ['followee', friend],
  ] as const) {
    await context.test(`${name} right after the stranger`, async () => {
      const postId = await createRemotePost({
        author,
        html: `<p>${stranger.link} ${known.link} hello</p>`,
        mentions: [stranger, known],
      });
      assert.equal(await isInHome(viewer, postId), true);
    });
    await context.test(`${name} later in the body`, async () => {
      const postId = await createRemotePost({
        author,
        html: `<p>${stranger.link} hello</p><p>cc ${known.link}</p>`,
        mentions: [stranger, known],
      });
      assert.equal(await isInHome(viewer, postId), true);
    });
  }
});

test('Home keeps ordinary posts that mention a stranger after other content', async (context) => {
  const { viewer, author, stranger } = await setup();
  const cases = {
    'text before the mention': `<p>met ${stranger.link} today</p>`,
    'mention in a later paragraph': `<p>today</p><p>${stranger.link} came</p>`,
    'punctuation before the mention': `<p>.${stranger.link} hello</p>`,
    'link before the mention': `<p><a href="https://example.com/">link</a> ${stranger.link}</p>`,
  };
  for (const [name, html] of Object.entries(cases)) {
    await context.test(name, async () => {
      const postId = await createRemotePost({ author, html, mentions: [stranger] });
      assert.equal(await isInHome(viewer, postId), true);
    });
  }
  await context.test('post without a mention', async () => {
    const postId = await createRemotePost({ author, html: '<p>hello</p>', mentions: [] });
    assert.equal(await isInHome(viewer, postId), true);
  });
  await context.test('unresolved mention link', async () => {
    const postId = await createRemotePost({
      author,
      html: '<p><a href="https://unknown.example/@who">@who</a> hello</p>',
      mentions: [],
    });
    assert.equal(await isInHome(viewer, postId), true);
  });
});

test('Home keeps the viewer own posts and a followee thread, and still hides replies to strangers', async () => {
  const { viewer, author, friend, stranger } = await setup();
  const own = await createRemotePost({
    author: viewer,
    html: `<p>${stranger.link} hello</p>`,
    mentions: [stranger],
  });
  const root = await createRemotePost({ author, html: '<p>thread</p>', mentions: [] });
  const continued = await createRemotePost({
    author,
    html: '<p>thread continues</p>',
    mentions: [],
    replyParentId: root,
  });
  const strangerPost = await createRemotePost({
    author: stranger,
    html: '<p>stranger</p>',
    mentions: [],
  });
  const replyToStranger = await createRemotePost({
    author,
    html: '<p>reply</p>',
    mentions: [],
    replyParentId: strangerPost,
  });
  const replyWithStrangerInside = await createRemotePost({
    author: friend,
    html: `<p>look ${stranger.link}</p>`,
    mentions: [stranger],
    replyParentId: root,
  });

  assert.equal(await isInHome(viewer, own), true);
  assert.equal(await isInHome(viewer, root), true);
  assert.equal(await isInHome(viewer, continued), true);
  assert.equal(await isInHome(viewer, replyToStranger), false);
  assert.equal(await isInHome(viewer, replyWithStrangerInside), false);
});
