import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, mock, test } from 'node:test';
import { createFederation, MemoryKvStore } from '@fedify/fedify';
import {
  Accept,
  Create,
  Endpoints,
  Follow,
  Image,
  Note,
  Person,
  PUBLIC_COLLECTION,
  Update,
} from '@fedify/vocab';
import {
  ActivityPubActorType,
  InstanceKind,
  InstanceState,
  PostState,
  PostVisibility,
  ProfileFollowPolicy,
  ProfileMediaKind,
  ProfileState,
} from '@kosmo/core/enums';
import { postContentDocumentToText } from '@kosmo/core/post-content/server';
import { temporalClient } from '@kosmo/core/temporal/client';
import {
  executeProfileFollowPairTransition,
  profileFollowPairWorkflowId,
} from '@kosmo/core/temporal/follow-command';
import { remoteProfileUpdateWorkflow } from '@kosmo/core/temporal/workflows';
import { and, eq, inArray } from 'drizzle-orm';
import { setInboundObservabilityReporter } from './inbound-observability';
import type { DocumentLoader, InboxContext } from '@fedify/fedify';
import type * as CoreDb from '@kosmo/core/db';
import type * as CoreSeed from '@kosmo/core/db/seed';
import type { ProfileFollowPair } from '@kosmo/core/services';
import type { RemoteProfileUpdateInput } from '@kosmo/core/temporal/workflows';
import type { handleInboundAccept as HandleInboundAccept } from './inbound-accept';
import type { handleInboundCreate as HandleInboundCreate } from './inbound-create';
import type { InboundObservation } from './inbound-observability';
import type { handleInboundUpdate as HandleInboundUpdate } from './inbound-update';

const publicOrigin = 'http://127.0.0.1:4173';
const databaseUrl = process.env.DATABASE_URL ?? 'postgres://kosmo:kosmo@localhost:54329/kosmo_test';
const remoteActorUri = new URL('https://remote.example/users/alice');
const firstLocalProfileId = '019f7abc-1111-7777-8888-123456789abc';
const secondLocalProfileId = '019f7abc-2222-7777-8888-123456789abc';

let ActivityPubActors: typeof CoreDb.ActivityPubActors;
let ActivityPubPosts: typeof CoreDb.ActivityPubPosts;
let PostContents: typeof CoreDb.PostContents;
let db: typeof CoreDb.db;
let first: typeof CoreDb.first;
let firstOrThrow: typeof CoreDb.firstOrThrow;
let Instances: typeof CoreDb.Instances;
let Media: typeof CoreDb.Media;
let pg: typeof CoreDb.pg;
let ProfileFollowRequests: typeof CoreDb.ProfileFollowRequests;
let ProfileFollows: typeof CoreDb.ProfileFollows;
let ProfileMedia: typeof CoreDb.ProfileMedia;
let ProfilePinnedPosts: typeof CoreDb.ProfilePinnedPosts;
let Posts: typeof CoreDb.Posts;
let Profiles: typeof CoreDb.Profiles;
let handleInboundAccept: typeof HandleInboundAccept;
let handleInboundUpdate: typeof HandleInboundUpdate;
let runInboundCreate: typeof HandleInboundCreate;
let localInstanceId: string;

