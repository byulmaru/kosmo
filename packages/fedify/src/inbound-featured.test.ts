import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { generateCryptoKeyPair, signRequest } from '@fedify/fedify';
import { CryptographicKey, Person } from '@fedify/vocab';
import { getDocumentLoader } from '@fedify/vocab-runtime';
import {
  ActivityPubActorType,
  InstanceKind,
  InstanceState,
  ProfileFollowPolicy,
  ProfileState,
} from '@kosmo/core/enums';
import { temporalClient } from '@kosmo/core/temporal/client';
import { remoteProfileFeaturedWorkflow } from '@kosmo/core/temporal/workflows';
import { configureSync, reset } from '@logtape/logtape';
import { ne } from 'drizzle-orm';
import type { TestContext } from 'node:test';
import type { DocumentLoader } from '@fedify/vocab';
import type * as CoreDb from '@kosmo/core/db';
import type * as Federation from './federation';

const publicOrigin = 'http://127.0.0.1:4173';
const aliceUri = new URL('https://remote.example/users/alice');
const aliceKeyUri = new URL('#main-key', aliceUri);
const featuredUri = 'https://remote.example/users/alice/collections/featured';
const otherOriginFeaturedUri = 'https://other.example/users/alice/collections/featured';
const sameOriginOtherFeaturedUri = 'https://remote.example/users/alice/collections/unrelated';
const noteUri = 'https://remote.example/notes/1';
const activityStreamsContext = 'https://www.w3.org/ns/activitystreams';
const inboxCategory = ['fedify', 'federation', 'inbox'];

let db: typeof CoreDb.db;
let Instances: typeof CoreDb.Instances;
let Profiles: typeof CoreDb.Profiles;
let ActivityPubActors: typeof CoreDb.ActivityPubActors;
let firstOrThrow: typeof CoreDb.firstOrThrow;
let pg: typeof CoreDb.pg;
let createKosmoFederation: typeof Federation.createKosmoFederation;
let localInstanceId: string;
let post: (activity: unknown) => Promise<number>;
const logRecords: Array<{ category: readonly string[]; message: string }> = [];

