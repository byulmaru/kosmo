import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, beforeEach, mock, test } from 'node:test';
import { generateCryptoKeyPair, signRequest } from '@fedify/fedify';
import { quoteInteraction } from '@fedify/interaction-controls';
import {
  Block,
  Create,
  CryptographicKey,
  Delete,
  Move,
  Note,
  Person,
  PUBLIC_COLLECTION,
  Update,
} from '@fedify/vocab';
import { getDocumentLoader } from '@fedify/vocab-runtime';
import {
  ActivityPubActorType,
  InstanceKind,
  InstanceState,
  PostQuoteConsentStatus,
  PostVisibility,
  ProfileFollowPolicy,
  ProfileState,
} from '@kosmo/core/enums';
import {
  postContentDocumentFromText,
  postContentDocumentToText,
} from '@kosmo/core/post-content/server';
import { temporalClient } from '@kosmo/core/temporal/client';
import { eq, ne } from 'drizzle-orm';
import { temporalTestExecutable } from '../../../apps/worker/src/temporal-test-executable.js';
import { setInboundObservabilityReporter } from './inbound-observability';
import type * as CoreDb from '@kosmo/core/db';
import type * as CoreSeed from '@kosmo/core/db/seed';
import type * as CoreServices from '@kosmo/core/services';
import type { QuoteOwnerCommand } from '@kosmo/core/temporal/post-quote-owner';
import type { createKosmoFederation as createKosmoFederationType } from './federation';
import type { handleInboundCreate as handleInboundCreateType } from './inbound-create';
import type {
  handleInboundQuote as handleInboundQuoteType,
  materializeInboundQuoteSource as materializeInboundQuoteSourceType,
  resolveStoredInboundQuote as resolveStoredInboundQuoteType,
  revokeInboundQuote as revokeInboundQuoteType,
} from './inbound-quote';
import type { handleInboundUpdate as handleInboundUpdateType } from './inbound-update';

const workerRequire = createRequire(new URL('../../../apps/worker/package.json', import.meta.url));
const { TestWorkflowEnvironment } = workerRequire('@temporalio/testing');
const { Worker } = workerRequire('@temporalio/worker');

const publicOrigin = 'http://127.0.0.1:4173';
const databaseUrl = process.env.DATABASE_URL ?? 'postgres://kosmo:kosmo@localhost:54329/kosmo_test';
const receivedAt = Temporal.Instant.from('2026-09-11T00:00:00Z');

let ActivityPubActors: typeof CoreDb.ActivityPubActors;
let ActivityPubPosts: typeof CoreDb.ActivityPubPosts;
let db: typeof CoreDb.db;
let firstOrThrow: typeof CoreDb.firstOrThrow;
let Instances: typeof CoreDb.Instances;
let pg: typeof CoreDb.pg;
let PostContents: typeof CoreDb.PostContents;
let Posts: typeof CoreDb.Posts;
let Profiles: typeof CoreDb.Profiles;
let createPost: typeof CoreServices.createPost;
let createKosmoFederation: typeof createKosmoFederationType;
let federation: ReturnType<typeof createKosmoFederationType>;
let handleInboundCreate: typeof handleInboundCreateType;
let handleInboundQuote: typeof handleInboundQuoteType;
let handleInboundUpdate: typeof handleInboundUpdateType;
let materializeInboundQuoteSource: typeof materializeInboundQuoteSourceType;
let resolveStoredInboundQuote: typeof resolveStoredInboundQuoteType;
let revokeInboundQuote: typeof revokeInboundQuoteType;
let localInstanceId: string;
let environment: Awaited<ReturnType<typeof TestWorkflowEnvironment.createLocal>>;
let worker: Awaited<ReturnType<typeof Worker.create>>;
let workerRun: Promise<void>;
type TestQuoteContext = Parameters<typeof handleInboundUpdate>[0] &
  Parameters<typeof handleInboundQuote>[0]['context'];
let currentContext: TestQuoteContext;

before(async () => {
  environment = await TestWorkflowEnvironment.createLocal({
    server: { executable: temporalTestExecutable },
  });
  process.env.TEMPORAL_ADDRESS = environment.address;
  process.env.TEMPORAL_NAMESPACE = environment.namespace ?? 'default';
  Object.defineProperty(temporalClient, 'connection', {
    value: environment.client.connection,
    configurable: true,
  });
  Object.defineProperty(temporalClient, 'workflow', {
    value: environment.client.workflow,
    configurable: true,
  });
  process.env.DATABASE_URL = databaseUrl;
  process.env.PUBLIC_ORIGIN = publicOrigin;
  ({
    ActivityPubActors,
    ActivityPubPosts,
    db,
    firstOrThrow,
    Instances,
    pg,
    PostContents,
    Posts,
    Profiles,
  } = await import('@kosmo/core/db'));
  const { seedDatabase } = (await import('@kosmo/core/db/seed')) as typeof CoreSeed;
  ({ createPost } = await import('@kosmo/core/services'));
  ({ createKosmoFederation, federation } = await import('./federation'));
  ({ handleInboundCreate } = await import('./inbound-create'));
  ({
    handleInboundQuote,
    materializeInboundQuoteSource,
    resolveStoredInboundQuote,
    revokeInboundQuote,
  } = await import('./inbound-quote'));
  ({ handleInboundUpdate } = await import('./inbound-update'));
  const { localInstance } = await seedDatabase({ publicOrigin });
  localInstanceId = localInstance.id;
  const activities = await import('../../../apps/worker/src/activities');
  worker = await Worker.create({
    connection: environment.nativeConnection,
    namespace: environment.namespace,
    taskQueue: 'kosmo',
    workflowsPath: new URL('../../../apps/worker/src/workflows/index.ts', import.meta.url).pathname,
    activities: {
      ...activities,
      sendQuoteOwnerEffectActivity: async () => {},
      sendLocalPostCreateActivity: async () => {},
      sendLocalPostConsentUpdateActivity: async () => {},
      sendLocalPostDeleteActivity: async () => {},
    },
  });
  workerRun = worker.run();
});

beforeEach(async () => {
  mock.restoreAll();
  for await (const info of environment.client.workflow.list({
    query: 'ExecutionStatus = "Running" AND WorkflowType = "postQuoteOwnerWorkflow"',
  })) {
    const owner = environment.client.workflow.getHandle(info.workflowId);
    await owner.signal('finishQuoteOwner');
    await owner.result();
  }
  for await (const info of environment.client.workflow.list({
    query:
      'ExecutionStatus = "Running" AND (WorkflowType = "remoteProfileLookupWorkflow" OR WorkflowType = "remoteProfileRefreshWorkflow")',
  })) {
    await environment.client.workflow.getHandle(info.workflowId).terminate('Test fixture reset');
  }
  currentContext = createContext();
  mock.method(federation, 'createContext', () => currentContext);
  await db.update(Posts).set({ currentContentId: null, repostSourceId: null });
  await db.delete(PostContents);
  await db.delete(Posts);
  await db.delete(Profiles);
  await db.delete(Instances).where(ne(Instances.id, localInstanceId));
});

after(async () => {
  mock.restoreAll();
  if (!environment) {
    return;
  }
  if (worker) {
    for await (const info of environment.client.workflow.list({
      query: 'ExecutionStatus = "Running" AND WorkflowType = "postQuoteOwnerWorkflow"',
    })) {
      const owner = environment.client.workflow.getHandle(info.workflowId);
      await owner.signal('finishQuoteOwner');
      await owner.result();
    }
    worker.shutdown();
    await workerRun;
  }
  await environment.teardown();
  if (db) {
    await db.update(Posts).set({ currentContentId: null, repostSourceId: null });
    await db.delete(PostContents);
    await db.delete(Posts);
    await db.delete(Profiles);
  }
  await pg?.end();
});

