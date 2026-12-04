import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, mock, test } from 'node:test';
import {
  Accept,
  Create,
  Delete,
  Image,
  Note,
  PUBLIC_COLLECTION,
  QuoteAuthorization,
  QuoteRequest,
  Reject,
  Update,
} from '@fedify/vocab';
import {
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
} from '@kosmo/core/enums';
import { encodeGlobalId } from '@kosmo/core/global-id';
import { postContentDocumentFromText } from '@kosmo/core/post-content/server';
import { eq, inArray } from 'drizzle-orm';
import type { Context } from '@fedify/fedify';
import type { Activity, Recipient } from '@fedify/vocab';
import type * as CoreDb from '@kosmo/core/db';
import type * as CoreSeed from '@kosmo/core/db/seed';
import type { localOutboundFederation as LocalOutboundFederation } from './local-outbound-federation';
import type * as LocalPostDelivery from './local-post-delivery';
import type { projectLocalPostNote as ProjectLocalPostNote } from './local-post-note';

const publicOrigin = 'http://127.0.0.1:4173';
const databaseUrl = process.env.DATABASE_URL ?? 'postgres://kosmo:kosmo@localhost:54329/kosmo_test';

let ActivityPubActors: typeof CoreDb.ActivityPubActors;
let ActivityPubPosts: typeof CoreDb.ActivityPubPosts;
let Accounts: typeof CoreDb.Accounts;
let db: typeof CoreDb.db;
let firstOrThrow: typeof CoreDb.firstOrThrow;
let Hashtags: typeof CoreDb.Hashtags;
let Instances: typeof CoreDb.Instances;
let localInstanceId: string;
let localOutboundFederation: typeof LocalOutboundFederation;
let Media: typeof CoreDb.Media;
let pg: typeof CoreDb.pg;
let PostContents: typeof CoreDb.PostContents;
let PostContentHashtags: typeof CoreDb.PostContentHashtags;
let PostMentions: typeof CoreDb.PostMentions;
let Posts: typeof CoreDb.Posts;
let ProfileBlocks: typeof CoreDb.ProfileBlocks;
let ProfileFollows: typeof CoreDb.ProfileFollows;
let Profiles: typeof CoreDb.Profiles;
let sendLocalPostCreate: typeof LocalPostDelivery.sendLocalPostCreate;
let sendLocalPostDelete: typeof LocalPostDelivery.sendLocalPostDelete;
let sendLocalPostQuoteDecision: typeof LocalPostDelivery.sendLocalPostQuoteDecision;
let sendLocalPostQuoteRevocation: typeof LocalPostDelivery.sendLocalPostQuoteRevocation;
let sendLocalPostQuoteRevocations: typeof LocalPostDelivery.sendLocalPostQuoteRevocations;
let sendLocalPostQuoteRequest: typeof LocalPostDelivery.sendLocalPostQuoteRequest;
let sendLocalPostUpdate: typeof LocalPostDelivery.sendLocalPostUpdate;
let projectLocalPostNote: typeof ProjectLocalPostNote;
let testAccountIds: string[] = [];
let testInstanceIds: string[] = [];
let testHashtagIds: string[] = [];
let testProfileIds: string[] = [];

