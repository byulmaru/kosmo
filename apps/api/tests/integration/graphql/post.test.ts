import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { Image } from '@fedify/vocab';
import { projectRemoteNoteContent } from '@kosmo/core/activitypub-note-content/server';
import {
  AccountProfileRole,
  AccountState,
  ActivityPubActorType,
  InstanceKind,
  InstanceState,
  MediaSource,
  MediaState,
  PostQuoteConsentStatus,
  PostState,
  PostVisibility,
  ProfileFollowPolicy,
  ProfileState,
  SessionState,
} from '@kosmo/core/enums';
import { getLinkPreviewUrlHash, normalizeLinkPreviewUrl } from '@kosmo/core/link-preview';
import {
  headNexusMediaUploadSource,
  parseNexusMediaUploadReference,
} from '@kosmo/core/media-upload';
import {
  canonicalizePostContentDocument,
  postContentDocumentFromText,
  postContentDocumentFromTextAndMedia,
} from '@kosmo/core/post-content/server';
import { temporalClient } from '@kosmo/core/temporal/client';
import { MEDIA_UPLOAD_WORKFLOW_TYPE } from '@kosmo/core/temporal/media-upload';
import { postQuoteOwnerWorkflow } from '@kosmo/core/temporal/post-quote-owner';
import { POST_REQUEST_WORKFLOW_TYPE } from '@kosmo/core/temporal/post-request';
import { normalizeHandle } from '@kosmo/core/utils';
import { and, eq, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { createStagingR2Fixture } from './staging-r2.fixture';
import {
  trackLocalPostCreateWorkflows,
  waitForLocalPostCreateWorkflows,
} from './temporal-test-helpers';
import type * as CoreDb from '@kosmo/core/db';
import type { encodeGlobalId as EncodeGlobalId } from '@kosmo/core/global-id';
import type * as CoreCredential from '@kosmo/core/session/credential';
import type { localOutboundFederation as LocalOutboundFederation } from '../../../../../packages/fedify/src/local-outbound-federation';
import type { projectLocalPostNote as ProjectLocalPostNote } from '../../../../../packages/fedify/src/local-post-note';
import type { deriveContext as DeriveContext, Env } from '../../../src/context';
import type { yoga as YogaRouter } from '../../../src/graphql';

const publicOrigin = 'http://127.0.0.1:4173';
process.env.DATABASE_URL ??= 'postgres://kosmo:kosmo@localhost:54329/kosmo_test';

const onePixelPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

let db: typeof CoreDb.db;
let ActivityPubActors: typeof CoreDb.ActivityPubActors;
let ActivityPubPosts: typeof CoreDb.ActivityPubPosts;
let AccountProfiles: typeof CoreDb.AccountProfiles;
let Accounts: typeof CoreDb.Accounts;
let firstOrThrow: typeof CoreDb.firstOrThrow;
let Hashtags: typeof CoreDb.Hashtags;
let Instances: typeof CoreDb.Instances;
let LinkPreviews: typeof CoreDb.LinkPreviews;
let Media: typeof CoreDb.Media;
let pg: typeof CoreDb.pg;
let PostContents: typeof CoreDb.PostContents;
let PostMentions: typeof CoreDb.PostMentions;
let ProfileFollows: typeof CoreDb.ProfileFollows;
let ProfileBlocks: typeof CoreDb.ProfileBlocks;
let Posts: typeof CoreDb.Posts;
let Profiles: typeof CoreDb.Profiles;
let Sessions: typeof CoreDb.Sessions;
let hashSessionToken: typeof CoreCredential.hashSessionToken;
let deriveContext: typeof DeriveContext;
let yoga: typeof YogaRouter;
let encodeGlobalId: typeof EncodeGlobalId;
let localOutboundFederation: typeof LocalOutboundFederation;
let projectLocalPostNote: typeof ProjectLocalPostNote;
let app: Hono<Env>;
let localInstanceId: string;
let stagingR2: Awaited<ReturnType<typeof createStagingR2Fixture>>;
let restoreLocalPostCreateWorkflowTracking: (() => void) | undefined;

describe('Post Reply GraphQL 경계', () => {
  before(async () => {
    restoreLocalPostCreateWorkflowTracking = trackLocalPostCreateWorkflows();
    process.env.NODE_ENV = 'production';
    process.env.PUBLIC_ORIGIN = publicOrigin;
    stagingR2 = await createStagingR2Fixture();
    process.env.MEDIA_STORAGE_SERVICE_ORIGIN = stagingR2.endpoint;
    process.env.MEDIA_STORAGE_SERVICE_API_KEY = 'secret';

    ({
      AccountProfiles,
      Accounts,
      ActivityPubActors,
      ActivityPubPosts,
      db,
      firstOrThrow,
      Hashtags,
      Instances,
      LinkPreviews,
      Media,
      pg,
      PostContents,
      PostMentions,
      ProfileFollows,
      ProfileBlocks,
      Posts,
      Profiles,
      Sessions,
    } = await import('@kosmo/core/db'));
    ({ hashSessionToken } = await import('@kosmo/core/session/credential'));
    const { seedDatabase } = await import('@kosmo/core/db/seed');

    await truncateDatabase();
    const { localInstance } = await seedDatabase({ publicOrigin });
    localInstanceId = localInstance.id;

    ({ deriveContext } = await import('../../../src/context'));
    ({ yoga } = await import('../../../src/graphql'));
    ({ encodeGlobalId } = await import('@kosmo/core/global-id'));
    ({ localOutboundFederation } =
      await import('../../../../../packages/fedify/src/local-outbound-federation'));
    ({ projectLocalPostNote } = await import('../../../../../packages/fedify/src/local-post-note'));

    app = new Hono<Env>();
    app.use('*', async (c, next) => {
      c.set('context', await deriveContext(c));
      return next();
    });
    app.route('/graphql', yoga);
  });

  beforeEach(async () => {
    await waitForLocalPostCreateWorkflows();
    stagingR2.reset();
    await resetFixtures();
  });

  after(async () => {
    try {
      await waitForLocalPostCreateWorkflows();
    } finally {
      restoreLocalPostCreateWorkflowTracking?.();
      await pg.end();
      await stagingR2.close();
    }
  });

  test('replyParentId 생략은 기존 일반 Post 계약을 유지한다', async () => {
    const auth = await createAuthenticatedSession();
    const hashtagName = `tag${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`;
    const bodyText = `일반 게시글 #${hashtagName}`;

    const result = await requestCreatePost(
      {
        bodyText,
        contentWarning: '통합 검증 경고',
        visibility: PostVisibility.UNLISTED,
      },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    const stored = await db.select().from(Posts).then(firstOrThrow);
    const content = await db
      .select()
      .from(PostContents)
      .where(eq(PostContents.postId, stored.id))
      .then(firstOrThrow);
    assert.deepEqual(result.data?.createPost.post, {
      __typename: 'Post',
      id: encodeGlobalId('Post', stored.id),
      state: PostState.ACTIVE,
      visibility: PostVisibility.UNLISTED,
    });
    assert.equal(stored.currentContentId, content.id);
    assert.equal(stored.replyParentId, null);
    assert.equal(stored.repostSourceId, null);
    assert.equal(content.document.summary, '통합 검증 경고');

    const hashtag = await db
      .select({ id: Hashtags.id })
      .from(Hashtags)
      .where(eq(Hashtags.name, hashtagName))
      .then(firstOrThrow);
    const projected = await requestGraphQL<{
      node: { content: { bodyText: string; document: unknown } } | null;
    }>(
      `query CreatedHashtagPost($postId: ID!) {
        node(id: $postId) {
          ... on Post {
            content { bodyText document }
          }
        }
      }`,
      { postId: encodeGlobalId('Post', stored.id) },
      auth.token,
    );
    assertNoGraphQLErrors(projected);
    assert.equal(projected.data?.node?.content.bodyText, bodyText);
    assert.deepEqual(projected.data?.node?.content.document, {
      body: {
        content: [
          {
            content: [
              { text: '일반 게시글 ', type: 'text' },
              {
                attrs: {
                  hashtagId: encodeGlobalId('Hashtag', hashtag.id),
                  token: `#${hashtagName}`,
                },
                type: 'hashtag',
              },
            ],
            type: 'paragraph',
          },
        ],
        type: 'doc',
      },
      summary: '통합 검증 경고',
      version: 1,
    });
  });

  test('createPost combines selected and typed Mentions into Profile relations', async () => {
    const auth = await createAuthenticatedSession();
    const mentioned = await createProfile('selected_mention');
    const relativeHandle = `@${mentioned.handle}`;
    const remoteMentioned = await createRemoteActorProfile('remote_mention');
    const remoteInstance = await db
      .select()
      .from(Instances)
      .where(eq(Instances.id, remoteMentioned.instanceId))
      .then(firstOrThrow);
    const remoteRelativeHandle = `@${remoteMentioned.handle}@${remoteInstance.domain}`;
    const bodyText = `😀 hi ${relativeHandle}, and ${relativeHandle}; also ${remoteRelativeHandle}`;
    const start = bodyText.indexOf(relativeHandle);
    const remoteStart = bodyText.indexOf(remoteRelativeHandle);
    const result = await requestCreatePost(
      {
        bodyText,
        mentions: [
          {
            end: start + relativeHandle.length,
            profileId: encodeGlobalId('Profile', mentioned.id),
            start,
          },
          {
            end: remoteStart + remoteRelativeHandle.length,
            profileId: encodeGlobalId('Profile', remoteMentioned.id),
            start: remoteStart,
          },
        ],
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    const post = await db.select().from(Posts).then(firstOrThrow);
    const content = await db
      .select()
      .from(PostContents)
      .where(eq(PostContents.postId, post.id))
      .then(firstOrThrow);
    const paragraph = content.document.body.content[0];
    assert.ok(paragraph?.type === 'paragraph');
    assert.deepEqual(paragraph.content, [
      { type: 'text', text: '😀 hi ' },
      { type: 'mention', attrs: { handle: relativeHandle, profileId: mentioned.id } },
      { type: 'text', text: ', and ' },
      { type: 'mention', attrs: { handle: relativeHandle, profileId: mentioned.id } },
      { type: 'text', text: '; also ' },
      { type: 'mention', attrs: { handle: remoteRelativeHandle, profileId: remoteMentioned.id } },
    ]);
    const storedMentions = await db
      .select()
      .from(PostMentions)
      .where(eq(PostMentions.postContentId, content.id));
    assert.deepEqual(
      storedMentions.map(({ profileId }) => profileId).sort(),
      [mentioned.id, remoteMentioned.id].sort(),
    );

    const projected = await requestPostContent(result.data!.createPost.post.id, auth.token);
    assertNoGraphQLErrors(projected);
    assert.equal(
      projected.data?.node?.content.bodyText,
      `😀 hi ${relativeHandle}, and ${relativeHandle}; also ${remoteRelativeHandle}`,
    );
    assert.deepEqual(
      projected.data?.node?.content.mentionedProfiles
        .map(({ relativeHandle: storedRelativeHandle }) => storedRelativeHandle)
        .sort(),
      [relativeHandle, remoteRelativeHandle].sort(),
    );
  });

  test('DIRECT Post는 author와 stored Mentioned Profile만 읽고 recipient는 비공개 Reply를 작성할 수 있다', async () => {
    const author = await createAuthenticatedSession({ profileHandle: 'direct_author' });
    const recipient = await createAuthenticatedSession({ profileHandle: 'direct_recipient' });
    const remoteRecipientInstance = await createInstance(
      InstanceKind.ACTIVITYPUB,
      InstanceState.ACTIVE,
    );
    const remoteRecipient = await createAuthenticatedSession({
      instanceId: remoteRecipientInstance.id,
      profileHandle: 'direct_remote_recipient',
    });
    const stranger = await createAuthenticatedSession();
    const publicSource = await createContentfulPost(author.profile.id, {
      bodyText: 'public source',
    });
    const recipientHandle = `@${recipient.profile.handle}`;
    const remoteRecipientHandle = `@${remoteRecipient.profile.handle}@${remoteRecipientInstance.domain}`;
    const unresolvedHandle = `@missing_${crypto.randomUUID().slice(0, 8)}`;
    const bodyText = `private ${recipientHandle} ${remoteRecipientHandle} ${unresolvedHandle}`;
    const recipientStart = bodyText.indexOf(recipientHandle);
    const remoteRecipientStart = bodyText.indexOf(remoteRecipientHandle);
    const created = await requestCreatePost(
      {
        bodyText,
        mentions: [
          {
            end: recipientStart + recipientHandle.length,
            profileId: encodeGlobalId('Profile', recipient.profile.id),
            start: recipientStart,
          },
          {
            end: remoteRecipientStart + remoteRecipientHandle.length,
            profileId: encodeGlobalId('Profile', remoteRecipient.profile.id),
            start: remoteRecipientStart,
          },
        ],
        repostSourceId: encodeGlobalId('Post', publicSource.id),
        visibility: PostVisibility.DIRECT,
      },
      author.token,
    );
    assertNoGraphQLErrors(created);
    const postId = created.data!.createPost.post.id;
    const storedPost = await db
      .select({
        currentContentId: Posts.currentContentId,
        id: Posts.id,
        repostSourceId: Posts.repostSourceId,
      })
      .from(Posts)
      .where(
        and(eq(Posts.profileId, author.profile.id), eq(Posts.visibility, PostVisibility.DIRECT)),
      )
      .then(firstOrThrow);
    assert.ok(storedPost.currentContentId);
    assert.equal(storedPost.repostSourceId, publicSource.id);

    const [authorRead, recipientRead, remoteRecipientRead, strangerRead, anonymousRead] =
      await Promise.all([
        requestPostContent(postId, author.token),
        requestPostContent(postId, recipient.token),
        requestPostContent(postId, remoteRecipient.token),
        requestPostContent(postId, stranger.token),
        requestPostContent(postId),
      ]);
    for (const result of [
      authorRead,
      recipientRead,
      remoteRecipientRead,
      strangerRead,
      anonymousRead,
    ]) {
      assertNoGraphQLErrors(result);
    }
    assert.ok(authorRead.data?.node);
    assert.ok(recipientRead.data?.node);
    assert.ok(remoteRecipientRead.data?.node);
    assert.equal(strangerRead.data?.node, null);
    assert.equal(anonymousRead.data?.node, null);

    const authorHandle = `@${author.profile.handle}`;
    const replyBody = `private reply ${authorHandle}`;
    const reply = await requestCreatePost(
      {
        bodyText: replyBody,
        replyParentId: postId,
        visibility: PostVisibility.DIRECT,
      },
      recipient.token,
    );
    assertNoGraphQLErrors(reply);
    const storedReply = await db
      .select()
      .from(Posts)
      .where(and(eq(Posts.profileId, recipient.profile.id), eq(Posts.replyParentId, storedPost.id)))
      .then(firstOrThrow);
    assert.equal(storedReply.visibility, PostVisibility.DIRECT);
    assert.equal(storedReply.replyParentId, storedPost.id);
    assert.ok(storedReply.currentContentId);

    const [authorCanReadReply, strangerCannotReadReply, anonymousCannotReadReply] =
      await Promise.all([
        requestPostContent(reply.data!.createPost.post.id, author.token),
        requestPostContent(reply.data!.createPost.post.id, stranger.token),
        requestPostContent(reply.data!.createPost.post.id),
      ]);
    for (const result of [authorCanReadReply, strangerCannotReadReply, anonymousCannotReadReply]) {
      assertNoGraphQLErrors(result);
    }
    assert.ok(authorCanReadReply.data?.node);
    assert.equal(strangerCannotReadReply.data?.node, null);
    assert.equal(anonymousCannotReadReply.data?.node, null);

    const oldContentMentions = await db
      .select()
      .from(PostMentions)
      .where(eq(PostMentions.postContentId, storedPost.currentContentId));
    assert.deepEqual(
      oldContentMentions.map(({ profileId }) => profileId).sort(),
      [recipient.profile.id, remoteRecipient.profile.id].sort(),
    );
    const replacementContent = await db
      .insert(PostContents)
      .values({
        document: postContentDocumentFromText('revised private content'),
        postId: storedPost.id,
      })
      .returning()
      .then(firstOrThrow);
    await db
      .update(PostMentions)
      .set({ postId: null })
      .where(eq(PostMentions.postId, storedPost.id));
    await db
      .update(Posts)
      .set({ currentContentId: replacementContent.id })
      .where(eq(Posts.id, storedPost.id));

    const revokedMentionReads = await Promise.all([
      requestPostContent(postId, recipient.token),
      requestPostContent(postId, remoteRecipient.token),
    ]);
    for (const result of revokedMentionReads) {
      assertNoGraphQLErrors(result);
      assert.equal(result.data?.node, null);
    }

    const localOriginRemoteAuthor = await createAuthenticatedSession({
      instanceId: remoteRecipientInstance.id,
      profileHandle: 'direct_local_origin_remote_author',
    });
    const localOriginBodyText = `@${recipient.profile.handle}`;
    const localOriginPost = await requestCreatePost(
      { bodyText: localOriginBodyText, visibility: PostVisibility.DIRECT },
      localOriginRemoteAuthor.token,
    );
    assertNoGraphQLErrors(localOriginPost);
    const localOriginRecipientRead = await requestPostContent(
      localOriginPost.data!.createPost.post.id,
      recipient.token,
    );
    assertNoGraphQLErrors(localOriginRecipientRead);
    assert.ok(localOriginRecipientRead.data?.node?.content);

    const remoteAuthor = await createRemoteActorProfile('remote_direct_author');
    const { createPost: persistPost } = await import('@kosmo/core/services');
    const remoteDirectHandle = `@${recipient.profile.handle}`;
    const remoteDirectBodyText = `remote direct content ${remoteDirectHandle}`;
    const remoteDirectMentionStart = remoteDirectBodyText.indexOf(remoteDirectHandle);
    const remotePost = await persistPost({
      document: postContentDocumentFromTextAndMedia(remoteDirectBodyText, [], false, null, [
        {
          end: remoteDirectMentionStart + remoteDirectHandle.length,
          handle: remoteDirectHandle,
          profileId: recipient.profile.id,
          relativeHandle: remoteDirectHandle,
          start: remoteDirectMentionStart,
        },
      ]),
      mentionProfileIds: [recipient.profile.id],
      objectUri: `https://remote.example/notes/${crypto.randomUUID()}`,
      origin: 'ACTIVITYPUB',
      profileId: remoteAuthor.id,
      publishedAt: null,
      receivedAt: Temporal.Now.instant(),
      visibility: PostVisibility.DIRECT,
    });
    assert.ok(remotePost.created);

    const remoteDirectRead = await requestPostContent(
      encodeGlobalId('Post', remotePost.post.id),
      recipient.token,
    );
    assertNoGraphQLErrors(remoteDirectRead);
    assert.equal(remoteDirectRead.data?.node?.content.bodyText, remoteDirectBodyText);
  });

  test('비활성 viewer의 이전 context로는 FOLLOWERS Post Node와 PostContent를 읽을 수 없다', async () => {
    const author = await createAuthenticatedSession({
      profileHandle: 'disabled_viewer_post_author',
    });
    const viewer = await createAuthenticatedSession({ profileHandle: 'disabled_post_viewer' });
    await db.insert(ProfileFollows).values({
      followerProfileId: viewer.profile.id,
      followeeProfileId: author.profile.id,
    });
    const post = await createContentfulPost(author.profile.id, {
      bodyText: 'private to the still-following viewer',
      visibility: PostVisibility.FOLLOWERS,
    });
    const postContent = await db
      .select({ id: PostContents.id })
      .from(PostContents)
      .where(eq(PostContents.postId, post.id))
      .then(firstOrThrow);
    let staleContext: Awaited<ReturnType<typeof deriveContext>> | undefined;
    const staleContextApp = new Hono<Env>();
    staleContextApp.use('*', async (c, next) => {
      const context = staleContext ?? (await deriveContext(c));
      staleContext = context;
      c.set('context', context);
      return next();
    });
    staleContextApp.route('/graphql', yoga);

    const query = `query DisabledViewerPost($postId: ID!, $contentId: ID!) {
      post: node(id: $postId) { ... on Post { id content { bodyText } } }
      content: node(id: $contentId) { ... on PostContent { id bodyText } }
    }`;
    const variables = {
      contentId: encodeGlobalId('PostContent', postContent.id),
      postId: encodeGlobalId('Post', post.id),
    };
    const readWithCapturedContext = () =>
      requestGraphQL<{
        content: { bodyText: string; id: string } | null;
        post: { content: { bodyText: string }; id: string } | null;
      }>(query, variables, viewer.token, staleContextApp);

    const beforeStateUpdate = await readWithCapturedContext();
    assertNoGraphQLErrors(beforeStateUpdate);
    assert.deepEqual(beforeStateUpdate.data, {
      content: {
        bodyText: 'private to the still-following viewer',
        id: encodeGlobalId('PostContent', postContent.id),
      },
      post: {
        content: { bodyText: 'private to the still-following viewer' },
        id: encodeGlobalId('Post', post.id),
      },
    });

    await db
      .update(Profiles)
      .set({ state: ProfileState.DISABLED })
      .where(eq(Profiles.id, viewer.profile.id));
    await db
      .update(Sessions)
      .set({ activeProfileId: null })
      .where(eq(Sessions.activeProfileId, viewer.profile.id));
    assert.equal(
      await db
        .select({ id: ProfileFollows.id })
        .from(ProfileFollows)
        .where(
          and(
            eq(ProfileFollows.followerProfileId, viewer.profile.id),
            eq(ProfileFollows.followeeProfileId, author.profile.id),
          ),
        )
        .then((follows) => follows.length),
      1,
    );

    const afterStateUpdate = await readWithCapturedContext();
    assertNoGraphQLErrors(afterStateUpdate);
    assert.deepEqual(afterStateUpdate.data, { content: null, post: null });
  });

  test('DIRECT createPost는 Mention 없이 저장되고 author만 읽을 수 있다', async () => {
    const author = await createAuthenticatedSession();
    const stranger = await createAuthenticatedSession();
    const created = await requestCreatePost(
      { bodyText: 'private without a mention', visibility: PostVisibility.DIRECT },
      author.token,
    );

    assertNoGraphQLErrors(created);
    const postId = created.data!.createPost.post.id;
    const storedPost = await db.select().from(Posts).then(firstOrThrow);
    assert.equal(storedPost.visibility, PostVisibility.DIRECT);
    assert.ok(storedPost.currentContentId);
    assert.deepEqual(
      await db
        .select()
        .from(PostMentions)
        .where(eq(PostMentions.postContentId, storedPost.currentContentId)),
      [],
    );

    const [authorRead, strangerRead] = await Promise.all([
      requestPostContent(postId, author.token),
      requestPostContent(postId, stranger.token),
    ]);
    assertNoGraphQLErrors(authorRead);
    assertNoGraphQLErrors(strangerRead);
    assert.ok(authorRead.data?.node);
    assert.equal(strangerRead.data?.node, null);
  });

  test('createPost stores typed Mention handles from their matched Profiles', async () => {
    const auth = await createAuthenticatedSession();
    const local = await createProfile('typed_local');
    const remote = await createRemoteActorProfile('typed_remote');
    const localInstance = await db
      .select()
      .from(Instances)
      .where(eq(Instances.id, localInstanceId))
      .then(firstOrThrow);
    const remoteInstance = await db
      .select()
      .from(Instances)
      .where(eq(Instances.id, remote.instanceId))
      .then(firstOrThrow);
    const idnInstance = await db
      .insert(Instances)
      .values({
        domain: 'xn--bcher-kva.example',
        kind: InstanceKind.ACTIVITYPUB,
        state: InstanceState.ACTIVE,
      })
      .returning()
      .then(firstOrThrow);
    const idnProfile = await createProfile('typed_idn', { instanceId: idnInstance.id });
    const typedBody =
      `😀 @${local.handle}, ` +
      `@${local.handle.toUpperCase()}@${localInstance.domain}! ` +
      `@${remote.handle.toUpperCase()}@${remoteInstance.domain.toUpperCase()}, ` +
      `@${idnProfile.handle}@bücher.example.`;
    const filler = 'x'.repeat(500 - typedBody.length - 1);
    const bodyText = `${filler} ${typedBody}`;
    assert.equal(bodyText.length, 500);

    const result = await requestCreatePost(
      { bodyText, visibility: PostVisibility.PUBLIC },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    const post = await db.select().from(Posts).then(firstOrThrow);
    const content = await db
      .select()
      .from(PostContents)
      .where(eq(PostContents.postId, post.id))
      .then(firstOrThrow);
    const paragraph = content.document.body.content[0];
    assert.ok(paragraph?.type === 'paragraph');
    assert.deepEqual(
      paragraph.content?.flatMap((node) =>
        node.type === 'mention'
          ? [{ handle: node.attrs.handle, profileId: node.attrs.profileId }]
          : [],
      ),
      [
        { handle: `@${local.handle}`, profileId: local.id },
        { handle: `@${local.handle}`, profileId: local.id },
        {
          handle: `@${remote.handle}@${remoteInstance.domain}`,
          profileId: remote.id,
        },
        {
          handle: `@${idnProfile.handle}@${idnInstance.domain}`,
          profileId: idnProfile.id,
        },
      ],
    );
    const storedMentions = await db
      .select()
      .from(PostMentions)
      .where(eq(PostMentions.postContentId, content.id));
    assert.deepEqual(
      storedMentions.map(({ profileId }) => profileId).sort(),
      [idnProfile.id, local.id, remote.id].sort(),
    );

    const projected = await requestPostContent(result.data!.createPost.post.id, auth.token);
    assertNoGraphQLErrors(projected);
    assert.equal(
      projected.data?.node?.content.bodyText,
      `${filler} 😀 @${local.handle}, @${local.handle}! ` +
        `@${remote.handle}@${remoteInstance.domain}, ` +
        `@${idnProfile.handle}@${idnInstance.domain}.`,
    );
  });

  test('createPost leaves unknown, malformed, URL, email and disabled typed handles as plain text but keeps Block-related handles as Mentions', async (t) => {
    const auth = await createAuthenticatedSession();
    const available = await createProfile('eligible_typed');
    const blocked = await createProfile('blocked_typed');
    const disabled = await createProfile('disabled_typed', ProfileState.DISABLED);
    await db.insert(ProfileBlocks).values({
      ownerProfileId: blocked.id,
      targetProfileId: auth.profile.id,
    });
    const bodyText =
      `😀 @${available.handle}, '@${available.handle}' ` +
      `foo+@${available.handle} foo'@${available.handle} ` +
      `https://example.com/@${available.handle} ` +
      `@${available.handle}.extra @${available.handle}é ` +
      `@${available.handle}@missing.example @missing@missing.example ` +
      `@${blocked.handle} @${disabled.handle}`;
    const originalStart = temporalClient.workflow.start.bind(temporalClient.workflow);
    const start = t.mock.method(
      temporalClient.workflow,
      'start',
      (...args: Parameters<typeof temporalClient.workflow.start>) => originalStart(...args),
    );
    const result = await requestCreatePost(
      { bodyText, visibility: PostVisibility.PUBLIC },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.equal(
      start.mock.calls.filter((call) => call.arguments[0] === POST_REQUEST_WORKFLOW_TYPE).length,
      0,
    );
    const postId = result.data?.createPost.post.id;
    assert.ok(postId);
    const projected = await requestPostContent(postId, auth.token);
    assertNoGraphQLErrors(projected);
    assert.equal(projected.data?.node?.content.bodyText, bodyText);
    const post = await db.select().from(Posts).then(firstOrThrow);
    const content = await db
      .select()
      .from(PostContents)
      .where(eq(PostContents.postId, post.id))
      .then(firstOrThrow);
    const paragraph = content.document.body.content[0];
    assert.ok(paragraph?.type === 'paragraph');
    assert.deepEqual(
      paragraph.content?.flatMap((node) => (node.type === 'mention' ? [node.attrs.profileId] : [])),
      [available.id, available.id, blocked.id],
    );
    const storedMentions = await db
      .select()
      .from(PostMentions)
      .where(eq(PostMentions.postContentId, content.id));
    assert.deepEqual(
      storedMentions.map(({ profileId }) => profileId).sort(),
      [available.id, blocked.id].sort(),
    );
  });

  test('createPost turns a typed handle blocked by the selected composer Profile into a Mention', async () => {
    const auth = await createAuthenticatedSession();
    const composer = await createProfile('typed_mention_author');
    const blocked = await createProfile('composer_blocked_typed');
    await db.insert(AccountProfiles).values({
      accountId: auth.account.id,
      profileId: composer.id,
      role: AccountProfileRole.MEMBER,
    });
    await db.insert(ProfileBlocks).values({
      ownerProfileId: composer.id,
      targetProfileId: blocked.id,
    });

    const result = await requestCreatePost(
      {
        actorProfileId: encodeGlobalId('Profile', composer.id),
        bodyText: `@${blocked.handle}`,
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    const post = await db.select().from(Posts).then(firstOrThrow);
    const content = await db
      .select()
      .from(PostContents)
      .where(eq(PostContents.postId, post.id))
      .then(firstOrThrow);
    const paragraph = content.document.body.content[0];
    assert.ok(paragraph?.type === 'paragraph');
    assert.deepEqual(
      paragraph.content?.flatMap((node) => (node.type === 'mention' ? [node.attrs.profileId] : [])),
      [blocked.id],
    );
    const storedMentions = await db
      .select()
      .from(PostMentions)
      .where(eq(PostMentions.postContentId, content.id));
    assert.deepEqual(
      storedMentions.map(({ profileId }) => profileId),
      [blocked.id],
    );
  });

  test('createPost validates Mention ranges and target eligibility before writing', async () => {
    const auth = await createAuthenticatedSession();
    const available = await createProfile('eligible-mention');
    const bodyText = `@${available.handle}`;
    const mention = {
      end: bodyText.length,
      profileId: encodeGlobalId('Profile', available.id),
      start: 0,
    };
    const before = {
      contents: await db.$count(PostContents),
      mentions: await db.$count(PostMentions),
      posts: await db.$count(Posts),
    };

    const invalidRange = await requestCreatePost(
      {
        bodyText,
        mentions: [{ ...mention, start: 1 }],
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );
    assert.equal(invalidRange.errors?.[0]?.extensions?.code, 'VALIDATION');
    assert.equal(invalidRange.errors?.[0]?.extensions?.field, 'mentions');

    const missing = await requestCreatePost(
      {
        bodyText,
        mentions: [{ ...mention, profileId: encodeGlobalId('Profile', crypto.randomUUID()) }],
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );
    assert.equal(missing.errors?.[0]?.extensions?.code, 'VALIDATION');
    assert.equal(missing.errors?.[0]?.extensions?.field, 'mentions');

    const disabled = await createProfile('disabled-mention', ProfileState.DISABLED);
    const disabledHandle = `@${disabled.handle}`;
    const disabledResult = await requestCreatePost(
      {
        bodyText: disabledHandle,
        mentions: [
          {
            end: disabledHandle.length,
            profileId: encodeGlobalId('Profile', disabled.id),
            start: 0,
          },
        ],
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );
    assert.equal(disabledResult.errors?.[0]?.extensions?.code, 'VALIDATION');
    assert.equal(disabledResult.errors?.[0]?.extensions?.field, 'mentions');

    assert.deepEqual(
      {
        contents: await db.$count(PostContents),
        mentions: await db.$count(PostMentions),
        posts: await db.$count(Posts),
      },
      before,
    );
  });

  test('createPost keeps a selected Mention blocked by the explicitly selected composer Profile', async () => {
    const auth = await createAuthenticatedSession();
    const composer = await createProfile('composer-mention-author');
    const mentioned = await createProfile('composer_blocked_mention');
    await db.insert(AccountProfiles).values({
      accountId: auth.account.id,
      profileId: composer.id,
      role: AccountProfileRole.MEMBER,
    });
    await db.insert(ProfileBlocks).values({
      ownerProfileId: composer.id,
      targetProfileId: mentioned.id,
    });
    const relativeHandle = `@${mentioned.handle}`;
    const bodyText = relativeHandle;
    const result = await requestCreatePost(
      {
        actorProfileId: encodeGlobalId('Profile', composer.id),
        bodyText,
        mentions: [
          {
            end: bodyText.length,
            profileId: encodeGlobalId('Profile', mentioned.id),
            start: 0,
          },
        ],
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    const post = await db.select().from(Posts).then(firstOrThrow);
    const storedMentions = await db
      .select()
      .from(PostMentions)
      .innerJoin(PostContents, eq(PostContents.id, PostMentions.postContentId))
      .where(eq(PostContents.postId, post.id));
    assert.deepEqual(
      storedMentions.map(({ post_mentions }) => post_mentions.profileId),
      [mentioned.id],
    );
  });

  test('명시한 같은 계정 Profile로 작성하고 active session Profile은 유지한다', async () => {
    const auth = await createAuthenticatedSession();
    const composerProfile = await createProfile('composer-author');
    await db.insert(AccountProfiles).values({
      accountId: auth.account.id,
      profileId: composerProfile.id,
      role: AccountProfileRole.MEMBER,
    });

    const result = await requestGraphQL<{
      createPost: { post: { id: string; profile: { id: string }; visibility: PostVisibility } };
    }>(
      `mutation CreatePost($input: CreatePostInput!) {
        createPost(input: $input) { post { id profile { id } visibility } }
      }`,
      {
        input: {
          bodyText: '명시 Profile 작성',
          actorProfileId: encodeGlobalId('Profile', composerProfile.id),
          visibility: PostVisibility.FOLLOWERS,
        },
      },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.equal(
      result.data?.createPost.post.profile.id,
      encodeGlobalId('Profile', composerProfile.id),
    );
    assert.equal(result.data?.createPost.post.visibility, PostVisibility.FOLLOWERS);
    assert.equal(
      (
        await db
          .select()
          .from(Sessions)
          .where(eq(Sessions.tokenHash, hashSessionToken(auth.token)))
          .then(firstOrThrow)
      ).activeProfileId,
      auth.profile.id,
    );

    const other = await createAuthenticatedSession();
    const denied = await requestCreatePost(
      {
        bodyText: '교차 계정 작성',
        actorProfileId: encodeGlobalId('Profile', other.profile.id),
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );
    assert.equal(denied.errors?.[0]?.extensions?.code, 'PERMISSION_DENIED');
    assert.equal((await db.select().from(Posts)).length, 1);
  });

  test('Quote admission은 같은 결과를 회수하고 변경된 입력과 작성 Profile을 거절한다', async () => {
    const auth = await createAuthenticatedSession();
    const other = await createAuthenticatedSession();
    const source = await createContentfulPost(auth.profile.id, { bodyText: 'stable source' });
    const input = {
      admissionId: `${Date.now()}:${crypto.randomUUID()}`,
      bodyText: 'stable quote',
      repostSourceId: encodeGlobalId('Post', source.id),
      visibility: PostVisibility.PUBLIC,
    };
    const first = await requestCreatePost(input, auth.token);
    const retry = await requestCreatePost(input, auth.token);
    assertNoGraphQLErrors(first);
    assertNoGraphQLErrors(retry);
    assert.equal(first.data?.createPost.post.id, retry.data?.createPost.post.id);
    assert.equal(await db.$count(Posts, eq(Posts.repostSourceId, source.id)), 1);
    for (const [payload, token] of [
      [{ ...input, bodyText: 'changed quote' }, auth.token],
      [{ ...input, repostSourceId: undefined }, auth.token],
      [input, other.token],
    ] as const) {
      const denied = await requestCreatePost(payload, token);
      assert.equal(denied.errors?.[0]?.extensions?.code, 'VALIDATION');
      assert.equal(denied.errors?.[0]?.extensions?.field, 'admissionId');
    }
    assert.equal(await db.$count(Posts, eq(Posts.repostSourceId, source.id)), 1);
    const quote = await db
      .select()
      .from(Posts)
      .where(eq(Posts.repostSourceId, source.id))
      .then(firstOrThrow);
    await waitForLocalPostCreateWorkflows();
    const owner = temporalClient.workflow.getHandle(
      postQuoteOwnerWorkflow.workflowIdFromArgs({ postId: quote.id }),
    );
    assert.equal((await owner.describe()).status.name, 'COMPLETED');
  });

  test('repostSourceId는 기존 CreatePost mutation으로 자체 Content와 Source를 함께 저장하고 다시 조회한다', async () => {
    const auth = await createAuthenticatedSession();
    const sourceAuthor = await createProfile('quote-source-author');
    const source = await createContentfulPost(sourceAuthor.id, { bodyText: '인용 원문' });

    const result = await requestGraphQL<{
      createPost: {
        post: {
          content: { bodyText: string };
          id: string;
          replyParent: { id: string } | null;
          repostSource: { id: string } | null;
        };
      };
    }>(
      `mutation CreateQuotePost($input: CreatePostInput!) {
        createPost(input: $input) {
          post {
            id
            content { bodyText }
            replyParent { id }
            repostSource { id }
          }
        }
      }`,
      {
        input: {
          bodyText: '인용 본문',
          admissionId: `${Date.now()}:${crypto.randomUUID()}`,
          repostSourceId: encodeGlobalId('Post', source.id),
          visibility: PostVisibility.UNLISTED,
        },
      },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    const stored = await db
      .select()
      .from(Posts)
      .where(and(eq(Posts.profileId, auth.profile.id), eq(Posts.repostSourceId, source.id)))
      .then(firstOrThrow);
    assert.deepEqual(result.data?.createPost.post, {
      content: { bodyText: '인용 본문' },
      id: encodeGlobalId('Post', stored.id),
      replyParent: null,
      repostSource: { id: encodeGlobalId('Post', source.id) },
    });
    assert.equal(stored.repostSourceId, source.id);
    assert.equal(stored.replyParentId, null);
  });

  test('Ready Media 참조와 Media-owned Alt Text를 저장하고 조회 ID를 global ID로 투영한다', async (t) => {
    const auth = await createAuthenticatedSession();
    const uploadProfile = await createProfile('media-upload-profile');
    const first = await createReadyMedia(auth.account.id, uploadProfile.id);
    const second = await createReadyMedia(auth.account.id, auth.profile.id);

    const result = await requestCreatePost(
      {
        bodyText: '',
        media: [
          { altText: '첫 번째 이미지', mediaId: encodeGlobalId('Media', first.id) },
          { altText: null, mediaId: encodeGlobalId('Media', second.id) },
        ],
        sensitiveMedia: true,
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    const postId = result.data?.createPost.post.id;
    assert.ok(postId);
    const fetchMock = t.mock.method(globalThis, 'fetch');
    const contentResult = await requestPostContent(postId);
    assertNoGraphQLErrors(contentResult);
    assert.equal(fetchMock.mock.callCount(), 0);
    assert.equal(contentResult.data?.node?.content.bodyText, '');
    assert.deepEqual(contentResult.data?.node?.content.media, [
      {
        altText: '첫 번째 이미지',
        id: encodeGlobalId('Media', first.id),
        mediaType: first.mediaType,
        url: first.url,
      },
      {
        altText: null,
        id: encodeGlobalId('Media', second.id),
        mediaType: second.mediaType,
        url: second.url,
      },
    ]);
    assert.deepEqual(contentResult.data?.node?.content.document, {
      version: 1,
      summary: null,
      body: {
        type: 'doc',
        attrs: { sensitiveMedia: true },
        content: [
          { type: 'paragraph' },
          {
            type: 'media',
            attrs: {
              mediaId: encodeGlobalId('Media', first.id),
            },
          },
          {
            type: 'media',
            attrs: { mediaId: encodeGlobalId('Media', second.id) },
          },
        ],
      },
    });
  });

  test('mediaType이 없는 Ready Remote Media도 PostContent에서 조회한다', async () => {
    const profile = await createRemoteActorProfile('nullable-media-type');
    const media = await db
      .insert(Media)
      .values({
        altText: '원격 이미지',
        mediaType: null,
        profileId: profile.id,
        source: MediaSource.REMOTE,
        state: MediaState.READY,
        url: 'https://remote.example/media/without-type',
      })
      .returning()
      .then(firstOrThrow);
    const post = await createContentfulPost(profile.id, { mediaIds: [media.id] });

    const result = await requestPostContent(encodeGlobalId('Post', post.id));

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.node?.content.media, [
      {
        altText: '원격 이미지',
        id: encodeGlobalId('Media', media.id),
        mediaType: null,
        url: media.url,
      },
    ]);
  });

  test('Mention-bearing PostContent의 bodyText·Content Warning·Media와 canonical document를 조회한다', async () => {
    const auth = await createAuthenticatedSession();
    const mentionedProfile = await createProfile('mentioned-profile');
    const media = await createReadyMedia(auth.account.id, auth.profile.id);
    const projectedDocument = projectRemoteNoteContent({
      content:
        '<p>앞쪽 :nyan: <a href="https://remote.example/users/mentioned">@mentioned</a> 뒤쪽</p>',
      emojis: [{ shortcode: ':nyan:', url: 'https://emoji.example/nyan.webp' }],
      mentions: [
        {
          profileId: mentionedProfile.id,
          targetHref: 'https://remote.example/users/mentioned',
        },
      ],
      mediaType: 'text/html',
      summary: '통합 검증 경고',
    });
    const document = canonicalizePostContentDocument({
      ...projectedDocument,
      body: {
        ...projectedDocument.body,
        attrs: { ...projectedDocument.body.attrs, sensitiveMedia: true },
        content: [
          ...projectedDocument.body.content,
          { attrs: { mediaId: media.id }, type: 'media' },
        ],
      },
    });
    const post = await createContentfulPost(auth.profile.id, {
      bodyText: 'placeholder',
      mediaIds: [media.id],
    });
    assert.ok(post.currentContentId);
    await db
      .update(PostContents)
      .set({ document })
      .where(eq(PostContents.id, post.currentContentId));
    await db.insert(PostMentions).values({
      postContentId: post.currentContentId,
      profileId: mentionedProfile.id,
    });

    const result = await requestPostContent(encodeGlobalId('Post', post.id), auth.token);

    assertNoGraphQLErrors(result);
    const content = result.data?.node?.content;
    assert.ok(content);
    assert.equal(content.bodyText, '앞쪽 :nyan: @알 수 없는 사용자 뒤쪽');
    assert.equal(content.contentWarning, '통합 검증 경고');
    const returnedDocument = content.document as {
      body: {
        attrs?: {
          customEmojis?: Array<{ shortcode: string; url: string }>;
          sensitiveMedia?: boolean;
        };
        content: Array<{
          attrs?: { mediaId?: string };
          content?: Array<{
            attrs?: { profileId?: string };
            text?: string;
            type: string;
          }>;
          type: string;
        }>;
      };
      summary: string | null;
      version: number;
    };
    assert.equal(returnedDocument.version, 1);
    assert.equal(returnedDocument.summary, '통합 검증 경고');
    assert.equal(returnedDocument.body.attrs?.sensitiveMedia, true);
    assert.deepEqual(returnedDocument.body.attrs?.customEmojis, [
      { shortcode: ':nyan:', url: 'https://emoji.example/nyan.webp' },
    ]);
    assert.equal(returnedDocument.body.content[0]?.content?.[1]?.type, 'mention');
    assert.deepEqual(returnedDocument.body.content[0]?.content?.[1]?.attrs, {
      profileId: encodeGlobalId('Profile', mentionedProfile.id),
    });
    assert.deepEqual(returnedDocument.body.content[1]?.attrs, {
      mediaId: encodeGlobalId('Media', media.id),
    });
    assert.deepEqual(content.media, [
      {
        altText: media.altText,
        id: encodeGlobalId('Media', media.id),
        mediaType: media.mediaType,
        url: media.url,
      },
    ]);
    assert.deepEqual(content.mentionedProfiles, [
      {
        id: encodeGlobalId('Profile', mentionedProfile.id),
        displayName: mentionedProfile.displayName,
        relativeHandle: `@${mentionedProfile.handle}`,
      },
    ]);

    await db
      .update(Profiles)
      .set({ state: ProfileState.DISABLED })
      .where(eq(Profiles.id, mentionedProfile.id));
    const unavailable = await requestPostContent(encodeGlobalId('Post', post.id), auth.token);
    assertNoGraphQLErrors(unavailable);
    assert.deepEqual(unavailable.data?.node?.content?.mentionedProfiles, []);
    const unavailableDocument = unavailable.data?.node?.content
      ?.document as typeof returnedDocument;
    assert.deepEqual(unavailableDocument.body.content[0]?.content?.[1]?.attrs, {
      profileId: encodeGlobalId('Profile', mentionedProfile.id),
    });
  });

  test('PostContent linkPreview는 첫 링크의 저장 metadata를 읽고 stale success도 유지한다', async (t) => {
    const auth = await createAuthenticatedSession();
    const post = await createContentfulPost(auth.profile.id);
    assert.ok(post.currentContentId);
    const firstUrl = 'https://preview.example/article?source=post&keep=1#summary';
    const laterUrl = 'https://later.example/ignored';
    const normalizedFirstUrl = normalizeLinkPreviewUrl(firstUrl);
    const normalizedLaterUrl = normalizeLinkPreviewUrl(laterUrl);
    assert.ok(normalizedFirstUrl);
    assert.ok(normalizedLaterUrl);
    await db
      .update(PostContents)
      .set({ document: postContentDocumentWithLinks([firstUrl, laterUrl]) })
      .where(eq(PostContents.id, post.currentContentId));

    const firstPreview = {
      url: normalizedFirstUrl,
      title: 'Article title',
      description: 'Article summary',
      imageUrl: 'https://preview.example/card.png',
      imageWidth: 1200,
      imageHeight: 630,
    };
    const laterPreview = {
      url: normalizedLaterUrl,
      title: 'Later title',
      description: null,
      imageUrl: null,
      imageWidth: null,
      imageHeight: null,
    };
    const now = Temporal.Now.instant();
    await db.insert(LinkPreviews).values([
      {
        ...firstPreview,
        urlHash: getLinkPreviewUrlHash(normalizedFirstUrl),
        lastSuccessfulFetchAt: now.subtract({ hours: 192 }),
      },
      {
        ...laterPreview,
        urlHash: getLinkPreviewUrlHash(normalizedLaterUrl),
        lastSuccessfulFetchAt: now,
      },
    ]);

    let executions = 0;
    t.mock.method(temporalClient.workflow, 'execute', async () => {
      executions += 1;
      throw new Error('Reading a Link Preview must not start a workflow');
    });

    const result = await requestPostContentLinkPreview(encodeGlobalId('Post', post.id), auth.token);

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.node?.content?.linkPreview, firstPreview);
    assert.equal(executions, 0);

    await db
      .update(LinkPreviews)
      .set({ imageWidth: null, imageHeight: null })
      .where(eq(LinkPreviews.urlHash, getLinkPreviewUrlHash(normalizedFirstUrl)));
    const legacyResult = await requestPostContentLinkPreview(
      encodeGlobalId('Post', post.id),
      auth.token,
    );

    assertNoGraphQLErrors(legacyResult);
    assert.deepEqual(legacyResult.data?.node?.content?.linkPreview, {
      ...firstPreview,
      imageWidth: null,
      imageHeight: null,
    });
    await db
      .update(LinkPreviews)
      .set({ imageUrl: null, imageWidth: 1200, imageHeight: 630 })
      .where(eq(LinkPreviews.urlHash, getLinkPreviewUrlHash(normalizedFirstUrl)));
    const missingImageResult = await requestPostContentLinkPreview(
      encodeGlobalId('Post', post.id),
      auth.token,
    );

    assertNoGraphQLErrors(missingImageResult);
    assert.deepEqual(missingImageResult.data?.node?.content?.linkPreview, {
      ...firstPreview,
      imageUrl: null,
      imageWidth: null,
      imageHeight: null,
    });
    assert.equal(executions, 0);
  });

  test('PostContent linkPreview does not fall back to a later link without first-link metadata', async (t) => {
    const auth = await createAuthenticatedSession();
    const firstUrl = `https://preview.example/no-metadata-${crypto.randomUUID()}`;
    const laterUrl = `https://preview.example/has-metadata-${crypto.randomUUID()}`;
    const normalizedLaterUrl = normalizeLinkPreviewUrl(laterUrl);
    assert.ok(normalizedLaterUrl);
    const laterPreview = {
      url: normalizedLaterUrl,
      title: 'Later title',
      description: 'Later description',
      imageUrl: null,
    };
    await db.insert(LinkPreviews).values({
      ...laterPreview,
      urlHash: getLinkPreviewUrlHash(normalizedLaterUrl),
      lastSuccessfulFetchAt: Temporal.Now.instant(),
    });

    const post = await createContentfulPost(auth.profile.id);
    assert.ok(post.currentContentId);
    await db
      .update(PostContents)
      .set({ document: postContentDocumentWithLinks([firstUrl, laterUrl]) })
      .where(eq(PostContents.id, post.currentContentId));

    let executions = 0;
    t.mock.method(temporalClient.workflow, 'execute', async () => {
      executions += 1;
      throw new Error('Reading a Link Preview must not start a workflow');
    });

    const result = await requestPostContentLinkPreview(encodeGlobalId('Post', post.id), auth.token);

    assertNoGraphQLErrors(result);
    assert.equal(result.data?.node?.content?.linkPreview, null);
    assert.equal(executions, 0);
  });

  test('PostContent linkPreview returns null for plain-text URLs and content with Media', async () => {
    const auth = await createAuthenticatedSession();
    const media = await createReadyMedia(auth.account.id, auth.profile.id);
    const mediaUrl = `https://preview.example/media-${crypto.randomUUID()}`;
    const plainTextUrl = `https://preview.example/plain-${crypto.randomUUID()}`;
    const normalizedMediaUrl = normalizeLinkPreviewUrl(mediaUrl);
    const normalizedPlainTextUrl = normalizeLinkPreviewUrl(plainTextUrl);
    assert.ok(normalizedMediaUrl);
    assert.ok(normalizedPlainTextUrl);
    const plainTextPost = await createContentfulPost(auth.profile.id, {
      bodyText: 'plain URL fixture',
    });
    const mediaPost = await createContentfulPost(auth.profile.id);
    assert.ok(plainTextPost.currentContentId);
    assert.ok(mediaPost.currentContentId);
    await Promise.all([
      db
        .update(PostContents)
        .set({
          document: canonicalizePostContentDocument({
            version: 1,
            summary: null,
            body: {
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: plainTextUrl }] }],
            },
          }),
        })
        .where(eq(PostContents.id, plainTextPost.currentContentId)),
      db
        .update(PostContents)
        .set({ document: postContentDocumentWithLinks([mediaUrl], media.id) })
        .where(eq(PostContents.id, mediaPost.currentContentId)),
    ]);
    await db.insert(LinkPreviews).values([
      {
        url: normalizedPlainTextUrl,
        title: 'Plain text URL title',
        description: null,
        imageUrl: null,
        urlHash: getLinkPreviewUrlHash(normalizedPlainTextUrl),
        lastSuccessfulFetchAt: Temporal.Now.instant(),
      },
      {
        url: normalizedMediaUrl,
        title: 'Media post URL title',
        description: null,
        imageUrl: null,
        urlHash: getLinkPreviewUrlHash(normalizedMediaUrl),
        lastSuccessfulFetchAt: Temporal.Now.instant(),
      },
    ]);

    const [plainTextResult, mediaResult] = await Promise.all([
      requestPostContentLinkPreview(encodeGlobalId('Post', plainTextPost.id), auth.token),
      requestPostContentLinkPreview(encodeGlobalId('Post', mediaPost.id), auth.token),
    ]);

    assertNoGraphQLErrors(plainTextResult);
    assertNoGraphQLErrors(mediaResult);
    assert.equal(plainTextResult.data?.node?.content?.linkPreview, null);
    assert.equal(mediaResult.data?.node?.content?.linkPreview, null);
  });

  test('PostContent linkPreview preserves Post visibility and is optional on cache read failure', async (t) => {
    const auth = await createAuthenticatedSession();
    const post = await createContentfulPost(auth.profile.id);
    assert.ok(post.currentContentId);
    const url = `https://preview.example/database-${crypto.randomUUID()}`;
    const normalizedUrl = normalizeLinkPreviewUrl(url);
    assert.ok(normalizedUrl);
    await db
      .update(PostContents)
      .set({ document: postContentDocumentWithLinks([url]) })
      .where(eq(PostContents.id, post.currentContentId));

    const privatePost = await createContentfulPost(auth.profile.id, {
      visibility: PostVisibility.DIRECT,
    });
    assert.ok(privatePost.currentContentId);
    await db
      .update(PostContents)
      .set({ document: postContentDocumentWithLinks([url]) })
      .where(eq(PostContents.id, privatePost.currentContentId));
    await db.insert(LinkPreviews).values({
      url,
      title: 'Private link title',
      description: null,
      imageUrl: null,
      urlHash: getLinkPreviewUrlHash(normalizedUrl),
      lastSuccessfulFetchAt: Temporal.Now.instant(),
    });

    const stranger = await createAuthenticatedSession();
    const denied = await requestPostContentLinkPreview(
      encodeGlobalId('Post', privatePost.id),
      stranger.token,
    );
    assertNoGraphQLErrors(denied);
    assert.equal(denied.data?.node, null);

    const originalSelect = db.select.bind(db);
    t.mock.method(db, 'select', (...args: Parameters<typeof db.select>) => {
      const query = originalSelect(...args);
      return new Proxy(query as object, {
        get(target, property) {
          if (property === 'from') {
            return (table: unknown) => {
              if (table === LinkPreviews) {
                throw new Error('Link preview cache database is unavailable');
              }
              const from = Reflect.get(target, 'from', target) as (table: unknown) => unknown;
              return from.call(target, table);
            };
          }
          const value = Reflect.get(target, property, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      }) as typeof query;
    });
    const result = await requestPostContentLinkPreview(encodeGlobalId('Post', post.id), auth.token);

    assertNoGraphQLErrors(result);
    assert.equal(result.data?.node?.content?.linkPreview, null);
  });

  test('여러 PostContent의 Media를 함께 조회한다', async () => {
    const auth = await createAuthenticatedSession();
    const firstMedia = await createReadyMedia(auth.account.id, auth.profile.id);
    const secondMedia = await createReadyMedia(auth.account.id, auth.profile.id);
    const firstPost = await requestCreatePost(
      {
        bodyText: '',
        media: [{ altText: '첫 번째', mediaId: encodeGlobalId('Media', firstMedia.id) }],
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );
    const secondPost = await requestCreatePost(
      {
        bodyText: '',
        media: [{ altText: '두 번째', mediaId: encodeGlobalId('Media', secondMedia.id) }],
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );
    assertNoGraphQLErrors(firstPost);
    assertNoGraphQLErrors(secondPost);
    const result = await requestPostContents([
      firstPost.data!.createPost.post.id,
      secondPost.data!.createPost.post.id,
    ]);

    assertNoGraphQLErrors(result);
    assert.deepEqual(
      result.data?.nodes.map((node) => node?.content?.media[0]?.altText),
      ['첫 번째', '두 번째'],
    );
  });

  test('여러 PostContent의 mentionedProfiles는 각 본문 node에서 가져오고 숨겨진 Profile은 제외한다', async () => {
    const auth = await createAuthenticatedSession();
    const firstMentioned = await createProfile('batch-mentioned-first');
    const secondMentioned = await createProfile('batch-mentioned-second');
    const repeatedMentioned = await createProfile('batch-mentioned-current-relation');
    const hiddenMentioned = await createProfile('batch-mentioned-disabled', ProfileState.DISABLED);
    const firstPost = await createContentfulPost(auth.profile.id, { bodyText: '첫 번째 본문' });
    const secondPost = await createContentfulPost(auth.profile.id, { bodyText: '두 번째 본문' });
    const firstContentId = firstPost.currentContentId;
    const secondContentId = secondPost.currentContentId;
    assert.ok(firstContentId);
    assert.ok(secondContentId);

    await db
      .update(PostContents)
      .set({
        document: documentWithMentions([firstMentioned, firstMentioned]),
      })
      .where(eq(PostContents.id, firstContentId));
    await db
      .update(PostContents)
      .set({ document: documentWithMentions([secondMentioned, hiddenMentioned]) })
      .where(eq(PostContents.id, secondContentId));

    await db.insert(PostMentions).values([
      { postContentId: firstContentId, profileId: repeatedMentioned.id },
      { postContentId: secondContentId, profileId: firstMentioned.id },
    ]);

    const result = await requestPostContents([
      encodeGlobalId('Post', firstPost.id),
      encodeGlobalId('Post', secondPost.id),
    ]);

    assertNoGraphQLErrors(result);
    assert.deepEqual(
      result.data?.nodes.map((node) =>
        node?.content.mentionedProfiles.map(({ id, relativeHandle }) => ({ id, relativeHandle })),
      ),
      [
        [
          {
            id: encodeGlobalId('Profile', firstMentioned.id),
            relativeHandle: `@${firstMentioned.handle}`,
          },
        ],
        [
          {
            id: encodeGlobalId('Profile', secondMentioned.id),
            relativeHandle: `@${secondMentioned.handle}`,
          },
        ],
      ],
    );
  });

  test('historical PostContent의 mentionedProfiles는 현재 Post relation과 독립적이다', async () => {
    const auth = await createAuthenticatedSession();
    const historicalMentioned = await createProfile('historical-content-mentioned');
    const currentMentioned = await createProfile('current-content-mentioned');
    const post = await createContentfulPost(auth.profile.id, { bodyText: 'historical body' });
    const historicalContentId = post.currentContentId;
    assert.ok(historicalContentId);

    await db
      .update(PostContents)
      .set({ document: documentWithMentions([historicalMentioned]) })
      .where(eq(PostContents.id, historicalContentId));
    const currentContent = await db
      .insert(PostContents)
      .values({
        document: documentWithMentions([currentMentioned]),
        postId: post.id,
      })
      .returning()
      .then(firstOrThrow);
    await db
      .update(Posts)
      .set({ currentContentId: currentContent.id })
      .where(eq(Posts.id, post.id));
    await db.insert(PostMentions).values({
      postContentId: currentContent.id,
      postId: post.id,
      profileId: currentMentioned.id,
    });

    const result = await requestGraphQL<{
      node: { mentionedProfiles: Array<{ id: string; relativeHandle: string }> } | null;
    }>(
      `query HistoricalPostContentMentions($id: ID!) {
        node(id: $id) {
          ... on PostContent { mentionedProfiles { id relativeHandle } }
        }
      }`,
      { id: encodeGlobalId('PostContent', historicalContentId) },
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.node?.mentionedProfiles, [
      {
        id: encodeGlobalId('Profile', historicalMentioned.id),
        relativeHandle: `@${historicalMentioned.handle}`,
      },
    ]);
  });

  test('Media 재사용 시 최신 Alt Text가 모든 참조에서 보인다', async () => {
    const auth = await createAuthenticatedSession();
    const bodyOnly = await requestCreatePost(
      { bodyText: '본문만', visibility: PostVisibility.PUBLIC },
      auth.token,
    );
    const media = await createReadyMedia(auth.account.id, auth.profile.id);
    const textAndMedia = await requestCreatePost(
      {
        bodyText: '본문과 이미지',
        media: [{ altText: '설명', mediaId: encodeGlobalId('Media', media.id) }],
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );
    const sameMediaOtherRevision = await requestCreatePost(
      {
        bodyText: '',
        media: [{ altText: '다른 revision 설명', mediaId: encodeGlobalId('Media', media.id) }],
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );
    assertNoGraphQLErrors(bodyOnly);
    assertNoGraphQLErrors(textAndMedia);
    assertNoGraphQLErrors(sameMediaOtherRevision);

    const bodyOnlyResult = await requestPostContent(bodyOnly.data!.createPost.post.id);
    const textAndMediaResult = await requestPostContent(textAndMedia.data!.createPost.post.id);
    const sameMediaOtherRevisionResult = await requestPostContent(
      sameMediaOtherRevision.data!.createPost.post.id,
    );

    assertNoGraphQLErrors(bodyOnlyResult);
    assertNoGraphQLErrors(textAndMediaResult);
    assertNoGraphQLErrors(sameMediaOtherRevisionResult);
    assert.deepEqual(bodyOnlyResult.data?.node?.content.media, []);
    assert.deepEqual(textAndMediaResult.data?.node?.content.media, [
      {
        altText: '다른 revision 설명',
        id: encodeGlobalId('Media', media.id),
        mediaType: media.mediaType,
        url: media.url,
      },
    ]);
    assert.deepEqual(sameMediaOtherRevisionResult.data?.node?.content.media, [
      {
        altText: '다른 revision 설명',
        id: encodeGlobalId('Media', media.id),
        mediaType: media.mediaType,
        url: media.url,
      },
    ]);
  });

  test('PostContent 경로의 grant 없이 anonymous standalone Media Node를 조회할 수 없다', async () => {
    const auth = await createAuthenticatedSession();
    const media = await createReadyMedia(auth.account.id, auth.profile.id);
    const post = await requestCreatePost(
      {
        bodyText: '',
        media: [{ altText: '설명', mediaId: encodeGlobalId('Media', media.id) }],
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );
    assertNoGraphQLErrors(post);

    const anonymous = await requestMediaNode(media.id);
    assertNoGraphQLErrors(anonymous);
    assert.equal(anonymous.data?.node, null);

    const owner = await requestMediaNode(media.id, auth.token);
    assertNoGraphQLErrors(owner);
    assert.deepEqual(owner.data?.node, {
      altText: '설명',
      id: encodeGlobalId('Media', media.id),
      mediaType: media.mediaType,
      url: media.url,
    });
  });

  test('AI Prohibit Filter Applied는 Media Upload Account만 확인할 수 있다', async () => {
    const owner = await createAuthenticatedSession();
    const media = await createReadyMedia(owner.account.id, owner.profile.id);
    await db.update(Media).set({ aiProhibitFilterApplied: true }).where(eq(Media.id, media.id));
    const post = await requestCreatePost(
      {
        bodyText: '',
        media: [{ altText: null, mediaId: encodeGlobalId('Media', media.id) }],
        visibility: PostVisibility.PUBLIC,
      },
      owner.token,
    );
    assertNoGraphQLErrors(post);
    const postId = post.data!.createPost.post.id;

    const anotherProfile = await createProfile(`same-account-${crypto.randomUUID()}`);
    await db.insert(AccountProfiles).values({
      accountId: owner.account.id,
      profileId: anotherProfile.id,
      role: AccountProfileRole.MEMBER,
    });
    const anotherProfileToken = `token-${crypto.randomUUID()}`;
    await db.insert(Sessions).values({
      accountId: owner.account.id,
      activeProfileId: anotherProfile.id,
      state: SessionState.ACTIVE,
      tokenHash: hashSessionToken(anotherProfileToken),
    });

    for (const token of [owner.token, anotherProfileToken]) {
      const result = await requestPostMediaFilter(postId, token);
      assertNoGraphQLErrors(result);
      assert.deepEqual(result.data?.node?.content?.media, [{ aiProhibitFilterApplied: true }]);
    }

    const otherAccount = await createAuthenticatedSession();
    const otherViewer = await requestPostMediaFilter(postId, otherAccount.token);
    assertNoGraphQLErrors(otherViewer);
    assert.deepEqual(otherViewer.data?.node?.content?.media, [{ aiProhibitFilterApplied: null }]);

    const anonymousViewer = await requestPostMediaFilter(postId);
    assertNoGraphQLErrors(anonymousViewer);
    assert.deepEqual(anonymousViewer.data?.node?.content?.media, [
      { aiProhibitFilterApplied: null },
    ]);

    await db.update(Media).set({ aiProhibitFilterApplied: false }).where(eq(Media.id, media.id));
    const unfilteredOwner = await requestPostMediaFilter(postId, owner.token);
    assertNoGraphQLErrors(unfilteredOwner);
    assert.deepEqual(unfilteredOwner.data?.node?.content?.media, [
      { aiProhibitFilterApplied: false },
    ]);

    await db.update(Media).set({ aiProhibitFilterApplied: null }).where(eq(Media.id, media.id));
    const legacyOwner = await requestPostMediaFilter(postId, owner.token);
    assertNoGraphQLErrors(legacyOwner);
    assert.deepEqual(legacyOwner.data?.node?.content?.media, [{ aiProhibitFilterApplied: null }]);

    const remoteProfile = await createRemoteActorProfile(`remote-filter-${crypto.randomUUID()}`);
    const remoteMedia = await db
      .insert(Media)
      .values({
        aiProhibitFilterApplied: true,
        profileId: remoteProfile.id,
        source: MediaSource.REMOTE,
        state: MediaState.READY,
        url: 'https://remote.example/filter.png',
      })
      .returning()
      .then(firstOrThrow);
    const remotePost = await createContentfulPost(remoteProfile.id, { mediaIds: [remoteMedia.id] });
    const remoteViewer = await requestPostMediaFilter(encodeGlobalId('Post', remotePost.id));
    assertNoGraphQLErrors(remoteViewer);
    assert.deepEqual(remoteViewer.data?.node?.content?.media, [{ aiProhibitFilterApplied: null }]);
  });

  test('Post를 조회할 수 없는 viewer에게 Media 표시 정보를 노출하지 않는다', async () => {
    const auth = await createAuthenticatedSession();
    const media = await createReadyMedia(auth.account.id, auth.profile.id);
    const recipient = await createProfile('private_media_recipient');
    const bodyText = `@${recipient.handle}`;
    const result = await requestCreatePost(
      {
        bodyText,
        media: [{ altText: '비공개 설명', mediaId: encodeGlobalId('Media', media.id) }],
        mentions: [
          {
            end: bodyText.length,
            profileId: encodeGlobalId('Profile', recipient.id),
            start: 0,
          },
        ],
        visibility: PostVisibility.DIRECT,
      },
      auth.token,
    );
    assertNoGraphQLErrors(result);

    const hidden = await requestPostContent(result.data!.createPost.post.id);

    assertNoGraphQLErrors(hidden);
    assert.equal(hidden.data?.node, null);
    assert.equal(JSON.stringify(hidden).includes(media.url!), false);
    assert.equal(JSON.stringify(hidden).includes(media.storageReference!), false);
  });

  test('불완전한 Media representation은 partial list 대신 해당 Post의 content를 오류로 비운다', async () => {
    const auth = await createAuthenticatedSession();
    const cases = [
      (mediaId: string) => db.delete(Media).where(eq(Media.id, mediaId)),
      (mediaId: string) =>
        db
          .update(Media)
          .set({
            mediaType: null,
            readyAt: null,
            state: MediaState.UPLOADING,
            url: null,
          })
          .where(eq(Media.id, mediaId)),
    ];

    for (const invalidate of cases) {
      const first = await createReadyMedia(auth.account.id, auth.profile.id);
      const second = await createReadyMedia(auth.account.id, auth.profile.id);
      const post = await requestCreatePost(
        {
          bodyText: '',
          media: [
            { altText: '첫 번째', mediaId: encodeGlobalId('Media', first.id) },
            { altText: '두 번째', mediaId: encodeGlobalId('Media', second.id) },
          ],
          visibility: PostVisibility.PUBLIC,
        },
        auth.token,
      );
      assertNoGraphQLErrors(post);
      await invalidate(second.id);

      const result = await requestPostContent(post.data!.createPost.post.id);

      assert.equal(result.data?.node?.content, null);
      assert.ok(
        result.errors?.some((error) => error.path?.join('.') === 'node.content.media'),
        'Media 불변식 위반 오류가 content.media 경로에 보고되어야 한다',
      );
    }
  });

  test('업로드 발급부터 PostContent와 Local Note Media projection까지 하나의 흐름으로 연결한다', async (t) => {
    const auth = await createAuthenticatedSession();
    const publicMediaUrl = 'https://media.example/media/integration.webp';

    const issued = await requestIssueMediaUploadUrl(auth.token);
    assertNoGraphQLErrors(issued);
    const mediaId = issued.data?.issueMediaUploadUrl.media.id;
    assert.ok(mediaId);
    assert.equal(issued.data?.issueMediaUploadUrl.media.state, MediaState.UPLOADING);
    const storedMedia = await db.select().from(Media).then(firstOrThrow);
    const session = parseNexusMediaUploadReference(storedMedia.storageReference!);
    assert.ok(session);

    const uploadedResponse = await fetch(issued.data!.issueMediaUploadUrl.uploadUrl, {
      body: onePixelPng,
      headers: { 'Content-Type': 'image/png' },
      method: 'PUT',
    });
    assert.equal(uploadedResponse.status, 201);
    assert.deepEqual(await uploadedResponse.json(), { id: session.id });
    assert.equal(stagingR2.objects.get(session.sourceKey)?.contentLength, onePixelPng.length);

    const originalExecute = temporalClient.workflow.execute.bind(temporalClient.workflow);
    const execute = t.mock.method(
      temporalClient.workflow,
      'execute',
      async (
        workflow: Parameters<typeof temporalClient.workflow.execute>[0],
        options: Parameters<typeof temporalClient.workflow.execute>[1],
      ) => {
        if (workflow !== MEDIA_UPLOAD_WORKFLOW_TYPE) {
          return originalExecute(workflow, options);
        }

        const { accountId, mediaId: workflowMediaId } = options.args?.[0] as {
          accountId: string;
          mediaId: string;
        };
        assert.equal(workflowMediaId, storedMedia.id);
        assert.equal(accountId, auth.account.id);
        await headNexusMediaUploadSource(storedMedia.storageReference!);
        await db
          .update(Media)
          .set({
            mediaType: 'storage-defined-format',
            readyAt: Temporal.Now.instant(),
            state: MediaState.READY,
            url: publicMediaUrl,
          })
          .where(eq(Media.id, storedMedia.id));
        return {
          id: session.id,
          mediaType: 'storage-defined-format',
          url: publicMediaUrl,
        } as never;
      },
    );
    const completed = await requestCompleteMediaUpload(mediaId, auth.token);
    assertNoGraphQLErrors(completed);
    assert.equal(completed.data?.completeMediaUpload.media.state, MediaState.READY);
    assert.equal(
      execute.mock.calls.filter((call) => call.arguments[0] === MEDIA_UPLOAD_WORKFLOW_TYPE).length,
      1,
    );

    const selectedMedia = await db
      .select()
      .from(Media)
      .where(eq(Media.id, storedMedia.id))
      .then(firstOrThrow);
    assert.equal(selectedMedia.accountId, auth.account.id);
    assert.equal(selectedMedia.source, MediaSource.LOCAL);
    assert.equal(selectedMedia.state, MediaState.READY);
    const originalStart = temporalClient.workflow.start.bind(temporalClient.workflow);
    const start = t.mock.method(
      temporalClient.workflow,
      'start',
      (...args: Parameters<typeof temporalClient.workflow.start>) => originalStart(...args),
    );

    const created = await requestCreatePost(
      {
        bodyText: '통합 검증 본문',
        media: [{ altText: '통합 검증 이미지', mediaId }],
        sensitiveMedia: true,
        visibility: PostVisibility.FOLLOWERS,
      },
      auth.token,
    );
    assertNoGraphQLErrors(created);
    assert.equal(
      start.mock.calls.filter((call) => call.arguments[0] === POST_REQUEST_WORKFLOW_TYPE).length,
      0,
    );
    const postId = created.data?.createPost.post.id;
    assert.ok(postId);

    const content = await requestPostContent(postId, auth.token);
    assertNoGraphQLErrors(content);
    assert.deepEqual(content.data?.node?.content.document, {
      body: {
        attrs: { sensitiveMedia: true },
        content: [
          { content: [{ text: '통합 검증 본문', type: 'text' }], type: 'paragraph' },
          {
            attrs: { mediaId },
            type: 'media',
          },
        ],
        type: 'doc',
      },
      summary: null,
      version: 1,
    });
    assert.deepEqual(content.data?.node?.content.media, [
      {
        altText: '통합 검증 이미지',
        id: mediaId,
        mediaType: 'storage-defined-format',
        url: publicMediaUrl,
      },
    ]);

    const storedPost = await db.select().from(Posts).then(firstOrThrow);
    const projection = await projectLocalPostNote(
      {
        canonicalOrigin: publicOrigin,
        getActorUri: (identifier) => new URL(`/ap/actor/${identifier}`, publicOrigin),
      },
      storedPost.id,
    );
    assert.ok(projection);
    assert.equal(projection.object.content?.toString(), '<p>통합 검증 본문</p>');
    assert.equal(projection.object.sensitive, true);
    const attachments: Image[] = [];
    for await (const attachment of projection.object.getAttachments()) {
      assert.ok(attachment instanceof Image);
      attachments.push(attachment);
    }
    assert.equal(attachments.length, 1);
    assert.equal(attachments[0]?.url?.href, publicMediaUrl);
    assert.equal(attachments[0]?.mediaType, 'storage-defined-format');
    assert.equal(attachments[0]?.name?.toString(), '통합 검증 이미지');
  });

  test('잘못된 Media typename과 사용할 수 없는 Media를 validation 경계에서 거부한다', async () => {
    const auth = await createAuthenticatedSession();
    const uploading = await createUploadingMedia(auth.account.id, auth.profile.id);
    const before = { contents: await db.$count(PostContents), posts: await db.$count(Posts) };

    const wrongType = await requestCreatePost(
      {
        bodyText: 'wrong type',
        media: [{ altText: null, mediaId: encodeGlobalId('Post', uploading.id) }],
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );
    assert.ok(wrongType.errors?.[0]);

    const unavailable = await requestCreatePost(
      {
        bodyText: 'uploading',
        media: [{ altText: null, mediaId: encodeGlobalId('Media', uploading.id) }],
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );
    assert.equal(unavailable.errors?.[0]?.extensions?.code, 'VALIDATION');
    assert.equal(unavailable.errors?.[0]?.extensions?.field, 'media.0');
    assert.deepEqual(
      { contents: await db.$count(PostContents), posts: await db.$count(Posts) },
      before,
    );
    const unchangedMedia = await db
      .select()
      .from(Media)
      .where(eq(Media.id, uploading.id))
      .then(firstOrThrow);
    assert.equal(unchangedMedia.altText, uploading.altText);
  });

  test('조회 가능한 일반 Post·Reply·Quote를 Parent로 하고 독립 Visibility를 저장한다', async () => {
    const auth = await createAuthenticatedSession();
    const author = await createProfile('parent-author');
    const source = await createContentPost(author.id, { bodyText: 'source' });
    const parent = await createContentPost(author.id, {
      bodyText: 'parent',
      visibility: PostVisibility.PUBLIC,
    });
    const parentReply = await createContentPost(author.id, {
      bodyText: 'parent reply',
      replyParentId: parent.id,
    });
    const quoteParent = await createContentPost(author.id, {
      bodyText: 'quote parent',
      repostSourceId: source.id,
    });

    for (const replyParent of [parent, parentReply, quoteParent]) {
      const result = await requestCreatePost(
        {
          bodyText: `reply-${replyParent.id}`,
          replyParentId: encodeGlobalId('Post', replyParent.id),
          visibility: PostVisibility.FOLLOWERS,
        },
        auth.token,
      );

      assertNoGraphQLErrors(result);
      const id = result.data?.createPost.post.id;
      assert.ok(id);
      const stored = await db
        .select()
        .from(Posts)
        .where(and(eq(Posts.profileId, auth.profile.id), eq(Posts.replyParentId, replyParent.id)))
        .then(firstOrThrow);
      assert.equal(id, encodeGlobalId('Post', stored.id));
      assert.equal(stored.profileId, auth.profile.id);
      assert.equal(stored.replyParentId, replyParent.id);
      assert.equal(stored.visibility, PostVisibility.FOLLOWERS);
      assert.ok(stored.currentContentId);
      assert.equal(stored.repostSourceId, null);
    }
  });

  test('없거나 조회할 수 없거나 삭제된 Parent는 같은 NOT_FOUND로 숨기고 rollback한다', async (t) => {
    const auth = await createAuthenticatedSession();
    const author = await createProfile('hidden-parent-author');
    const hidden = await createContentPost(author.id, { visibility: PostVisibility.DIRECT });
    const deleted = await createContentPost(author.id, { state: PostState.DELETED });
    const before = await db.$count(Posts);
    const createContext = t.mock.method(localOutboundFederation, 'createContext');

    for (const parentId of [hidden.id, deleted.id, crypto.randomUUID()]) {
      const result = await requestCreatePost(
        {
          bodyText: '생성되면 안 됨',
          replyParentId: encodeGlobalId('Post', parentId),
          visibility: PostVisibility.PUBLIC,
        },
        auth.token,
      );
      assert.equal(result.errors?.[0]?.extensions?.code, 'NOT_FOUND');
    }

    assert.equal(await db.$count(Posts), before);
    assert.equal(createContext.mock.callCount(), 0);
  });

  test('Root Post Create admission 실패는 Post를 저장하지 않고 GraphQL 오류를 반환한다', async (t) => {
    const auth = await createAuthenticatedSession();
    const createContext = t.mock.method(localOutboundFederation, 'createContext');
    t.mock.method(temporalClient.workflow, 'execute', async () => {
      throw new Error('Temporal unavailable');
    });

    const result = await requestCreatePost(
      {
        bodyText: 'committed root post',
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );

    assert.ok(result.errors?.length);
    assert.equal(await db.$count(Posts), 0);
    assert.equal(createContext.mock.callCount(), 0);
  });

  test('Root Post Delete admission 실패는 Post를 ACTIVE로 유지하고 GraphQL 오류를 반환한다', async (t) => {
    const auth = await createAuthenticatedSession();
    const post = await createContentPost(auth.profile.id);
    const admission = t.mock.method(temporalClient.workflow, 'executeUpdateWithStart', async () => {
      throw new Error('Temporal unavailable');
    });
    const result = await requestDeletePost(post.id, auth.token);
    assert.ok(result.errors?.length);
    assert.equal(admission.mock.callCount(), 1);
    const stored = await db.select().from(Posts).where(eq(Posts.id, post.id)).then(firstOrThrow);
    assert.equal(stored.state, PostState.ACTIVE);
    assert.equal(stored.deletedAt, null);
  });

  test('Reply 삭제 transaction 실패는 ActivityPub delivery를 호출하지 않는다', async (t) => {
    const auth = await createAuthenticatedSession();
    const otherAuthor = await createProfile('delete-rollback-author');
    const parent = await createContentPost(otherAuthor.id);
    const reply = await createContentPost(otherAuthor.id, { replyParentId: parent.id });
    const createContext = t.mock.method(localOutboundFederation, 'createContext');

    const forbidden = await requestDeletePost(reply.id, auth.token);
    const missing = await requestDeletePost(crypto.randomUUID(), auth.token);

    assert.equal(forbidden.errors?.[0]?.extensions?.code, 'PERMISSION_DENIED');
    assert.equal(missing.errors?.[0]?.extensions?.code, 'NOT_FOUND');
    assert.equal(createContext.mock.callCount(), 0);
    const stored = await db
      .select({ deletedAt: Posts.deletedAt, state: Posts.state })
      .from(Posts)
      .where(eq(Posts.id, reply.id))
      .then(firstOrThrow);
    assert.equal(stored.state, PostState.ACTIVE);
    assert.equal(stored.deletedAt, null);
  });

  test('editPost는 수정 후 본문으로 Content를 교체하고 lastEditedAt을 기록한다', async () => {
    const auth = await createAuthenticatedSession();
    const post = await createContentPost(auth.profile.id, { bodyText: '수정 전 본문' });
    const before = await db.select().from(Posts).where(eq(Posts.id, post.id)).then(firstOrThrow);
    assert.equal(before.lastEditedAt, null);

    const result = await requestEditPost(post.id, '수정 후 본문', auth.token);
    assertNoGraphQLErrors(result);
    assert.equal(result.data?.editPost.post.id, encodeGlobalId('Post', post.id));

    const stored = await db.select().from(Posts).where(eq(Posts.id, post.id)).then(firstOrThrow);
    assert.notEqual(stored.currentContentId, before.currentContentId);
    assert.ok(stored.lastEditedAt);
    const content = await db
      .select()
      .from(PostContents)
      .where(eq(PostContents.id, stored.currentContentId!))
      .then(firstOrThrow);
    assert.deepEqual(content.document, postContentDocumentFromText('수정 후 본문'));
  });

  test('editPost는 다른 Profile의 Post 수정을 거부하고 Content와 lastEditedAt을 바꾸지 않는다', async () => {
    const auth = await createAuthenticatedSession();
    const otherAuthor = await createProfile('edit-foreign-author');
    const post = await createContentPost(otherAuthor.id, { bodyText: '원문' });

    const result = await requestEditPost(post.id, '변조된 본문', auth.token);
    assert.ok(result.errors?.length);

    const stored = await db.select().from(Posts).where(eq(Posts.id, post.id)).then(firstOrThrow);
    assert.equal(stored.currentContentId, post.currentContentId);
    assert.equal(stored.lastEditedAt, null);
  });

  test('실제 createPost가 만든 Post는 같은 입력의 editPost를 변경 없음으로 처리한다', async () => {
    const auth = await createAuthenticatedSession();
    const bodyText = 'intro #nochangetag https://example.com/path?q=1\n둘째 줄';
    const created = await requestCreatePost(
      {
        bodyText,
        contentWarning: 'spoiler',
        sensitiveMedia: false,
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );
    assertNoGraphQLErrors(created);
    await waitForLocalPostCreateWorkflows();
    const before = await storedPostByAuthor(auth.profile.id);
    assert.notEqual(before.currentContentId, null);

    const edited = await requestEditPost(before.id, bodyText, auth.token, {
      contentWarning: 'spoiler',
      sensitiveMedia: false,
    });
    assertNoGraphQLErrors(edited);

    const after = await storedPostByAuthor(auth.profile.id);
    assert.equal(after.currentContentId, before.currentContentId);
    assert.equal(after.lastEditedAt, null);
  });

  test('실제 createPost로 만든 Quote는 hashtag가 있어도 같은 입력의 editPost를 변경 없음으로 처리한다', async () => {
    const auth = await createAuthenticatedSession();
    const sourceAuthor = await createProfile('quote-noop-source-author');
    const source = await createContentfulPost(sourceAuthor.id, { bodyText: 'quote noop source' });
    const bodyText = 'quote body #quotenochangetag';
    const created = await requestCreatePost(
      {
        bodyText,
        repostSourceId: encodeGlobalId('Post', source.id),
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );
    assertNoGraphQLErrors(created);
    await waitForLocalPostCreateWorkflows();
    const before = await storedPostByAuthor(auth.profile.id, source.id);
    assert.notEqual(before.currentContentId, null);

    const edited = await requestEditPost(before.id, bodyText, auth.token);
    assertNoGraphQLErrors(edited);

    const after = await storedPostByAuthor(auth.profile.id, source.id);
    assert.equal(after.currentContentId, before.currentContentId);
    assert.equal(after.lastEditedAt, null);
  });

  test('실제 createPost로 선택한 Mention이 있는 Post는 같은 mentions로 editPost하면 변경 없음으로 처리한다', async () => {
    const auth = await createAuthenticatedSession();
    const mentioned = await createProfile('edit_noop_mention');
    const relativeHandle = `@${mentioned.handle}`;
    const bodyText = `hi ${relativeHandle} #mentionnochangetag`;
    const start = bodyText.indexOf(relativeHandle);
    const mentions = [
      {
        end: start + relativeHandle.length,
        profileId: encodeGlobalId('Profile', mentioned.id),
        start,
      },
    ];
    const created = await requestCreatePost(
      { bodyText, mentions, visibility: PostVisibility.PUBLIC },
      auth.token,
    );
    assertNoGraphQLErrors(created);
    await waitForLocalPostCreateWorkflows();
    const before = await storedPostByAuthor(auth.profile.id);
    assert.notEqual(before.currentContentId, null);

    const edited = await requestEditPost(before.id, bodyText, auth.token, { mentions });
    assertNoGraphQLErrors(edited);

    const after = await storedPostByAuthor(auth.profile.id);
    assert.equal(after.currentContentId, before.currentContentId);
    assert.equal(after.lastEditedAt, null);
  });

  test('editPost keeps Mentions to Profiles in a Block relation in either direction', async () => {
    const auth = await createAuthenticatedSession();
    const blockedByAuthor = await createProfile('edit_blocked_by_author');
    const blockingAuthor = await createProfile('edit_blocking_author');
    await db.insert(ProfileBlocks).values([
      { ownerProfileId: auth.profile.id, targetProfileId: blockedByAuthor.id },
      { ownerProfileId: blockingAuthor.id, targetProfileId: auth.profile.id },
    ]);
    const post = await createContentPost(auth.profile.id, { bodyText: '수정 전 본문' });
    const firstHandle = `@${blockedByAuthor.handle}`;
    const secondHandle = `@${blockingAuthor.handle}`;
    const bodyText = `수정 후 ${firstHandle} ${secondHandle}`;
    const firstStart = bodyText.indexOf(firstHandle);
    const secondStart = bodyText.indexOf(secondHandle);
    const mentions = [
      {
        end: firstStart + firstHandle.length,
        profileId: encodeGlobalId('Profile', blockedByAuthor.id),
        start: firstStart,
      },
      {
        end: secondStart + secondHandle.length,
        profileId: encodeGlobalId('Profile', blockingAuthor.id),
        start: secondStart,
      },
    ];

    const result = await requestEditPost(post.id, bodyText, auth.token, { mentions });
    assertNoGraphQLErrors(result);

    const stored = await db.select().from(Posts).where(eq(Posts.id, post.id)).then(firstOrThrow);
    assert.ok(stored.lastEditedAt);
    const storedMentions = await db
      .select()
      .from(PostMentions)
      .where(eq(PostMentions.postContentId, stored.currentContentId!));
    assert.deepEqual(
      storedMentions.map(({ profileId }) => profileId).sort(),
      [blockedByAuthor.id, blockingAuthor.id].sort(),
    );
  });

  test('Content 삭제는 Source owner에서 commit·effects를 처리하고 재요청은 Tombstone을 유지한다', async () => {
    const auth = await createAuthenticatedSession();
    const replyParent = await createContentPost(auth.profile.id);
    const reply = await createContentPost(auth.profile.id, { replyParentId: replyParent.id });
    const rootPost = await createContentPost(auth.profile.id);
    for (const post of [reply, rootPost]) {
      const result = await requestDeletePost(post.id, auth.token);
      assertNoGraphQLErrors(result);
      const handle = temporalClient.workflow.getHandle(`post-delete-mutation:${post.id}`);
      await handle.result();
      const history = await handle.fetchHistory();
      const activities = (history.events ?? []).flatMap((event) => {
        const type = event.activityTaskScheduledEventAttributes?.activityType?.name;
        return type ? [type] : [];
      });
      assert.equal(activities.filter((type) => type === 'deletePostTransitionActivity').length, 1);
      assert.equal(activities.filter((type) => type === 'sendLocalPostDeleteActivity').length, 1);
      assert.equal(
        activities.filter((type) => type === 'sendLocalPostQuoteRevocationsActivity').length,
        1,
      );
      const cached = await handle.getUpdateHandle('delete').result();
      assert.equal((cached as { ok: boolean }).ok, true);
      const stored = await db.select().from(Posts).where(eq(Posts.id, post.id)).then(firstOrThrow);
      assert.equal(stored.state, PostState.DELETED);
      assert.ok(stored.deletedAt);
      const repeated = await requestDeletePost(post.id, auth.token);
      assertNoGraphQLErrors(repeated);
      await temporalClient.workflow.getHandle(`post-delete-mutation:${post.id}`).result();
      const afterRetry = await db
        .select()
        .from(Posts)
        .where(eq(Posts.id, post.id))
        .then(firstOrThrow);
      assert.equal(afterRetry.state, PostState.DELETED);
      assert.deepEqual(afterRetry.deletedAt, stored.deletedAt);
      assert.equal(afterRetry.currentContentId, stored.currentContentId);
    }
  });

  test('Content 없는 Repost Parent는 replyParentId VALIDATION으로 거부하고 rollback한다', async () => {
    const auth = await createAuthenticatedSession();
    const author = await createProfile('repost-parent-author');
    const source = await createContentPost(author.id);
    const repost = await db
      .insert(Posts)
      .values({
        profileId: author.id,
        repostSourceId: source.id,
        state: PostState.ACTIVE,
        visibility: PostVisibility.UNLISTED,
      })
      .returning()
      .then(firstOrThrow);
    const beforePosts = await db.$count(Posts);
    const beforeContents = await db.$count(PostContents);

    const result = await requestCreatePost(
      {
        bodyText: 'invalid reply',
        replyParentId: encodeGlobalId('Post', repost.id),
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );

    assert.equal(result.errors?.[0]?.extensions?.code, 'VALIDATION');
    assert.equal(result.errors?.[0]?.extensions?.field, 'replyParentId');
    assert.equal(await db.$count(Posts), beforePosts);
    assert.equal(await db.$count(PostContents), beforeContents);
  });

  test('Post가 아닌 concrete global ID는 mutation input에서 거부한다', async () => {
    const auth = await createAuthenticatedSession();

    const result = await requestCreatePost(
      {
        bodyText: 'invalid global id',
        replyParentId: encodeGlobalId('Profile', auth.profile.id),
        visibility: PostVisibility.PUBLIC,
      },
      auth.token,
    );

    assert.ok(result.errors?.[0]);
    assert.equal(await db.$count(Posts), 0);
  });

  test('profileRole context는 사용할 수 없는 actor를 거부하고 Instance 종류를 제한하지 않는다', async () => {
    const parentAuthor = await createProfile('actor-check-parent');
    const parent = await createContentPost(parentAuthor.id);
    const remoteInstance = await createInstance(InstanceKind.ACTIVITYPUB, InstanceState.ACTIVE);
    const unresponsiveLocalInstance = await createInstance(
      InstanceKind.LOCAL,
      InstanceState.UNRESPONSIVE,
    );
    const unavailableActors = await Promise.all([
      createAuthenticatedSession({ activeProfile: false }),
      createAuthenticatedSession({ accountState: AccountState.DISABLED }),
      createAuthenticatedSession({ member: false }),
      createAuthenticatedSession({ profileState: ProfileState.DISABLED }),
    ]);
    const availableActors = await Promise.all([
      createAuthenticatedSession({ instanceId: remoteInstance.id }),
      createAuthenticatedSession({ instanceId: unresponsiveLocalInstance.id }),
    ]);
    const before = await db.$count(Posts);

    for (const token of [undefined, ...unavailableActors.map(({ token }) => token)]) {
      const result = await requestCreatePost(
        {
          bodyText: 'unauthorized reply',
          replyParentId: encodeGlobalId('Post', parent.id),
          visibility: PostVisibility.PUBLIC,
        },
        token,
      );
      assert.equal(result.errors?.[0]?.extensions?.code, 'PERMISSION_DENIED');
    }

    for (const { token } of availableActors) {
      const result = await requestCreatePost(
        {
          bodyText: 'context-validated reply',
          replyParentId: encodeGlobalId('Post', parent.id),
          visibility: PostVisibility.PUBLIC,
        },
        token,
      );
      assertNoGraphQLErrors(result);
    }

    assert.equal(await db.$count(Posts), before + availableActors.length);
  });
  test('일반 Reply와 Reply+Quote는 저장된 직접 Parent를 기존 Post Node로 반환한다', async () => {
    const author = await createProfile('reply-author');
    const parent = await createContentfulPost(author.id);
    const source = await createContentfulPost(author.id);
    const postWithoutParent = await createContentfulPost(author.id);
    const reply = await createContentfulPost(author.id, { replyParentId: parent.id });
    const replyQuote = await createContentfulPost(author.id, {
      replyParentId: parent.id,
      repostSourceId: source.id,
    });

    const withoutParent = await requestPostNode(postWithoutParent.id);
    const visibleReply = await requestPostNode(reply.id);
    const visibleReplyQuote = await requestPostNode(replyQuote.id);

    assertNoGraphQLErrors(withoutParent);
    assertNoGraphQLErrors(visibleReply);
    assertNoGraphQLErrors(visibleReplyQuote);
    assert.deepEqual(withoutParent.data?.node, {
      id: encodeGlobalId('Post', postWithoutParent.id),
      replyParent: null,
    });
    for (const [result, postId] of [
      [visibleReply, reply.id],
      [visibleReplyQuote, replyQuote.id],
    ] as const) {
      assert.deepEqual(result.data?.node, {
        id: encodeGlobalId('Post', postId),
        replyParent: { id: encodeGlobalId('Post', parent.id) },
      });
    }
  });

  test('조회 불가능한 Parent는 직접 Node와 관계에서 숨기고 현재 Reply는 유지한다', async () => {
    const childAuthor = await createProfile('child-author');
    const hiddenAuthor = await createProfile('hidden-author');
    const suspendedAuthor = await createProfile('suspended-author', ProfileState.SUSPENDED);
    const hiddenParent = await createContentfulPost(hiddenAuthor.id, {
      visibility: PostVisibility.DIRECT,
    });
    const tombstoneParent = await createContentfulPost(hiddenAuthor.id, {
      state: PostState.DELETED,
    });
    const suspendedAuthorParent = await createContentfulPost(suspendedAuthor.id);

    for (const parent of [hiddenParent, tombstoneParent, suspendedAuthorParent]) {
      const reply = await createContentfulPost(childAuthor.id, { replyParentId: parent.id });
      const result = await requestPostAndParent(reply.id, parent.id);

      assertNoGraphQLErrors(result);
      assert.deepEqual(result.data, {
        parent: null,
        reply: {
          id: encodeGlobalId('Post', reply.id),
          replyParent: null,
        },
      });
    }
  });

  test('Reply Parent가 없으면 조상 경로는 빈 배열이다', async () => {
    const author = await createProfile('ancestor-empty-author');
    const post = await createContentfulPost(author.id);

    const result = await requestPostAncestors(post.id);

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.node, {
      id: encodeGlobalId('Post', post.id),
      replyAncestors: [],
    });
  });

  test('Reply와 Reply+Quote 조상은 직접 Parent부터 root 방향으로 반환한다', async () => {
    const author = await createProfile('ancestor-order-author');
    const root = await createContentfulPost(author.id);
    const source = await createContentfulPost(author.id);
    const replyQuote = await createContentfulPost(author.id, {
      replyParentId: root.id,
      repostSourceId: source.id,
    });
    const reply = await createContentfulPost(author.id, { replyParentId: replyQuote.id });

    const result = await requestPostAncestors(reply.id);

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.node, {
      id: encodeGlobalId('Post', reply.id),
      replyAncestors: [replyQuote.id, root.id].map((id) => ({
        id: encodeGlobalId('Post', id),
      })),
    });
  });

  test('조상 Quote의 consent 상태에 따라 repostSource를 숨기거나 노출한다', async () => {
    const author = await createProfile('ancestor-quote-consent-author');
    const source = await createContentfulPost(author.id);
    const statuses = [
      null,
      PostQuoteConsentStatus.REVOKED,
      PostQuoteConsentStatus.REJECTED,
      PostQuoteConsentStatus.PENDING,
      PostQuoteConsentStatus.APPROVED,
    ] as const;
    const quotes: Array<{ id: string; status: (typeof statuses)[number] }> = [];
    let replyParentId: string | undefined;

    for (const status of statuses) {
      const quote = await createContentfulPost(author.id, {
        replyParentId,
        repostSourceId: source.id,
      });
      if (status !== null) {
        await db.update(Posts).set({ quoteConsentStatus: status }).where(eq(Posts.id, quote.id));
      }
      quotes.push({ id: quote.id, status });
      replyParentId = quote.id;
    }

    const reply = await createContentfulPost(author.id, { replyParentId });
    const result = await requestPostAncestorsWithSources(reply.id);

    assertNoGraphQLErrors(result);
    assert.deepEqual(
      result.data?.node?.replyAncestors,
      [...quotes].reverse().map(({ id, status }) => ({
        id: encodeGlobalId('Post', id),
        repostSource:
          status === null || status === PostQuoteConsentStatus.APPROVED
            ? { id: encodeGlobalId('Post', source.id) }
            : null,
      })),
    );
  });

  test('조회 불가능한 중간 Parent에서 조상 경로를 중단하고 그 위를 노출하지 않는다', async () => {
    const author = await createProfile('ancestor-boundary-author');
    const root = await createContentfulPost(author.id);
    const boundaries = [
      await createContentfulPost(author.id, {
        replyParentId: root.id,
        visibility: PostVisibility.DIRECT,
      }),
      await createContentfulPost(author.id, {
        replyParentId: root.id,
        state: PostState.DELETED,
      }),
    ];

    for (const boundary of boundaries) {
      const visibleParent = await createContentfulPost(author.id, {
        replyParentId: boundary.id,
      });
      const reply = await createContentfulPost(author.id, {
        replyParentId: visibleParent.id,
      });

      const result = await requestPostAncestors(reply.id);

      assertNoGraphQLErrors(result);
      assert.deepEqual(result.data?.node, {
        id: encodeGlobalId('Post', reply.id),
        replyAncestors: [{ id: encodeGlobalId('Post', visibleParent.id) }],
      });
    }
  });

  test('비정상 cycle에서도 현재 Post와 같은 조상을 반복 노출하지 않는다', async () => {
    const author = await createProfile('ancestor-cycle-author');
    const current = await createContentfulPost(author.id);
    const directParent = await createContentfulPost(author.id);
    const grandparent = await createContentfulPost(author.id);

    await db.update(Posts).set({ replyParentId: directParent.id }).where(eq(Posts.id, current.id));
    await db
      .update(Posts)
      .set({ replyParentId: grandparent.id })
      .where(eq(Posts.id, directParent.id));
    await db.update(Posts).set({ replyParentId: current.id }).where(eq(Posts.id, grandparent.id));

    const result = await requestPostAncestors(current.id);

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.node, {
      id: encodeGlobalId('Post', current.id),
      replyAncestors: [directParent.id, grandparent.id].map((id) => ({
        id: encodeGlobalId('Post', id),
      })),
    });
  });

  test('100단계를 넘는 정상 조상 경로도 임의 절단 없이 반환한다', async () => {
    const author = await createProfile('ancestor-depth-author');
    const root = await createContentfulPost(author.id);
    const pathFromRoot = [root];

    for (let depth = 0; depth < 100; depth += 1) {
      pathFromRoot.push(
        await createContentfulPost(author.id, {
          replyParentId: pathFromRoot.at(-1)!.id,
        }),
      );
    }

    const reply = await createContentfulPost(author.id, {
      replyParentId: pathFromRoot.at(-1)!.id,
    });
    const result = await requestPostAncestors(reply.id);

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.node, {
      id: encodeGlobalId('Post', reply.id),
      replyAncestors: [...pathFromRoot].reverse().map(({ id }) => ({
        id: encodeGlobalId('Post', id),
      })),
    });
  });

  test('직접·간접 Reply와 Reply+Quote descendant를 시간순으로 반환한다', async () => {
    const author = await createProfile('descendant-author');
    const root = await createContentfulPost(author.id);
    const source = await createContentfulPost(author.id);
    const direct = await createContentfulPost(author.id, {
      createdAt: Temporal.Instant.from('2026-07-23T00:00:02Z'),
      id: uuid(20),
      replyParentId: root.id,
    });
    const nested = await createContentfulPost(author.id, {
      createdAt: Temporal.Instant.from('2026-07-23T00:00:03Z'),
      id: uuid(30),
      replyParentId: direct.id,
    });
    const replyQuote = await createContentfulPost(author.id, {
      createdAt: Temporal.Instant.from('2026-07-23T00:00:01Z'),
      id: uuid(10),
      replyParentId: root.id,
      repostSourceId: source.id,
    });
    await createContentfulPost(author.id);

    const result = await requestReplyDescendants(root.id, { first: 10 });

    assertReplyDescendantIds(result, [replyQuote.id, direct.id, nested.id]);
  });

  test('조회 불가능한 Source와 무관하게 Reply+Quote descendant와 자체 Content를 유지한다', async () => {
    const author = await createProfile('unavailable-source-author');
    const root = await createContentfulPost(author.id);
    const source = await createContentfulPost(author.id);
    const replyQuote = await createContentfulPost(author.id, {
      replyParentId: root.id,
      repostSourceId: source.id,
    });
    await db.update(Posts).set({ state: PostState.DELETED }).where(eq(Posts.id, source.id));

    const result = await requestReplyDescendants(root.id, { first: 10 });

    assertReplyDescendantIds(result, [replyQuote.id]);
    assert.deepEqual(result.data?.node?.replyDescendants.edges[0]?.node.content, {
      bodyText: replyQuote.id,
    });
  });

  test('replyCount는 여러 Parent의 직접 eligible Reply만 집계하고 Quote 관계와 분리한다', async () => {
    const author = await createProfile('reply-count-author');
    const remoteAuthor = await createRemoteActorProfile('reply-count-remote-author');
    const disabledAuthor = await createProfile(
      'reply-count-disabled-author',
      ProfileState.DISABLED,
    );
    const suspendedInstance = await createInstance(
      InstanceKind.ACTIVITYPUB,
      InstanceState.SUSPENDED,
    );
    const suspendedAuthor = await createProfile('reply-count-suspended-author', {
      instanceId: suspendedInstance.id,
    });
    const root = await createContentfulPost(author.id);
    const otherRoot = await createContentfulPost(author.id);
    const quoteSource = await createContentfulPost(author.id);
    const direct = await createContentfulPost(author.id, { replyParentId: root.id });
    await createContentfulPost(author.id, { replyParentId: direct.id });
    const replyQuote = await createContentfulPost(author.id, {
      replyParentId: root.id,
      repostSourceId: quoteSource.id,
    });
    const replyToQuote = await createContentfulPost(author.id, { replyParentId: replyQuote.id });
    const pureQuote = await createContentfulPost(author.id, { repostSourceId: root.id });
    await db
      .insert(Posts)
      .values({
        profileId: author.id,
        repostSourceId: root.id,
        state: PostState.ACTIVE,
        visibility: PostVisibility.PUBLIC,
      })
      .returning()
      .then(firstOrThrow);
    const remoteReply = await createContentfulPost(remoteAuthor.id, { replyParentId: root.id });
    const unlinkedRemotePost = await createContentfulPost(remoteAuthor.id);
    const remoteInstance = await db
      .select()
      .from(Instances)
      .where(eq(Instances.id, remoteAuthor.instanceId))
      .then(firstOrThrow);
    const receivedAt = Temporal.Now.instant();
    await db.insert(ActivityPubPosts).values([
      {
        postId: remoteReply.id,
        publishedAt: receivedAt,
        receivedAt,
        uri: `https://${remoteInstance.domain}/notes/${crypto.randomUUID()}`,
      },
      {
        postId: unlinkedRemotePost.id,
        publishedAt: receivedAt,
        receivedAt,
        uri: `https://${remoteInstance.domain}/notes/${crypto.randomUUID()}`,
      },
    ]);
    await createContentfulPost(author.id, {
      replyParentId: otherRoot.id,
      state: PostState.DELETED,
    });
    await createContentfulPost(disabledAuthor.id, { replyParentId: root.id });
    await createContentfulPost(suspendedAuthor.id, { replyParentId: root.id });
    await createContentfulPost(author.id, { replyParentId: otherRoot.id });

    const result = await requestReplyCounts([
      root.id,
      otherRoot.id,
      direct.id,
      replyQuote.id,
      replyToQuote.id,
      pureQuote.id,
    ]);

    assertNoGraphQLErrors(result);
    assert.deepEqual(
      result.data?.nodes.map((node) => ({ id: node?.id, replyCount: node?.replyCount })),
      [
        { id: encodeGlobalId('Post', root.id), replyCount: 3 },
        { id: encodeGlobalId('Post', otherRoot.id), replyCount: 1 },
        { id: encodeGlobalId('Post', direct.id), replyCount: 1 },
        { id: encodeGlobalId('Post', replyQuote.id), replyCount: 1 },
        { id: encodeGlobalId('Post', replyToQuote.id), replyCount: 0 },
        { id: encodeGlobalId('Post', pureQuote.id), replyCount: 0 },
      ],
    );
  });

  test('replyCount는 페이지 크기와 무관하게 전체 direct Reply 수를 반환한다', async () => {
    const author = await createProfile('reply-count-page-author');
    const root = await createContentfulPost(author.id);
    await Promise.all(
      Array.from({ length: 21 }, () => createContentfulPost(author.id, { replyParentId: root.id })),
    );

    const page = await requestReplyDescendants(root.id, { first: 20 });
    const count = await requestReplyCounts([root.id]);

    assertNoGraphQLErrors(page);
    assert.equal(page.data?.node?.replyDescendants.edges.length, 20);
    assert.equal(page.data?.node?.replyDescendants.pageInfo.hasNextPage, true);
    assertNoGraphQLErrors(count);
    assert.equal(count.data?.nodes[0]?.replyCount, 21);
  });

  test('replyCount는 각 direct Reply의 viewer visibility와 block 방향을 적용한다', async () => {
    const viewer = await createAuthenticatedSession();
    const publicAuthor = await createProfile('reply-count-public-author');
    const followedAuthor = await createProfile('reply-count-followed-author');
    const hiddenFollowerAuthor = await createProfile('reply-count-hidden-follower-author');
    const mentionedAuthor = await createProfile('reply-count-mentioned-author');
    const hiddenMentionAuthor = await createProfile('reply-count-hidden-mention-author');
    const viewerBlockedAuthor = await createProfile('reply-count-viewer-blocked-author');
    const authorBlockedViewer = await createProfile('reply-count-author-blocked-viewer');
    const root = await createContentfulPost(publicAuthor.id);
    await createContentfulPost(publicAuthor.id, { replyParentId: root.id });
    await createContentfulPost(followedAuthor.id, {
      replyParentId: root.id,
      visibility: PostVisibility.FOLLOWERS,
    });
    await createContentfulPost(hiddenFollowerAuthor.id, {
      replyParentId: root.id,
      visibility: PostVisibility.FOLLOWERS,
    });
    const mentionedReply = await createContentfulPost(mentionedAuthor.id, {
      replyParentId: root.id,
      visibility: PostVisibility.DIRECT,
    });
    const hiddenMentionReply = await createContentfulPost(hiddenMentionAuthor.id, {
      replyParentId: root.id,
      visibility: PostVisibility.DIRECT,
    });
    assert.ok(mentionedReply.currentContentId);
    assert.ok(hiddenMentionReply.currentContentId);
    await db.insert(PostMentions).values([
      { postContentId: mentionedReply.currentContentId, profileId: viewer.profile.id },
      { postContentId: hiddenMentionReply.currentContentId, profileId: hiddenFollowerAuthor.id },
    ]);
    await db.insert(ProfileFollows).values({
      followeeProfileId: followedAuthor.id,
      followerProfileId: viewer.profile.id,
    });
    await db.insert(ProfileBlocks).values([
      { ownerProfileId: viewer.profile.id, targetProfileId: viewerBlockedAuthor.id },
      { ownerProfileId: authorBlockedViewer.id, targetProfileId: viewer.profile.id },
    ]);
    const outgoingBlockedReply = await createContentfulPost(viewerBlockedAuthor.id, {
      replyParentId: root.id,
    });
    await createContentfulPost(authorBlockedViewer.id, { replyParentId: root.id });

    const [authenticated, anonymous, directlyReadable] = await Promise.all([
      requestReplyCounts([root.id], viewer.token),
      requestReplyCounts([root.id]),
      requestGraphQL<{ node: { id: string } | null }>(
        `query DirectReply($id: ID!) { node(id: $id) { id } }`,
        { id: encodeGlobalId('Post', outgoingBlockedReply.id) },
        viewer.token,
      ),
    ]);

    assertNoGraphQLErrors(authenticated);
    assertNoGraphQLErrors(anonymous);
    assertNoGraphQLErrors(directlyReadable);
    assert.equal(directlyReadable.data?.node?.id, encodeGlobalId('Post', outgoingBlockedReply.id));
    assert.equal(authenticated.data?.nodes[0]?.replyCount, 4);
    assert.equal(anonymous.data?.nodes[0]?.replyCount, 3);
  });

  test('Reply 생성·삭제 응답은 요청 viewer의 직접 Parent에 서버 확정 수치를 반환한다', async () => {
    const author = await createAuthenticatedSession();
    const parentAuthor = await createProfile('reply-count-mutation-parent');
    const parent = await createContentfulPost(parentAuthor.id);
    const created = await requestGraphQL<{
      createPost: { post: { id: string; replyParent: { id: string; replyCount: number } | null } };
    }>(
      `mutation CreateReplyWithCount($input: CreatePostInput!) {
        createPost(input: $input) {
          post { id replyParent { id replyCount } }
        }
      }`,
      {
        input: {
          bodyText: 'counted reply',
          replyParentId: encodeGlobalId('Post', parent.id),
          visibility: PostVisibility.PUBLIC,
        },
      },
      author.token,
    );

    assertNoGraphQLErrors(created);
    const reply = created.data!.createPost.post;
    assert.deepEqual(reply.replyParent, {
      id: encodeGlobalId('Post', parent.id),
      replyCount: 1,
    });

    const deleted = await requestGraphQL<{
      deletePost: { postId: string; replyParent: { id: string; replyCount: number } | null };
    }>(
      `mutation DeleteReplyWithCount($input: DeletePostInput!) {
        deletePost(input: $input) {
          postId
          replyParent { id replyCount }
        }
      }`,
      { input: { id: reply.id } },
      author.token,
    );

    assertNoGraphQLErrors(deleted);
    assert.deepEqual(deleted.data?.deletePost, {
      postId: reply.id,
      replyParent: { id: encodeGlobalId('Post', parent.id), replyCount: 0 },
    });
  });

  test('숨겨진 Parent와 ineligible Parent 아래의 visible descendant를 filter-before-limit으로 유지한다', async () => {
    const rootAuthor = await createProfile('boundary-root-author');
    const hiddenAuthor = await createProfile('boundary-hidden-author');
    const suspendedAuthor = await createProfile(
      'boundary-suspended-author',
      ProfileState.SUSPENDED,
    );
    const visibleAuthor = await createProfile('boundary-visible-author');
    const root = await createContentfulPost(rootAuthor.id);
    const hiddenParent = await createContentfulPost(hiddenAuthor.id, {
      createdAt: Temporal.Instant.from('2026-07-23T00:00:01Z'),
      replyParentId: root.id,
      visibility: PostVisibility.DIRECT,
    });
    const visibleUnderHidden = await createContentfulPost(visibleAuthor.id, {
      createdAt: Temporal.Instant.from('2026-07-23T00:00:02Z'),
      replyParentId: hiddenParent.id,
    });
    const suspendedParent = await createContentfulPost(suspendedAuthor.id, {
      createdAt: Temporal.Instant.from('2026-07-23T00:00:03Z'),
      replyParentId: root.id,
    });
    const visibleUnderSuspended = await createContentfulPost(visibleAuthor.id, {
      createdAt: Temporal.Instant.from('2026-07-23T00:00:04Z'),
      replyParentId: suspendedParent.id,
    });
    const visibleLast = await createContentfulPost(visibleAuthor.id, {
      createdAt: Temporal.Instant.from('2026-07-23T00:00:05Z'),
      replyParentId: root.id,
    });

    const first = await requestReplyDescendants(root.id, { first: 2 });
    assertReplyDescendantIds(first, [visibleUnderHidden.id, visibleUnderSuspended.id]);
    assert.equal(first.data?.node?.replyDescendants.pageInfo.hasNextPage, true);

    const second = await requestReplyDescendants(root.id, {
      after: first.data?.node?.replyDescendants.pageInfo.endCursor,
      first: 2,
    });
    assertReplyDescendantIds(second, [visibleLast.id]);
    assert.equal(second.data?.node?.replyDescendants.pageInfo.hasNextPage, false);
  });

  test('viewer별 Followers visibility를 각 descendant에 독립 적용한다', async () => {
    const viewer = await createAuthenticatedSession();
    const rootAuthor = await createProfile('viewer-root-author');
    const followedAuthor = await createProfile('viewer-followed-author');
    const hiddenAuthor = await createProfile('viewer-hidden-author');
    const root = await createContentfulPost(rootAuthor.id);
    const followedReply = await createContentfulPost(followedAuthor.id, {
      replyParentId: root.id,
      visibility: PostVisibility.FOLLOWERS,
    });
    await createContentfulPost(hiddenAuthor.id, {
      replyParentId: root.id,
      visibility: PostVisibility.FOLLOWERS,
    });
    await db.insert(ProfileFollows).values({
      followeeProfileId: followedAuthor.id,
      followerProfileId: viewer.profile.id,
    });

    const authenticated = await requestReplyDescendants(root.id, { first: 10 }, viewer.token);
    assertReplyDescendantIds(authenticated, [followedReply.id]);

    const anonymous = await requestReplyDescendants(root.id, { first: 10 });
    assertReplyDescendantIds(anonymous, []);
  });

  test('같은 생성 시각을 ID로 안정 정렬하고 양방향 Relay page를 제공한다', async () => {
    const author = await createProfile('pagination-author');
    const root = await createContentfulPost(author.id);
    const createdAt = Temporal.Instant.from('2026-07-23T00:00:00Z');
    const descendants = await Promise.all(
      [10, 20, 30, 40].map((suffix) =>
        createContentfulPost(author.id, {
          createdAt,
          id: uuid(suffix),
          replyParentId: root.id,
        }),
      ),
    );

    const first = await requestReplyDescendants(root.id, { first: 2 });
    assertReplyDescendantIds(
      first,
      descendants.slice(0, 2).map(({ id }) => id),
    );
    const firstConnection = first.data?.node?.replyDescendants;
    assert.ok(firstConnection);
    assert.equal(firstConnection.pageInfo.hasNextPage, true);
    assert.equal(firstConnection.pageInfo.hasPreviousPage, false);
    assert.notEqual(firstConnection.pageInfo.endCursor, descendants[1]?.id);
    assert.doesNotMatch(firstConnection.pageInfo.endCursor ?? '', /2026-07-23/);

    const second = await requestReplyDescendants(root.id, {
      after: firstConnection.pageInfo.endCursor,
      first: 2,
    });
    assertReplyDescendantIds(
      second,
      descendants.slice(2).map(({ id }) => id),
    );
    const secondConnection = second.data?.node?.replyDescendants;
    assert.ok(secondConnection);
    assert.equal(secondConnection.pageInfo.hasNextPage, false);
    assert.equal(secondConnection.pageInfo.hasPreviousPage, true);

    const backward = await requestReplyDescendants(root.id, {
      before: secondConnection.pageInfo.startCursor,
      last: 2,
    });
    assertReplyDescendantIds(
      backward,
      descendants.slice(0, 2).map(({ id }) => id),
    );
    assert.equal(backward.data?.node?.replyDescendants.pageInfo.hasNextPage, true);
    assert.equal(backward.data?.node?.replyDescendants.pageInfo.hasPreviousPage, false);

    const invalid = await requestReplyDescendants(root.id, { after: 'not+a+cursor', first: 1 });
    assert.equal(invalid.errors?.[0]?.message, 'Invalid Reply Descendant cursor');
  });

  test('비정상 cycle에서도 root를 descendant로 반복하지 않고 유한하게 종료한다', async () => {
    const author = await createProfile('cycle-author');
    const root = await createContentfulPost(author.id);
    const first = await createContentfulPost(author.id, { replyParentId: root.id });
    const second = await createContentfulPost(author.id, { replyParentId: first.id });
    await db.update(Posts).set({ replyParentId: second.id }).where(eq(Posts.id, root.id));

    const result = await requestReplyDescendants(root.id, { first: 10 });

    assertReplyDescendantIds(result, [first.id, second.id]);
  });

  test('Post.contentRevisions는 PUBLIC Post의 revision을 최신순으로 익명 viewer에게 반환한다', async () => {
    const author = await createAuthenticatedSession({ profileHandle: 'revision_public_author' });
    const { post } = await createRevisionHistory(author.profile.id, {
      documents: ['v1', 'v2', 'v3'].map((text) => postContentDocumentFromText(text)),
    });

    const result = await requestContentRevisions(post.id, { first: 10 });
    assertNoGraphQLErrors(result);
    assert.deepEqual(revisionBodyTexts(result), ['v3', 'v2', 'v1']);
    assert.equal(result.data?.node?.contentRevisions.pageInfo.hasNextPage, false);
  });

  test('FOLLOWERS, DIRECT, 차단, 삭제, 비팔로워 Post의 revision은 Post와 함께 숨긴다', async () => {
    const author = await createAuthenticatedSession({ profileHandle: 'revision_denied_author' });
    const stranger = await createAuthenticatedSession({
      profileHandle: 'revision_denied_stranger',
    });
    const blockedViewer = await createAuthenticatedSession({
      profileHandle: 'revision_denied_blocked',
    });
    const scenarios: Array<{
      block?: boolean;
      deleted?: boolean;
      name: string;
      token?: string;
      visibility: PostVisibility;
    }> = [
      { name: '익명 FOLLOWERS', visibility: PostVisibility.FOLLOWERS },
      { name: '비팔로워 FOLLOWERS', token: stranger.token, visibility: PostVisibility.FOLLOWERS },
      { name: '익명 DIRECT', visibility: PostVisibility.DIRECT },
      {
        block: true,
        name: '요청자를 차단한 작성자의 PUBLIC',
        token: blockedViewer.token,
        visibility: PostVisibility.PUBLIC,
      },
      { deleted: true, name: '삭제된 PUBLIC', visibility: PostVisibility.PUBLIC },
    ];

    for (const scenario of scenarios) {
      const { post, revisions } = await createRevisionHistory(author.profile.id, {
        documents: ['old', 'current'].map((text) => postContentDocumentFromText(text)),
        visibility: scenario.visibility,
      });
      if (scenario.block) {
        await db.insert(ProfileBlocks).values({
          ownerProfileId: author.profile.id,
          targetProfileId: blockedViewer.profile.id,
        });
      }
      if (scenario.deleted) {
        await db.update(Posts).set({ state: PostState.DELETED }).where(eq(Posts.id, post.id));
      }

      const connection = await requestContentRevisions(post.id, { first: 10 }, scenario.token);
      assert.equal(connection.data?.node, null, scenario.name);
      for (const revision of revisions) {
        const node = await requestRevisionNode(
          encodeGlobalId('PostContent', revision.id),
          scenario.token,
        );
        assert.equal(node.data?.node, null, `${scenario.name} 과거 revision`);
      }
    }
  });

  test('DIRECT 수신자는 현재 Content에서 Mention이 사라지면 과거 revision도 읽을 수 없다', async () => {
    const author = await createAuthenticatedSession({ profileHandle: 'revision_direct_author' });
    const recipient = await createAuthenticatedSession({
      profileHandle: 'revision_direct_recipient',
    });
    const publicSource = await createContentfulPost(author.profile.id, {
      bodyText: 'public source',
    });
    const recipientHandle = `@${recipient.profile.handle}`;
    const bodyText = `private ${recipientHandle}`;
    const recipientStart = bodyText.indexOf(recipientHandle);
    const created = await requestCreatePost(
      {
        bodyText,
        mentions: [
          {
            end: recipientStart + recipientHandle.length,
            profileId: encodeGlobalId('Profile', recipient.profile.id),
            start: recipientStart,
          },
        ],
        repostSourceId: encodeGlobalId('Post', publicSource.id),
        visibility: PostVisibility.DIRECT,
      },
      author.token,
    );
    assertNoGraphQLErrors(created);
    const post = await storedPostByAuthor(author.profile.id, publicSource.id);

    const beforeEdit = await requestContentRevisions(post.id, { first: 10 }, recipient.token);
    assertNoGraphQLErrors(beforeEdit);
    assert.deepEqual(revisionBodyTexts(beforeEdit), [bodyText]);

    const edited = await requestEditPost(post.id, '멘션 없는 수정', author.token);
    assertNoGraphQLErrors(edited);

    const authorView = await requestContentRevisions(post.id, { first: 10 }, author.token);
    assertNoGraphQLErrors(authorView);
    assert.deepEqual(revisionBodyTexts(authorView), ['멘션 없는 수정', bodyText]);
    const oldRevisionId = authorView.data?.node?.contentRevisions.edges[1]?.node?.id;
    assert.ok(oldRevisionId);

    const recipientView = await requestContentRevisions(post.id, { first: 10 }, recipient.token);
    assert.equal(recipientView.data?.node, null);
    const recipientOldNode = await requestRevisionNode(oldRevisionId, recipient.token);
    assert.equal(recipientOldNode.data?.node, null);
  });

  test('Post.contentRevisions는 Post 직접 조회, content, PostContent node와 같은 차단 방향을 따른다', async () => {
    const scenarios: Array<{
      authorBlocksViewer?: boolean;
      follows?: boolean;
      name: string;
      viewerBlocksAuthor?: boolean;
      visibility: PostVisibility;
      visible: boolean;
    }> = [
      {
        name: '요청자만 작성자를 차단한 PUBLIC',
        viewerBlocksAuthor: true,
        visibility: PostVisibility.PUBLIC,
        visible: true,
      },
      {
        name: '요청자만 작성자를 차단한 UNLISTED',
        viewerBlocksAuthor: true,
        visibility: PostVisibility.UNLISTED,
        visible: true,
      },
      {
        authorBlocksViewer: true,
        name: '작성자만 요청자를 차단한 PUBLIC',
        visibility: PostVisibility.PUBLIC,
        visible: false,
      },
      {
        authorBlocksViewer: true,
        name: '서로 차단한 PUBLIC',
        viewerBlocksAuthor: true,
        visibility: PostVisibility.PUBLIC,
        visible: false,
      },
      {
        follows: true,
        name: '팔로우 중 차단 없는 FOLLOWERS',
        visibility: PostVisibility.FOLLOWERS,
        visible: true,
      },
      {
        follows: true,
        name: '팔로우 중 요청자가 작성자를 차단한 FOLLOWERS',
        viewerBlocksAuthor: true,
        visibility: PostVisibility.FOLLOWERS,
        visible: false,
      },
    ];

    for (const [index, scenario] of scenarios.entries()) {
      const author = await createAuthenticatedSession({
        profileHandle: `revision_block_author_${index}`,
      });
      const viewer = await createAuthenticatedSession({
        profileHandle: `revision_block_viewer_${index}`,
      });
      const { post, revisions } = await createRevisionHistory(author.profile.id, {
        documents: ['old', 'current'].map((text) => postContentDocumentFromText(text)),
        visibility: scenario.visibility,
      });
      if (scenario.follows) {
        await db.insert(ProfileFollows).values({
          followerProfileId: viewer.profile.id,
          followeeProfileId: author.profile.id,
        });
      }
      if (scenario.viewerBlocksAuthor) {
        await db.insert(ProfileBlocks).values({
          ownerProfileId: viewer.profile.id,
          targetProfileId: author.profile.id,
        });
      }
      if (scenario.authorBlocksViewer) {
        await db.insert(ProfileBlocks).values({
          ownerProfileId: author.profile.id,
          targetProfileId: viewer.profile.id,
        });
      }

      const result = await requestRevisionAccessSurfaces(post.id, revisions[0]!.id, viewer.token);
      assertNoGraphQLErrors(result);
      const postNode = result.data?.post ?? null;
      assert.deepEqual(
        {
          content: postNode?.content != null,
          oldRevisionNode: result.data?.oldRevision != null,
          post: postNode !== null,
          revisionCount: postNode?.contentRevisions.edges.length ?? 0,
        },
        scenario.visible
          ? { content: true, oldRevisionNode: true, post: true, revisionCount: 2 }
          : { content: false, oldRevisionNode: false, post: false, revisionCount: 0 },
        scenario.name,
      );
    }
  });

  test('revision이 없는 Repost는 Post는 유지하고 빈 connection을 반환한다', async () => {
    const author = await createAuthenticatedSession({ profileHandle: 'revision_repost_author' });
    const source = await createContentfulPost(author.profile.id, { bodyText: 'repost source' });
    const repost = await db
      .insert(Posts)
      .values({
        profileId: author.profile.id,
        repostSourceId: source.id,
        state: PostState.ACTIVE,
        visibility: PostVisibility.PUBLIC,
      })
      .returning()
      .then(firstOrThrow);

    const result = await requestContentRevisions(repost.id, { first: 10 });
    assertNoGraphQLErrors(result);
    assert.equal(result.data?.node?.contentRevisions.edges.length, 0);
    assert.equal(result.data?.node?.contentRevisions.pageInfo.hasNextPage, false);
  });

  test('Post.contentRevisions는 최신순 cursor 페이지를 안정적으로 나누고 새 revision이 생겨도 cursor 뒤 항목을 유지한다', async () => {
    const author = await createAuthenticatedSession({ profileHandle: 'revision_page_author' });
    const { post } = await createRevisionHistory(author.profile.id, {
      documents: ['r1', 'r2', 'r3', 'r4'].map((text) => postContentDocumentFromText(text)),
    });

    const first = await requestContentRevisions(post.id, { first: 2 });
    assertNoGraphQLErrors(first);
    assert.deepEqual(revisionBodyTexts(first), ['r4', 'r3']);
    const firstConnection = first.data?.node?.contentRevisions;
    assert.ok(firstConnection);
    assert.equal(firstConnection.pageInfo.hasNextPage, true);
    assert.equal(firstConnection.pageInfo.hasPreviousPage, false);
    const firstEnd = firstConnection.pageInfo.endCursor;
    assert.ok(firstEnd);

    await db.insert(PostContents).values({
      createdAt: Temporal.Instant.from('2026-07-01T00:00:10Z'),
      document: postContentDocumentFromText('r5'),
      postId: post.id,
    });

    const second = await requestContentRevisions(post.id, { after: firstEnd, first: 2 });
    assertNoGraphQLErrors(second);
    assert.deepEqual(revisionBodyTexts(second), ['r2', 'r1']);
    const secondConnection = second.data?.node?.contentRevisions;
    assert.ok(secondConnection);
    assert.equal(secondConnection.pageInfo.hasNextPage, false);
    assert.equal(secondConnection.pageInfo.hasPreviousPage, true);

    const backward = await requestContentRevisions(post.id, {
      before: secondConnection.pageInfo.startCursor,
      last: 2,
    });
    assertNoGraphQLErrors(backward);
    assert.deepEqual(revisionBodyTexts(backward), ['r4', 'r3']);
    assert.equal(backward.data?.node?.contentRevisions.pageInfo.hasNextPage, true);

    const invalid = await requestContentRevisions(post.id, { after: 'not+a+cursor', first: 1 });
    assert.equal(invalid.errors?.[0]?.message, 'Invalid Post Content Revision cursor');
  });

  test('Post.contentRevisions는 이 Post의 revision이 아니거나 볼 수 없거나 정규 형식이 아닌 cursor를 거부한다', async () => {
    const author = await createAuthenticatedSession({ profileHandle: 'revision_cursor_author' });
    const documents = ['old', 'current'].map((text) => postContentDocumentFromText(text));
    const { post } = await createRevisionHistory(author.profile.id, { documents });
    const other = await createRevisionHistory(author.profile.id, { documents });
    const hidden = await createRevisionHistory(author.profile.id, {
      documents,
      visibility: PostVisibility.FOLLOWERS,
    });
    const encode = (id: string) => Buffer.from(id).toString('base64url');
    const cursors = [
      encode(other.revisions[0]!.id),
      encode(hidden.revisions[0]!.id),
      encode(uuid(9999)),
      `${encode(post.id)}=`,
    ];

    for (const cursor of cursors) {
      for (const variables of [
        { after: cursor, first: 10 },
        { before: cursor, last: 10 },
      ]) {
        const result = await requestContentRevisions(post.id, variables);
        assert.equal(result.errors?.[0]?.message, 'Invalid Post Content Revision cursor', cursor);
      }
    }
  });

  test('Media 하나가 불완전한 revision은 그 edge의 node만 null로 두고 나머지 revision은 유지한다', async () => {
    const author = await createAuthenticatedSession({ profileHandle: 'revision_media_author' });
    const media = await createReadyMedia(author.account.id, author.profile.id);
    const { post } = await createRevisionHistory(author.profile.id, {
      documents: [
        postContentDocumentFromText('first'),
        postContentDocumentFromTextAndMedia('second', [{ mediaId: media.id }]),
        postContentDocumentFromText('third'),
      ],
    });
    await db
      .update(Media)
      .set({ mediaType: null, readyAt: null, state: MediaState.UPLOADING, url: null })
      .where(eq(Media.id, media.id));

    const result = await requestContentRevisions(
      post.id,
      { first: 10 },
      author.token,
      'id bodyText media { id }',
    );
    assert.deepEqual(revisionBodyTexts(result), ['third', null, 'first']);
    assert.equal(result.data?.node?.contentRevisions.pageInfo.hasNextPage, false);
    const errors = result.errors ?? [];
    assert.ok(errors.length > 0, 'Media 오류가 해당 edge에 보고되어야 한다');
    assert.ok(
      errors.every((error) =>
        error.path?.join('.').startsWith('node.contentRevisions.edges.1.node'),
      ),
      JSON.stringify(errors),
    );
  });
});

const revisionHistoryBase = Temporal.Instant.from('2026-07-01T00:00:00Z');

const createRevisionHistory = async (
  profileId: string,
  {
    documents,
    visibility = PostVisibility.PUBLIC,
  }: {
    documents: Array<ReturnType<typeof postContentDocumentFromText>>;
    visibility?: PostVisibility;
  },
) => {
  const post = await db
    .insert(Posts)
    .values({ profileId, state: PostState.ACTIVE, visibility })
    .returning()
    .then(firstOrThrow);
  const revisions: Array<typeof PostContents.$inferSelect> = [];
  for (const [index, document] of documents.entries()) {
    const revision = await db
      .insert(PostContents)
      .values({
        createdAt: revisionHistoryBase.add({ seconds: index }),
        document,
        postId: post.id,
      })
      .returning()
      .then(firstOrThrow);
    revisions.push(revision);
  }
  await db
    .update(Posts)
    .set({ currentContentId: revisions.at(-1)?.id ?? null })
    .where(eq(Posts.id, post.id));
  return { post, revisions };
};

type PostContentRevisionConnection = {
  edges: Array<{ cursor: string; node: { bodyText: string; id: string } | null }>;
  pageInfo: {
    endCursor: string | null;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    startCursor: string | null;
  };
};

const requestContentRevisions = (
  postId: string,
  variables: {
    after?: string | null;
    before?: string | null;
    first?: number | null;
    last?: number | null;
  },
  token?: string,
  selection = 'id bodyText',
) =>
  requestGraphQL<{ node: { contentRevisions: PostContentRevisionConnection } | null }>(
    `query PostContentRevisions(
      $postId: ID!
      $first: Int
      $after: String
      $last: Int
      $before: String
    ) {
      node(id: $postId) {
        ... on Post {
          contentRevisions(first: $first, after: $after, last: $last, before: $before) {
            edges { cursor node { ${selection} } }
            pageInfo { endCursor hasNextPage hasPreviousPage startCursor }
          }
        }
      }
    }`,
    { postId: encodeGlobalId('Post', postId), ...variables },
    token,
  );

const requestRevisionNode = (globalId: string, token?: string) =>
  requestGraphQL<{ node: { id: string } | null }>(
    `query PostContentRevisionNode($id: ID!) {
      node(id: $id) { ... on PostContent { id } }
    }`,
    { id: globalId },
    token,
  );

const requestRevisionAccessSurfaces = (postId: string, oldRevisionId: string, token: string) =>
  requestGraphQL<{
    oldRevision: { id: string } | null;
    post: {
      content: { id: string } | null;
      contentRevisions: { edges: Array<{ node: { id: string } | null }> };
    } | null;
  }>(
    `query PostRevisionAccessSurfaces($postId: ID!, $oldRevisionId: ID!) {
      post: node(id: $postId) {
        ... on Post {
          content { id }
          contentRevisions(first: 10) { edges { node { id } } }
        }
      }
      oldRevision: node(id: $oldRevisionId) { ... on PostContent { id } }
    }`,
    {
      oldRevisionId: encodeGlobalId('PostContent', oldRevisionId),
      postId: encodeGlobalId('Post', postId),
    },
    token,
  );

const revisionBodyTexts = (
  result: GraphQLResult<{ node: { contentRevisions: PostContentRevisionConnection } | null }>,
) => result.data?.node?.contentRevisions.edges.map((edge) => edge.node?.bodyText ?? null);

type PostNode = {
  id: string;
  replyParent: { id: string } | null;
};

type PostReplyCountNode = {
  id: string;
  replyCount: number | null;
};

type CreatePostNode = {
  __typename: 'Post';
  id: string;
  state: PostState;
  visibility: PostVisibility;
};

type PostContentNode = {
  content: {
    bodyText: string;
    contentWarning: string | null;
    document: unknown;
    media: Array<{
      altText: string | null;
      id: string;
      mediaType: string | null;
      url: string;
    }>;
    mentionedProfiles: Array<{
      displayName: string;
      id: string;
      relativeHandle: string;
    }>;
  };
};

type IssueMediaUploadUrlData = {
  issueMediaUploadUrl: {
    media: { id: string; state: string };
    uploadUrl: string;
  };
};

type CompleteMediaUploadData = {
  completeMediaUpload: {
    media: { id: string; state: string };
  };
};

type DeletePostNode = {
  postId: string;
};

type PostAncestorsNode = {
  id: string;
  replyAncestors: Array<{ id: string }>;
};

type PostAncestorsWithSourcesNode = {
  id: string;
  replyAncestors: Array<{
    id: string;
    repostSource: { id: string } | null;
  }>;
};

type GraphQLResult<TData> = {
  data?: TData | null;
  errors?: Array<{
    extensions?: { code?: string; field?: string };
    message: string;
    path?: ReadonlyArray<string | number>;
  }>;
};

type ReplyDescendantConnection = {
  edges: Array<{
    cursor: string;
    node: { content: { bodyText: string } | null; id: string };
  }>;
  pageInfo: {
    endCursor: string | null;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    startCursor: string | null;
  };
};

const requestPostNode = (postId: string) =>
  requestGraphQL<{ node: PostNode | null }>(
    `query PostReplyParent($postId: ID!) {
      node(id: $postId) {
        ... on Post { id replyParent { id } }
      }
    }`,
    { postId: encodeGlobalId('Post', postId) },
  );

const requestReplyCounts = (postIds: string[], token?: string) =>
  requestGraphQL<{ nodes: Array<PostReplyCountNode | null> }>(
    `query PostReplyCounts($postIds: [ID!]!) {
      nodes(ids: $postIds) {
        ... on Post { id replyCount }
      }
    }`,
    { postIds: postIds.map((id) => encodeGlobalId('Post', id)) },
    token,
  );

const requestPostContent = (postId: string, token?: string) =>
  requestGraphQL<{ node: PostContentNode | null }>(
    `query PostMediaContent($postId: ID!) {
      node(id: $postId) {
        ... on Post {
          content {
            bodyText
            contentWarning
            document
            media { altText id mediaType url }
            mentionedProfiles { displayName id relativeHandle }
          }
        }
      }
    }`,
    { postId },
    token,
  );

const requestPostMediaFilter = (postId: string, token?: string) =>
  requestGraphQL<{
    node: {
      content: {
        media: Array<{ aiProhibitFilterApplied: boolean | null }> | null;
      } | null;
    } | null;
  }>(
    `query PostMediaFilter($postId: ID!) {
      node(id: $postId) {
        ... on Post { content { media { aiProhibitFilterApplied } } }
      }
    }`,
    { postId },
    token,
  );

const requestPostContentLinkPreview = (postId: string, token?: string) =>
  requestGraphQL<{
    node: {
      content: {
        linkPreview: {
          description: string | null;
          imageUrl: string | null;
          imageWidth: number | null;
          imageHeight: number | null;
          title: string;
          url: string;
        } | null;
      } | null;
    } | null;
  }>(
    `query PostContentLinkPreview($postId: ID!) {
      node(id: $postId) {
        ... on Post {
          content { linkPreview { description imageHeight imageUrl imageWidth title url } }
        }
      }
    }`,
    { postId },
    token,
  );

const documentWithMentions = (profiles: readonly { id: string; handle: string }[]) => {
  let bodyText = '';
  const mentions = profiles.map(({ handle, id }) => {
    bodyText += `${bodyText.length > 0 ? ' ' : ''}@${handle}`;
    const relativeHandle = `@${handle}`;
    return {
      end: bodyText.length,
      handle: relativeHandle,
      profileId: id,
      relativeHandle,
      start: bodyText.length - relativeHandle.length,
    };
  });
  return postContentDocumentFromTextAndMedia(bodyText, [], false, null, mentions);
};

const postContentDocumentWithLinks = (urls: readonly string[], mediaId?: string) =>
  canonicalizePostContentDocument({
    version: 1,
    summary: null,
    body: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: urls.map((url, index) => ({
            type: 'text',
            text: `link ${index}`,
            marks: [{ type: 'link', attrs: { href: url } }],
          })),
        },
        ...(mediaId ? [{ type: 'media', attrs: { mediaId } }] : []),
      ],
    },
  });

const requestPostContents = (postIds: string[]) =>
  requestGraphQL<{ nodes: Array<PostContentNode | null> }>(
    `query PostMediaContents($postIds: [ID!]!) {
      nodes(ids: $postIds) {
        ... on Post {
          content {
            bodyText
            document
            media { altText id mediaType url }
            mentionedProfiles { displayName id relativeHandle }
          }
        }
      }
    }`,
    { postIds },
  );

const requestMediaNode = (mediaId: string, token?: string) =>
  requestGraphQL<{
    node: {
      altText: string | null;
      id: string;
      mediaType: string | null;
      url: string | null;
    } | null;
  }>(
    `query MediaNode($mediaId: ID!) {
      node(id: $mediaId) {
        ... on Media { altText id mediaType url }
      }
    }`,
    { mediaId: encodeGlobalId('Media', mediaId) },
    token,
  );

const requestIssueMediaUploadUrl = (token?: string) =>
  requestGraphQL<IssueMediaUploadUrlData>(
    `mutation PostIntegrationIssueMediaUploadUrl {
      issueMediaUploadUrl { media { id state } uploadUrl }
    }`,
    {},
    token,
  );

const requestCompleteMediaUpload = (id: string, token?: string) =>
  requestGraphQL<CompleteMediaUploadData>(
    `mutation PostIntegrationCompleteMediaUpload($input: CompleteMediaUploadInput!) {
      completeMediaUpload(input: $input) { media { id state } }
    }`,
    { input: { id } },
    token,
  );

const requestPostAndParent = (postId: string, parentId: string) =>
  requestGraphQL<{ parent: { id: string } | null; reply: PostNode | null }>(
    `query PostReplyParentBoundary($postId: ID!, $parentId: ID!) {
      reply: node(id: $postId) {
        ... on Post { id replyParent { id } }
      }
      parent: node(id: $parentId) {
        ... on Post { id }
      }
    }`,
    {
      parentId: encodeGlobalId('Post', parentId),
      postId: encodeGlobalId('Post', postId),
    },
  );

const requestPostAncestors = (postId: string) =>
  requestGraphQL<{ node: PostAncestorsNode | null }>(
    `query PostReplyAncestors($postId: ID!) {
      node(id: $postId) {
        ... on Post { id replyAncestors { id } }
      }
    }`,
    { postId: encodeGlobalId('Post', postId) },
  );

const requestPostAncestorsWithSources = (postId: string) =>
  requestGraphQL<{ node: PostAncestorsWithSourcesNode | null }>(
    `query PostReplyAncestorsWithSources($postId: ID!) {
      node(id: $postId) {
        ... on Post { id replyAncestors { id repostSource { id } } }
      }
    }`,
    { postId: encodeGlobalId('Post', postId) },
  );

const requestReplyDescendants = (
  postId: string,
  variables: {
    after?: string | null;
    before?: string | null;
    first?: number | null;
    last?: number | null;
  },
  token?: string,
) =>
  requestGraphQL<{ node: { replyDescendants: ReplyDescendantConnection } | null }>(
    `query PostReplyDescendants(
      $postId: ID!
      $first: Int
      $after: String
      $last: Int
      $before: String
    ) {
      node(id: $postId) {
        ... on Post {
          replyDescendants(first: $first, after: $after, last: $last, before: $before) {
            edges { cursor node { id content { bodyText } } }
            pageInfo { endCursor hasNextPage hasPreviousPage startCursor }
          }
        }
      }
    }`,
    { postId: encodeGlobalId('Post', postId), ...variables },
    token,
  );

const requestGraphQL = async <TData>(
  query: string,
  variables: Record<string, unknown>,
  token?: string,
  requestApp: Hono<Env> = app,
): Promise<GraphQLResult<TData>> => {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (token) {
    headers.set('authorization', `Bearer ${token}`);
  }
  const response = await requestApp.request('/graphql', {
    body: JSON.stringify({ query, variables }),
    headers,
    method: 'POST',
  });
  assert.equal(response.status, 200);
  return (await response.json()) as GraphQLResult<TData>;
};

const requestCreatePost = (
  input: {
    admissionId?: string;
    bodyText: string;
    contentWarning?: string | null;
    media?: Array<{ altText: string | null; mediaId: string }>;
    mentions?: Array<{ end: number; profileId: string; start: number }>;
    actorProfileId?: string;
    replyParentId?: string;
    repostSourceId?: string;
    sensitiveMedia?: boolean;
    visibility: PostVisibility;
  },
  token?: string,
) =>
  requestGraphQL<{
    createPost: { post: CreatePostNode };
  }>(
    `mutation CreatePost($input: CreatePostInput!) {
      createPost(input: $input) {
        post { __typename id state visibility }
      }
    }`,
    {
      input: input.repostSourceId
        ? { admissionId: `${Date.now()}:${crypto.randomUUID()}`, ...input }
        : input,
    },
    token,
  );

const requestDeletePost = (postId: string, token?: string) =>
  requestGraphQL<{ deletePost: DeletePostNode }>(
    `mutation DeletePost($input: DeletePostInput!) {
      deletePost(input: $input) { postId }
    }`,
    { input: { id: encodeGlobalId('Post', postId) } },
    token,
  );

const requestEditPost = (
  postId: string,
  bodyText: string,
  token?: string,
  overrides: {
    contentWarning?: string | null;
    mentions?: Array<{ end: number; profileId: string; start: number }>;
    sensitiveMedia?: boolean;
  } = {},
) =>
  requestGraphQL<{ editPost: { post: { id: string } } }>(
    `mutation EditPost($input: EditPostInput!) {
      editPost(input: $input) { post { id } }
    }`,
    {
      input: {
        bodyText,
        id: encodeGlobalId('Post', postId),
        media: [],
        sensitiveMedia: false,
        ...overrides,
      },
    },
    token,
  );

const storedPostByAuthor = (profileId: string, repostSourceId?: string) =>
  db
    .select()
    .from(Posts)
    .where(
      and(
        eq(Posts.profileId, profileId),
        repostSourceId ? eq(Posts.repostSourceId, repostSourceId) : undefined,
      ),
    )
    .then(firstOrThrow);

const assertNoGraphQLErrors = (result: GraphQLResult<unknown>) => {
  assert.equal(result.errors, undefined, JSON.stringify(result.errors));
};

const assertReplyDescendantIds = (
  result: GraphQLResult<{ node: { replyDescendants: ReplyDescendantConnection } | null }>,
  expected: string[],
) => {
  assertNoGraphQLErrors(result);
  assert.deepEqual(
    result.data?.node?.replyDescendants.edges.map(({ node }) => node.id),
    expected.map((id) => encodeGlobalId('Post', id)),
  );
};

const createInstance = (kind: InstanceKind, state: InstanceState) => {
  const suffix = crypto.randomUUID();
  return db
    .insert(Instances)
    .values({ domain: `${kind.toLowerCase()}-${suffix}.example`, kind, state })
    .returning()
    .then(firstOrThrow);
};

const createRemoteActorProfile = async (handle: string) => {
  const instance = await createInstance(InstanceKind.ACTIVITYPUB, InstanceState.ACTIVE);
  const profile = await createProfile(handle, { instanceId: instance.id });
  const actorUri = `https://${instance.domain}/users/${handle}`;
  await db.insert(ActivityPubActors).values({
    inboxUri: `${actorUri}/inbox`,
    profileId: profile.id,
    type: ActivityPubActorType.PERSON,
    uri: actorUri,
  });
  return profile;
};

const createProfile = (
  handle: string,
  optionsOrState:
    | ProfileState
    | { instanceId?: string; state?: ProfileState } = ProfileState.ACTIVE,
) => {
  const { instanceId = localInstanceId, state } =
    typeof optionsOrState === 'string' ? { state: optionsOrState as ProfileState } : optionsOrState;

  return db
    .insert(Profiles)
    .values({
      displayName: handle,
      followPolicy: ProfileFollowPolicy.OPEN,
      handle,
      instanceId,
      normalizedHandle: normalizeHandle(handle),
      state: state ?? ProfileState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
};

const createReadyMedia = (accountId: string, profileId: string) => {
  const id = crypto.randomUUID();

  return db
    .insert(Media)
    .values({
      accountId,
      mediaType: 'image/webp',
      profileId,
      readyAt: Temporal.Now.instant(),
      source: MediaSource.LOCAL,
      state: MediaState.READY,
      storageReference: `u_${id}`,
      uploadExpiresAt: Temporal.Now.instant().add({ minutes: 5 }),
      url: `https://media.example/${id}.webp`,
    })
    .returning()
    .then(firstOrThrow);
};

const createUploadingMedia = (accountId: string, profileId: string) =>
  db
    .insert(Media)
    .values({
      accountId,
      profileId,
      source: MediaSource.LOCAL,
      state: MediaState.UPLOADING,
      storageReference: `u_${crypto.randomUUID()}`,
      uploadExpiresAt: Temporal.Now.instant().add({ minutes: 5 }),
    })
    .returning()
    .then(firstOrThrow);

const createContentfulPost = async (
  profileId: string,
  {
    bodyText,
    createdAt,
    id,
    mediaIds,
    replyParentId,
    repostSourceId,
    state = PostState.ACTIVE,
    visibility = PostVisibility.PUBLIC,
  }: {
    bodyText?: string;
    createdAt?: Temporal.Instant;
    id?: string;
    mediaIds?: string[];
    replyParentId?: string;
    repostSourceId?: string;
    state?: PostState;
    visibility?: PostVisibility;
  } = {},
) => {
  const post = await db
    .insert(Posts)
    .values({ createdAt, id, profileId, replyParentId, repostSourceId, state, visibility })
    .returning()
    .then(firstOrThrow);
  const content = await db
    .insert(PostContents)
    .values({
      document: mediaIds
        ? postContentDocumentFromTextAndMedia(
            bodyText ?? '',
            mediaIds.map((mediaId) => ({ mediaId })),
          )
        : postContentDocumentFromText(bodyText ?? post.id),
      postId: post.id,
    })
    .returning()
    .then(firstOrThrow);
  return db
    .update(Posts)
    .set({ currentContentId: content.id })
    .where(eq(Posts.id, post.id))
    .returning()
    .then(firstOrThrow);
};

const createContentPost = createContentfulPost;

const createAuthenticatedSession = async ({
  accountState = AccountState.ACTIVE,
  activeProfile = true,
  instanceId = localInstanceId,
  member = true,
  profileHandle,
  profileState = ProfileState.ACTIVE,
}: {
  accountState?: AccountState;
  activeProfile?: boolean;
  instanceId?: string;
  member?: boolean;
  profileHandle?: string;
  profileState?: ProfileState;
} = {}) => {
  const suffix = crypto.randomUUID();
  const account = await db
    .insert(Accounts)
    .values({ displayName: suffix, oidcSubject: suffix, state: accountState })
    .returning()
    .then(firstOrThrow);
  const profile = await createProfile(profileHandle ?? `viewer-${suffix}`, {
    instanceId,
    state: profileState,
  });
  if (member) {
    await db.insert(AccountProfiles).values({
      accountId: account.id,
      profileId: profile.id,
      role: AccountProfileRole.OWNER,
    });
  }
  const token = `token-${suffix}`;
  await db.insert(Sessions).values({
    accountId: account.id,
    activeProfileId: activeProfile ? profile.id : null,
    state: SessionState.ACTIVE,
    tokenHash: hashSessionToken(token),
  });
  return { account, profile, token };
};

const resetFixtures = async () => {
  await db.update(Posts).set({ currentContentId: null, replyParentId: null, repostSourceId: null });
  await db.delete(PostContents);
  await db.delete(Posts);
  await db.delete(ProfileFollows);
  await db.delete(Sessions);
  await db.delete(AccountProfiles);
  await db.delete(Media);
  await db.delete(Accounts);
  await db.delete(Profiles);
  await db.delete(Instances).where(ne(Instances.id, localInstanceId));
};

const truncateDatabase = async () => {
  const databaseUrl = new URL(process.env.DATABASE_URL ?? '');
  assert.ok(['127.0.0.1', '[::1]', 'localhost'].includes(databaseUrl.hostname));
  assert.match(decodeURIComponent(databaseUrl.pathname.slice(1)), /^kosmo_test(?:_[a-z0-9_]+)?$/);
  await pg.unsafe(`
    DO $$
    DECLARE truncate_statement text;
    BEGIN
      SELECT 'TRUNCATE TABLE ' || string_agg(format('%I.%I', schemaname, tablename), ', ') || ' CASCADE'
      INTO truncate_statement FROM pg_tables WHERE schemaname = 'public';
      IF truncate_statement IS NOT NULL THEN EXECUTE truncate_statement; END IF;
    END $$;
  `);
};

const uuid = (suffix: number) => `00000000-0000-8006-8000-${suffix.toString().padStart(12, '0')}`;