test('production singleton serves the configured actor, follow counters, Note and authorized collection', async () => {
  const profile = await db
    .insert(Profiles)
    .values({
      displayName: 'production-dispatcher',
      followPolicy: ProfileFollowPolicy.OPEN,
      handle: 'production-dispatcher',
      instanceId: localInstanceId,
      normalizedHandle: 'production-dispatcher',
      state: ProfileState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  await db
    .update(Profiles)
    .set({ followersCount: 7, followingCount: 3 })
    .where(eq(Profiles.id, profile.id));
  const { post } = await createPost({
    document: postContentDocumentFromText('production singleton Note'),
    origin: 'LOCAL',
    profileId: profile.id,
    visibility: PostVisibility.PUBLIC,
  });
  const fetchDocument = async (path: string) => {
    const response = await federation.fetch(
      new Request(new URL(path, publicOrigin), {
        headers: { Accept: 'application/activity+json' },
      }),
      { contextData: undefined },
    );
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  const actor = await fetchDocument(`/ap/actor/${profile.id}`);
  assert.equal(actor.id, `${publicOrigin}/ap/actor/${profile.id}`);
  assert.ok(actor.publicKey);
  assert.equal((await fetchDocument(`/ap/actor/${profile.id}/followers`)).totalItems, 7);
  assert.equal((await fetchDocument(`/ap/actor/${profile.id}/following`)).totalItems, 3);
  const note = await fetchDocument(`/ap/note/${post.id}`);
  assert.equal(note.type, 'Note');
  assert.match(note.content, /production singleton Note/);
  const collection = await fetchDocument(`/ap/note/${post.id}/emoji-reactions`);
  assert.equal(collection.type, 'Collection');
  assert.equal(collection.totalItems, 0);
  const { post: privatePost } = await createPost({
    document: postContentDocumentFromText('not anonymously visible'),
    origin: 'LOCAL',
    profileId: profile.id,
    visibility: PostVisibility.FOLLOWERS,
  });
  for (const suffix of ['', '/emoji-reactions']) {
    const response = await federation.fetch(
      new Request(`${publicOrigin}/ap/note/${privatePost.id}${suffix}`, {
        headers: { Accept: 'application/activity+json' },
      }),
      { contextData: undefined },
    );
    assert.equal(response.status, 401);
  }
});

test('configured factory preserves signed Block and Move listeners and pre-dispatch onError', async () => {
  const profile = await db
    .insert(Profiles)
    .values({
      displayName: 'production-inbox',
      followPolicy: ProfileFollowPolicy.OPEN,
      handle: 'production-inbox',
      instanceId: localInstanceId,
      normalizedHandle: 'production-inbox',
      state: ProfileState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  const actorUri = new URL('https://remote.example/users/production-inbox');
  const keyUri = new URL('#main-key', actorUri);
  const keyPair = await generateCryptoKeyPair('RSASSA-PKCS1-v1_5');
  const key = new CryptographicKey({ id: keyUri, owner: actorUri, publicKey: keyPair.publicKey });
  const actor = new Person({ id: actorUri, publicKey: key });
  const documents = new Map([
    [actorUri.href, await actor.toJsonLd({ format: 'expand' })],
    [keyUri.href, await key.toJsonLd({ format: 'expand' })],
  ]);
  const documentLoader = async (url: string) => {
    assert.ok(documents.has(url), `unexpected document URL: ${url}`);
    return { contextUrl: null, document: documents.get(url), documentUrl: url };
  };
  const configured = createKosmoFederation({
    documentLoaderFactory: () => documentLoader,
    quoteAuthorizationDocumentLoader: documentLoader,
    authenticatedDocumentLoaderFactory: () => documentLoader,
    contextLoaderFactory: () => getDocumentLoader(),
  });
  const observations: Array<{ handler: string; reasonCode?: string }> = [];
  const restore = setInboundObservabilityReporter({
    captureException: () => assert.fail('expected protocol rejection must not be captured'),
    log: (observation) => observations.push(observation),
  });
  const start = mock.method(temporalClient.workflow, 'start', async () => undefined as never);
  try {
    for (const path of [`/ap/actor/${profile.id}/inbox`, '/inbox']) {
      for (const activity of [
        // Missing object deliberately exercises the Block listener's identity rejection.
        new Block({ actor: actorUri }),
        new Move({
          actor: actorUri,
          object: actorUri,
          target: new URL('https://target.example/users/production-inbox'),
        }),
      ]) {
        const response = await configured.fetch(
          await signRequest(
            new Request(new URL(path, publicOrigin), {
              method: 'POST',
              headers: { 'content-type': 'application/activity+json' },
              body: JSON.stringify(await activity.toJsonLd({ contextLoader: getDocumentLoader() })),
            }),
            keyPair.privateKey,
            keyUri,
          ),
          { contextData: undefined },
        );
        assert.equal(response.status, 202, await response.text());
      }
    }
    assert.equal(
      observations.filter(
        ({ handler, reasonCode }) => handler === 'block' && reasonCode === 'invalid_block_identity',
      ).length,
      2,
    );
    assert.equal(start.mock.callCount(), 2);
    for (const call of start.mock.calls) {
      assert.equal(call.arguments[0], 'profileMigrationMoveWorkflow');
      assert.deepEqual((call.arguments[1] as { args: unknown[] }).args, [
        {
          sourceActorUri: actorUri.href,
          targetActorUri: 'https://target.example/users/production-inbox',
        },
      ]);
    }
    const malformed = await configured.fetch(
      new Request(new URL('/inbox', publicOrigin), {
        method: 'POST',
        headers: { 'content-type': 'application/activity+json' },
        body: '{',
      }),
      { contextData: undefined },
    );
    assert.equal(malformed.status, 400);
    assert.ok(
      observations.some(
        ({ handler, reasonCode }) =>
          handler === 'listener' && reasonCode === 'external_listener_error',
      ),
    );
  } finally {
    start.mock.restore();
    restore();
  }
});

test('FEP-044f authorization approves one materialized Source without changing Note identity', async () => {
  const sourceActor = await createRemoteActor('source', 'https://source.example/users/source');
  const quoteActor = await createRemoteActor('quote', 'https://quote.example/users/quote');
  const source = await createRemotePost(sourceActor.id, 'https://source.example/notes/1');
  const quoteUri = new URL('https://quote.example/notes/2');
  const quoteNote = new Note({
    attribution: new URL('https://quote.example/users/quote'),
    content: 'quoted with consent',
    id: quoteUri,
    to: PUBLIC_COLLECTION,
    quote: new URL('https://source.example/notes/1'),
  });
  const authorization = quoteInteraction.createAuthorization({
    attributedTo: new URL('https://source.example/users/source'),
    id: new URL('https://source.example/authorizations/1'),
    interactingObject: quoteNote,
    interactionTarget: new URL('https://source.example/notes/1'),
  });
  const noteWithAuthorization = quoteNote.clone({ quoteAuthorization: authorization });
  const quote = await createRemotePost(quoteActor.id, quoteUri.href);
  const authorizationDocument = await authorization.toJsonLd({ format: 'expand' });

  await handleInboundQuote({
    actorUri: 'https://quote.example/users/quote',
    context: createContext(new Map([[authorization.id!.href, authorizationDocument]])),
    note: noteWithAuthorization,
    postId: quote.post.id,
    receivedAt,
  });

  const storedQuote = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);
  const storedPost = await db
    .select()
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);

  assert.equal(storedQuote.status, PostQuoteConsentStatus.APPROVED);
  assert.equal(storedQuote.approvalUri, 'https://source.example/authorizations/1');
  assert.equal(storedPost.repostSourceId, source.post.id);
  assert.equal(quoteUri.href, 'https://quote.example/notes/2');
});

test('Create listener passes the committed Post identity and duplicate outcome to the Quote owner', async () => {
  const sourceActor = await createRemoteActor('source', 'https://source.example/users/source');
  const quoteActor = await createRemoteActor('quote', 'https://quote.example/users/quote');
  const source = await createRemotePost(sourceActor.id, 'https://source.example/notes/listener');
  const quoteUri = new URL('https://quote.example/notes/listener-quote');
  const note = new Note({
    attribution: new URL('https://quote.example/users/quote'),
    content: 'listener quote',
    id: quoteUri,
    to: PUBLIC_COLLECTION,
    quote: new URL('https://source.example/notes/listener'),
  });
  const admittedCommands: QuoteOwnerCommand[] = [];
  const originalAdmission = temporalClient.workflow.executeUpdateWithStart.bind(
    temporalClient.workflow,
  );
  mock.method(
    temporalClient.workflow,
    'executeUpdateWithStart',
    async (...args: Parameters<typeof originalAdmission>) => {
      admittedCommands.push(args[1].args?.[0] as QuoteOwnerCommand);
      return originalAdmission(...args);
    },
  );

  await handleInboundCreate(
    createContext(),
    new Create({ actor: new URL('https://quote.example/users/quote'), object: note }),
    receivedAt,
  );

  const quoteMapping = await db
    .select()
    .from(ActivityPubPosts)
    .where(eq(ActivityPubPosts.uri, quoteUri.href))
    .then(firstOrThrow);
  const quotePost = await db
    .select()
    .from(Posts)
    .where(eq(Posts.id, quoteMapping.postId))
    .then(firstOrThrow);
  const quoteState = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, quoteMapping.postId))
    .then(firstOrThrow);

  assert.equal(quotePost.repostSourceId, source.post.id);
  assert.equal(quoteState.status, PostQuoteConsentStatus.PENDING);
  const admittedNote = admittedCommands.find((command) => command.kind === 'NOTE');
  assert.ok(admittedNote?.kind === 'NOTE');
  assert.equal(admittedNote.postId, quotePost.id);
  assert.equal(admittedNote.authorProfileId, quoteActor.id);
  assert.equal(admittedNote.duplicateCreate, false);

  await handleInboundCreate(
    createContext(),
    new Create({ actor: new URL('https://quote.example/users/quote'), object: note }),
    receivedAt,
  );
  const duplicateAdmission = admittedCommands.at(-1);
  assert.ok(duplicateAdmission?.kind === 'NOTE');
  assert.equal(duplicateAdmission.postId, quotePost.id);
  assert.equal(duplicateAdmission.authorProfileId, quoteActor.id);
  assert.equal(duplicateAdmission.duplicateCreate, true);
  assert.equal(
    (await db.select().from(Posts).where(eq(Posts.id, quotePost.id)).then(firstOrThrow))
      .currentContentId,
    quotePost.currentContentId,
  );
});

test('Quote admission은 Create 결과의 작성자가 저장된 Quote 작성자와 다르면 승인 상태를 만들지 않는다', async () => {
  const sourceActor = await createRemoteActor('source', 'https://source.example/users/source');
  const quoteActor = await createRemoteActor('quote', 'https://quote.example/users/quote');
  const sourceUri = new URL('https://source.example/notes/author-binding');
  const source = await createRemotePost(sourceActor.id, sourceUri.href);
  const quoteUri = new URL('https://quote.example/notes/author-binding');
  const quote = await createRemotePost(quoteActor.id, quoteUri.href);
  const input = {
    actorUri: 'https://quote.example/users/quote',
    context: createContext(),
    note: new Note({
      attribution: new URL('https://quote.example/users/quote'),
      content: 'quote body',
      id: quoteUri,
      quote: sourceUri,
      to: PUBLIC_COLLECTION,
    }),
    postId: quote.post.id,
    receivedAt,
  };

  await handleInboundQuote({ ...input, authorProfileId: sourceActor.id });
  const unchanged = await db
    .select()
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);
  assert.equal(unchanged.profileId, quoteActor.id);
  assert.equal(unchanged.currentContentId, quote.post.currentContentId);
  assert.equal(unchanged.quoteConsentStatus, null);
  assert.equal(unchanged.repostSourceId, null);

  await handleInboundQuote({ ...input, authorProfileId: quoteActor.id });
  const pending = await db
    .select()
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);
  assert.equal(pending.currentContentId, quote.post.currentContentId);
  assert.equal(pending.quoteConsentStatus, PostQuoteConsentStatus.PENDING);
  assert.equal(pending.repostSourceId, source.post.id);
});

test('authorization-free duplicate Create and Update preserve the approved Quote and its Source', async () => {
  const sourceActor = await createRemoteActor('source', 'https://source.example/users/source');
  await createRemoteActor('quote', 'https://quote.example/users/quote');
  const sourceUri = new URL('https://source.example/notes/duplicate-create');
  const source = await createRemotePost(sourceActor.id, sourceUri.href);
  const actorUri = new URL('https://quote.example/users/quote');
  const quoteUri = new URL('https://quote.example/notes/duplicate-create');
  const original = new Note({
    attribution: actorUri,
    content: 'first quote body',
    id: quoteUri,
    quote: sourceUri,
    to: PUBLIC_COLLECTION,
  });
  const authorization = quoteInteraction.createAuthorization({
    attributedTo: new URL('https://source.example/users/source'),
    id: new URL('https://source.example/authorizations/duplicate-create'),
    interactingObject: original,
    interactionTarget: sourceUri,
  });
  const context = createContext(
    new Map([[authorization.id!.href, await authorization.toJsonLd({ format: 'expand' })]]),
  );
  const deliver = async (note: Note) =>
    handleInboundCreate(context, new Create({ actor: actorUri, object: note }), receivedAt);
  const readQuote = async () =>
    db
      .select({ post: Posts })
      .from(ActivityPubPosts)
      .innerJoin(Posts, eq(Posts.id, ActivityPubPosts.postId))
      .where(eq(ActivityPubPosts.uri, quoteUri.href))
      .then(firstOrThrow);

  await deliver(original);
  assert.equal((await readQuote()).post.quoteConsentStatus, PostQuoteConsentStatus.PENDING);
  await deliver(original.clone({ quoteAuthorization: authorization }));
  const approved = (await readQuote()).post;
  assert.equal(approved.quoteConsentStatus, PostQuoteConsentStatus.APPROVED);
  assert.equal(approved.quoteConsentApprovalUri, authorization.id!.href);
  assert.equal(approved.repostSourceId, source.post.id);

  for (let replay = 0; replay < 2; replay++) {
    await deliver(original);
    const afterReplay = (await readQuote()).post;
    assert.equal(afterReplay.quoteConsentStatus, PostQuoteConsentStatus.APPROVED);
    assert.equal(afterReplay.quoteConsentApprovalUri, approved.quoteConsentApprovalUri);
    assert.equal(afterReplay.repostSourceId, approved.repostSourceId);
    assert.equal(afterReplay.currentContentId, approved.currentContentId);
  }

  await handleInboundUpdate(context, new Update({ actor: actorUri, object: original }), receivedAt);
  const afterUpdate = (await readQuote()).post;
  assert.equal(afterUpdate.quoteConsentStatus, PostQuoteConsentStatus.APPROVED);
  assert.equal(afterUpdate.quoteConsentApprovalUri, approved.quoteConsentApprovalUri);
  assert.equal(afterUpdate.repostSourceId, source.post.id);
  assert.equal(afterUpdate.currentContentId, approved.currentContentId);
});