describe('inbound actor Update', () => {
  before(async () => {
    process.env.DATABASE_URL = databaseUrl;
    process.env.PUBLIC_ORIGIN = publicOrigin;
    ({
      ActivityPubActors,
      ActivityPubPosts,
      db,
      first,
      firstOrThrow,
      Instances,
      Media,
      pg,
      PostContents,
      ProfileFollowRequests,
      ProfileFollows,
      ProfileMedia,
      ProfilePinnedPosts,
      Posts,
      Profiles,
    } = await import('@kosmo/core/db'));
    const { seedDatabase } = (await import('@kosmo/core/db/seed')) as typeof CoreSeed;
    ({ handleInboundAccept } = await import('./inbound-accept'));
    ({ handleInboundUpdate } = await import('./inbound-update'));
    ({ handleInboundCreate: runInboundCreate } = await import('./inbound-create'));
    const { localInstance } = await seedDatabase({ publicOrigin });
    localInstanceId = localInstance.id;
  });

  beforeEach(async () => {
    await cleanFixtures();
    mock.restoreAll();
  });

  afterEach(async () => {
    await cleanFixtures();
  });

  after(async () => {
    await pg.end();
  });

  test('Update handler dispatches the supplied actor and receipt to its dedicated Workflow', async () => {
    const receivedAt = Temporal.Instant.from('2026-07-31T05:00:00Z');
    const actor = createActor();
    const actorJsonLd = await actor.toJsonLd({ format: 'expand' });
    const lookupObject = mock.fn(async () => {
      throw new Error('Update dispatch must not fetch through the inbox Context');
    });
    const execute = mock.method(
      temporalClient.workflow,
      'execute',
      async (workflow: unknown, options: unknown) => {
        assert.equal(workflow, remoteProfileUpdateWorkflow.workflow);
        assert.ok(options && typeof options === 'object');
        const workflowOptions = options as { args?: unknown[]; workflowId?: string };
        const input = workflowOptions.args?.[0] as RemoteProfileUpdateInput;
        assert.deepEqual(input, {
          actorUri: remoteActorUri.href,
          actorJsonLd,
          receipt: { receivedAt: receivedAt.toString() },
        });
        assert.equal(
          workflowOptions.workflowId,
          remoteProfileUpdateWorkflow.workflowIdFromArgs(input),
        );
        return null as never;
      },
    );

    await handleInboundUpdate(
      { ...createContext(), lookupObject } as unknown as InboxContext<void>,
      new Update({ actor: remoteActorUri, object: actor }),
      receivedAt,
    );

    assert.equal(lookupObject.mock.calls.length, 0);
    assert.equal(execute.mock.calls.length, 1);
  });

  test('refreshes profile projection and endpoint metadata in both policy directions', async () => {
    const fixture = await createRemoteActor(ProfileFollowPolicy.OPEN);
    const firstReceivedAt = Temporal.Instant.from('2026-07-31T05:00:00Z');
    const context = createContext();
    const approvalRequired = createActor({
      icon: new Image({
        mediaType: 'image/png',
        name: 'Updated avatar',
        url: new URL('https://remote.example/media/avatar.png'),
      }),
      image: new Image({
        mediaType: 'image/webp',
        name: 'Updated header',
        url: new URL('https://remote.example/media/header.webp'),
      }),
      manuallyApprovesFollowers: true,
      name: 'Alice Updated',
      summary: '<p>Updated <strong>bio</strong></p>',
    });

    await handleInboundUpdate(
      context,
      new Update({ actor: remoteActorUri, object: approvalRequired }),
      firstReceivedAt,
    );

    let stored = await readRemoteActor(fixture.profile.id);
    assert.equal(stored.profile.displayName, 'Alice Updated');
    assert.equal(stored.profile.bio, 'Updated bio');
    assert.equal(stored.profile.followPolicy, ProfileFollowPolicy.APPROVAL_REQUIRED);
    assert.equal(stored.actor.inboxUri, 'https://remote.example/users/alice/inbox-updated');
    assert.equal(stored.actor.sharedInboxUri, 'https://remote.example/inbox-updated');
    assert.equal(stored.actor.lastFetchedAt?.toString(), firstReceivedAt.toString());
    assert.deepEqual(await readProfileMedia(fixture.profile.id), [
      {
        altText: 'Updated avatar',
        kind: ProfileMediaKind.AVATAR,
        url: 'https://remote.example/media/avatar.png',
      },
      {
        altText: 'Updated header',
        kind: ProfileMediaKind.HEADER,
        url: 'https://remote.example/media/header.webp',
      },
    ]);

    const secondReceivedAt = firstReceivedAt.add({ seconds: 1 });
    await handleInboundUpdate(
      context,
      new Update({
        actor: remoteActorUri,
        object: createActor({ manuallyApprovesFollowers: false }),
      }),
      secondReceivedAt,
    );

    stored = await readRemoteActor(fixture.profile.id);
    assert.equal(stored.profile.followPolicy, ProfileFollowPolicy.OPEN);
    assert.equal(stored.actor.lastFetchedAt?.toString(), secondReceivedAt.toString());
    assert.deepEqual(await readProfileMedia(fixture.profile.id), []);
    assert.equal(await db.$count(Media, eq(Media.profileId, fixture.profile.id)), 2);
  });

  test('verified Actor Update clears remote pins when Featured is removed', async () => {
    const fixture = await createRemoteActor(ProfileFollowPolicy.OPEN);
    const updatedAt = Temporal.Instant.from('2026-07-31T05:00:01Z');
    const post = await db
      .insert(Posts)
      .values({
        profileId: fixture.profile.id,
        state: PostState.ACTIVE,
        visibility: PostVisibility.PUBLIC,
      })
      .returning()
      .then(firstOrThrow);
    await db.insert(ProfilePinnedPosts).values({
      orderKey: Buffer.from([128, 0]) as CoreDb.ProfilePinOrderKey,
      position: 0,
      postId: post.id,
      profileId: fixture.profile.id,
    });

    await handleInboundUpdate(
      createContext(),
      new Update({
        actor: remoteActorUri,
        object: createActor({ featured: null }),
      }),
      updatedAt,
    );

    assert.deepEqual(
      await db
        .select({ position: ProfilePinnedPosts.position, postId: ProfilePinnedPosts.postId })
        .from(ProfilePinnedPosts)
        .where(eq(ProfilePinnedPosts.profileId, fixture.profile.id)),
      [],
    );
    const stored = await readRemoteActor(fixture.profile.id);
    assert.equal(stored.actor.lastFetchedAt?.toString(), updatedAt.toString());
  });

  test('ignores mismatched Note and actor updates without document loading', async () => {
    const fixture = await createRemoteActor(ProfileFollowPolicy.OPEN);
    const localProfile = await createLocalActor(firstLocalProfileId, 'update-local-collision');
    const before = await readRemoteActor(fixture.profile.id);
    const documentLoader = mock.fn(async () => {
      throw new Error('inbox document loader must not run');
    });
    const context = createContext(null, documentLoader);
    const otherActorUri = new URL('https://remote.example/users/mallory');
    const unknownActorUri = new URL('https://unknown.example/users/alice');
    const localActorUri = new URL(`/ap/actor/${firstLocalProfileId}`, publicOrigin);

    const rejected = [
      new Update({ actor: remoteActorUri, object: createActor({ id: otherActorUri }) }),
      new Update({ actor: remoteActorUri, object: new Note({ id: remoteActorUri }) }),
      new Update({
        actor: remoteActorUri,
        object: new Note({ id: new URL('https://remote.example/notes/unattributed') }),
      }),
      new Update({
        actor: remoteActorUri,
        object: new Note({
          id: new URL('https://remote.example/notes/mallory'),
          attribution: otherActorUri,
        }),
      }),
      new Update({ actor: unknownActorUri, object: createActor({ id: unknownActorUri }) }),
      new Update({
        actor: localActorUri,
        object: createActor({ id: localActorUri, preferredUsername: 'local' }),
      }),
      new Update({
        actors: [remoteActorUri, otherActorUri],
        object: createActor(),
      }),
    ];

    for (const update of rejected) {
      await handleInboundUpdate(context, update);
    }

    assert.deepEqual(await readRemoteActor(fixture.profile.id), before);
    assert.equal(
      await db
        .select({ displayName: Profiles.displayName })
        .from(Profiles)
        .where(eq(Profiles.id, localProfile.id))
        .then(firstOrThrow)
        .then(({ displayName }) => displayName),
      'update-local-collision',
    );
    assert.equal(documentLoader.mock.calls.length, 0);
    assert.equal(
      await db
        .select()
        .from(ActivityPubActors)
        .where(eq(ActivityPubActors.uri, unknownActorUri.href))
        .then((rows) => rows.length),
      0,
    );
  });

  test('logs a failed Update object lookup once and returns', async () => {
    await createRemoteActor(ProfileFollowPolicy.OPEN);
    const logs: unknown[] = [];
    const captures: unknown[] = [];
    const restore = setInboundObservabilityReporter({
      captureException: (error) => captures.push(error),
      log: (observation) => logs.push(observation),
    });

    try {
      await handleInboundUpdate(
        createContext(),
        new Update({ actor: remoteActorUri, object: remoteActorUri }),
      );

      assert.equal(captures.length, 0);
      assert.deepEqual(logs, [
        {
          activityType: 'Update',
          actorOrigin: remoteActorUri.origin,
          handler: 'update',
          objectOrigin: remoteActorUri.origin,
          outcome: 'external_failure',
          phase: 'object_lookup',
          reasonCode: 'update_object_lookup_failed',
        },
      ]);
    } finally {
      restore();
    }
  });

  test('processes a duplicate update idempotently', async () => {
    const fixture = await createRemoteActor(ProfileFollowPolicy.OPEN);
    const receivedAt = Temporal.Instant.from('2026-07-31T05:00:00Z');
    const update = new Update({
      actor: remoteActorUri,
      id: new URL('https://remote.example/activities/update-1'),
      object: createActor({ manuallyApprovesFollowers: true }),
    });

    await handleInboundUpdate(createContext(), update, receivedAt);
    await handleInboundUpdate(createContext(), update, receivedAt);

    const stored = await readRemoteActor(fixture.profile.id);
    assert.equal(stored.profile.followPolicy, ProfileFollowPolicy.APPROVAL_REQUIRED);
    assert.equal(stored.actor.lastFetchedAt?.toString(), receivedAt.toString());
    assert.equal(
      await countPair(ProfileFollowRequests, firstLocalProfileId, fixture.profile.id),
      0,
    );
    assert.equal(await countPair(ProfileFollows, firstLocalProfileId, fixture.profile.id), 0);
  });

  test('keeps the newer actor projection when an older Update arrives later', async () => {
    const fixture = await createRemoteActor(ProfileFollowPolicy.OPEN);
    const newerReceivedAt = Temporal.Instant.from('2026-07-31T05:00:00Z');
    const olderReceivedAt = newerReceivedAt.subtract({ seconds: 1 });

    await handleInboundUpdate(
      createContext(),
      new Update({
        actor: remoteActorUri,
        id: new URL('https://remote.example/activities/update-newer'),
        object: createActor({ name: 'Newer Alice' }),
      }),
      newerReceivedAt,
    );
    await handleInboundUpdate(
      createContext(),
      new Update({
        actor: remoteActorUri,
        id: new URL('https://remote.example/activities/update-older'),
        object: createActor({ name: 'Older Alice' }),
      }),
      olderReceivedAt,
    );

    const stored = await readRemoteActor(fixture.profile.id);
    assert.equal(stored.profile.displayName, 'Newer Alice');
    assert.equal(stored.actor.lastFetchedAt?.toString(), newerReceivedAt.toString());
  });

  test('preserves an established relation and applies refreshed policy to new Follow and Accept', async () => {
    const remote = await createRemoteActor(ProfileFollowPolicy.OPEN);
    const establishedLocal = await createLocalActor(firstLocalProfileId, 'established');
    const pendingLocal = await createLocalActor(secondLocalProfileId, 'pending');
    await db.insert(ProfileFollows).values({
      followeeProfileId: remote.profile.id,
      followerProfileId: establishedLocal.id,
    });
    await db
      .update(Profiles)
      .set({ followingCount: 1 })
      .where(eq(Profiles.id, establishedLocal.id));
    await db.update(Profiles).set({ followersCount: 1 }).where(eq(Profiles.id, remote.profile.id));

    await handleInboundUpdate(
      createContext(),
      new Update({
        actor: remoteActorUri,
        object: createActor({ manuallyApprovesFollowers: true }),
      }),
    );

    assert.equal(await countPair(ProfileFollows, establishedLocal.id, remote.profile.id), 1);
    assert.deepEqual(await readCounts(establishedLocal.id, remote.profile.id), {
      follower: 1,
      followee: 1,
    });

    mock.method(console, 'error', () => undefined);
    const pair = { followerProfileId: pendingLocal.id, followeeProfileId: remote.profile.id };
    const followed = await executeProfileFollowPairTransition({
      pair,
      command: {
        kind: 'FOLLOW',
        origin: 'LOCAL',
      },
    });
    assert.equal(followed.result.commandKind, 'FOLLOW');
    if (followed.result.commandKind !== 'FOLLOW') {
      assert.fail('Expected Follow transition');
    }
    assert.equal(followed.result.kind, 'PENDING');
    assert.equal(await countPair(ProfileFollows, pendingLocal.id, remote.profile.id), 0);
    assert.equal(await countPair(ProfileFollowRequests, pendingLocal.id, remote.profile.id), 1);
    assert.deepEqual(await readCounts(pendingLocal.id, remote.profile.id), {
      follower: 0,
      followee: 1,
    });

    if (followed.result.kind !== 'PENDING') {
      assert.fail('Expected pending follow request');
    }
    const request = followed.profileFollowRequest!;
    const follow = new Follow({
      actor: new URL(`/ap/actor/${pendingLocal.id}`, publicOrigin),
      id: new URL(`/ap/follow/${request.id}`, publicOrigin),
      object: remoteActorUri,
      published: request.createdAt,
    });
    await handleInboundAccept(
      createContext(pendingLocal.id),
      new Accept({ actor: remoteActorUri, object: follow }),
    );

    assert.equal(await countPair(ProfileFollowRequests, pendingLocal.id, remote.profile.id), 0);
    assert.equal(await countPair(ProfileFollows, establishedLocal.id, remote.profile.id), 1);
    assert.equal(await countPair(ProfileFollows, pendingLocal.id, remote.profile.id), 1);
    assert.deepEqual(await readCounts(pendingLocal.id, remote.profile.id), {
      follower: 1,
      followee: 2,
    });
    await assertFollowPairCompleted(pair);
  });

  test('creates an established Follow immediately after policy refreshes to open', async () => {
    const remote = await createRemoteActor(ProfileFollowPolicy.APPROVAL_REQUIRED);
    const local = await createLocalActor(firstLocalProfileId, 'update-local-open');

    await handleInboundUpdate(
      createContext(),
      new Update({
        actor: remoteActorUri,
        object: createActor({ manuallyApprovesFollowers: false }),
      }),
    );

    mock.method(console, 'error', () => undefined);
    const pair = { followerProfileId: local.id, followeeProfileId: remote.profile.id };
    const followed = await executeProfileFollowPairTransition({
      pair,
      command: {
        kind: 'FOLLOW',
        origin: 'LOCAL',
      },
    });

    assert.equal(followed.result.commandKind, 'FOLLOW');
    if (followed.result.commandKind !== 'FOLLOW') {
      assert.fail('Expected Follow transition');
    }
    assert.equal(followed.result.kind, 'ESTABLISHED');
    assert.equal(await countPair(ProfileFollowRequests, local.id, remote.profile.id), 0);
    assert.equal(await countPair(ProfileFollows, local.id, remote.profile.id), 1);
    assert.deepEqual(await readCounts(local.id, remote.profile.id), {
      follower: 1,
      followee: 1,
    });
    await assertFollowPairCompleted(pair);
  });

  describe('inbound Note Update', () => {
    const firstEditedAt = Temporal.Instant.from('2026-07-16T01:00:00Z');
    const olderEditedAt = Temporal.Instant.from('2026-07-16T00:30:00Z');

    test('content change creates a revision and records the Note updated time', async () => {
      await createNoteActor();
      await storeRemoteNote(createRemoteNote({ content: 'Hello' }));
      const before = await readRemotePost(noteUri);

      await runNoteUpdate(createRemoteNote({ content: 'Edited', updated: firstEditedAt }));

      const after = await readRemotePost(noteUri);
      assert.notEqual(after.post.currentContentId, before.post.currentContentId);
      assert.equal(after.contents.length, 2);
      assert.equal(postContentDocumentToText(after.currentContent.document), 'Edited');
      assert.equal(after.post.lastEditedAt?.toString(), firstEditedAt.toString());
    });

    test('Update with the same content creates no revision', async () => {
      await createNoteActor();
      await storeRemoteNote(createRemoteNote({ content: 'Hello' }));
      const before = await readRemotePost(noteUri);

      const observations = await runNoteUpdate(
        createRemoteNote({ content: 'Hello', updated: firstEditedAt }),
      );

      const after = await readRemotePost(noteUri);
      assert.equal(after.post.currentContentId, before.post.currentContentId);
      assert.equal(after.contents.length, 1);
      assert.deepEqual(observations, [{ outcome: 'noop', reasonCode: 'note_update_unchanged' }]);
    });

    test('Update older than the stored edit is stale and keeps the current revision', async () => {
      await createNoteActor();
      await storeRemoteNote(createRemoteNote({ content: 'Hello' }));
      await runNoteUpdate(createRemoteNote({ content: 'Edited', updated: firstEditedAt }));
      const before = await readRemotePost(noteUri);

      const observations = await runNoteUpdate(
        createRemoteNote({ content: 'Older', updated: olderEditedAt }),
      );

      const after = await readRemotePost(noteUri);
      assert.equal(after.post.currentContentId, before.post.currentContentId);
      assert.equal(after.contents.length, 2);
      assert.equal(after.post.lastEditedAt?.toString(), firstEditedAt.toString());
      assert.deepEqual(observations, [{ outcome: 'noop', reasonCode: 'note_update_stale' }]);
    });

    test('Update for an unknown Note is a noop and creates no Post', async () => {
      const profile = await createNoteActor();
      const unknownUri = new URL('https://remote.example/notes/unknown');

      const observations = await runNoteUpdate(
        createRemoteNote({ content: 'Edited', id: unknownUri, updated: firstEditedAt }),
      );

      assert.deepEqual(observations, [
        { outcome: 'noop', reasonCode: 'note_update_target_missing' },
      ]);
      const mappings = await db
        .select()
        .from(ActivityPubPosts)
        .where(eq(ActivityPubPosts.uri, unknownUri.href));
      assert.equal(mappings.length, 0);
      const posts = await db.select().from(Posts).where(eq(Posts.profileId, profile.id));
      assert.equal(posts.length, 0);
    });

    test('Update for a deleted Post is a noop and keeps the tombstone state', async () => {
      const profile = await createNoteActor();
      await storeRemoteNote(createRemoteNote({ content: 'Hello' }));
      const before = await readRemotePost(noteUri);
      await db
        .update(Posts)
        .set({ state: PostState.DELETED })
        .where(eq(Posts.profileId, profile.id));

      const observations = await runNoteUpdate(
        createRemoteNote({ content: 'Edited', updated: firstEditedAt }),
      );

      const after = await readRemotePost(noteUri);
      assert.equal(after.post.state, PostState.DELETED);
      assert.equal(after.post.currentContentId, before.post.currentContentId);
      assert.equal(after.contents.length, 1);
      assert.deepEqual(observations, [
        { outcome: 'noop', reasonCode: 'note_update_target_inactive' },
      ]);
    });

    test('Update from a suspended author is a noop and keeps the current revision', async () => {
      const profile = await createNoteActor();
      await storeRemoteNote(createRemoteNote({ content: 'Hello' }));
      const before = await readRemotePost(noteUri);
      await db
        .update(Profiles)
        .set({ state: ProfileState.SUSPENDED })
        .where(eq(Profiles.id, profile.id));

      const observations = await runNoteUpdate(
        createRemoteNote({ content: 'Edited', updated: firstEditedAt }),
      );

      const after = await readRemotePost(noteUri);
      assert.equal(after.post.currentContentId, before.post.currentContentId);
      assert.equal(after.contents.length, 1);
      assert.deepEqual(observations, [{ outcome: 'noop', reasonCode: 'unusable_author' }]);
    });
  });
});