describe('inbound featured Add/Remove', () => {
  before(async () => {
    process.env.PUBLIC_ORIGIN = publicOrigin;
    ({ ActivityPubActors, db, firstOrThrow, Instances, pg, Profiles } =
      await import('@kosmo/core/db'));
    const { seedDatabase } = await import('@kosmo/core/db/seed');
    ({ createKosmoFederation } = await import('./federation'));
    localInstanceId = (await seedDatabase({ publicOrigin })).localInstance.id;

    configureSync({
      reset: true,
      sinks: {
        memory: (record) =>
          logRecords.push({ category: record.category, message: String(record.rawMessage) }),
      },
      loggers: [
        { category: ['fedify'], sinks: ['memory'], lowestLevel: 'debug' },
        { category: ['logtape', 'meta'], sinks: [], lowestLevel: 'fatal' },
      ],
    });

    post = await createSignedInboxPoster();
  });

  beforeEach(async () => {
    logRecords.length = 0;
    await db.delete(Profiles);
    await db.delete(Instances).where(ne(Instances.id, localInstanceId));
  });

  after(async () => {
    reset();
    await db.delete(Profiles);
    await db.delete(Instances).where(ne(Instances.id, localInstanceId));
    await pg.end();
  });

  test('starts the featured sync of a stored actor on Add', async (t) => {
    const profileId = await createStoredRemoteActor();
    const starts = mockWorkflowStarts(t);

    assert.equal(await post(activity('Add', featuredUri)), 202);

    assert.deepEqual(starts, [
      {
        args: [{ actorUri: aliceUri.href, featuredUri, profileId }],
        workflow: remoteProfileFeaturedWorkflow.workflow,
      },
    ]);
    assert.equal(unsupportedActivityLogCount(), 0);
  });

  test('starts the featured sync of a stored actor on Remove', async (t) => {
    const profileId = await createStoredRemoteActor();
    const starts = mockWorkflowStarts(t);

    assert.equal(await post(activity('Remove', featuredUri)), 202);

    assert.deepEqual(starts, [
      {
        args: [{ actorUri: aliceUri.href, featuredUri, profileId }],
        workflow: remoteProfileFeaturedWorkflow.workflow,
      },
    ]);
    assert.equal(unsupportedActivityLogCount(), 0);
  });

  test('does not start a sync for an actor that is not stored', async (t) => {
    const starts = mockWorkflowStarts(t);

    assert.equal(await post(activity('Add', featuredUri)), 202);

    assert.deepEqual(starts, []);
  });

  test('does not start a sync when the profile is not ACTIVE', async (t) => {
    await createStoredRemoteActor({ profileState: ProfileState.SUSPENDED });
    const starts = mockWorkflowStarts(t);

    assert.equal(await post(activity('Add', featuredUri)), 202);

    assert.deepEqual(starts, []);
  });

  test('does not start a sync for a SUSPENDED instance', async (t) => {
    await createStoredRemoteActor({ instanceState: InstanceState.SUSPENDED });
    const starts = mockWorkflowStarts(t);

    assert.equal(await post(activity('Add', featuredUri)), 202);

    assert.deepEqual(starts, []);
  });

  test('reactivates an UNRESPONSIVE instance and starts the sync', async (t) => {
    const profileId = await createStoredRemoteActor({
      instanceState: InstanceState.UNRESPONSIVE,
    });
    const starts = mockWorkflowStarts(t);

    assert.equal(await post(activity('Add', featuredUri)), 202);

    assert.deepEqual(starts, [
      {
        args: [{ actorUri: aliceUri.href, featuredUri, profileId }],
        workflow: remoteProfileFeaturedWorkflow.workflow,
      },
    ]);
    const instance = await db
      .select({ state: Instances.state })
      .from(Instances)
      .where(ne(Instances.id, localInstanceId))
      .then(firstOrThrow);
    assert.equal(instance.state, InstanceState.ACTIVE);
  });

  test('does not start a sync when the target has another origin than the actor', async (t) => {
    await createStoredRemoteActor();
    const starts = mockWorkflowStarts(t);

    assert.equal(await post(activity('Add', otherOriginFeaturedUri)), 202);

    assert.deepEqual(starts, []);
  });

  test('does not start a sync when the target is another collection of the same origin', async (t) => {
    await createStoredRemoteActor();
    const starts = mockWorkflowStarts(t);

    assert.equal(await post(activity('Add', sameOriginOtherFeaturedUri)), 202);

    assert.deepEqual(starts, []);
    assert.equal(unsupportedActivityLogCount(), 0);
  });

  test('does not start a sync for an empty or non-http target', async (t) => {
    await createStoredRemoteActor();
    const starts = mockWorkflowStarts(t);

    assert.equal(await post({ ...activity('Add', featuredUri), target: undefined }), 202);
    assert.equal(await post(activity('Remove', 'urn:example:featured')), 202);

    assert.deepEqual(starts, []);
  });

  test('does not start a sync when the stored actor has no advertised Featured URI', async (t) => {
    await createStoredRemoteActor({ advertisedFeaturedUri: null });
    const starts = mockWorkflowStarts(t);

    assert.equal(await post(activity('Add', featuredUri)), 202);

    assert.deepEqual(starts, []);
  });

  test('does not reactivate an UNRESPONSIVE instance for a target mismatch', async (t) => {
    await createStoredRemoteActor({ instanceState: InstanceState.UNRESPONSIVE });
    const starts = mockWorkflowStarts(t);

    assert.equal(await post(activity('Add', sameOriginOtherFeaturedUri)), 202);

    assert.deepEqual(starts, []);
    const instance = await db
      .select({ state: Instances.state })
      .from(Instances)
      .where(ne(Instances.id, localInstanceId))
      .then(firstOrThrow);
    assert.equal(instance.state, InstanceState.UNRESPONSIVE);
  });

  // 실제 Temporal에 닿지 않도록 start를 실패시켜 호출된 Workflow와 인자만 기록한다.
  // startRemoteFeaturedSync는 실패를 로그로만 남기므로 요청 응답에는 영향이 없다.
  const mockWorkflowStarts = (t: TestContext) => {
    const starts: Array<{ args: unknown; workflow: unknown }> = [];
    t.mock.method(console, 'error', () => undefined);
    t.mock.method(
      temporalClient.workflow,
      'start',
      async (workflow: unknown, options: { args?: unknown }) => {
        starts.push({ args: options.args, workflow });
        throw new Error('Temporal unavailable');
      },
    );
    return starts;
  };

  const unsupportedActivityLogCount = () =>
    logRecords.filter(
      ({ category, message }) =>
        category.join('.') === inboxCategory.join('.') &&
        message.includes('Unsupported activity type'),
    ).length;

  const createStoredRemoteActor = async ({
    advertisedFeaturedUri = featuredUri,
    instanceState = InstanceState.ACTIVE,
    profileState = ProfileState.ACTIVE,
  }: {
    advertisedFeaturedUri?: string | null;
    instanceState?: InstanceState;
    profileState?: ProfileState;
  } = {}): Promise<string> => {
    const instance = await db
      .insert(Instances)
      .values({
        canonicalOrigin: aliceUri.origin,
        domain: aliceUri.hostname,
        kind: InstanceKind.ACTIVITYPUB,
        state: instanceState,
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
        state: profileState,
      })
      .returning()
      .then(firstOrThrow);
    await db.insert(ActivityPubActors).values({
      featuredUri: advertisedFeaturedUri,
      lastFetchedAt: Temporal.Now.instant(),
      profileId: profile.id,
      type: ActivityPubActorType.PERSON,
      uri: aliceUri.href,
    });
    return profile.id;
  };
});