for (const failure of ['timeout', '503'] as const) {
  test(
    `동일 승인 URI의 embedded Update는 ${failure}에도 기존 승인과 Source를 유지한다`,
    { timeout: 30_000 },
    async () => {
      const sourceActorUri = new URL('https://source.example/users/unchanged-approval');
      const quoteActorUri = new URL('https://quote.example/users/unchanged-approval');
      const sourceActor = await createRemoteActor('unchanged-source', sourceActorUri.href);
      const quoteActor = await createRemoteActor('unchanged-quote', quoteActorUri.href);
      const sourceUri = new URL('https://source.example/notes/unchanged-approval');
      const source = await createRemotePost(sourceActor.id, sourceUri.href);
      const quoteUri = new URL('https://quote.example/notes/unchanged-approval');
      const quote = await createRemotePost(quoteActor.id, quoteUri.href);
      const base = new Note({
        attribution: quoteActorUri,
        content: 'approved quote body',
        id: quoteUri,
        quote: sourceUri,
        to: PUBLIC_COLLECTION,
      });
      const authorization = quoteInteraction.createAuthorization({
        attributedTo: sourceActorUri,
        id: new URL('https://source.example/authorizations/unchanged-approval'),
        interactingObject: base,
        interactionTarget: sourceUri,
      });
      const approved = base.clone({ quoteAuthorization: authorization });
      const context = createContext(
        new Map([[authorization.id!.href, await authorization.toJsonLd({ format: 'expand' })]]),
      );
      await handleInboundQuote({
        actorUri: quoteActorUri.href,
        context,
        note: approved,
        postId: quote.post.id,
        receivedAt,
      });
      const readConsent = () =>
        db
          .select({
            approvalUri: Posts.quoteConsentApprovalUri,
            sourcePostId: Posts.repostSourceId,
            status: Posts.quoteConsentStatus,
          })
          .from(Posts)
          .where(eq(Posts.id, quote.post.id))
          .then(firstOrThrow);
      const before = await readConsent();
      assert.deepEqual(before, {
        approvalUri: authorization.id!.href,
        sourcePostId: source.post.id,
        status: PostQuoteConsentStatus.APPROVED,
      });

      const authorizationReached = Promise.withResolvers<void>();
      const releaseAuthorization = Promise.withResolvers<void>();
      const loadAuthorization = async () => {
        authorizationReached.resolve();
        await releaseAuthorization.promise;
        throw failure === 'timeout'
          ? new Error('authorization fetch timed out')
          : Object.assign(new Error('authorization service unavailable'), {
              response: new Response(null, { status: 503 }),
            });
      };
      currentContext = {
        ...context,
        quoteAuthorizationDocumentLoader: loadAuthorization,
      } as TestQuoteContext;
      const update = handleInboundUpdate(
        currentContext,
        new Update({
          actor: quoteActorUri,
          id: new URL(`https://quote.example/activities/unchanged-approval-${failure}`),
          object: approved,
        }),
        receivedAt,
      );
      try {
        await authorizationReached.promise;
        assert.deepEqual(await readConsent(), before);
      } finally {
        releaseAuthorization.resolve();
        await update;
      }
      assert.deepEqual(await readConsent(), before);

      const replacement = new URL('https://source.example/authorizations/replacement-approval');
      await handleInboundUpdate(
        currentContext,
        new Update({
          actor: quoteActorUri,
          id: new URL(`https://quote.example/activities/replacement-approval-${failure}`),
          object: approved.clone({ quoteAuthorization: replacement }),
        }),
        receivedAt,
      );
      assert.deepEqual(await readConsent(), {
        approvalUri: replacement.href,
        sourcePostId: source.post.id,
        status: PostQuoteConsentStatus.PENDING,
      });
    },
  );
}

test('a remote Quote without authorization remains pending and keeps its body visible', async () => {
  const sourceActor = await createRemoteActor('source', 'https://source.example/users/source');
  const quoteActor = await createRemoteActor('quote', 'https://quote.example/users/quote');
  const source = await createRemotePost(
    sourceActor.id,
    'https://source.example/notes/pending-source',
  );
  const quoteUri = new URL('https://quote.example/notes/pending-quote');
  const quote = await createRemotePost(quoteActor.id, quoteUri.href);
  const note = new Note({
    attribution: new URL('https://quote.example/users/quote'),
    content: 'pending quote body',
    id: quoteUri,
    to: PUBLIC_COLLECTION,
    quote: new URL('https://source.example/notes/pending-source'),
  });

  await handleInboundQuote({
    actorUri: 'https://quote.example/users/quote',
    context: createContext(),
    note,
    postId: quote.post.id,
    receivedAt,
  });

  const storedQuote = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);
  const storedPost = await db
    .select()
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);

  assert.equal(storedQuote.status, PostQuoteConsentStatus.PENDING);
  assert.equal(storedPost.repostSourceId, source.post.id);
  assert.ok(storedPost.currentContentId);
});

test('an embedded public target stores only the independently fetched source', async () => {
  const sourceActor = await createRemoteActor('source', 'https://source.example/users/source');
  const quoteActor = await createRemoteActor('quote', 'https://quote.example/users/quote');
  const targetUri = new URL('https://source.example/notes/embedded');
  const quoteUri = new URL('https://quote.example/notes/with-embedded-target');
  const quote = await createRemotePost(quoteActor.id, quoteUri.href);
  const note = new Note({
    attribution: new URL('https://quote.example/users/quote'),
    content: 'quote body',
    id: quoteUri,
    to: PUBLIC_COLLECTION,
    quote: new Note({
      attribution: new URL('https://source.example/users/source'),
      content: 'forged embedded source',
      id: targetUri,
      to: PUBLIC_COLLECTION,
    }),
  });
  const canonicalSource = new Note({
    attribution: new URL('https://source.example/users/source'),
    content: 'canonical source',
    id: targetUri,
    to: PUBLIC_COLLECTION,
  });
  const context = createContext(new Map(), async (identifier) =>
    identifier.toString() === targetUri.href ? canonicalSource : null,
  );

  await handleInboundQuote({
    actorUri: 'https://quote.example/users/quote',
    context,
    note,
    postId: quote.post.id,
    receivedAt,
  });

  const materialized = await db
    .select({ id: ActivityPubPosts.postId })
    .from(ActivityPubPosts)
    .where(eq(ActivityPubPosts.uri, targetUri.href))
    .then(firstOrThrow);
  const storedQuote = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);

  assert.ok(materialized.id);
  const storedSourcePost = await db
    .select()
    .from(Posts)
    .where(eq(Posts.id, materialized.id))
    .then(firstOrThrow);
  assert.equal(storedSourcePost.profileId, sourceActor.id);
  const storedSourceContent = await db
    .select()
    .from(PostContents)
    .where(eq(PostContents.id, storedSourcePost.currentContentId!))
    .then(firstOrThrow);
  assert.equal(postContentDocumentToText(storedSourceContent.document), 'canonical source');
  assert.equal(storedQuote.sourcePostId, materialized.id);
  assert.equal(storedQuote.status, PostQuoteConsentStatus.PENDING);
});

const assertQuoteSourceWithMismatchedOriginIsNotStored = async ({
  actorUri,
  representation,
  targetUri: targetUriHref,
}: {
  actorUri: string;
  representation: 'URL' | 'embedded';
  targetUri: string;
}) => {
  await createRemoteActor('source-author', actorUri);
  const quoteActorUri = 'https://quote.example/users/quote';
  const quoteActor = await createRemoteActor('quote', quoteActorUri);
  const targetUri = new URL(targetUriHref);
  const quoteUri = new URL('https://quote.example/notes/origin-mismatch');
  const quote = await createRemotePost(quoteActor.id, quoteUri.href);
  const canonicalSource = new Note({
    attribution: new URL(actorUri),
    content: 'canonical source from another origin',
    id: targetUri,
    to: PUBLIC_COLLECTION,
  });
  const quoteTarget =
    representation === 'embedded'
      ? new Note({
          attribution: new URL(actorUri),
          content: 'untrusted embedded source',
          id: targetUri,
          to: PUBLIC_COLLECTION,
        })
      : targetUri;
  const context = createContext(new Map(), async (identifier) =>
    identifier.toString() === targetUri.href ? canonicalSource : null,
  );

  await handleInboundQuote({
    actorUri: quoteActorUri,
    context,
    note: new Note({
      attribution: new URL(quoteActorUri),
      content: 'quote body',
      id: quoteUri,
      quote: quoteTarget,
      to: PUBLIC_COLLECTION,
    }),
    postId: quote.post.id,
    receivedAt,
  });

  assert.equal(await db.$count(ActivityPubActors, eq(ActivityPubActors.uri, actorUri)), 1);
  assert.equal(await db.$count(ActivityPubPosts, eq(ActivityPubPosts.uri, targetUri.href)), 0);
  assert.equal(await db.$count(Posts), 1);
  assert.equal(await db.$count(PostContents), 1);
  const storedQuote = await db
    .select({ status: Posts.quoteConsentStatus, sourcePostId: Posts.repostSourceId })
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);
  assert.equal(storedQuote.status, PostQuoteConsentStatus.PENDING);
  assert.equal(storedQuote.sourcePostId, null);
};

for (const representation of ['URL', 'embedded'] as const) {
  test(`a public ${representation} Quote target is not stored when its author origin differs`, async () => {
    await assertQuoteSourceWithMismatchedOriginIsNotStored({
      actorUri: 'https://victim.example/users/victim',
      representation,
      targetUri: `https://attacker.example/notes/${representation}-mismatched-author`,
    });
  });
}

for (const { description, actorUri, targetUri } of [
  {
    description: 'scheme',
    actorUri: 'https://source.example/users/source',
    targetUri: 'http://source.example/notes/scheme-mismatched-author',
  },
  {
    description: 'port',
    actorUri: 'https://source.example:9443/users/source',
    targetUri: 'https://source.example:8443/notes/port-mismatched-author',
  },
] as const) {
  test(`a public URL Quote target is not stored when its ${description} differs from its author origin`, async () => {
    await assertQuoteSourceWithMismatchedOriginIsNotStored({
      actorUri,
      representation: 'URL',
      targetUri,
    });
  });
}

for (const result of ['missing', 'unavailable'] as const) {
  test(`an embedded public target is not stored when its canonical lookup is ${result}`, async () => {
    await createRemoteActor('source', 'https://source.example/users/source');
    const quoteActor = await createRemoteActor('quote', 'https://quote.example/users/quote');
    const targetUri = new URL(`https://source.example/notes/${result}-embedded`);
    const quoteUri = new URL(`https://quote.example/notes/${result}-embedded-quote`);
    const quote = await createRemotePost(quoteActor.id, quoteUri.href);
    const note = new Note({
      attribution: new URL('https://quote.example/users/quote'),
      content: 'quote body',
      id: quoteUri,
      to: PUBLIC_COLLECTION,
      quote: new Note({
        attribution: new URL('https://source.example/users/source'),
        content: 'forged embedded source',
        id: targetUri,
        to: PUBLIC_COLLECTION,
      }),
    });
    const context = createContext(new Map(), async () =>
      result === 'missing' ? null : Promise.reject(new Error('temporary source outage')),
    );

    const resolution = await handleInboundQuote({
      actorUri: 'https://quote.example/users/quote',
      context,
      note,
      postId: quote.post.id,
      receivedAt,
    });

    assert.equal(resolution.status, PostQuoteConsentStatus.PENDING);
    assert.equal(await db.$count(ActivityPubPosts, eq(ActivityPubPosts.uri, targetUri.href)), 0);
    assert.equal(await db.$count(Posts), 1);
    assert.equal(await db.$count(PostContents), 1);
  });
}

test('a legacy Quote owner command cannot persist its embedded Source when canonical lookup misses', async () => {
  await createRemoteActor('source', 'https://source.example/users/source');
  const quoteActor = await createRemoteActor('quote', 'https://quote.example/users/quote');
  const targetUri = new URL('https://source.example/notes/legacy-embedded');
  const quoteUri = new URL('https://quote.example/notes/legacy-embedded-quote');
  const quote = await createRemotePost(quoteActor.id, quoteUri.href);
  const embeddedSource = new Note({
    attribution: new URL('https://source.example/users/source'),
    content: 'forged legacy source',
    id: targetUri,
    to: PUBLIC_COLLECTION,
  });
  const context = createContext();
  const expandedEmbeddedSource = await embeddedSource.toJsonLd({ format: 'expand' });

  await materializeInboundQuoteSource(
    {
      kind: 'NOTE',
      postId: quote.post.id,
      commandId: 'legacy-embedded-source',
      actorUri: 'https://quote.example/users/quote',
      targetUri: targetUri.href,
      format: 'FEP_044F',
      approvalUri: null,
      authorizationUpdate: false,
      duplicateCreate: false,
      embeddedSource: (Array.isArray(expandedEmbeddedSource)
        ? expandedEmbeddedSource[0]
        : expandedEmbeddedSource) as Record<string, unknown>,
    },
    context,
  );

  assert.equal(await db.$count(ActivityPubPosts, eq(ActivityPubPosts.uri, targetUri.href)), 0);
  assert.equal(await db.$count(Posts), 1);
  assert.equal(await db.$count(PostContents), 1);
});