describe('ActivityPub Local Post delivery', () => {
  before(async () => {
    process.env.DATABASE_URL = databaseUrl;
    process.env.PUBLIC_ORIGIN = publicOrigin;
    ({
      Accounts,
      ActivityPubActors,
      ActivityPubPosts,
      db,
      firstOrThrow,
      Hashtags,
      Instances,
      Media,
      pg,

      PostContents,
      PostContentHashtags,
      PostMentions,
      Posts,
      ProfileBlocks,
      ProfileFollows,
      Profiles,
    } = await import('@kosmo/core/db'));
    const { seedDatabase } = (await import('@kosmo/core/db/seed')) as typeof CoreSeed;
    ({ localOutboundFederation } = await import('./local-outbound-federation'));
    ({
      sendLocalPostCreate,
      sendLocalPostDelete,
      sendLocalPostQuoteDecision,
      sendLocalPostQuoteRequest,
      sendLocalPostQuoteRevocation,
      sendLocalPostQuoteRevocations,
      sendLocalPostUpdate,
    } = await import('./local-post-delivery'));
    ({ projectLocalPostNote } = await import('./local-post-note'));
    const { localInstance } = await seedDatabase({ publicOrigin });
    localInstanceId = localInstance.id;
  });

  beforeEach(async () => {
    await cleanTestRows();
  });

  afterEach(() => {
    mock.restoreAll();
  });

  after(async () => {
    await cleanTestRows();
    await pg.end();
  });

  test('Create(Note) retry가 중복 handoff에서도 같은 stable identity를 쓴다', async () => {
    const { canonicalOrigin: authorOrigin, id: authorInstanceId } = await createLocalInstance();
    const author = await createProfile({ instanceId: authorInstanceId });
    const parentAuthor = await createRemoteActor({ handle: 'parent', sharedInbox: true });
    const parent = await createPost(parentAuthor.profile.id);
    const parentUri = new URL('https://remote.example/notes/parent');
    await db.insert(ActivityPubPosts).values({
      postId: parent.id,
      receivedAt: Temporal.Instant.from('2026-07-28T00:00:00Z'),
      uri: parentUri.href,
    });
    const reply = await createPost(author.id, { replyParentId: parent.id });
    const actualContext = localOutboundFederation.createContext(new URL(authorOrigin), {
      localInstanceId: authorInstanceId,
    });
    assert.equal(actualContext.canonicalOrigin, authorOrigin);
    assert.equal(actualContext.getActorUri(author.id).origin, authorOrigin);
    const keyPairs = await actualContext.getActorKeyPairs(author.id);
    assert.equal(keyPairs.length, 2);
    assert.ok(keyPairs.every((keyPair) => keyPair.keyId.origin === authorOrigin));
    const fixture = createContextFixture(authorOrigin);
    const createContext = mock.method(
      localOutboundFederation,
      'createContext',
      (origin: URL, data: { readonly localInstanceId: string }) => {
        assert.equal(origin.href, `${authorOrigin}/`);
        assert.equal(data.localInstanceId, authorInstanceId);
        return fixture.context;
      },
    );

    await sendLocalPostCreate(reply.id);
    await sendLocalPostCreate(reply.id);

    assert.equal(createContext.mock.callCount(), 2);
    assert.equal(fixture.calls.length, 2);
    for (const call of fixture.calls) {
      assert.ok(call.activity instanceof Create);
      assert.equal(call.activity.id?.href, `${authorOrigin}/ap/note/${reply.id}#create`);
      assert.equal(call.activity.actorId?.href, `${authorOrigin}/ap/actor/${author.id}`);
      const object = await call.activity.getObject();
      assert.ok(object instanceof Note);
      assert.equal(object.id?.href, `${authorOrigin}/ap/note/${reply.id}`);
      assert.equal(object.url && new URL(object.url.toString()).origin, publicOrigin);
      assert.equal(object.replyTargetId?.href, parentUri.href);
      assert.deepEqual(call.sender, { identifier: author.id });
      assert.deepEqual(call.options, { preferSharedInbox: true });
      assert.deepEqual(
        call.recipients.map((recipient) => recipient.id?.href),
        [parentAuthor.actorUri],
      );
      assert.equal(call.recipients[0]?.endpoints?.sharedInbox?.href, parentAuthor.sharedInboxUri);
    }
  });

  test('Create(Note) delivery serializes Hashtag links and sends to remote Mentions', async () => {
    const author = await createProfile({ instanceId: localInstanceId });
    const follower = await createRemoteActor({ handle: 'mention-delivery-follower' });
    const mentionTarget = await createRemoteActor({ handle: 'mention-delivery-target' });
    await db.insert(ProfileFollows).values({
      followeeProfileId: author.id,
      followerProfileId: follower.profile.id,
    });
    const post = await createPost(author.id);
    assert.ok(post.currentContentId);
    const hashtag = await db
      .insert(Hashtags)
      .values({ displayName: 'DeliveryTag', name: 'deliverytag' })
      .returning()
      .then(firstOrThrow);
    testHashtagIds.push(hashtag.id);
    await db
      .update(PostContents)
      .set({
        document: {
          body: {
            content: [
              {
                content: [
                  { text: 'Hello ', type: 'text' },
                  { attrs: { profileId: mentionTarget.profile.id }, type: 'mention' },
                  { text: ' ', type: 'text' },
                  { attrs: { hashtagId: hashtag.id, token: '#dELiveryTag' }, type: 'hashtag' },
                ],
                type: 'paragraph',
              },
            ],
            type: 'doc',
          },
          summary: null,
          version: 1,
        },
      })
      .where(eq(PostContents.id, post.currentContentId));
    await db.insert(PostMentions).values({
      postContentId: post.currentContentId,
      profileId: mentionTarget.profile.id,
    });
    await db.insert(PostContentHashtags).values({
      postContentId: post.currentContentId,
      hashtagId: hashtag.id,
    });
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostCreate(post.id);

    assert.equal(fixture.calls.length, 1);
    const call = fixture.calls[0];
    assert.ok(call?.activity instanceof Create);
    const note = await call.activity.getObject();
    assert.ok(note instanceof Note);
    const hashtagUrl = `${publicOrigin}/hashtags/${encodeGlobalId('Hashtag', hashtag.id)}/posts`;
    const noteHtml =
      `<p>Hello <span class="h-card"><a href="${mentionTarget.actorUri}" class="u-url mention">` +
      `@mention-delivery-target@${new URL(mentionTarget.actorUri).hostname}</a></span> ` +
      `<a href="${hashtagUrl}" rel="tag">#dELiveryTag</a></p>`;
    assert.equal(note.content?.toString(), noteHtml);

    const createJsonLd = (await call.activity.toJsonLd()) as {
      readonly object?: unknown;
      readonly type?: string;
    };
    assert.equal(createJsonLd.type, 'Create');
    const serializedObject = Array.isArray(createJsonLd.object)
      ? createJsonLd.object[0]
      : createJsonLd.object;
    assert.ok(serializedObject && typeof serializedObject === 'object');
    const serializedNote = serializedObject as {
      readonly content?: string;
      readonly tag?: unknown;
      readonly type?: string;
    };
    assert.equal(serializedNote.type, 'Note');
    assert.equal(serializedNote.content, noteHtml);
    const serializedTags = Array.isArray(serializedNote.tag)
      ? serializedNote.tag
      : [serializedNote.tag];
    assert.deepEqual(
      serializedTags
        .map((tag) => {
          const value = tag as {
            readonly href?: string;
            readonly name?: string;
            readonly type?: string;
          };
          return { href: value.href, name: value.name, type: value.type };
        })
        .sort((left, right) => (left.href ?? '').localeCompare(right.href ?? '')),
      [
        {
          href: mentionTarget.actorUri,
          name: `@mention-delivery-target@${new URL(mentionTarget.actorUri).hostname}`,
          type: 'Mention',
        },
        { href: hashtagUrl, name: '#DeliveryTag', type: 'Hashtag' },
      ].sort((left, right) => left.href.localeCompare(right.href)),
    );
    assert.deepEqual(
      call.recipients.map((recipient) => recipient.id?.href).sort(),
      [follower.actorUri, mentionTarget.actorUri].sort(),
    );
    assert.deepEqual(
      call.activity.ccIds.map((uri) => uri.href).sort(),
      [`${publicOrigin}/ap/actor/${author.id}/followers`, mentionTarget.actorUri].sort(),
    );
  });

  test('PUBLIC/UNLISTED Mention recipients receive Create/Delete with the existing audience addresses', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const mentionTarget = await createRemoteActor({ handle: 'public-mention-target' });
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    for (const visibility of [PostVisibility.PUBLIC, PostVisibility.UNLISTED]) {
      const post = await createPost(author.id, { visibility });
      assert.ok(post.currentContentId);
      await addPostMentions(post.currentContentId, [mentionTarget.profile.id]);
      await sendLocalPostCreate(post.id);

      const createCall = fixture.calls.at(-1);
      assert.ok(createCall?.activity instanceof Create);
      const followersUri = `${publicOrigin}/ap/actor/${author.id}/followers`;
      const toIds =
        visibility === PostVisibility.PUBLIC ? [PUBLIC_COLLECTION.href] : [followersUri];
      const ccIds =
        visibility === PostVisibility.PUBLIC
          ? [followersUri, mentionTarget.actorUri]
          : [PUBLIC_COLLECTION.href, mentionTarget.actorUri];
      assert.deepEqual(
        createCall.recipients.map((recipient) => recipient.id?.href),
        [mentionTarget.actorUri],
      );
      assert.deepEqual(
        createCall.activity.toIds.map((uri) => uri.href),
        toIds,
      );
      assert.deepEqual(createCall.activity.ccIds.map((uri) => uri.href).sort(), ccIds.sort());
      const note = await createCall.activity.getObject();
      assert.ok(note instanceof Note);
      assert.deepEqual(
        note.toIds.map((uri) => uri.href),
        toIds,
      );
      assert.deepEqual(note.ccIds.map((uri) => uri.href).sort(), ccIds.sort());

      await db
        .update(Posts)
        .set({ deletedAt: Temporal.Now.instant(), state: PostState.DELETED })
        .where(eq(Posts.id, post.id));
      await sendLocalPostDelete(post.id);

      const deleteCall = fixture.calls.at(-1);
      assert.ok(deleteCall?.activity instanceof Delete);
      assert.deepEqual(
        deleteCall.recipients.map((recipient) => recipient.id?.href),
        [mentionTarget.actorUri],
      );
      assert.deepEqual(
        deleteCall.activity.toIds.map((uri) => uri.href),
        toIds,
      );
      assert.deepEqual(deleteCall.activity.ccIds.map((uri) => uri.href).sort(), ccIds.sort());
    }
  });

  test('DIRECT Create/Delete는 현재 Post의 remote Mention 관계를 대상으로 하고 follower와 Parent를 제외한다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const follower = await createRemoteActor({ handle: 'direct-follower' });
    const parentAuthor = await createRemoteActor({ handle: 'direct-parent' });
    const staleMention = await createRemoteActor({ handle: 'stale-direct-mention' });
    const firstTarget = await createRemoteActor({ handle: 'direct-target-one', sharedInbox: true });
    const relationOnlyTarget = await createRemoteActor({
      handle: 'relation-only-target',
      sharedInbox: true,
    });
    const secondTarget = await createRemoteActor({
      handle: 'direct-target-two',
      instanceId: firstTarget.profile.instanceId,
      sharedInbox: true,
    });
    await db.insert(ProfileFollows).values({
      followeeProfileId: author.id,
      followerProfileId: follower.profile.id,
    });
    const parent = await createPost(parentAuthor.profile.id);
    const post = await createPost(author.id, {
      replyParentId: parent.id,
      visibility: PostVisibility.DIRECT,
    });
    assert.ok(post.currentContentId);
    await addPostMentions(post.currentContentId, [staleMention.profile.id]);
    await db.insert(PostMentions).values({
      postContentId: post.currentContentId,
      postId: post.id,
      profileId: firstTarget.profile.id,
    });
    const currentContentId = await createPostContentWithMentions(post.id, [
      secondTarget.profile.id,
    ]);
    await db
      .update(PostContents)
      .set({ document: mentionDocument([firstTarget.profile.id, secondTarget.profile.id]) })
      .where(eq(PostContents.id, currentContentId));
    await db.insert(PostMentions).values([
      { postContentId: currentContentId, profileId: firstTarget.profile.id },
      { postContentId: currentContentId, profileId: relationOnlyTarget.profile.id },
    ]);
    await db.update(Posts).set({ currentContentId }).where(eq(Posts.id, post.id));
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostCreate(post.id);

    const expectedActorUris = [
      firstTarget.actorUri,
      relationOnlyTarget.actorUri,
      secondTarget.actorUri,
    ].sort();
    assert.equal(fixture.calls.length, 1);
    assert.ok(fixture.calls[0]?.activity instanceof Create);
    assert.deepEqual(
      fixture.calls[0]?.recipients.map((recipient) => recipient.id?.href).sort(),
      expectedActorUris,
    );
    assert.deepEqual(
      fixture.calls[0]?.recipients
        .map((recipient) => recipient.endpoints?.sharedInbox?.href)
        .sort(),
      [
        firstTarget.sharedInboxUri,
        relationOnlyTarget.sharedInboxUri,
        secondTarget.sharedInboxUri,
      ].sort(),
    );
    assert.deepEqual(
      fixture.calls[0]?.activity.toIds.map((uri) => uri.href).sort(),
      expectedActorUris,
    );
    assert.deepEqual(fixture.calls[0]?.activity.ccIds, []);
    const note = await fixture.calls[0]?.activity.getObject();
    assert.ok(note instanceof Note);
    assert.deepEqual(note.toIds.map((uri) => uri.href).sort(), expectedActorUris);
    assert.deepEqual(note.ccIds, []);
    assert.doesNotMatch(note.content?.toString() ?? '', /relation-only-target/u);

    await db
      .update(Posts)
      .set({ deletedAt: Temporal.Now.instant(), state: PostState.DELETED })
      .where(eq(Posts.id, post.id));
    await sendLocalPostDelete(post.id);

    assert.equal(fixture.calls.length, 2);
    assert.ok(fixture.calls[1]?.activity instanceof Delete);
    assert.deepEqual(
      fixture.calls[1]?.recipients.map((recipient) => recipient.id?.href).sort(),
      expectedActorUris,
    );
    assert.deepEqual(
      fixture.calls[1]?.activity.toIds.map((uri) => uri.href).sort(),
      expectedActorUris,
    );
    assert.deepEqual(fixture.calls[1]?.activity.ccIds, []);
  });

  test('DIRECT Update는 수정 전후 Mention 대상의 합집합에 현재 Note 표현을 보낸다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const removedTarget = await createRemoteActor({
      handle: 'update-direct-removed',
      sharedInbox: true,
    });
    const addedTarget = await createRemoteActor({
      handle: 'update-direct-added',
      sharedInbox: true,
    });
    const post = await createPost(author.id, { visibility: PostVisibility.DIRECT });
    assert.ok(post.currentContentId);
    await addPostMentions(post.currentContentId, [removedTarget.profile.id]);
    const editedContentId = await createPostContentWithMentions(post.id, [addedTarget.profile.id]);
    await db
      .update(Posts)
      .set({ currentContentId: editedContentId, lastEditedAt: Temporal.Now.instant() })
      .where(eq(Posts.id, post.id));
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostUpdate({
      contentId: editedContentId,
      postId: post.id,
    });

    assert.equal(fixture.calls.length, 1);
    const activity = fixture.calls[0]?.activity;
    assert.ok(activity instanceof Update);
    assert.equal(activity.id?.pathname, `/ap/note/${post.id}`);
    assert.equal(activity.id?.hash, `#update-${editedContentId}`);
    assert.deepEqual(
      fixture.calls[0]?.recipients.map((recipient) => recipient.id?.href).sort(),
      [addedTarget.actorUri, removedTarget.actorUri].sort(),
    );
    assert.deepEqual(
      activity.toIds.map((uri) => uri.href),
      [addedTarget.actorUri],
    );
    assert.deepEqual(activity.ccIds, []);
    const note = await activity.getObject();
    assert.ok(note instanceof Note);
    assert.ok(note.updated);
    assert.deepEqual(
      note.toIds.map((uri) => uri.href),
      [addedTarget.actorUri],
    );
  });

  test('DIRECT Update는 이전 revision 중 어디에서든 Mention된 대상에게 현재 Note를 보낸다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const earlyTarget = await createRemoteActor({
      handle: 'update-direct-early',
      sharedInbox: true,
    });
    const middleTarget = await createRemoteActor({
      handle: 'update-direct-middle',
      sharedInbox: true,
    });
    const post = await createPost(author.id, { visibility: PostVisibility.DIRECT });
    assert.ok(post.currentContentId);
    await addPostMentions(post.currentContentId, [earlyTarget.profile.id]);
    const middleContentId = await createPostContentWithMentions(post.id, [middleTarget.profile.id]);
    await db
      .update(PostMentions)
      .set({ postId: null })
      .where(eq(PostMentions.postContentId, middleContentId));
    const editedContentId = await db
      .insert(PostContents)
      .values({ document: postContentDocumentFromText('edited body'), postId: post.id })
      .returning()
      .then(firstOrThrow)
      .then((content) => content.id);
    await db
      .update(Posts)
      .set({ currentContentId: editedContentId, lastEditedAt: Temporal.Now.instant() })
      .where(eq(Posts.id, post.id));
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostUpdate({ contentId: editedContentId, postId: post.id });

    assert.equal(fixture.calls.length, 1);
    const activity = fixture.calls[0]?.activity;
    assert.ok(activity instanceof Update);
    assert.equal(activity.id?.hash, `#update-${editedContentId}`);
    assert.deepEqual(
      fixture.calls[0]?.recipients.map((recipient) => recipient.id?.href).sort(),
      [earlyTarget.actorUri, middleTarget.actorUri].sort(),
    );
    assert.deepEqual(
      activity.toIds.map((uri) => uri.href),
      [],
    );
  });

  test('작성자가 Block한 Mention 대상은 DIRECT Create 전달 수신자에서 빠진다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const blockedTarget = await createRemoteActor({
      handle: 'direct-author-blocked-target',
      sharedInbox: true,
    });
    const allowedTarget = await createRemoteActor({
      handle: 'direct-author-allowed-target',
      sharedInbox: true,
    });
    await db.insert(ProfileBlocks).values({
      ownerProfileId: author.id,
      targetProfileId: blockedTarget.profile.id,
    });
    const post = await createPost(author.id, { visibility: PostVisibility.DIRECT });
    const contentId = await createPostContentWithMentions(post.id, [
      blockedTarget.profile.id,
      allowedTarget.profile.id,
    ]);
    await db.update(Posts).set({ currentContentId: contentId }).where(eq(Posts.id, post.id));
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostCreate(post.id);

    assert.equal(fixture.calls.length, 1);
    assert.deepEqual(
      fixture.calls[0]?.recipients.map((recipient) => recipient.id?.href),
      [allowedTarget.actorUri],
    );
    assert.deepEqual(
      fixture.calls[0]?.activity.toIds.map((uri) => uri.href),
      [allowedTarget.actorUri],
    );
  });

  test('대상이 작성자를 Block한 Mention은 DIRECT Create 전달 수신자에 남는다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const blockingTarget = await createRemoteActor({
      handle: 'direct-target-blocks-author',
      sharedInbox: true,
    });
    await db.insert(ProfileBlocks).values({
      ownerProfileId: blockingTarget.profile.id,
      targetProfileId: author.id,
    });
    const post = await createPost(author.id, { visibility: PostVisibility.DIRECT });
    const contentId = await createPostContentWithMentions(post.id, [blockingTarget.profile.id]);
    await db.update(Posts).set({ currentContentId: contentId }).where(eq(Posts.id, post.id));
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostCreate(post.id);

    assert.equal(fixture.calls.length, 1);
    assert.deepEqual(
      fixture.calls[0]?.recipients.map((recipient) => recipient.id?.href),
      [blockingTarget.actorUri],
    );
    assert.deepEqual(
      fixture.calls[0]?.activity.toIds.map((uri) => uri.href),
      [blockingTarget.actorUri],
    );
  });

  test('작성자가 Block한 대상은 이전 revision의 Mention이어도 DIRECT Update를 받지 않는다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const blockedTarget = await createRemoteActor({
      handle: 'update-direct-author-blocked',
      sharedInbox: true,
    });
    const allowedTarget = await createRemoteActor({
      handle: 'update-direct-author-allowed',
      sharedInbox: true,
    });
    await db.insert(ProfileBlocks).values({
      ownerProfileId: author.id,
      targetProfileId: blockedTarget.profile.id,
    });
    const post = await createPost(author.id, { visibility: PostVisibility.DIRECT });
    assert.ok(post.currentContentId);
    await addPostMentions(post.currentContentId, [blockedTarget.profile.id]);
    const editedContentId = await createPostContentWithMentions(post.id, [
      allowedTarget.profile.id,
    ]);
    await db
      .update(Posts)
      .set({ currentContentId: editedContentId, lastEditedAt: Temporal.Now.instant() })
      .where(eq(Posts.id, post.id));
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostUpdate({ contentId: editedContentId, postId: post.id });

    assert.equal(fixture.calls.length, 1);
    assert.deepEqual(
      fixture.calls[0]?.recipients.map((recipient) => recipient.id?.href),
      [allowedTarget.actorUri],
    );
    assert.deepEqual(
      fixture.calls[0]?.activity.toIds.map((uri) => uri.href),
      [allowedTarget.actorUri],
    );
  });

  test('PUBLIC Update는 followers와 수정 전후 Mention 대상에게 보낸다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const follower = await createRemoteActor({ handle: 'update-public-follower' });
    const removedTarget = await createRemoteActor({
      handle: 'update-public-removed',
      sharedInbox: true,
    });
    const addedTarget = await createRemoteActor({
      handle: 'update-public-added',
      sharedInbox: true,
    });
    await db.insert(ProfileFollows).values({
      followeeProfileId: author.id,
      followerProfileId: follower.profile.id,
    });
    const post = await createPost(author.id, { visibility: PostVisibility.PUBLIC });
    assert.ok(post.currentContentId);
    await addPostMentions(post.currentContentId, [removedTarget.profile.id]);
    const editedContentId = await createPostContentWithMentions(post.id, [addedTarget.profile.id]);
    await db
      .update(Posts)
      .set({ currentContentId: editedContentId, lastEditedAt: Temporal.Now.instant() })
      .where(eq(Posts.id, post.id));
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostUpdate({
      contentId: editedContentId,
      postId: post.id,
    });

    assert.equal(fixture.calls.length, 1);
    assert.ok(fixture.calls[0]?.activity instanceof Update);
    const recipientUris = fixture.calls[0]?.recipients.map((recipient) => recipient.id?.href) ?? [];
    for (const actorUri of [follower.actorUri, removedTarget.actorUri, addedTarget.actorUri]) {
      assert.ok(recipientUris.includes(actorUri), actorUri);
    }
  });

  test('오래된 contentId의 Update 작업도 현재 Post 내용을 보내고 식별자는 요청 contentId를 쓴다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const removedTarget = await createRemoteActor({
      handle: 'update-superseded-removed',
      sharedInbox: true,
    });
    const post = await createPost(author.id, { visibility: PostVisibility.PUBLIC });
    assert.ok(post.currentContentId);
    await addPostMentions(post.currentContentId, [removedTarget.profile.id]);
    const latest = await db
      .insert(PostContents)
      .values({ document: postContentDocumentFromText('latest body'), postId: post.id })
      .returning()
      .then(firstOrThrow);
    await db
      .update(Posts)
      .set({ currentContentId: latest.id, lastEditedAt: Temporal.Now.instant() })
      .where(eq(Posts.id, post.id));
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostUpdate({
      contentId: post.currentContentId,
      postId: post.id,
    });

    assert.equal(fixture.calls.length, 1);
    const activity = fixture.calls[0]?.activity;
    assert.ok(activity instanceof Update);
    assert.equal(activity.id?.hash, `#update-${post.currentContentId}`);
    const note = await activity.getObject();
    assert.ok(note instanceof Note);
    assert.match(note.content?.toString() ?? '', /latest body/u);
    assert.ok(
      fixture.calls[0]?.recipients.some(
        (recipient) => recipient.id?.href === removedTarget.actorUri,
      ),
    );
  });

  test('삭제된 Post의 Update는 전송하지 않는다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const removedTarget = await createRemoteActor({
      handle: 'update-deleted-removed',
      sharedInbox: true,
    });
    const post = await createPost(author.id, { visibility: PostVisibility.PUBLIC });
    assert.ok(post.currentContentId);
    await addPostMentions(post.currentContentId, [removedTarget.profile.id]);
    await db
      .update(Posts)
      .set({ deletedAt: Temporal.Now.instant(), state: PostState.DELETED })
      .where(eq(Posts.id, post.id));
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostUpdate({
      contentId: post.currentContentId,
      postId: post.id,
    });

    assert.equal(fixture.calls.length, 0);
  });

  test('Mention이 없거나 local Profile만 언급한 DIRECT Create/Delete는 전송하지 않는다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const localMention = await createProfile({ kind: InstanceKind.LOCAL });
    const noMentions = await createPost(author.id, { visibility: PostVisibility.DIRECT });
    const localOnly = await createPost(author.id, { visibility: PostVisibility.DIRECT });
    assert.ok(localOnly.currentContentId);
    await addPostMentions(localOnly.currentContentId, [localMention.id]);
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostCreate(noMentions.id);
    await sendLocalPostCreate(localOnly.id);
    await db
      .update(Posts)
      .set({ deletedAt: Temporal.Now.instant(), state: PostState.DELETED })
      .where(inArray(Posts.id, [noMentions.id, localOnly.id]));
    await sendLocalPostDelete(noMentions.id);
    await sendLocalPostDelete(localOnly.id);

    assert.equal(fixture.calls.length, 0);
  });

  test('DIRECT recipients must have active profiles and instances plus valid actor and inbox HTTP URIs', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const active = await createRemoteActor({ handle: 'direct-active' });
    const unresponsive = await createRemoteActor({
      handle: 'direct-unresponsive',
      instanceState: InstanceState.UNRESPONSIVE,
    });
    const suspended = await createRemoteActor({
      handle: 'direct-suspended',
      instanceState: InstanceState.SUSPENDED,
    });
    const disabled = await createRemoteActor({ handle: 'direct-disabled' });
    const invalidActor = await createRemoteActor({ handle: 'direct-invalid-actor' });
    const invalidInbox = await createRemoteActor({ handle: 'direct-invalid-inbox' });
    await db
      .update(Profiles)
      .set({ state: ProfileState.DISABLED })
      .where(eq(Profiles.id, disabled.profile.id));
    await db
      .update(ActivityPubActors)
      .set({ uri: 'ftp://remote.example/actor' })
      .where(eq(ActivityPubActors.profileId, invalidActor.profile.id));
    await db
      .update(ActivityPubActors)
      .set({ inboxUri: 'ftp://remote.example/inbox' })
      .where(eq(ActivityPubActors.profileId, invalidInbox.profile.id));
    const post = await createPost(author.id, { visibility: PostVisibility.DIRECT });
    assert.ok(post.currentContentId);
    await addPostMentions(post.currentContentId, [
      active.profile.id,
      unresponsive.profile.id,
      suspended.profile.id,
      disabled.profile.id,
      invalidActor.profile.id,
      invalidInbox.profile.id,
    ]);
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostCreate(post.id);
    await db
      .update(Posts)
      .set({ deletedAt: Temporal.Now.instant(), state: PostState.DELETED })
      .where(eq(Posts.id, post.id));
    await sendLocalPostDelete(post.id);

    assert.equal(fixture.calls.length, 2);
    for (const call of fixture.calls) {
      assert.deepEqual(
        call.recipients.map((recipient) => recipient.id?.href),
        [active.actorUri],
      );
      assert.ok(call.activity instanceof Create || call.activity instanceof Delete);
      assert.deepEqual(
        call.activity.toIds.map((uri) => uri.href),
        [active.actorUri],
      );
      assert.deepEqual(call.activity.ccIds, []);
    }
  });

  test('최초 Create(Note)가 조회 시점의 ordered Media 표현과 sensitive를 그대로 전달한다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const parentAuthor = await createRemoteActor({ handle: 'media-parent' });
    const parent = await createPost(parentAuthor.profile.id);
    await db.insert(ActivityPubPosts).values({
      postId: parent.id,
      receivedAt: Temporal.Instant.from('2026-07-30T00:00:00Z'),
      uri: 'https://remote.example/notes/media-parent',
    });
    const firstMedia = await createMedia(
      author.id,
      'opaque-first',
      'https://cdn.example/first',
      'image/avif',
    );
    const secondMedia = await createMedia(
      author.id,
      'opaque/second',
      'https://cdn.example/second',
      'image/webp',
    );
    const reply = await createPost(author.id, {
      media: [
        { altText: '', mediaId: secondMedia.id },
        { altText: '대체 텍스트', mediaId: firstMedia.id },
      ],
      replyParentId: parent.id,
      sensitiveMedia: true,
    });
    const networkRead = mock.method(globalThis, 'fetch', async () => {
      throw new Error('Create delivery must use stored representation metadata');
    });
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostCreate(reply.id);

    assert.equal(fixture.calls.length, 1);
    assert.ok(fixture.calls[0]?.activity instanceof Create);
    const object = await fixture.calls[0].activity.getObject();
    assert.ok(object instanceof Note);
    assert.equal(object.content?.toString(), '<p>body</p>');
    assert.equal(object.sensitive, true);
    const attachments: Image[] = [];
    for await (const attachment of object.getAttachments()) {
      assert.ok(attachment instanceof Image);
      attachments.push(attachment);
    }
    assert.deepEqual(
      attachments.map((attachment) => ({
        mediaType: attachment.mediaType,
        name: attachment.name?.toString(),
        url: attachment.url?.toString(),
      })),
      [
        { mediaType: 'image/webp', name: '', url: 'https://cdn.example/second' },
        { mediaType: 'image/avif', name: '대체 텍스트', url: 'https://cdn.example/first' },
      ],
    );
    const json = JSON.stringify(await object.toJsonLd());
    assert.equal(json.includes(firstMedia.id), false);
    assert.equal(json.includes(secondMedia.id), false);
    assert.equal(networkRead.mock.callCount(), 0);
  });

  test('Public/Unlisted만 Parent Author에게 보내고 Followers·Direct·일반 Post는 no-op이다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const parentAuthor = await createRemoteActor({ handle: 'parent' });
    const parent = await createPost(parentAuthor.profile.id);
    const publicReply = await createPost(author.id, { replyParentId: parent.id });
    const unlistedReply = await createPost(author.id, {
      replyParentId: parent.id,
      visibility: PostVisibility.UNLISTED,
    });
    const followersReply = await createPost(author.id, {
      replyParentId: parent.id,
      visibility: PostVisibility.FOLLOWERS,
    });
    assert.ok(followersReply.currentContentId);
    await addPostMentions(followersReply.currentContentId, [parentAuthor.profile.id]);
    const directReply = await createPost(author.id, {
      replyParentId: parent.id,
      visibility: PostVisibility.DIRECT,
    });
    const rootPost = await createPost(author.id);
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostCreate(publicReply.id);
    await sendLocalPostCreate(unlistedReply.id);
    await sendLocalPostCreate(followersReply.id);
    await sendLocalPostCreate(directReply.id);
    await sendLocalPostCreate(rootPost.id);

    assert.equal(fixture.calls.length, 2);
    assert.ok(
      fixture.calls.every((call) => call.recipients[0]?.id?.href === parentAuthor.actorUri),
    );
  });

  test('Mention, followers, reply Parent가 같은 actor면 Create/Delete를 한 번만 전달한다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const follower = await createRemoteActor({ handle: 'follower', sharedInbox: true });
    await db.insert(ProfileFollows).values({
      followeeProfileId: author.id,
      followerProfileId: follower.profile.id,
    });
    const rootPost = await createPost(author.id);
    const remoteParent = await createPost(follower.profile.id);
    const reply = await createPost(author.id, { replyParentId: remoteParent.id });
    assert.ok(reply.currentContentId);
    await addPostMentions(reply.currentContentId, [follower.profile.id]);
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostCreate(rootPost.id);
    await sendLocalPostCreate(reply.id);
    await db
      .update(Posts)
      .set({ deletedAt: Temporal.Now.instant(), state: PostState.DELETED })
      .where(eq(Posts.id, reply.id));
    await sendLocalPostDelete(reply.id);

    assert.equal(fixture.calls.length, 3);
    assert.deepEqual(
      fixture.calls.map((call) => call.recipients.map((recipient) => recipient.id?.href)),
      [[follower.actorUri], [follower.actorUri], [follower.actorUri]],
    );
    assert.deepEqual(
      fixture.calls[0]?.activity.ccIds.map((uri) => uri.href),
      [`${publicOrigin}/ap/actor/${author.id}/followers`],
    );
    for (const call of fixture.calls.slice(1)) {
      assert.deepEqual(
        call.activity.ccIds.map((uri) => uri.href).sort(),
        [`${publicOrigin}/ap/actor/${author.id}/followers`, follower.actorUri].sort(),
      );
    }
  });

  test('Local Parent Reply는 Parent direct target 없이 Author followers에게만 전달한다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const parentAuthor = await createProfile({ kind: InstanceKind.LOCAL });
    const follower = await createRemoteActor({ handle: 'follower' });
    await db.insert(ProfileFollows).values({
      followeeProfileId: author.id,
      followerProfileId: follower.profile.id,
    });
    const parent = await createPost(parentAuthor.id);
    const reply = await createPost(author.id, { replyParentId: parent.id });
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostCreate(reply.id);

    assert.equal(fixture.calls.length, 1);
    assert.deepEqual(
      fixture.calls[0]?.recipients.map((recipient) => recipient.id?.href),
      [follower.actorUri],
    );
  });

  test('Parent endpoint는 HTTP(S)만 허용하고 invalid shared inbox는 personal inbox로 fallback한다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const parentAuthor = await createRemoteActor({ handle: 'parent', sharedInbox: true });
    await db
      .update(ActivityPubActors)
      .set({ sharedInboxUri: 'ftp://remote.example/inbox' })
      .where(eq(ActivityPubActors.profileId, parentAuthor.profile.id));
    const parent = await createPost(parentAuthor.profile.id);
    const reply = await createPost(author.id, { replyParentId: parent.id });
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostCreate(reply.id);

    assert.equal(fixture.calls.length, 1);
    assert.equal(fixture.calls[0]?.recipients[0]?.inboxId?.href, `${parentAuthor.actorUri}/inbox`);
    assert.equal(fixture.calls[0]?.recipients[0]?.endpoints, null);

    await db
      .update(ActivityPubActors)
      .set({ inboxUri: 'ftp://remote.example/inbox' })
      .where(eq(ActivityPubActors.profileId, parentAuthor.profile.id));
    await sendLocalPostCreate(reply.id);
    assert.equal(fixture.calls.length, 1);

    await db
      .update(ActivityPubActors)
      .set({ inboxUri: `${parentAuthor.actorUri}/inbox`, uri: 'ftp://remote.example/actor' })
      .where(eq(ActivityPubActors.profileId, parentAuthor.profile.id));
    await sendLocalPostCreate(reply.id);
    assert.equal(fixture.calls.length, 1);
  });

  test('UNRESPONSIVE와 SUSPENDED Parent는 모두 제외한다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const unresponsive = await createRemoteActor({
      handle: 'unresponsive-parent',
      instanceState: InstanceState.UNRESPONSIVE,
    });
    const suspended = await createRemoteActor({
      handle: 'suspended-parent',
      instanceState: InstanceState.SUSPENDED,
    });
    const unresponsiveReply = await createPost(author.id, {
      replyParentId: (await createPost(unresponsive.profile.id)).id,
    });
    const suspendedReply = await createPost(author.id, {
      replyParentId: (await createPost(suspended.profile.id)).id,
    });
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostCreate(unresponsiveReply.id);
    await sendLocalPostCreate(suspendedReply.id);

    assert.equal(fixture.calls.length, 0);
  });

  test('followers expansion은 Active remote actor만 유지한다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const active = await createRemoteActor({ handle: 'active-follower' });
    const unresponsive = await createRemoteActor({
      handle: 'unresponsive-follower',
      instanceState: InstanceState.UNRESPONSIVE,
    });
    const suspended = await createRemoteActor({
      handle: 'suspended-follower',
      instanceState: InstanceState.SUSPENDED,
    });
    const disabled = await createRemoteActor({ handle: 'disabled-follower' });
    const invalidInbox = await createRemoteActor({ handle: 'invalid-inbox-follower' });
    const localFollower = await createProfile({ kind: InstanceKind.LOCAL });
    await db
      .update(Profiles)
      .set({ state: ProfileState.DISABLED })
      .where(eq(Profiles.id, disabled.profile.id));
    await db
      .update(ActivityPubActors)
      .set({ inboxUri: 'ftp://remote.example/inbox' })
      .where(eq(ActivityPubActors.profileId, invalidInbox.profile.id));
    await db.insert(ProfileFollows).values(
      [
        active.profile.id,
        unresponsive.profile.id,
        suspended.profile.id,
        disabled.profile.id,
        invalidInbox.profile.id,
        localFollower.id,
      ].map((followerProfileId) => ({
        followeeProfileId: author.id,
        followerProfileId,
      })),
    );
    const rootPost = await createPost(author.id);
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostCreate(rootPost.id);

    assert.equal(fixture.calls.length, 1);
    assert.deepEqual(
      fixture.calls[0]?.recipients.map((recipient) => recipient.id?.href),
      [active.actorUri],
    );
  });

  test('Content 없는 Repost와 Mention 없는 DIRECT Post는 Local Note lifecycle에서 제외한다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const source = await createPost(author.id);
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
    const directPost = await createPost(author.id, { visibility: PostVisibility.DIRECT });
    const createContext = mock.method(localOutboundFederation, 'createContext');

    await sendLocalPostCreate(repost.id);
    await sendLocalPostCreate(directPost.id);
    await db
      .update(Posts)
      .set({ deletedAt: Temporal.Instant.from('2026-07-28T02:00:00Z'), state: PostState.DELETED })
      .where(inArray(Posts.id, [repost.id, directPost.id]));
    await sendLocalPostDelete(repost.id);
    await sendLocalPostDelete(directPost.id);

    assert.equal(createContext.mock.callCount(), 0);
  });

  test('pending QuoteRequest는 일반 Note와 분리된 Source 관계 instrument를 보낸다', async () => {
    const quoteAuthor = await createProfile({ kind: InstanceKind.LOCAL });
    const sourceAuthor = await createRemoteActor({ handle: 'quote-request-source' });
    const source = await createPost(sourceAuthor.profile.id);
    const sourceUri = `https://remote.example/notes/${source.id}`;
    await db.insert(ActivityPubPosts).values({
      postId: source.id,
      receivedAt: Temporal.Instant.from('2026-08-02T00:00:00Z'),
      uri: sourceUri,
    });
    const quote = await createPost(quoteAuthor.id, { repostSourceId: source.id });
    const quoteUri = `${publicOrigin}/ap/note/${quote.id}`;
    const requestUri = `${publicOrigin}/ap/quote-request/${quote.id}`;
    await db
      .update(Posts)
      .set({
        repostSourceId: source.id,
        quoteConsentStatus: PostQuoteConsentStatus.PENDING,
      })
      .where(eq(Posts.id, quote.id))
      .returning({ id: Posts.id })
      .then(firstOrThrow);

    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    const regularNote = await projectLocalPostNote(fixture.context, quote.id);
    assert.ok(regularNote);
    assert.equal(regularNote.object.quoteId, null);

    await db
      .update(ActivityPubActors)
      .set({ inboxUri: null })
      .where(eq(ActivityPubActors.profileId, sourceAuthor.profile.id));
    await assert.rejects(
      sendLocalPostQuoteRequest({
        postId: quote.id,
        sourcePostId: source.id,
        effectId: 'test-consent',
      }),
      /delivery identity is incomplete/,
    );
    assert.equal(fixture.calls.length, 0);
    await db
      .update(ActivityPubActors)
      .set({ inboxUri: 'https://remote.example/inbox' })
      .where(eq(ActivityPubActors.profileId, sourceAuthor.profile.id));

    await sendLocalPostQuoteRequest({
      postId: quote.id,
      sourcePostId: source.id,
      effectId: 'test-consent',
    });

    assert.equal(fixture.calls.length, 1);
    const activity = fixture.calls[0]?.activity;
    assert.ok(activity instanceof QuoteRequest);
    assert.equal(activity.id?.href, requestUri);
    assert.equal(activity.objectId?.href, sourceUri);
    const instrument = await activity.getInstrument();
    assert.ok(instrument instanceof Note);
    assert.equal(instrument.id?.href, quoteUri);
    assert.equal(instrument.quoteId?.href, sourceUri);
    assert.equal(instrument.quoteUrl?.href, sourceUri);
    assert.equal(instrument.quoteAuthorizationId, null);
    assert.deepEqual(
      fixture.calls[0]?.recipients.map((recipient) => recipient.id?.href),
      [sourceAuthor.actorUri],
    );
  });

  test('production federation은 현재 Source-issued Authorization endpoint를 노출하고 철회 뒤 닫는다', async () => {
    const sourceAuthor = await createProfile({
      instanceId: localInstanceId,
      kind: InstanceKind.LOCAL,
    });
    const source = await createPost(sourceAuthor.id);
    const quoteAuthor = await createRemoteActor({ handle: 'authorization-endpoint' });
    const quote = await createPost(quoteAuthor.profile.id);
    const quoteUri = 'https://authorization-endpoint.example/notes/quote';
    await db
      .insert(ActivityPubPosts)
      .values({ postId: quote.id, uri: quoteUri, receivedAt: Temporal.Now.instant() });
    await db
      .update(Posts)
      .set({
        repostSourceId: source.id,
        quoteConsentStatus: PostQuoteConsentStatus.APPROVED,
        quoteConsentApprovalUri: null,
      })
      .where(eq(Posts.id, quote.id));
    const approvalUri = `${publicOrigin}/ap/quote-authorization/${quote.id}`;
    const { createKosmoFederation } = await import('./federation');
    const federation = createKosmoFederation();
    const request = () =>
      new Request(approvalUri, { headers: { accept: 'application/activity+json' } });
    const response = await federation.fetch(request(), { contextData: undefined });
    assert.equal(response.status, 200);
    const authorization = await response.json();
    assert.equal(authorization.id, approvalUri);
    assert.equal(authorization.type, 'QuoteAuthorization');
    assert.equal(authorization.interactionTarget, `${publicOrigin}/ap/note/${source.id}`);
    assert.equal(authorization.interactingObject, quoteUri);
    await db
      .update(Posts)
      .set({ quoteConsentStatus: PostQuoteConsentStatus.REVOKED })
      .where(eq(Posts.id, quote.id));
    const revoked = await federation.fetch(request(), { contextData: undefined });
    assert.ok(revoked.status === 403 || revoked.status === 404);
  });

  test('Source Author의 승인·거절 응답은 동일 QuoteRequest 결속과 URI-only 승인을 사용한다', async () => {
    const { canonicalOrigin: sourceOrigin, id: sourceInstanceId } = await createLocalInstance();
    const sourceAuthor = await createProfile({
      instanceId: sourceInstanceId,
      kind: InstanceKind.LOCAL,
    });
    const remoteQuoteAuthor = await createRemoteActor({ handle: 'quote-decision-author' });
    const source = await createPost(sourceAuthor.id);
    const sourceUri = sourceOrigin + '/ap/note/' + source.id;
    const quoteUri = 'https://quote-decision.example/notes/quote';
    const requestUri = 'https://quote-decision.example/quote-requests/quote';
    const remoteQuote = await createPost(remoteQuoteAuthor.profile.id);
    const approvalUri = sourceOrigin + '/ap/quote-authorization/' + remoteQuote.id;
    await db
      .insert(ActivityPubPosts)
      .values({
        postId: remoteQuote.id,
        uri: quoteUri,
        receivedAt: Temporal.Instant.from('2026-09-17T00:00:00Z'),
      })
      .onConflictDoNothing();
    const consent = await db
      .update(Posts)
      .set({
        quoteConsentApprovalUri: null,

        repostSourceId: source.id,
        quoteConsentStatus: PostQuoteConsentStatus.APPROVED,
      })
      .where(eq(Posts.id, remoteQuote.id))
      .returning({ id: Posts.id })
      .then(firstOrThrow);
    const fixture = createContextFixture(sourceOrigin);
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostQuoteDecision({
      postId: consent.id,
      effectId: 'test-consent',
      sourcePostId: source.id,
      requestUri,
    });

    assert.equal(fixture.calls.length, 1);
    const acceptance = fixture.calls[0]?.activity;
    assert.ok(acceptance instanceof Accept);
    assert.equal(acceptance.actorId?.href, sourceOrigin + '/ap/actor/' + sourceAuthor.id);
    assert.equal(acceptance.objectId?.href, requestUri);
    const authorization = await acceptance.getResult();
    assert.ok(authorization instanceof QuoteAuthorization);
    assert.equal(authorization.id?.href, approvalUri);
    assert.equal(authorization.interactingObjectId?.href, quoteUri);
    assert.equal(authorization.interactionTargetId?.href, sourceUri);
    assert.deepEqual(
      fixture.calls[0]?.recipients.map((recipient) => recipient.id?.href),
      [remoteQuoteAuthor.actorUri],
    );

    await sendLocalPostQuoteDecision({
      postId: consent.id,
      sourcePostId: source.id,
      requestUri,
      effectId: 'test-consent',
    });
    assert.equal(fixture.calls.length, 2);
    assert.equal(fixture.calls[1]?.activity.id?.href, acceptance.id?.href);

    const rejectedSource = await createPost(sourceAuthor.id);
    const rejectedRemoteQuoteAuthor = await createRemoteActor({ handle: 'quote-reject-author' });
    const rejectedQuote = await createPost(rejectedRemoteQuoteAuthor.profile.id);
    await db
      .insert(ActivityPubPosts)
      .values({
        postId: rejectedQuote.id,
        uri: 'https://quote-decision.example/notes/rejected',
        receivedAt: Temporal.Instant.from('2026-09-17T00:00:00Z'),
      })
      .onConflictDoNothing();
    const rejectedConsent = await db
      .update(Posts)
      .set({
        repostSourceId: rejectedSource.id,
        quoteConsentStatus: PostQuoteConsentStatus.REJECTED,
      })
      .where(eq(Posts.id, rejectedQuote.id))
      .returning({ id: Posts.id })
      .then(firstOrThrow);

    await sendLocalPostQuoteDecision({
      postId: rejectedConsent.id,
      effectId: 'test-rejectedConsent',
      sourcePostId: rejectedSource.id,
      requestUri: 'https://quote-decision.example/quote-requests/rejected',
    });
    assert.equal(fixture.calls.length, 3);
    assert.ok(fixture.calls[2]?.activity instanceof Reject);
  });

  test('Remote Source 삭제는 승인 전 Local Quote에도 Source 없는 Update를 보낸다', async () => {
    const quoteAuthor = await createProfile({ kind: InstanceKind.LOCAL });
    const sourceAuthor = await createRemoteActor({ handle: 'deleted-remote-source' });
    const follower = await createRemoteActor({ handle: 'revoked-local-quote-follower' });
    await db.insert(ProfileFollows).values({
      followeeProfileId: quoteAuthor.id,
      followerProfileId: follower.profile.id,
    });
    const source = await createPost(sourceAuthor.profile.id);
    const sourceUri = `https://remote.example/notes/${source.id}`;
    await db.insert(ActivityPubPosts).values({
      postId: source.id,
      receivedAt: Temporal.Instant.from('2026-09-17T00:00:00Z'),
      uri: sourceUri,
    });
    const quote = await createPost(quoteAuthor.id, { repostSourceId: source.id });
    const authoredContent = `own words ${sourceUri}`;
    assert.ok(quote.currentContentId);
    await db
      .update(PostContents)
      .set({ document: postContentDocumentFromText(authoredContent) })
      .where(eq(PostContents.id, quote.currentContentId));
    await db
      .insert(ActivityPubPosts)
      .values({
        postId: quote.id,
        uri: `${publicOrigin}/ap/note/${quote.id}`,
        receivedAt: Temporal.Instant.from('2026-09-17T00:00:00Z'),
      })
      .onConflictDoNothing();
    await db
      .update(Posts)
      .set({
        quoteConsentApprovalUri: null,

        repostSourceId: source.id,
        quoteConsentStatus: PostQuoteConsentStatus.REVOKED,
      })
      .where(eq(Posts.id, quote.id));
    await db.update(Posts).set({ state: PostState.DELETED }).where(eq(Posts.id, source.id));
    const fixture = createContextFixture();
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    await sendLocalPostQuoteRevocations(source.id);

    assert.equal(fixture.calls.length, 1);
    const activity = fixture.calls[0]?.activity;
    assert.ok(activity instanceof Update);
    const note = await activity.getObject();
    assert.ok(note instanceof Note);
    assert.equal(note.id?.href, `${publicOrigin}/ap/note/${quote.id}`);
    assert.equal(note.quoteId, null);
    assert.equal(note.quoteUrl, null);
    assert.equal(note.quoteAuthorizationId, null);
    assert.equal(note.content, `<p>own words <a href="${sourceUri}">${sourceUri}</a></p>`);
    const serialized = await note.toJsonLd();
    assert.ok(serialized !== null && typeof serialized === 'object');
    for (const property of [
      'quote',
      'quoteAuthorization',
      'quoteUrl',
      'quoteUri',
      '_misskey_quote',
    ]) {
      assert.equal(Object.hasOwn(serialized, property), false);
    }
    assert.doesNotMatch(note.content?.toString() ?? '', /quote-inline/);
    assert.deepEqual(
      fixture.calls[0]?.recipients.map((recipient) => recipient.id?.href),
      [follower.actorUri],
    );
  });

  for (const inactiveQuoteAuthor of ['profile', 'instance'] as const) {
    test(`Source 삭제 철회는 비활성 ${inactiveQuoteAuthor}의 Local Quote에도 Source 없는 Update를 보낸다`, async () => {
      const { canonicalOrigin: sourceOrigin, id: sourceInstanceId } = await createLocalInstance();
      const sourceAuthor = await createProfile({
        instanceId: sourceInstanceId,
        kind: InstanceKind.LOCAL,
      });
      const remoteQuoteAuthor = await createRemoteActor({ handle: 'revocation-author' });
      const source = await createPost(sourceAuthor.id);
      const sourceUri = sourceOrigin + '/ap/note/' + source.id;
      await db
        .update(Posts)
        .set({
          deletedAt: Temporal.Instant.from('2026-09-17T01:00:00Z'),
          state: PostState.DELETED,
        })
        .where(eq(Posts.id, source.id));
      const remoteQuote = await createPost(remoteQuoteAuthor.profile.id);
      await db
        .insert(ActivityPubPosts)
        .values({
          postId: remoteQuote.id,
          uri: 'https://revocation.example/notes/remote-quote',
          receivedAt: Temporal.Instant.from('2026-09-17T00:00:00Z'),
        })
        .onConflictDoNothing();
      const remoteConsent = await db
        .update(Posts)
        .set({
          quoteConsentApprovalUri: null,

          repostSourceId: source.id,
          quoteConsentStatus: PostQuoteConsentStatus.REVOKED,
        })
        .where(eq(Posts.id, remoteQuote.id))
        .returning({ id: Posts.id })
        .then(firstOrThrow);
      const { canonicalOrigin: quoteOrigin, id: quoteInstanceId } = await createLocalInstance();
      const localQuoteAuthor = await createProfile({
        instanceId: quoteInstanceId,
        kind: InstanceKind.LOCAL,
      });
      const localQuoteFollower = await createRemoteActor({ handle: 'local-quote-follower' });
      await db.insert(ProfileFollows).values({
        followeeProfileId: localQuoteAuthor.id,
        followerProfileId: localQuoteFollower.profile.id,
      });
      const localQuote = await createPost(localQuoteAuthor.id, { repostSourceId: source.id });
      await db
        .insert(ActivityPubPosts)
        .values({
          postId: localQuote.id,
          uri: quoteOrigin + '/ap/note/' + localQuote.id,
          receivedAt: Temporal.Instant.from('2026-09-17T00:00:00Z'),
        })
        .onConflictDoNothing();
      const localConsent = await db
        .update(Posts)
        .set({
          quoteConsentApprovalUri: null,

          repostSourceId: source.id,
          quoteConsentStatus: PostQuoteConsentStatus.REVOKED,
        })
        .where(eq(Posts.id, localQuote.id))
        .returning({ id: Posts.id })
        .then(firstOrThrow);
      const fixture = createContextFixture(quoteOrigin);
      mock.method(localOutboundFederation, 'createContext', () => fixture.context);
      await db
        .update(Profiles)
        .set({ state: ProfileState.DISABLED })
        .where(inArray(Profiles.id, [sourceAuthor.id, remoteQuoteAuthor.profile.id]));
      await db
        .update(Instances)
        .set({ state: InstanceState.SUSPENDED })
        .where(inArray(Instances.id, [sourceInstanceId, remoteQuoteAuthor.profile.instanceId]));
      if (inactiveQuoteAuthor === 'profile') {
        await db
          .update(Profiles)
          .set({ state: ProfileState.DISABLED })
          .where(eq(Profiles.id, localQuoteAuthor.id));
      } else {
        await db
          .update(Instances)
          .set({ state: InstanceState.SUSPENDED })
          .where(eq(Instances.id, quoteInstanceId));
      }
      assert.equal(await projectLocalPostNote(fixture.context, localQuote.id), null);

      await sendLocalPostQuoteRevocation({
        postId: remoteConsent.id,
        effectId: 'test-remoteConsent',
        sourcePostId: source.id,
      });
      assert.equal(fixture.calls.length, 1);
      const deletion = fixture.calls[0]?.activity;
      assert.ok(deletion instanceof Delete);
      assert.equal(
        deletion.objectId?.href,
        sourceOrigin + '/ap/quote-authorization/' + remoteQuote.id,
      );
      assert.equal(deletion.targetId?.href, sourceUri);

      await sendLocalPostQuoteRevocation({
        postId: localConsent.id,
        effectId: 'test-localConsent',
        sourcePostId: source.id,
      });
      assert.equal(fixture.calls.length, 2);
      assert.ok(fixture.calls[1]?.activity instanceof Update);
      const updatedNote = await (fixture.calls[1]?.activity as Update).getObject();
      assert.ok(updatedNote instanceof Note);
      assert.equal(updatedNote.quoteId, null);
      assert.equal(updatedNote.quoteUrl, null);
      assert.equal(updatedNote.quoteAuthorizationId, null);
      assert.equal(updatedNote.content, '<p>body</p>');
      assert.deepEqual(
        fixture.calls[1]?.recipients.map((recipient) => recipient.id?.href),
        [localQuoteFollower.actorUri],
      );
    });
  }

  test('Create Activity 실행 전에 삭제된 Post는 Create를 보내지 않는다', async () => {
    const { canonicalOrigin: authorOrigin, id: authorInstanceId } = await createLocalInstance();
    const author = await createProfile({ instanceId: authorInstanceId });
    const parentAuthor = await createRemoteActor({ handle: 'parent' });
    await db.insert(ProfileFollows).values({
      followeeProfileId: author.id,
      followerProfileId: parentAuthor.profile.id,
    });
    const parent = await createPost(parentAuthor.profile.id);
    const reply = await createPost(author.id, { replyParentId: parent.id });
    const deletedAt = Temporal.Instant.from('2026-07-28T01:00:00Z');
    await db
      .update(Posts)
      .set({ deletedAt, state: PostState.DELETED })
      .where(eq(Posts.id, reply.id));
    const actualContext = localOutboundFederation.createContext(new URL(authorOrigin), {
      localInstanceId: authorInstanceId,
    });
    assert.equal(actualContext.canonicalOrigin, authorOrigin);
    assert.equal(actualContext.getActorUri(author.id).origin, authorOrigin);
    const fixture = createContextFixture(authorOrigin);
    const createContext = mock.method(
      localOutboundFederation,
      'createContext',
      (origin: URL, data: { readonly localInstanceId: string }) => {
        assert.equal(origin.href, `${authorOrigin}/`);
        assert.equal(data.localInstanceId, authorInstanceId);
        return fixture.context;
      },
    );

    await sendLocalPostCreate(reply.id);
    assert.equal(createContext.mock.callCount(), 0);

    await sendLocalPostDelete(reply.id);

    assert.equal(createContext.mock.callCount(), 1);
    assert.equal(fixture.calls.length, 1);
    const call = fixture.calls[0];
    assert.ok(call?.activity instanceof Delete);
    assert.equal(call.activity.id?.href, `${authorOrigin}/ap/note/${reply.id}#delete`);
    assert.equal(call.activity.objectId?.href, `${authorOrigin}/ap/note/${reply.id}`);
    assert.equal(call.activity.published?.toString(), deletedAt.toString());
    assert.deepEqual(call.options, { preferSharedInbox: true });
    assert.deepEqual(
      call.recipients.map((recipient) => recipient.id?.href),
      [parentAuthor.actorUri],
    );
  });

  test('disabled Profile의 Content Tombstone도 보존된 actor key로 Delete를 handoff한다', async () => {
    const { canonicalOrigin: authorOrigin, id: authorInstanceId } = await createLocalInstance();
    const author = await createProfile({ instanceId: authorInstanceId });
    const follower = await createRemoteActor({ handle: 'disabled-author-follower' });
    await db.insert(ProfileFollows).values({
      followeeProfileId: author.id,
      followerProfileId: follower.profile.id,
    });
    const post = await createPost(author.id);
    const actualContext = localOutboundFederation.createContext(new URL(authorOrigin), {
      localInstanceId: authorInstanceId,
    });
    assert.equal((await actualContext.getActorKeyPairs(author.id)).length, 2);

    const deletedAt = Temporal.Instant.from('2026-07-28T02:30:00Z');
    await db
      .update(Posts)
      .set({ deletedAt, state: PostState.DELETED })
      .where(eq(Posts.id, post.id));
    await db
      .update(Profiles)
      .set({ state: ProfileState.DISABLED })
      .where(eq(Profiles.id, author.id));
    assert.equal((await actualContext.getActorKeyPairs(author.id)).length, 2);

    const fixture = createContextFixture(authorOrigin);
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);
    await sendLocalPostDelete(post.id);

    assert.equal(fixture.calls.length, 1);
    const activity = fixture.calls[0]?.activity;
    assert.ok(activity instanceof Delete);
    assert.equal(activity.id?.href, `${authorOrigin}/ap/note/${post.id}#delete`);
    assert.equal(activity.published?.toString(), deletedAt.toString());
  });

  test('Create queue handoff 중 Delete는 row lock이나 보정 handoff 없이 commit한다', async () => {
    const author = await createProfile({ kind: InstanceKind.LOCAL });
    const follower = await createRemoteActor({ handle: 'concurrent-delete-follower' });
    await db.insert(ProfileFollows).values({
      followeeProfileId: author.id,
      followerProfileId: follower.profile.id,
    });
    const post = await createPost(author.id);
    const handoffStarted = Promise.withResolvers<void>();
    const releaseHandoff = Promise.withResolvers<void>();
    const fixture = createContextFixture(publicOrigin, async (callIndex) => {
      if (callIndex === 1) {
        handoffStarted.resolve();
        await releaseHandoff.promise;
      }
    });
    mock.method(localOutboundFederation, 'createContext', () => fixture.context);

    const createHandoff = sendLocalPostCreate(post.id);
    await handoffStarted.promise;

    const deletedAt = Temporal.Instant.from('2026-07-28T03:00:00Z');
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        db.update(Posts).set({ deletedAt, state: PostState.DELETED }).where(eq(Posts.id, post.id)),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('Delete waited for Create queue handoff')),
            500,
          );
        }),
      ]);
    } finally {
      clearTimeout(timeout);
      releaseHandoff.resolve();
    }
    await createHandoff;
    await sendLocalPostDelete(post.id);

    assert.deepEqual(
      fixture.calls.map((call) => call.activity.constructor),
      [Create, Delete],
    );
  });
});