// alice의 키로 서명한 요청을 프로덕션 federation의 /inbox에 보내는 함수를 만든다.
const createSignedInboxPoster = async () => {
  const keyPair = await generateCryptoKeyPair('RSASSA-PKCS1-v1_5');
  const key = new CryptographicKey({
    id: aliceKeyUri,
    owner: aliceUri,
    publicKey: keyPair.publicKey,
  });
  const actor = new Person({ id: aliceUri, publicKey: key });
  const documents = new Map<string, unknown>([
    [aliceUri.href, await actor.toJsonLd({ format: 'expand' })],
    [aliceKeyUri.href, await key.toJsonLd({ format: 'expand' })],
  ]);
  const documentLoader: DocumentLoader = async (url) => {
    const document = documents.get(url);
    if (!document) {
      throw new Error(`Unexpected document URL: ${url}`);
    }
    return { contextUrl: null, document, documentUrl: url };
  };
  const federation = createKosmoFederation({
    authenticatedDocumentLoaderFactory: () => documentLoader,
    contextLoaderFactory: () => getDocumentLoader(),
    documentLoaderFactory: () => documentLoader,
  });

  return async (activity: unknown) => {
    const request = await signRequest(
      new Request(new URL('/inbox', publicOrigin), {
        body: JSON.stringify(activity),
        headers: { 'content-type': 'application/activity+json' },
        method: 'POST',
      }),
      keyPair.privateKey,
      aliceKeyUri,
    );
    const response = await federation.fetch(request, { contextData: undefined });
    return response.status;
  };
};

const activity = (type: 'Add' | 'Remove', target: string) => ({
  '@context': activityStreamsContext,
  actor: aliceUri.href,
  id: `https://remote.example/activities/${type.toLowerCase()}-${crypto.randomUUID()}`,
  object: noteUri,
  target,
  type,
});