test('a URL-only public target is hydrated through Fedify before resolution', async () => {
  await createRemoteActor('source', 'https://source.example/users/source');
  const quoteActor = await createRemoteActor('quote', 'https://quote.example/users/quote');
  const targetUri = new URL('https://source.example/notes/url-only');
  const quoteUri = new URL('https://quote.example/notes/url-only-quote');
  const quote = await createRemotePost(quoteActor.id, quoteUri.href);
  const targetNote = new Note({
    attribution: new URL('https://source.example/users/source'),
    content: 'hydrated source',
    id: targetUri,
    to: PUBLIC_COLLECTION,
  });

  await handleInboundQuote({
    actorUri: 'https://quote.example/users/quote',
    context: createContext(new Map(), async (identifier) =>
      identifier.toString() === targetUri.href ? targetNote : null,
    ),
    note: new Note({
      attribution: new URL('https://quote.example/users/quote'),
      content: 'quote body',
      id: quoteUri,
      to: PUBLIC_COLLECTION,
      quote: targetUri,
    }),
    postId: quote.post.id,
    receivedAt,
  });

  const materialized = await db
    .select({ id: ActivityPubPosts.postId })
    .from(ActivityPubPosts)
    .where(eq(ActivityPubPosts.uri, targetUri.href))
    .then(firstOrThrow);
  const storedQuote = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);

  assert.ok(materialized.id);
  assert.equal(storedQuote.status, PostQuoteConsentStatus.PENDING);
  assert.ok(
    (await db.select().from(Posts).where(eq(Posts.id, materialized.id)).then(firstOrThrow))
      .currentContentId,
  );
});

for (const representation of ['embedded', 'url'] as const) {
  test(`미저장 Followers Only ${representation} Source는 저장하지 않고 기존 저장 Source만 연결한다`, async () => {
    const sourceActorUri = new URL('https://source.example/users/followers-source');
    const quoteActorUri = new URL('https://quote.example/users/followers-source');
    const sourceActor = await createRemoteActor('followers-source', sourceActorUri.href);
    const quoteActor = await createRemoteActor('followers-quote', quoteActorUri.href);
    const followersUri = new URL('https://source.example/users/followers-source/followers');
    await db
      .update(ActivityPubActors)
      .set({ followersUri: followersUri.href })
      .where(eq(ActivityPubActors.profileId, sourceActor.id));
    const targetUri = new URL('https://source.example/notes/followers-source');
    const target = new Note({
      attribution: sourceActorUri,
      content: 'followers-only source body',
      id: targetUri,
      to: followersUri,
    });
    const quoteUri = new URL('https://quote.example/notes/followers-source');
    const quote = await createRemotePost(quoteActor.id, quoteUri.href);
    const note = new Note({
      attribution: quoteActorUri,
      content: 'quote body',
      id: quoteUri,
      quote: representation === 'embedded' ? target : targetUri,
      to: PUBLIC_COLLECTION,
    });
    const authorization = quoteInteraction.createAuthorization({
      attributedTo: sourceActorUri,
      id: new URL('https://source.example/authorizations/followers-source'),
      interactingObject: note,
      interactionTarget: targetUri,
    });
    const lookupObject = mock.fn(async (identifier: string | URL) =>
      identifier.toString() === targetUri.href ? target : null,
    );
    const input = {
      actorUri: quoteActorUri.href,
      context: createContext(
        new Map([[authorization.id!.href, await authorization.toJsonLd({ format: 'expand' })]]),
        lookupObject,
      ),
      note: note.clone({ quoteAuthorization: authorization }),
      postId: quote.post.id,
      receivedAt,
    };
    await handleInboundQuote(input);

    assert.equal(await db.$count(ActivityPubPosts, eq(ActivityPubPosts.uri, targetUri.href)), 0);
    assert.equal(await db.$count(Posts), 1);
    assert.equal(await db.$count(PostContents), 1);
    const withoutSource = await db
      .select()
      .from(Posts)
      .where(eq(Posts.id, quote.post.id))
      .then(firstOrThrow);
    assert.equal(withoutSource.quoteConsentStatus, PostQuoteConsentStatus.PENDING);
    assert.equal(withoutSource.repostSourceId, null);
    assert.equal(withoutSource.currentContentId, quote.post.currentContentId);
    const storedSource = await createPost({
      document: postContentDocumentFromText('previously delivered followers-only source'),
      mentionProfileIds: [],
      objectUri: targetUri.href,
      origin: 'ACTIVITYPUB',
      profileId: sourceActor.id,
      publishedAt: null,
      receivedAt,
      visibility: PostVisibility.FOLLOWERS,
    });
    assert.equal(storedSource.created, true);
    await handleInboundQuote(input);

    const connected = await db
      .select()
      .from(Posts)
      .where(eq(Posts.id, quote.post.id))
      .then(firstOrThrow);
    assert.equal(connected.quoteConsentStatus, PostQuoteConsentStatus.APPROVED);
    assert.equal(connected.quoteConsentApprovalUri, authorization.id!.href);
    assert.equal(connected.repostSourceId, storedSource.post.id);
    assert.equal(connected.currentContentId, quote.post.currentContentId);
    assert.equal(await db.$count(ActivityPubPosts), 2);
    assert.equal(await db.$count(PostContents), 2);
    assert.equal(
      (await db.select().from(Posts).where(eq(Posts.id, storedSource.post.id)).then(firstOrThrow))
        .visibility,
      PostVisibility.FOLLOWERS,
    );
  });
}

test('유효한 FEP Quote는 서로 다른 legacy URL보다 우선한다', async () => {
  const sourceActor = await createRemoteActor('source', 'https://source.example/users/source');
  const fepSource = await createRemotePost(
    sourceActor.id,
    'https://source.example/notes/fep-priority',
  );
  const legacySource = await createRemotePost(
    sourceActor.id,
    'https://source.example/notes/legacy',
  );
  const quoteUri = new URL('https://source.example/notes/fep-priority-quote');
  const quote = await createRemotePost(sourceActor.id, quoteUri.href);
  const note = new Note({
    attribution: new URL('https://source.example/users/source'),
    content: 'FEP takes priority',
    id: quoteUri,
    to: PUBLIC_COLLECTION,
    quote: new URL('https://source.example/notes/fep-priority'),
    quoteUrl: new URL('https://source.example/notes/legacy'),
  });

  await handleInboundQuote({
    actorUri: 'https://source.example/users/source',
    context: createContext(),
    note,
    postId: quote.post.id,
    receivedAt,
  });

  const storedQuote = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);

  assert.equal(storedQuote.status, PostQuoteConsentStatus.APPROVED);
  assert.equal(
    (await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow))
      .repostSourceId,
    fepSource.post.id,
  );
  assert.notEqual(fepSource.post.id, legacySource.post.id);
});

test('legacy Quote는 Source 검증 뒤 승인서 없이 승인된다', async () => {
  const sourceActor = await createRemoteActor(
    'legacy-source',
    'https://source.example/users/legacy',
  );
  const quoteActor = await createRemoteActor('legacy-quote', 'https://quote.example/users/legacy');
  const source = await createRemotePost(
    sourceActor.id,
    'https://source.example/notes/legacy-approved',
  );
  const quote = await createRemotePost(
    quoteActor.id,
    'https://quote.example/notes/legacy-approved',
  );

  const result = await handleInboundQuote({
    actorUri: 'https://quote.example/users/legacy',
    context: createContext(),
    note: new Note({
      attribution: new URL('https://quote.example/users/legacy'),
      id: new URL('https://quote.example/notes/legacy-approved'),
      quoteUrl: new URL('https://source.example/notes/legacy-approved'),
      to: PUBLIC_COLLECTION,
    }),
    postId: quote.post.id,
    receivedAt,
  });

  assert.deepEqual(result, { retryable: false, status: PostQuoteConsentStatus.APPROVED });
  assert.equal(
    (await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow))
      .repostSourceId,
    source.post.id,
  );
});

test('inbound Quote Source는 Local actor mapping과 무관하게 canonical URI를 사용하고 원격 mapping을 보존한다', async () => {
  const quoteActor = await createRemoteActor(
    'local-source-quote',
    'https://quote.example/users/local-source-quote',
  );
  const localParseUri = (uri: URL | null) => {
    if (!uri || uri.origin !== publicOrigin || !uri.pathname.startsWith('/ap/note/')) {
      return null;
    }
    return {
      class: Note,
      type: 'object',
      values: { id: uri.pathname.slice('/ap/note/'.length) },
    } as const;
  };

  for (const [suffix, withActor] of [
    ['without-actor', false],
    ['with-actor', true],
  ] as const) {
    const sourceProfile = await db
      .insert(Profiles)
      .values({
        displayName: `local-source-${suffix}`,
        followPolicy: ProfileFollowPolicy.OPEN,
        handle: `local-source-${suffix}`,
        instanceId: localInstanceId,
        normalizedHandle: `local-source-${suffix}`,
        state: ProfileState.ACTIVE,
      })
      .returning()
      .then(firstOrThrow);
    const source = await createPost({
      document: postContentDocumentFromText(`local source ${suffix}`),
      origin: 'LOCAL',
      profileId: sourceProfile.id,
      visibility: PostVisibility.PUBLIC,
    });
    const sourceUri = `${publicOrigin}/ap/note/${source.post.id}`;
    if (withActor) {
      await db.insert(ActivityPubActors).values({
        profileId: sourceProfile.id,
        type: ActivityPubActorType.PERSON,
        uri: `${publicOrigin}/ap/actor/${sourceProfile.id}`,
      });
    }

    const quote = await createRemotePost(
      quoteActor.id,
      `https://quote.example/notes/local-source-${suffix}`,
    );
    const context = createContext(new Map(), async () => null, localParseUri);
    const result = await handleInboundQuote({
      actorUri: 'https://quote.example/users/local-source-quote',
      context,
      note: new Note({
        attribution: new URL('https://quote.example/users/local-source-quote'),
        id: new URL(`https://quote.example/notes/local-source-${suffix}`),
        quoteUrl: new URL(sourceUri),
        to: PUBLIC_COLLECTION,
      }),
      postId: quote.post.id,
      receivedAt,
    });

    assert.deepEqual(result, { retryable: false, status: PostQuoteConsentStatus.APPROVED });
    assert.equal(
      (await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow))
        .repostSourceId,
      source.post.id,
    );
  }

  const remoteSourceActor = await createRemoteActor(
    'remote-source-preserved',
    'https://source.example/users/remote-source-preserved',
  );
  const remoteSourceUri = new URL('https://source.example/notes/remote-source-preserved');
  const remoteSource = await createRemotePost(remoteSourceActor.id, remoteSourceUri.href);
  const remoteQuote = await createRemotePost(
    quoteActor.id,
    'https://quote.example/notes/remote-source-preserved',
  );
  const remoteContext = createContext(new Map(), async () => null, localParseUri);
  const remoteResult = await handleInboundQuote({
    actorUri: 'https://quote.example/users/local-source-quote',
    context: remoteContext,
    note: new Note({
      attribution: new URL('https://quote.example/users/local-source-quote'),
      id: new URL('https://quote.example/notes/remote-source-preserved'),
      quoteUrl: remoteSourceUri,
      to: PUBLIC_COLLECTION,
    }),
    postId: remoteQuote.post.id,
    receivedAt,
  });

  assert.deepEqual(remoteResult, { retryable: false, status: PostQuoteConsentStatus.APPROVED });
  assert.equal(
    (
      await db
        .select({ uri: ActivityPubPosts.uri })
        .from(ActivityPubPosts)
        .where(eq(ActivityPubPosts.postId, remoteSource.post.id))
        .then(firstOrThrow)
    ).uri,
    remoteSourceUri.href,
  );
  assert.equal(
    (await db.select().from(Posts).where(eq(Posts.id, remoteQuote.post.id)).then(firstOrThrow))
      .repostSourceId,
    remoteSource.post.id,
  );

  const unresolvedQuote = await createRemotePost(
    quoteActor.id,
    'https://quote.example/notes/unresolved-source',
  );
  await db.delete(ActivityPubPosts).where(eq(ActivityPubPosts.postId, unresolvedQuote.post.id));
  assert.deepEqual(
    await resolveStoredInboundQuote({
      approvalUri: null,
      context: remoteContext,
      expectedApprovalUri: null,
      expectedRepostSourceId: null,
      expectedStatus: null,
      format: 'LEGACY',
      postId: unresolvedQuote.post.id,
      receivedAt,
      targetUri: remoteSourceUri.href,
    }),
    { retryable: false, status: null },
  );
});