interface SendActivityCall {
  readonly activity: Activity;
  readonly options: { readonly preferSharedInbox: boolean };
  readonly recipients: Recipient[];
  readonly sender: { readonly identifier: string };
}

const createContextFixture = (
  canonicalOrigin = publicOrigin,
  beforeSend?: (callIndex: number) => Promise<void>,
) => {
  const calls: SendActivityCall[] = [];
  const context = {
    canonicalOrigin,
    getActorUri: (identifier: string) => new URL(`/ap/actor/${identifier}`, canonicalOrigin),
    sendActivity: async (
      sender: { identifier: string },
      recipients: Recipient | Recipient[],
      activity: Activity,
      options: { preferSharedInbox: boolean },
    ) => {
      calls.push({
        activity,
        options,
        recipients: Array.isArray(recipients) ? recipients : [recipients],
        sender,
      });
      await beforeSend?.(calls.length);
    },
  } as Context<void>;
  return { calls, context };
};

const createLocalInstance = async () => {
  const domain = `${crypto.randomUUID()}.local.example`;
  const canonicalOrigin = `https://${domain}`;
  const instance = await db
    .insert(Instances)
    .values({ canonicalOrigin, domain, kind: InstanceKind.LOCAL, state: InstanceState.ACTIVE })
    .returning()
    .then(firstOrThrow);
  testInstanceIds.push(instance.id);
  return { canonicalOrigin, id: instance.id };
};