const assertFollowPairCompleted = async (pair: ProfileFollowPair): Promise<void> => {
  const handle = temporalClient.workflow.getHandle(profileFollowPairWorkflowId(pair));
  await temporalClient.withDeadline(Date.now() + 30_000, () => handle.result());
};

const noteUri = new URL('https://remote.example/notes/1');

const uriFederation = createFederation<void>({ kv: new MemoryKvStore() });
uriFederation.setObjectDispatcher(Note, '/ap/note/{id}', () => null);
const uriContext = uriFederation.createContext(new URL(publicOrigin), undefined);

const createNoteContext = (): InboxContext<void> =>
  ({
    ...createContext(),
    parseUri: (uri: URL | null) => uriContext.parseUri(uri),
  }) as unknown as InboxContext<void>;

const createNoteActor = async () => {
  const instance = await db
    .insert(Instances)
    .values({
      canonicalOrigin: 'https://remote.example',
      domain: 'remote.example',
      kind: InstanceKind.ACTIVITYPUB,
      state: InstanceState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  const profile = await db
    .insert(Profiles)
    .values({
      displayName: 'alice',
      followPolicy: ProfileFollowPolicy.OPEN,
      handle: 'alice',
      instanceId: instance.id,
      normalizedHandle: 'alice',
    })
    .returning()
    .then(firstOrThrow);
  // 최근 fetch로 두어야 Note 처리 중 프로필 갱신 워크플로가 원격 조회를 하지 않는다.
  await db.insert(ActivityPubActors).values({
    followersUri: `${remoteActorUri.href}/followers`,
    lastFetchedAt: Temporal.Now.instant(),
    profileId: profile.id,
    type: ActivityPubActorType.PERSON,
    uri: remoteActorUri.href,
  });

  return profile;
};

const createRemoteNote = ({
  content,
  id = noteUri,
  updated,
}: {
  content: string;
  id?: URL;
  updated?: Temporal.Instant;
}) =>
  new Note({
    attribution: remoteActorUri,
    content,
    id,
    to: PUBLIC_COLLECTION,
    ...(updated ? { updated } : {}),
  });

const storeRemoteNote = async (note: Note) => {
  const objectUri = note.id;
  assert.ok(objectUri);
  await runInboundCreate(
    createNoteContext(),
    new Create({ actor: remoteActorUri, object: note }),
    Temporal.Instant.from('2026-07-16T00:00:00Z'),
  );
  const mapping = await db
    .select({ postId: ActivityPubPosts.postId })
    .from(ActivityPubPosts)
    .where(eq(ActivityPubPosts.uri, objectUri.href))
    .then(firstOrThrow);
  try {
    await temporalClient.workflow.getHandle(`post-create-effects:${mapping.postId}`).result();
  } catch (error) {
    if (!(error instanceof Error && error.name === 'WorkflowNotFoundError')) {
      throw error;
    }
  }
};

const readRemotePost = async (uri: URL) => {
  const mapping = await db
    .select()
    .from(ActivityPubPosts)
    .where(eq(ActivityPubPosts.uri, uri.href))
    .then(firstOrThrow);
  const post = await db.select().from(Posts).where(eq(Posts.id, mapping.postId)).then(firstOrThrow);
  const contents = await db.select().from(PostContents).where(eq(PostContents.postId, post.id));
  const currentContent = contents.find(({ id }) => id === post.currentContentId);
  assert.ok(currentContent);

  return { contents, currentContent, post };
};

const runNoteUpdate = async (note: Note) => {
  const observations: InboundObservation[] = [];
  const restore = setInboundObservabilityReporter({
    log: (observation) => {
      observations.push(observation);
    },
  });
  try {
    await handleInboundUpdate(
      createNoteContext(),
      new Update({ actor: remoteActorUri, object: note }),
      Temporal.Instant.from('2026-07-16T03:00:00Z'),
    );
  } finally {
    restore();
  }

  return observations
    .filter(({ activityType }) => activityType === 'Update')
    .map(({ outcome, reasonCode }) => ({ outcome, reasonCode }));
};

type PersonOptions = ConstructorParameters<typeof Person>[0];

const createActor = (overrides: Partial<PersonOptions> = {}) =>
  new Person({
    endpoints: new Endpoints({ sharedInbox: new URL('https://remote.example/inbox-updated') }),
    followers: new URL('https://remote.example/users/alice/followers-updated'),
    following: new URL('https://remote.example/users/alice/following-updated'),
    id: remoteActorUri,
    inbox: new URL('https://remote.example/users/alice/inbox-updated'),
    manuallyApprovesFollowers: false,
    name: 'Alice',
    outbox: new URL('https://remote.example/users/alice/outbox-updated'),
    preferredUsername: 'alice',
    summary: 'Remote bio',
    ...overrides,
  });

const createContext = (
  recipient: string | null = null,
  documentLoader: DocumentLoader = async (url) => {
    throw new Error(`Unexpected document load: ${url}`);
  },
): InboxContext<void> =>
  ({
    canonicalOrigin: publicOrigin,
    documentLoader,
    getActorUri: (identifier: string) => new URL(`/ap/actor/${identifier}`, publicOrigin),
    recipient,
  }) as unknown as InboxContext<void>;

const createRemoteActor = async (followPolicy: ProfileFollowPolicy) => {
  const instance = await db
    .insert(Instances)
    .values({
      canonicalOrigin: 'https://remote.example',
      domain: 'remote.example',
      kind: InstanceKind.ACTIVITYPUB,
      state: InstanceState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  const profile = await db
    .insert(Profiles)
    .values({
      displayName: 'Alice',
      followPolicy,
      handle: 'alice',
      instanceId: instance.id,
      normalizedHandle: 'alice',
    })
    .returning()
    .then(firstOrThrow);
  const actor = await db
    .insert(ActivityPubActors)
    .values({
      inboxUri: 'https://remote.example/users/alice/inbox',
      lastFetchedAt: Temporal.Instant.from('2026-07-01T00:00:00Z'),
      profileId: profile.id,
      type: ActivityPubActorType.PERSON,
      uri: remoteActorUri.href,
    })
    .returning()
    .then(firstOrThrow);

  return { actor, instance, profile };
};

const createLocalActor = async (id: string, handle: string) => {
  const profile = await db
    .insert(Profiles)
    .values({
      displayName: handle,
      followPolicy: ProfileFollowPolicy.OPEN,
      handle,
      id,
      instanceId: localInstanceId,
      normalizedHandle: handle,
    })
    .returning()
    .then(firstOrThrow);
  await db.insert(ActivityPubActors).values({
    profileId: profile.id,
    type: ActivityPubActorType.PERSON,
    uri: new URL(`/ap/actor/${profile.id}`, publicOrigin).href,
  });
  return profile;
};

const readRemoteActor = (profileId: string) =>
  db
    .select({ actor: ActivityPubActors, profile: Profiles })
    .from(Profiles)
    .innerJoin(ActivityPubActors, eq(ActivityPubActors.profileId, Profiles.id))
    .where(eq(Profiles.id, profileId))
    .limit(1)
    .then(firstOrThrow);

const readProfileMedia = (profileId: string) =>
  db
    .select({
      altText: Media.altText,
      kind: ProfileMedia.kind,
      url: Media.url,
    })
    .from(ProfileMedia)
    .innerJoin(Media, eq(Media.id, ProfileMedia.mediaId))
    .where(eq(ProfileMedia.profileId, profileId))
    .orderBy(ProfileMedia.kind);

const readCounts = async (followerProfileId: string, followeeProfileId: string) => {
  const follower = await db
    .select({ count: Profiles.followingCount })
    .from(Profiles)
    .where(eq(Profiles.id, followerProfileId))
    .limit(1)
    .then(first);
  const followee = await db
    .select({ count: Profiles.followersCount })
    .from(Profiles)
    .where(eq(Profiles.id, followeeProfileId))
    .limit(1)
    .then(first);

  return { follower: follower?.count, followee: followee?.count };
};

const countPair = (
  table: typeof ProfileFollows | typeof ProfileFollowRequests,
  followerProfileId: string,
  followeeProfileId: string,
) =>
  db
    .select()
    .from(table)
    .where(
      and(
        eq(table.followerProfileId, followerProfileId),
        eq(table.followeeProfileId, followeeProfileId),
      ),
    )
    .then((rows) => rows.length);

const cleanFixtures = async () => {
  await db.delete(ProfileMedia);
  await db.delete(Media);
  const remoteInstances = await db
    .select({ id: Instances.id })
    .from(Instances)
    .where(eq(Instances.domain, 'remote.example'));
  const remoteProfiles = await db
    .select({ id: Profiles.id })
    .from(Profiles)
    .where(
      inArray(
        Profiles.instanceId,
        remoteInstances.map(({ id }) => id),
      ),
    );
  const profileIds = [
    firstLocalProfileId,
    secondLocalProfileId,
    ...remoteProfiles.map(({ id }) => id),
  ];
  const profilePosts = await db
    .select({ id: Posts.id })
    .from(Posts)
    .where(inArray(Posts.profileId, profileIds));
  if (profilePosts.length > 0) {
    const postIds = profilePosts.map(({ id }) => id);
    await db.update(Posts).set({ currentContentId: null }).where(inArray(Posts.id, postIds));
    await db.delete(PostContents).where(inArray(PostContents.postId, postIds));
  }
  await db.delete(ProfilePinnedPosts).where(inArray(ProfilePinnedPosts.profileId, profileIds));
  await db.delete(Posts).where(inArray(Posts.profileId, profileIds));
  await db.delete(Profiles).where(inArray(Profiles.id, profileIds));
  if (remoteInstances.length > 0) {
    await db.delete(Instances).where(
      inArray(
        Instances.id,
        remoteInstances.map(({ id }) => id),
      ),
    );
  }
};