test('malformed FEP가 있으면 legacy target을 조회하거나 materialize하지 않는다', async () => {
  await createRemoteActor('malformed-source', 'https://source.example/users/malformed');
  const quoteActor = await createRemoteActor(
    'malformed-quote',
    'https://quote.example/users/malformed',
  );
  const quote = await createRemotePost(quoteActor.id, 'https://quote.example/notes/malformed');
  const legacyUri = new URL('https://source.example/notes/must-not-fetch');
  const note = new Note({
    attribution: new URL('https://quote.example/users/malformed'),
    id: new URL('https://quote.example/notes/malformed'),
    quoteUrl: legacyUri,
    to: PUBLIC_COLLECTION,
  });
  mock.method(
    note,
    'toJsonLd',
    async () => [{ 'https://w3id.org/fep/044f#quote': [{ '@value': 'malformed' }] }] as never,
  );
  const lookupObject = mock.fn(
    async () =>
      new Note({
        attribution: new URL('https://source.example/users/malformed'),
        content: 'must not persist',
        id: legacyUri,
        to: PUBLIC_COLLECTION,
      }),
  );

  await handleInboundQuote({
    actorUri: 'https://quote.example/users/malformed',
    context: createContext(new Map(), lookupObject),
    note,
    postId: quote.post.id,
    receivedAt,
  });

  assert.equal(lookupObject.mock.calls.length, 0);
  assert.equal(await db.$count(ActivityPubPosts, eq(ActivityPubPosts.uri, legacyUri.href)), 0);
  assert.equal(
    (
      await db
        .select({
          status: Posts.quoteConsentStatus,
          approvalUri: Posts.quoteConsentApprovalUri,
          postId: Posts.id,
          sourcePostId: Posts.repostSourceId,
        })
        .from(Posts)
        .where(eq(Posts.id, quote.post.id))
        .then(firstOrThrow)
    ).status,
    PostQuoteConsentStatus.PENDING,
  );
});

test('Quote resolution은 자기 Post를 Source로 저장하지 않는다', async () => {
  const actor = await createRemoteActor('self-source', 'https://quote.example/users/self-source');
  const uri = new URL('https://quote.example/notes/self-source');
  const quote = await createRemotePost(actor.id, uri.href);

  await handleInboundQuote({
    actorUri: 'https://quote.example/users/self-source',
    context: createContext(),
    note: new Note({
      attribution: new URL('https://quote.example/users/self-source'),
      id: uri,
      quote: uri,
      to: PUBLIC_COLLECTION,
    }),
    postId: quote.post.id,
    receivedAt,
  });

  assert.equal(
    (await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow))
      .repostSourceId,
    null,
  );
  assert.equal(
    (
      await db
        .select({
          status: Posts.quoteConsentStatus,
          approvalUri: Posts.quoteConsentApprovalUri,
          postId: Posts.id,
          sourcePostId: Posts.repostSourceId,
        })
        .from(Posts)
        .where(eq(Posts.id, quote.post.id))
        .then(firstOrThrow)
    ).status,
    PostQuoteConsentStatus.PENDING,
  );
});

test('stale Workflow 결과는 concurrent 철회 expectation과 Source 관계를 덮어쓰지 않는다', async () => {
  await createRemoteActor('race-source', 'https://source.example/users/race');
  const quoteActor = await createRemoteActor('race-quote', 'https://quote.example/users/race');
  const quote = await createRemotePost(quoteActor.id, 'https://quote.example/notes/race');
  const targetUri = new URL('https://source.example/notes/race');
  await db.update(Posts).set({ quoteConsentStatus: null }).where(eq(Posts.id, quote.post.id));
  const lookupObject = mock.fn(async () => {
    await db
      .update(Posts)
      .set({ quoteConsentStatus: PostQuoteConsentStatus.REVOKED })
      .where(eq(Posts.id, quote.post.id));
    return new Note({
      attribution: new URL('https://source.example/users/race'),
      content: 'late source',
      id: targetUri,
      to: PUBLIC_COLLECTION,
    });
  });

  const result = await resolveStoredInboundQuote({
    context: createContext(new Map(), lookupObject),
    postId: quote.post.id,
    receivedAt,
    targetUri: targetUri.href,
    format: 'FEP_044F',
    approvalUri: null,
    expectedStatus: 'PENDING',
    expectedApprovalUri: null,
    expectedRepostSourceId: null,
  });
  const stored = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);
  assert.equal(result.status, PostQuoteConsentStatus.REVOKED);
  assert.equal(stored.status, PostQuoteConsentStatus.REVOKED);
  assert.equal(
    (await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow))
      .repostSourceId,
    null,
  );
  assert.equal(await db.$count(ActivityPubPosts, eq(ActivityPubPosts.uri, targetUri.href)), 1);
});

test('target lookup의 transient 오류만 retryable PENDING이고 영구 object 오류는 PENDING다', async () => {
  const quoteActor = await createRemoteActor(
    'failure-quote',
    'https://quote.example/users/failure',
  );
  const transient = await createRemotePost(quoteActor.id, 'https://quote.example/notes/transient');
  const permanent = await createRemotePost(quoteActor.id, 'https://quote.example/notes/permanent');
  const makeNote = (id: string, target: string) =>
    new Note({
      attribution: new URL('https://quote.example/users/failure'),
      id: new URL(id),
      quote: new URL(target),
      to: PUBLIC_COLLECTION,
    });

  const transientResult = await handleInboundQuote({
    actorUri: 'https://quote.example/users/failure',
    context: createContext(new Map(), async () => {
      throw new Error('temporary outage');
    }),
    note: makeNote(
      'https://quote.example/notes/transient',
      'https://source.example/notes/transient',
    ),
    postId: transient.post.id,
    receivedAt,
    startWorkflow: false,
  });
  const permanentLookup = mock.fn(
    async () => new Person({ id: new URL('https://source.example/users/not-note') }),
  );
  const permanentInput = {
    actorUri: 'https://quote.example/users/failure',
    context: createContext(new Map(), permanentLookup),
    note: makeNote(
      'https://quote.example/notes/permanent',
      'https://source.example/notes/permanent',
    ),
    postId: permanent.post.id,
    receivedAt,
    startWorkflow: false,
  } as const;
  const permanentResult = await handleInboundQuote(permanentInput);
  const repeatedPermanentResult = await handleInboundQuote(permanentInput);

  assert.equal(transientResult.retryable, true);
  assert.equal(transientResult.status, PostQuoteConsentStatus.PENDING);

  assert.equal(permanentResult.status, PostQuoteConsentStatus.PENDING);
  assert.deepEqual(repeatedPermanentResult, permanentResult);
  assert.equal(permanentLookup.mock.calls.length, 2);
});

test('Source 작성자 discovery Workflow 장애는 transient PENDING으로 분류한다', async () => {
  const execute = temporalClient.workflow.execute.bind(temporalClient.workflow);
  mock.method(temporalClient.workflow, 'execute', (...args: Parameters<typeof execute>) => {
    if (args[0] === 'remoteProfileLookupWorkflow') {
      throw new Error('temporary actor lookup outage');
    }
    return execute(...args);
  });
  const quoteActor = await createRemoteActor(
    'author-discovery-quote',
    'https://quote.example/users/author-discovery',
  );
  const quote = await createRemotePost(
    quoteActor.id,
    'https://quote.example/notes/author-discovery',
  );
  const targetUri = new URL('https://source.example/notes/author-discovery');
  const actorUri = new URL('https://source.example/users/author-discovery');
  const context = createContext(new Map(), async (identifier) => {
    if (identifier.toString() === actorUri.href) {
      throw new Error('temporary actor lookup outage');
    }
    return new Note({
      attribution: actorUri,
      content: 'temporarily unavailable author',
      id: targetUri,
      to: PUBLIC_COLLECTION,
    });
  });

  const result = await handleInboundQuote({
    actorUri: 'https://quote.example/users/author-discovery',
    context,
    note: new Note({
      attribution: new URL('https://quote.example/users/author-discovery'),
      id: new URL('https://quote.example/notes/author-discovery'),
      quote: targetUri,
      to: PUBLIC_COLLECTION,
    }),
    postId: quote.post.id,
    receivedAt,
    startWorkflow: false,
  });

  assert.equal(result.retryable, true);
  assert.equal(result.status, PostQuoteConsentStatus.PENDING);

  assert.equal(
    (
      await db
        .select({
          status: Posts.quoteConsentStatus,
          approvalUri: Posts.quoteConsentApprovalUri,
          postId: Posts.id,
          sourcePostId: Posts.repostSourceId,
        })
        .from(Posts)
        .where(eq(Posts.id, quote.post.id))
        .then(firstOrThrow)
    ).status,
    PostQuoteConsentStatus.PENDING,
  );
});

test('Workflow start 실패는 caller에 전파되어 동일 expectation을 durable delivery가 재시도할 수 있다', async () => {
  const quoteActor = await createRemoteActor(
    'start-failure',
    'https://quote.example/users/start-failure',
  );
  const quote = await createRemotePost(quoteActor.id, 'https://quote.example/notes/start-failure');
  const note = new Note({
    attribution: new URL('https://quote.example/users/start-failure'),
    id: new URL('https://quote.example/notes/start-failure'),
    quote: new URL('https://source.example/notes/start-failure'),
    to: PUBLIC_COLLECTION,
  });
  let startAttempts = 0;
  const originalAdmission = temporalClient.workflow.executeUpdateWithStart.bind(
    temporalClient.workflow,
  );
  const start = mock.method(
    temporalClient.workflow,
    'executeUpdateWithStart',
    async (...args: Parameters<typeof originalAdmission>) => {
      startAttempts += 1;
      if (startAttempts === 1) {
        throw new Error('Temporal unavailable');
      }
      return originalAdmission(...args);
    },
  );

  await assert.rejects(
    handleInboundQuote({
      actorUri: 'https://quote.example/users/start-failure',
      context: createContext(new Map(), async () => {
        throw new Error('temporary outage');
      }),
      note,
      postId: quote.post.id,
      receivedAt,
    }),
    /Temporal unavailable/,
  );
  await handleInboundQuote({
    actorUri: 'https://quote.example/users/start-failure',
    context: createContext(new Map(), async () => {
      throw new Error('temporary outage');
    }),
    note,
    postId: quote.post.id,
    receivedAt,
  });
  const stored = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);
  assert.equal(stored.status, PostQuoteConsentStatus.PENDING);
  assert.equal(start.mock.calls.length, 2);
  assert.ok(start.mock.calls.every((call) => call.arguments[0] === 'quoteCommand'));
});