const createProfile = async ({
  handle = `profile-${crypto.randomUUID()}`,
  instanceId,
  kind = InstanceKind.ACTIVITYPUB,
}: {
  handle?: string;
  instanceId?: string;
  kind?: InstanceKind;
}) => {
  const resolvedInstanceId =
    instanceId ??
    (kind === InstanceKind.LOCAL
      ? localInstanceId
      : await db
          .insert(Instances)
          .values({
            domain: `${crypto.randomUUID()}.example`,
            kind,
            state: InstanceState.ACTIVE,
          })
          .returning({ id: Instances.id })
          .then(firstOrThrow)
          .then(({ id }) => {
            testInstanceIds.push(id);
            return id;
          }));
  assert.ok(resolvedInstanceId);
  const profile = await db
    .insert(Profiles)
    .values({
      displayName: handle,
      followPolicy: ProfileFollowPolicy.OPEN,
      handle,
      instanceId: resolvedInstanceId,
      normalizedHandle: handle,
      state: ProfileState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  testProfileIds.push(profile.id);
  return profile;
};

const createRemoteActor = async ({
  handle,
  instanceId,
  instanceState = InstanceState.ACTIVE,
  sharedInbox = false,
}: {
  handle: string;
  instanceId?: string;
  instanceState?: InstanceState;
  sharedInbox?: boolean;
}) => {
  const instance = instanceId
    ? await db.select().from(Instances).where(eq(Instances.id, instanceId)).then(firstOrThrow)
    : await db
        .insert(Instances)
        .values({
          domain: `${crypto.randomUUID()}.remote.example`,
          kind: InstanceKind.ACTIVITYPUB,
          state: instanceState,
        })
        .returning()
        .then(firstOrThrow);
  if (!instanceId) {
    testInstanceIds.push(instance.id);
  }
  const profile = await createProfile({ handle, instanceId: instance.id });
  const actorUri = `https://${instance.domain}/users/${handle}`;
  const sharedInboxUri = sharedInbox ? `https://${instance.domain}/inbox` : null;
  await db.insert(ActivityPubActors).values({
    inboxUri: `${actorUri}/inbox`,
    profileId: profile.id,
    sharedInboxUri,
    type: ActivityPubActorType.PERSON,
    uri: actorUri,
  });
  return { actorUri, profile, sharedInboxUri };
};

const createPost = async (
  profileId: string,
  {
    media = [],
    replyParentId = null,
    repostSourceId = null,
    sensitiveMedia = false,
    visibility = PostVisibility.PUBLIC,
  }: {
    media?: readonly { readonly altText: string | null; readonly mediaId: string }[];
    replyParentId?: string | null;
    repostSourceId?: string | null;
    sensitiveMedia?: boolean;
    visibility?: PostVisibility;
  } = {},
) => {
  const post = await db
    .insert(Posts)
    .values({ profileId, replyParentId, repostSourceId, state: PostState.ACTIVE, visibility })
    .returning()
    .then(firstOrThrow);
  for (const { altText, mediaId } of media) {
    await db.update(Media).set({ altText }).where(eq(Media.id, mediaId));
  }
  const content = await db
    .insert(PostContents)
    .values({
      document: {
        body: {
          ...(sensitiveMedia ? { attrs: { sensitiveMedia: true } } : {}),
          content: [
            { content: [{ text: 'body', type: 'text' }], type: 'paragraph' },
            ...media.map(({ mediaId }) => ({
              attrs: { mediaId },
              type: 'media' as const,
            })),
          ],
          type: 'doc',
        },
        summary: null,
        version: 1,
      },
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

const mentionDocument = (profileIds: readonly string[]) => ({
  body: {
    content: [
      {
        content: profileIds.map((profileId) => ({
          attrs: { profileId },
          type: 'mention' as const,
        })),
        type: 'paragraph' as const,
      },
    ],
    type: 'doc' as const,
  },
  summary: null,
  version: 1 as const,
});

const addPostMentions = async (postContentId: string, profileIds: readonly string[]) => {
  await db
    .update(PostContents)
    .set({ document: mentionDocument(profileIds) })
    .where(eq(PostContents.id, postContentId));
  await db
    .insert(PostMentions)
    .values(profileIds.map((profileId) => ({ postContentId, profileId })));
};

const createPostContentWithMentions = async (postId: string, profileIds: readonly string[]) => {
  const content = await db
    .insert(PostContents)
    .values({ document: mentionDocument(profileIds), postId })
    .returning()
    .then(firstOrThrow);
  await db
    .insert(PostMentions)
    .values(profileIds.map((profileId) => ({ postContentId: content.id, postId, profileId })));
  return content.id;
};

const createMedia = async (
  profileId: string,
  storageReference: string,
  url: string,
  mediaType: string,
) => {
  const account = await db
    .insert(Accounts)
    .values({
      displayName: `media-${crypto.randomUUID()}`,
      oidcSubject: `media-${crypto.randomUUID()}`,
      state: AccountState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  testAccountIds.push(account.id);
  return db
    .insert(Media)
    .values({
      accountId: account.id,
      mediaType,
      url,
      profileId,
      readyAt: Temporal.Now.instant(),
      source: MediaSource.LOCAL,
      state: MediaState.READY,
      storageReference,
      uploadExpiresAt: Temporal.Now.instant().add({ minutes: 5 }),
    })
    .returning()
    .then(firstOrThrow);
};

const cleanTestRows = async () => {
  if (testProfileIds.length === 0) {
    return;
  }
  const postIds = await db
    .select({ id: Posts.id })
    .from(Posts)
    .where(inArray(Posts.profileId, testProfileIds))
    .then((rows) => rows.map(({ id }) => id));
  if (postIds.length > 0) {
    await db.update(Posts).set({ currentContentId: null }).where(inArray(Posts.id, postIds));
    await db.delete(PostContents).where(inArray(PostContents.postId, postIds));
    await db.delete(Posts).where(inArray(Posts.id, postIds));
  }
  if (testHashtagIds.length > 0) {
    await db.delete(Hashtags).where(inArray(Hashtags.id, testHashtagIds));
  }
  await db.delete(Media).where(inArray(Media.profileId, testProfileIds));
  await db.delete(Profiles).where(inArray(Profiles.id, testProfileIds));
  if (testAccountIds.length > 0) {
    await db.delete(Accounts).where(inArray(Accounts.id, testAccountIds));
  }
  if (testInstanceIds.length > 0) {
    await db.delete(Instances).where(inArray(Instances.id, testInstanceIds));
  }
  testInstanceIds = [];
  testHashtagIds = [];
  testAccountIds = [];
  testProfileIds = [];
};