test('Source-author 철회와 같은 URI 재승인은 캐시가 아닌 현재 issuer 증거를 따른다', async () => {
  const sourceActor = await createRemoteActor('source', 'https://source.example/users/source');
  const quoteActor = await createRemoteActor('quote', 'https://quote.example/users/quote');
  const source = await createRemotePost(sourceActor.id, 'https://source.example/notes/revoked');
  const quoteUri = new URL('https://quote.example/notes/revoked-quote');
  const quoteNote = new Note({
    attribution: new URL('https://quote.example/users/quote'),
    content: 'revocable quote',
    id: quoteUri,
    to: PUBLIC_COLLECTION,
    quote: new URL('https://source.example/notes/revoked'),
  });
  const authorization = quoteInteraction.createAuthorization({
    attributedTo: new URL('https://source.example/users/source'),
    id: new URL('https://source.example/authorizations/revoked'),
    interactingObject: quoteNote,
    interactionTarget: new URL('https://source.example/notes/revoked'),
  });
  const noteWithAuthorization = quoteNote.clone({ quoteAuthorization: authorization });
  const quote = await createRemotePost(quoteActor.id, quoteUri.href);
  const authorizationDocument = await authorization.toJsonLd({ format: 'expand' });
  const context = createContext(new Map([[authorization.id!.href, authorizationDocument]]));

  await handleInboundQuote({
    actorUri: 'https://quote.example/users/quote',
    context,
    note: noteWithAuthorization,
    postId: quote.post.id,
    receivedAt,
  });
  await revokeInboundQuote({
    actorUri: 'https://source.example/users/source',
    authorizationUri: authorization.id!.href,
    context,
  });
  assert.equal(
    (await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow))
      .quoteConsentStatus,
    PostQuoteConsentStatus.REVOKED,
  );
  await handleInboundQuote({
    actorUri: 'https://quote.example/users/quote',
    context,
    note: noteWithAuthorization,
    postId: quote.post.id,
    receivedAt,
  });
  await revokeInboundQuote({
    actorUri: 'https://source.example/users/source',
    authorizationUri: authorization.id!.href,
    context,
  });
  assert.equal(
    (await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow))
      .quoteConsentStatus,
    PostQuoteConsentStatus.APPROVED,
  );
  for (const failure of [
    new Error('temporary outage'),
    Object.assign(new Error('gone'), { response: new Response(null, { status: 410 }) }),
  ]) {
    currentContext = {
      ...context,
      quoteAuthorizationDocumentLoader: async () => {
        throw failure;
      },
    } as never;
    await revokeInboundQuote({
      actorUri: 'https://source.example/users/source',
      authorizationUri: authorization.id!.href,
      context: currentContext,
    });
    const row = await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow);
    assert.equal(row.quoteConsentStatus, PostQuoteConsentStatus.APPROVED);
    assert.equal(row.repostSourceId, source.post.id);
  }
  currentContext = context;
});

test('Update의 승인 참조 교체·누락과 Delete listener가 기존 승인 및 철회 계약을 지킨다', async () => {
  const sourceActor = await createRemoteActor(
    'lifecycle-source',
    'https://source.example/users/lifecycle',
  );
  const quoteActor = await createRemoteActor(
    'lifecycle-quote',
    'https://quote.example/users/lifecycle',
  );
  const source = await createRemotePost(sourceActor.id, 'https://source.example/notes/lifecycle');
  const quoteUri = new URL('https://quote.example/notes/lifecycle');
  const quote = await createRemotePost(quoteActor.id, quoteUri.href);
  const base = new Note({
    attribution: new URL('https://quote.example/users/lifecycle'),
    content: 'lifecycle body',
    id: quoteUri,
    quote: new URL('https://source.example/notes/lifecycle'),
    to: PUBLIC_COLLECTION,
  });
  const authorization = quoteInteraction.createAuthorization({
    attributedTo: new URL('https://source.example/users/lifecycle'),
    id: new URL('https://source.example/authorizations/lifecycle'),
    interactingObject: base,
    interactionTarget: new URL('https://source.example/notes/lifecycle'),
  });
  const approved = base.clone({ quoteAuthorization: authorization });
  const replacementAuthorization = quoteInteraction.createAuthorization({
    attributedTo: new URL('https://source.example/users/lifecycle'),
    id: new URL('https://source.example/authorizations/lifecycle-replacement'),
    interactingObject: base,
    interactionTarget: new URL('https://source.example/notes/lifecycle'),
  });
  const replacementApproved = base.clone({ quoteAuthorization: replacementAuthorization });
  const authorizationDocument = await authorization.toJsonLd({ format: 'expand' });
  const replacementAuthorizationDocument = await replacementAuthorization.toJsonLd({
    format: 'expand',
  });
  const context = createContext(
    new Map([
      [authorization.id!.href, authorizationDocument],
      [replacementAuthorization.id!.href, replacementAuthorizationDocument],
    ]),
  );
  const sourceKeyPair = await generateCryptoKeyPair('RSASSA-PKCS1-v1_5');
  const quoteKeyPair = await generateCryptoKeyPair('RSASSA-PKCS1-v1_5');
  const sourceKeyUri = new URL('#main-key', 'https://source.example/users/lifecycle');
  const quoteKeyUri = new URL('#main-key', 'https://quote.example/users/lifecycle');
  const sourceKey = new CryptographicKey({
    id: sourceKeyUri,
    owner: new URL('https://source.example/users/lifecycle'),
    publicKey: sourceKeyPair.publicKey,
  });
  const quoteKey = new CryptographicKey({
    id: quoteKeyUri,
    owner: new URL('https://quote.example/users/lifecycle'),
    publicKey: quoteKeyPair.publicKey,
  });
  const sourcePerson = new Person({
    id: new URL('https://source.example/users/lifecycle'),
    publicKey: sourceKey,
  });
  const quotePerson = new Person({
    id: new URL('https://quote.example/users/lifecycle'),
    publicKey: quoteKey,
  });
  const documents = new Map<string, unknown>([
    [sourcePerson.id!.href, await sourcePerson.toJsonLd({ format: 'expand' })],
    [sourceKeyUri.href, await sourceKey.toJsonLd({ format: 'expand' })],
    [quotePerson.id!.href, await quotePerson.toJsonLd({ format: 'expand' })],
    [quoteKeyUri.href, await quoteKey.toJsonLd({ format: 'expand' })],
    [authorization.id!.href, authorizationDocument],
    [replacementAuthorization.id!.href, replacementAuthorizationDocument],
  ]);
  const documentLoader = async (url: string) => {
    const document = documents.get(url);
    if (!document) {
      throw Object.assign(new Error(`missing document: ${url}`), {
        response: new Response(null, { status: 410 }),
      });
    }
    return { contextUrl: null, document, documentUrl: url };
  };
  const productionFederation = createKosmoFederation({
    quoteAuthorizationDocumentLoader: documentLoader,
    authenticatedDocumentLoaderFactory: () => documentLoader,
    contextLoaderFactory: () => getDocumentLoader(),
    documentLoaderFactory: () => documentLoader,
  });
  const deliver = async (activity: Update | Delete, privateKey: CryptoKey, keyUri: URL) => {
    const request = new Request(new URL('/inbox', publicOrigin), {
      body: JSON.stringify(await activity.toJsonLd({ contextLoader: getDocumentLoader() })),
      headers: { 'content-type': 'application/activity+json' },
      method: 'POST',
    });
    const response = await productionFederation.fetch(
      await signRequest(request, privateKey, keyUri),
      { contextData: undefined },
    );
    assert.equal(response.status, 202, await response.text());
  };

  await handleInboundQuote({
    actorUri: 'https://quote.example/users/lifecycle',
    context,
    note: base,
    postId: quote.post.id,
    receivedAt,
  });
  for (const object of [
    base.clone({ quote: null, quoteUrl: base.quoteId }),
    base.clone({ quote: new URL('https://source.example/notes/another-target') }),
  ]) {
    await deliver(
      new Update({ actor: quotePerson.id!, object }),
      quoteKeyPair.privateKey,
      quoteKeyUri,
    );
    const unchanged = await db
      .select({
        status: Posts.quoteConsentStatus,
        approvalUri: Posts.quoteConsentApprovalUri,
        postId: Posts.id,
        sourcePostId: Posts.repostSourceId,
      })
      .from(Posts)
      .where(eq(Posts.id, quote.post.id))
      .then(firstOrThrow);
    assert.equal(unchanged.status, PostQuoteConsentStatus.PENDING);
    assert.equal(unchanged.approvalUri, null);
    assert.equal(
      (await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow))
        .repostSourceId,
      source.post.id,
    );
  }
  await Promise.all(
    [0, 1].map(() =>
      deliver(
        new Update({ actor: quotePerson.id!, object: approved }),
        quoteKeyPair.privateKey,
        quoteKeyUri,
      ),
    ),
  );
  await deliver(
    new Update({ actor: quotePerson.id!, object: approved }),
    quoteKeyPair.privateKey,
    quoteKeyUri,
  );
  let stored = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);
  assert.equal(stored.status, PostQuoteConsentStatus.APPROVED);

  await deliver(
    new Update({ actor: quotePerson.id!, object: replacementApproved }),
    quoteKeyPair.privateKey,
    quoteKeyUri,
  );
  stored = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);
  assert.equal(stored.status, PostQuoteConsentStatus.APPROVED);
  assert.equal(stored.approvalUri, replacementAuthorization.id!.href);

  await deliver(
    new Update({ actor: quotePerson.id!, object: base.clone({ content: 'edited quote body' }) }),
    quoteKeyPair.privateKey,
    quoteKeyUri,
  );
  stored = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);
  assert.equal(stored.status, PostQuoteConsentStatus.APPROVED);
  assert.equal(stored.approvalUri, replacementAuthorization.id!.href);
  assert.equal(
    (await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow))
      .repostSourceId,
    source.post.id,
  );

  await deliver(
    new Update({ actor: quotePerson.id!, object: approved }),
    quoteKeyPair.privateKey,
    quoteKeyUri,
  );
  await deliver(
    new Delete({ actor: quotePerson.id!, object: authorization.id! }),
    quoteKeyPair.privateKey,
    quoteKeyUri,
  );
  await deliver(
    new Delete({
      actor: sourcePerson.id!,
      object: new URL('https://source.example/authorizations/wrong'),
    }),
    sourceKeyPair.privateKey,
    sourceKeyUri,
  );
  assert.equal(
    (
      await db
        .select({
          status: Posts.quoteConsentStatus,
          approvalUri: Posts.quoteConsentApprovalUri,
          postId: Posts.id,
          sourcePostId: Posts.repostSourceId,
        })
        .from(Posts)
        .where(eq(Posts.id, quote.post.id))
        .then(firstOrThrow)
    ).status,
    PostQuoteConsentStatus.APPROVED,
  );

  documents.delete(authorization.id!.href);
  const deletion = new Delete({ actor: sourcePerson.id!, object: authorization.id! });
  await deliver(deletion, sourceKeyPair.privateKey, sourceKeyUri);
  await deliver(deletion, sourceKeyPair.privateKey, sourceKeyUri);
  stored = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);
  assert.equal(stored.status, PostQuoteConsentStatus.REVOKED);
  await deliver(
    new Update({ actor: quotePerson.id!, object: base }),
    quoteKeyPair.privateKey,
    quoteKeyUri,
  );
  const afterMissingApproval = await db
    .select()
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);
  assert.equal(afterMissingApproval.quoteConsentStatus, PostQuoteConsentStatus.REVOKED);
  assert.equal(afterMissingApproval.quoteConsentApprovalUri, stored.approvalUri);
  assert.equal(
    (await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow))
      .repostSourceId,
    source.post.id,
  );
});

for (const change of [
  'target',
  'missing-target',
  'quoteUrl',
  'quoteUri',
  '_misskey_quote',
] as const) {
  test(`embedded Update의 ${change} 변경은 기존 FEP target/format/status를 보존한다`, async () => {
    const sourceActor = await createRemoteActor(
      'immutable-source',
      'https://source.example/users/immutable',
    );
    const quoteActor = await createRemoteActor(
      'immutable-quote',
      'https://quote.example/users/immutable',
    );
    const target = new URL('https://source.example/notes/immutable-a');
    const source = await createRemotePost(sourceActor.id, target.href);
    const quote = await createRemotePost(quoteActor.id, 'https://quote.example/notes/immutable');
    const base = new Note({
      attribution: new URL('https://quote.example/users/immutable'),
      id: new URL('https://quote.example/notes/immutable'),
      quote: target,
      to: PUBLIC_COLLECTION,
    });
    const lookupObject = mock.fn(async () => null);
    const context = createContext(new Map(), lookupObject);
    await handleInboundQuote({
      actorUri: base.attributionId!.href,
      context,
      note: base,
      postId: quote.post.id,
      receivedAt,
    });
    const before = await db
      .select({
        status: Posts.quoteConsentStatus,
        approvalUri: Posts.quoteConsentApprovalUri,
        postId: Posts.id,
        sourcePostId: Posts.repostSourceId,
      })
      .from(Posts)
      .where(eq(Posts.id, quote.post.id))
      .then(firstOrThrow);
    assert.equal(before.status, PostQuoteConsentStatus.PENDING);
    const aliases = {
      quoteUrl: 'https://www.w3.org/ns/activitystreams#quoteUrl',
      quoteUri: 'http://fedibird.com/ns#quoteUri',
      _misskey_quote: 'https://misskey-hub.net/ns#_misskey_quote',
    };
    if (change === 'target') {
      await createRemotePost(sourceActor.id, 'https://source.example/notes/immutable-b');
    }
    const changesTarget = change === 'target' || change === 'missing-target';
    const changed = changesTarget
      ? base.clone({ quote: new URL('https://source.example/notes/immutable-b') })
      : await Note.fromJsonLd(
          {
            '@context': [
              'https://www.w3.org/ns/activitystreams',
              {
                [change]: {
                  '@id': aliases[change],
                  '@type': 'http://www.w3.org/2001/XMLSchema#anyURI',
                },
              },
            ],
            type: 'Note',
            id: base.id!.href,
            attributedTo: base.attributionId!.href,
            [change]: target.href,
          },
          { contextLoader: getDocumentLoader() },
        );
    if (!changesTarget) {
      assert.equal(changed.quoteUrl?.href, target.href);
    }
    const update = new Update({ actor: base.attributionId!, object: changed });
    await Promise.all([
      handleInboundUpdate(context, update, receivedAt),
      handleInboundUpdate(context, update, receivedAt),
    ]);
    await handleInboundUpdate(context, update, receivedAt);
    assert.deepEqual(
      await db
        .select({
          status: Posts.quoteConsentStatus,
          approvalUri: Posts.quoteConsentApprovalUri,
          postId: Posts.id,
          sourcePostId: Posts.repostSourceId,
        })
        .from(Posts)
        .where(eq(Posts.id, quote.post.id))
        .then(firstOrThrow),
      before,
    );
    assert.equal(
      (await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow))
        .repostSourceId,
      source.post.id,
    );
    assert.equal(lookupObject.mock.calls.length, 0);
  });
}

test('다른 작성자의 embedded Update는 기존 Quote 승인과 Post를 바꾸지 않는다', async () => {
  const ownerUri = 'https://quote.example/users/owner';
  const owner = await createRemoteActor('owner', ownerUri);
  const impostorUri = 'https://quote.example/users/impostor';
  await createRemoteActor('impostor', impostorUri, owner.instanceId);
  const sourceUri = 'https://source.example/notes/update-identity-source';
  const sourceAuthor = await createRemoteActor(
    'source-author',
    'https://source.example/users/source-author',
  );
  const source = await createRemotePost(sourceAuthor.id, sourceUri);
  const quoteUri = 'https://quote.example/notes/update-identity-quote';
  const quote = await createRemotePost(owner.id, quoteUri);
  const note = new Note({
    attribution: new URL(ownerUri),
    content: 'Original quote body',
    id: new URL(quoteUri),
    quote: new URL(sourceUri),
    to: PUBLIC_COLLECTION,
  });
  const authorization = quoteInteraction.createAuthorization({
    attributedTo: new URL('https://source.example/users/source-author'),
    id: new URL('https://source.example/authorizations/update-identity'),
    interactingObject: note,
    interactionTarget: new URL(sourceUri),
  });
  const context = createContext(
    new Map([[authorization.id!.href, await authorization.toJsonLd({ format: 'expand' })]]),
  );
  await handleInboundQuote({
    actorUri: ownerUri,
    context,
    note: note.clone({ quoteAuthorization: authorization }),
    postId: quote.post.id,
    receivedAt,
  });

  const beforeQuote = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);
  assert.equal(beforeQuote.status, PostQuoteConsentStatus.APPROVED);
  const beforePost = await db
    .select()
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);
  const beforeContent = await db
    .select()
    .from(PostContents)
    .where(eq(PostContents.postId, quote.post.id))
    .then(firstOrThrow);

  await handleInboundUpdate(
    createContext(),
    new Update({
      actor: new URL(impostorUri),
      object: new Note({
        attribution: new URL(impostorUri),
        content: 'Impostor replacement',
        id: new URL(quoteUri),
        quote: new URL(sourceUri),
        to: PUBLIC_COLLECTION,
      }),
    }),
    receivedAt.add({ minutes: 1 }),
  );

  assert.deepEqual(
    await db
      .select({
        status: Posts.quoteConsentStatus,
        approvalUri: Posts.quoteConsentApprovalUri,
        postId: Posts.id,
        sourcePostId: Posts.repostSourceId,
      })
      .from(Posts)
      .where(eq(Posts.id, quote.post.id))
      .then(firstOrThrow),
    beforeQuote,
  );
  assert.deepEqual(
    await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow),
    beforePost,
  );
  assert.deepEqual(
    await db
      .select()
      .from(PostContents)
      .where(eq(PostContents.postId, quote.post.id))
      .then(firstOrThrow),
    beforeContent,
  );
  assert.equal(beforePost.profileId, owner.id);
  assert.equal(beforePost.repostSourceId, source.post.id);
});

test('Quote metadata가 없는 기존 Post는 embedded Update로 backfill하지 않는다', async () => {
  const actor = await createRemoteActor('no-backfill', 'https://quote.example/users/no-backfill');
  const source = await createRemotePost(actor.id, 'https://quote.example/notes/no-backfill-source');
  const quote = await createRemotePost(actor.id, 'https://quote.example/notes/no-backfill');
  await db.update(Posts).set({ repostSourceId: source.post.id }).where(eq(Posts.id, quote.post.id));
  await handleInboundUpdate(
    createContext(),
    new Update({
      actor: new URL('https://quote.example/users/no-backfill'),
      object: new Note({
        attribution: new URL('https://quote.example/users/no-backfill'),
        id: new URL('https://quote.example/notes/no-backfill'),
        quoteUrl: new URL('https://quote.example/notes/no-backfill-source'),
      }),
    }),
    receivedAt,
  );
  assert.equal(
    (await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow))
      .quoteConsentStatus,
    null,
  );
  assert.equal(
    (await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow))
      .repostSourceId,
    source.post.id,
  );
});

test('IRI-only 및 authorization-only Update는 Quote 상태를 변경하지 않는다', async () => {
  const sourceActor = await createRemoteActor(
    'out-of-scope-source',
    'https://source.example/users/out-of-scope',
  );
  const quoteActor = await createRemoteActor(
    'out-of-scope-quote',
    'https://quote.example/users/out-of-scope',
  );
  await createRemotePost(sourceActor.id, 'https://source.example/notes/out-of-scope');
  const quoteUri = new URL('https://quote.example/notes/out-of-scope');
  const quote = await createRemotePost(quoteActor.id, quoteUri.href);
  const note = new Note({
    attribution: new URL('https://quote.example/users/out-of-scope'),
    id: quoteUri,
    quote: new URL('https://source.example/notes/out-of-scope'),
    to: PUBLIC_COLLECTION,
  });
  const authorization = quoteInteraction.createAuthorization({
    attributedTo: new URL('https://source.example/users/out-of-scope'),
    id: new URL('https://source.example/authorizations/out-of-scope'),
    interactingObject: note,
    interactionTarget: new URL('https://source.example/notes/out-of-scope'),
  });
  const context = createContext();

  await handleInboundQuote({
    actorUri: 'https://quote.example/users/out-of-scope',
    context,
    note,
    postId: quote.post.id,
    receivedAt,
  });
  const before = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);

  await handleInboundUpdate(
    context,
    new Update({
      actor: new URL('https://quote.example/users/out-of-scope'),
      object: quoteUri,
    }),
    receivedAt,
  );
  await handleInboundUpdate(
    context,
    new Update({
      actor: new URL('https://quote.example/users/out-of-scope'),
      object: authorization,
    }),
    receivedAt,
  );

  const after = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, quote.post.id))
    .then(firstOrThrow);
  assert.deepEqual(after, before);
});

test('같은 updated의 승인 Update도 content가 stale이어도 authorization 변경을 적용한다', async () => {
  const actorUri = 'https://quote.example/users/same-updated';
  const sourceActor = await createRemoteActor(
    'same-updated-source',
    'https://source.example/users/same-updated',
  );
  const quoteActor = await createRemoteActor('same-updated-quote', actorUri);
  const target = new URL('https://source.example/notes/same-updated');
  const source = await createRemotePost(sourceActor.id, target.href);
  const quoteUri = new URL('https://quote.example/notes/same-updated');
  const quote = await createRemotePost(quoteActor.id, quoteUri.href);
  const updated = Temporal.Instant.from('2026-09-10T00:00:00Z');
  const base = new Note({
    attribution: new URL(actorUri),
    id: quoteUri,
    quote: target,
    to: PUBLIC_COLLECTION,
  });
  const edited = base.clone({ content: 'same updated body', updated });
  const authorization = quoteInteraction.createAuthorization({
    attributedTo: new URL('https://source.example/users/same-updated'),
    id: new URL('https://source.example/authorizations/same-updated'),
    interactingObject: edited,
    interactionTarget: target,
  });
  const context = createContext(
    new Map([[authorization.id!.href, await authorization.toJsonLd({ format: 'expand' })]]),
  );
  const readQuote = () =>
    db
      .select({
        approvalUri: Posts.quoteConsentApprovalUri,
        lastEditedAt: Posts.lastEditedAt,
        sourcePostId: Posts.repostSourceId,
        status: Posts.quoteConsentStatus,
      })
      .from(Posts)
      .where(eq(Posts.id, quote.post.id))
      .then(firstOrThrow);

  await handleInboundQuote({ actorUri, context, note: base, postId: quote.post.id, receivedAt });
  await handleInboundUpdate(
    context,
    new Update({ actor: new URL(actorUri), object: edited }),
    receivedAt,
  );
  const afterContent = await readQuote();
  assert.equal(afterContent.lastEditedAt?.toString(), updated.toString());
  assert.equal(afterContent.status, PostQuoteConsentStatus.PENDING);

  await handleInboundUpdate(
    context,
    new Update({
      actor: new URL(actorUri),
      object: edited.clone({ quoteAuthorization: authorization }),
    }),
    receivedAt,
  );
  const after = await readQuote();
  assert.equal(after.status, PostQuoteConsentStatus.APPROVED);
  assert.equal(after.approvalUri, authorization.id!.href);
  assert.equal(after.lastEditedAt?.toString(), updated.toString());
  assert.equal(after.sourcePostId, source.post.id);
});

test('self-quote와 legacy Update는 승인 참조 expectation만 바꾸고 APPROVED를 유지한다', async () => {
  const selfActor = await createRemoteActor(
    'update-self',
    'https://quote.example/users/update-self',
  );
  const selfSource = await createRemotePost(
    selfActor.id,
    'https://quote.example/notes/update-self-source',
  );
  const selfQuote = await createRemotePost(
    selfActor.id,
    'https://quote.example/notes/update-self-quote',
  );
  const selfBase = new Note({
    attribution: new URL('https://quote.example/users/update-self'),
    id: new URL('https://quote.example/notes/update-self-quote'),
    quote: new URL('https://quote.example/notes/update-self-source'),
    to: PUBLIC_COLLECTION,
  });
  const selfAuthorization = quoteInteraction.createAuthorization({
    attributedTo: new URL('https://quote.example/users/update-self'),
    id: new URL('https://quote.example/authorizations/update-self'),
    interactingObject: selfBase,
    interactionTarget: new URL('https://quote.example/notes/update-self-source'),
  });
  const selfContext = createContext();
  await handleInboundQuote({
    actorUri: 'https://quote.example/users/update-self',
    context: selfContext,
    note: selfBase,
    postId: selfQuote.post.id,
    receivedAt,
  });
  const selfBefore = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, selfQuote.post.id))
    .then(firstOrThrow);
  await createRemotePost(selfActor.id, 'https://quote.example/notes/update-self-other');
  await handleInboundUpdate(
    selfContext,
    new Update({
      actor: selfBase.attributionId!,
      object: selfBase.clone({ quote: new URL('https://quote.example/notes/update-self-other') }),
    }),
    receivedAt,
  );
  assert.deepEqual(
    await db
      .select({
        status: Posts.quoteConsentStatus,
        approvalUri: Posts.quoteConsentApprovalUri,
        postId: Posts.id,
        sourcePostId: Posts.repostSourceId,
      })
      .from(Posts)
      .where(eq(Posts.id, selfQuote.post.id))
      .then(firstOrThrow),
    selfBefore,
  );
  assert.equal(
    (await db.select().from(Posts).where(eq(Posts.id, selfQuote.post.id)).then(firstOrThrow))
      .repostSourceId,
    selfSource.post.id,
  );
  await handleInboundUpdate(
    selfContext,
    new Update({
      actor: new URL('https://quote.example/users/update-self'),
      object: selfBase.clone({ quoteAuthorization: selfAuthorization }),
    }),
    receivedAt,
  );
  let stored = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, selfQuote.post.id))
    .then(firstOrThrow);
  assert.equal(stored.status, PostQuoteConsentStatus.APPROVED);
  assert.equal(stored.approvalUri, null);
  await handleInboundUpdate(
    selfContext,
    new Update({ actor: new URL('https://quote.example/users/update-self'), object: selfBase }),
    receivedAt,
  );
  stored = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, selfQuote.post.id))
    .then(firstOrThrow);
  assert.equal(stored.status, PostQuoteConsentStatus.APPROVED);
  assert.equal(stored.approvalUri, null);

  const legacySourceActor = await createRemoteActor(
    'update-legacy-source',
    'https://legacy-source.example/users/update-legacy',
  );
  const legacyQuoteActor = await createRemoteActor(
    'update-legacy-quote',
    'https://legacy-quote.example/users/update-legacy',
  );
  await createRemotePost(legacySourceActor.id, 'https://legacy-source.example/notes/update-legacy');
  const legacyQuote = await createRemotePost(
    legacyQuoteActor.id,
    'https://legacy-quote.example/notes/update-legacy',
  );
  const legacyBase = new Note({
    attribution: new URL('https://legacy-quote.example/users/update-legacy'),
    id: new URL('https://legacy-quote.example/notes/update-legacy'),
    quoteUrl: new URL('https://legacy-source.example/notes/update-legacy'),
    to: PUBLIC_COLLECTION,
  });
  const legacyAuthorization = quoteInteraction.createAuthorization({
    attributedTo: new URL('https://legacy-source.example/users/update-legacy'),
    id: new URL('https://legacy-source.example/authorizations/update-legacy'),
    interactingObject: legacyBase,
    interactionTarget: new URL('https://legacy-source.example/notes/update-legacy'),
  });
  const legacyContext = createContext();
  await handleInboundQuote({
    actorUri: 'https://legacy-quote.example/users/update-legacy',
    context: legacyContext,
    note: legacyBase,
    postId: legacyQuote.post.id,
    receivedAt,
  });
  await handleInboundUpdate(
    legacyContext,
    new Update({
      actor: new URL('https://legacy-quote.example/users/update-legacy'),
      object: legacyBase.clone({ quoteAuthorization: legacyAuthorization }),
    }),
    receivedAt,
  );
  stored = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, legacyQuote.post.id))
    .then(firstOrThrow);
  assert.equal(stored.status, PostQuoteConsentStatus.APPROVED);
  assert.equal(stored.approvalUri, null);
  await handleInboundUpdate(
    legacyContext,
    new Update({
      actor: new URL('https://legacy-quote.example/users/update-legacy'),
      object: legacyBase,
    }),
    receivedAt,
  );
  stored = await db
    .select({
      status: Posts.quoteConsentStatus,
      approvalUri: Posts.quoteConsentApprovalUri,
      postId: Posts.id,
      sourcePostId: Posts.repostSourceId,
    })
    .from(Posts)
    .where(eq(Posts.id, legacyQuote.post.id))
    .then(firstOrThrow);
  assert.equal(stored.status, PostQuoteConsentStatus.APPROVED);
  assert.equal(stored.approvalUri, null);
});

test('FEP self-quote는 승인서 없이 승인하되 다른 Post만 Source로 연결한다', async () => {
  const actor = await createRemoteActor('self-quote', 'https://quote.example/users/self-quote');
  const source = await createRemotePost(actor.id, 'https://quote.example/notes/self-quote-source');
  const quote = await createRemotePost(actor.id, 'https://quote.example/notes/self-quote');
  await handleInboundQuote({
    actorUri: 'https://quote.example/users/self-quote',
    context: createContext(),
    note: new Note({
      attribution: new URL('https://quote.example/users/self-quote'),
      id: new URL('https://quote.example/notes/self-quote'),
      quote: new URL('https://quote.example/notes/self-quote-source'),
      to: PUBLIC_COLLECTION,
    }),
    postId: quote.post.id,
    receivedAt,
  });
  assert.equal(
    (
      await db
        .select({
          status: Posts.quoteConsentStatus,
          approvalUri: Posts.quoteConsentApprovalUri,
          postId: Posts.id,
          sourcePostId: Posts.repostSourceId,
        })
        .from(Posts)
        .where(eq(Posts.id, quote.post.id))
        .then(firstOrThrow)
    ).status,
    PostQuoteConsentStatus.APPROVED,
  );
  assert.equal(
    (await db.select().from(Posts).where(eq(Posts.id, quote.post.id)).then(firstOrThrow))
      .repostSourceId,
    source.post.id,
  );
});

for (const revokedDuringVerification of [false, true]) {
  test(
    `승인 Update 조회와 같은 URI Delete를 owner FIFO로 처리한다: ${revokedDuringVerification}`,
    { timeout: 30_000 },
    async () => {
      const sourceActorUri = 'https://source.example/users/pending-update';
      const quoteActorUri = 'https://quote.example/users/pending-update';
      const sourceActor = await createRemoteActor('pending-update-source', sourceActorUri);
      const quoteActor = await createRemoteActor('pending-update-quote', quoteActorUri);
      const sourceUri = new URL('https://source.example/notes/pending-update');
      const quoteUri = new URL('https://quote.example/notes/pending-update');
      const source = await createRemotePost(sourceActor.id, sourceUri.href);
      const quote = await createRemotePost(quoteActor.id, quoteUri.href);
      const base = new Note({
        id: quoteUri,
        attribution: new URL(quoteActorUri),
        quote: sourceUri,
        to: PUBLIC_COLLECTION,
      });
      const authorization = quoteInteraction.createAuthorization({
        attributedTo: new URL(sourceActorUri),
        id: new URL('https://source.example/authorizations/pending-update'),
        interactingObject: base,
        interactionTarget: sourceUri,
      });
      const note = base.clone({ quoteAuthorization: authorization });
      const documents = new Map([
        [authorization.id!.href, await authorization.toJsonLd({ format: 'expand' })],
      ]);
      const context = createContext(documents);
      await handleInboundQuote({
        actorUri: quoteActorUri,
        context,
        note,
        postId: quote.post.id,
        receivedAt,
      });
      let entered!: () => void;
      let release!: () => void;
      const lookupStarted = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const lookupReleased = new Promise<void>((resolve) => {
        release = resolve;
      });
      currentContext = {
        ...(context as Parameters<typeof handleInboundQuote>[0]['context']),
        quoteAuthorizationDocumentLoader: async (url: string) => {
          entered();
          await lookupReleased;
          return { contextUrl: null, document: documents.get(url), documentUrl: url };
        },
      } as never;
      const update = handleInboundUpdate(
        currentContext,
        new Update({ actor: new URL(quoteActorUri), object: note }),
        receivedAt,
      );
      let revocation: Promise<unknown> | undefined;
      try {
        await lookupStarted;
        const waiting = await db
          .select()
          .from(Posts)
          .where(eq(Posts.id, quote.post.id))
          .then(firstOrThrow);
        assert.equal(waiting.quoteConsentStatus, PostQuoteConsentStatus.APPROVED);
        assert.equal(waiting.quoteConsentApprovalUri, authorization.id!.href);
        assert.equal(waiting.repostSourceId, source.post.id);
        if (revokedDuringVerification) {
          currentContext = context;
          revocation = revokeInboundQuote({
            actorUri: sourceActorUri,
            authorizationUri: authorization.id!.href,
            context: currentContext,
          });
        }
      } finally {
        release();
        await update;
        await revocation;
      }
      const stored = await db
        .select()
        .from(Posts)
        .where(eq(Posts.id, quote.post.id))
        .then(firstOrThrow);
      assert.equal(
        stored.quoteConsentStatus,
        revokedDuringVerification
          ? PostQuoteConsentStatus.REVOKED
          : PostQuoteConsentStatus.APPROVED,
      );
      assert.equal(stored.repostSourceId, source.post.id);
      assert.equal(stored.currentContentId, quote.post.currentContentId);
    },
  );
}

const createContext = (
  documents = new Map<string, unknown>(),
  lookupObject: (identifier: string | URL) => Promise<unknown> = async () => null,
  parseUri: (uri: URL | null) => unknown = () => null,
): TestQuoteContext => {
  const contextLoader = getDocumentLoader();
  const context = {
    canonicalOrigin: publicOrigin,
    contextLoader,
    documentLoader: async (url: string) => {
      const document = documents.get(url);
      if (!document) {
        throw new Error(`unexpected remote lookup in deterministic quote test: ${url}`);
      }
      return { contextUrl: null, document, documentUrl: url };
    },
    lookupObject,
    parseUri,
  };
  currentContext = {
    ...context,
    quoteAuthorizationDocumentLoader: context.documentLoader,
  } as never;
  return currentContext;
};

const createRemoteActor = async (handle: string, actorUri: string, instanceId?: string) => {
  const profileInstanceId =
    instanceId ??
    (
      await db
        .insert(Instances)
        .values({
          canonicalOrigin: new URL(actorUri).origin,
          domain: new URL(actorUri).hostname,
          kind: InstanceKind.ACTIVITYPUB,
          state: InstanceState.ACTIVE,
        })
        .returning()
        .then(firstOrThrow)
    ).id;
  const profile = await db
    .insert(Profiles)
    .values({
      displayName: handle,
      followPolicy: ProfileFollowPolicy.OPEN,
      handle,
      instanceId: profileInstanceId,
      normalizedHandle: handle,
      state: ProfileState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  await db.insert(ActivityPubActors).values({
    profileId: profile.id,
    type: ActivityPubActorType.PERSON,
    uri: actorUri,
  });
  return profile;
};

const createRemotePost = async (profileId: string, objectUri: string) => {
  const result = await createPost({
    document: postContentDocumentFromText(objectUri),
    mentionProfileIds: [],
    objectUri,
    origin: 'ACTIVITYPUB',
    profileId,
    publishedAt: null,
    receivedAt,
    visibility: PostVisibility.PUBLIC,
  });
  assert.equal(result.created, true);
  return result;
};
