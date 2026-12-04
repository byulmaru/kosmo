import assert from 'node:assert/strict';
import test from 'node:test';
import { NotificationKind, PostVisibility } from '@kosmo/core/enums';
import { mediaUploadWorkflow } from '@kosmo/core/temporal/media-upload';
import { operationalNotificationWorkflow } from '@kosmo/core/temporal/operational-notification';
import {
  PROFILE_BLOCK_UPDATE_ID,
  PROFILE_BLOCK_UPDATE_NAME,
  PROFILE_UNBLOCK_UPDATE_ID_PREFIX,
  PROFILE_UNBLOCK_UPDATE_NAME,
} from '@kosmo/core/temporal/profile-block';
import { KOSMO_TASK_QUEUE } from '@kosmo/core/temporal/task-queue';
import { REMOTE_POST_LOOKUP_MAX_DOCUMENT_BYTES } from '@kosmo/core/temporal/workflows';
import {
  ApplicationFailure,
  WithStartWorkflowOperation,
  WorkflowFailedError,
  WorkflowIdConflictPolicy,
  WorkflowIdReusePolicy,
} from '@temporalio/client';
import { getClient, startWorkflow, WorkflowRunOperationHandler } from '@temporalio/nexus';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { operation, service, serviceHandler } from 'nexus-rpc';
import { createTestWorkflowEnvironment, testWorkflowSource } from './temporal-test-environment.js';
import { createMediaUploadTestEndpoint } from './temporal-test-media-endpoint.js';
import {
  MEDIA_UPLOAD_TEST_COMPLETE_SIGNAL,
  MEDIA_UPLOAD_TEST_PUBLISHED_SIGNAL,
  mockMediaUploadNexusOperationWorkflow,
} from './test-fixtures/media-upload-nexus-operation';
import { settleEffects } from './workflows/settle-effects';
import type { NexusMediaUploadContentType } from '@kosmo/core/media-upload';
import type {
  ProfileFollowAcceptEffectInput,
  ProfileFollowPairCommand,
  ProfileFollowPairTransitionExecution,
  ProfileFollowPairTransitionInput,
  ProfileFollowPairTransitionOutcome,
} from '@kosmo/core/services';
import type {
  MediaUploadWorkflowInput,
  MediaUploadWorkflowResult,
} from '@kosmo/core/temporal/media-upload';
import type {
  ActivityPubPostCreateInput,
  PostCreateActivityResult,
} from '@kosmo/core/temporal/post-create';
import type { RemotePostLookupInput } from '@kosmo/core/temporal/workflows';
import type { createNotificationActivity as CreateNotificationActivity } from './activities';
import type { DatabaseCountsSnapshot } from './activities/database-counts-snapshot';
import type { MockMediaUploadOperationInput } from './test-fixtures/media-upload-nexus-operation';
import type { RemoteProfileFeaturedSyncInput } from './workflows/remote-profile-featured';

type CreateNotificationInput = Parameters<typeof CreateNotificationActivity>[0];

type ReactionCreateEffectsInput = {
  readonly reactionId: string;
  readonly origin: 'LOCAL' | 'ACTIVITYPUB';
};

type ReactionDeleteEffectsInput = {
  readonly id: string;
  readonly profileId: string;
  readonly postId: string;
  readonly type: string;
  readonly createdAt: string;
  readonly origin: 'LOCAL' | 'ACTIVITYPUB';
};

const workflowsPath = new URL('./workflows/index.ts', import.meta.url).pathname;
const legacyProfileFollowWorkflowPath = new URL(
  './test-fixtures/legacy-profile-follow-pair.ts',
  import.meta.url,
).pathname;
const legacyNotificationEffectsWorkflowPath = new URL(
  './test-fixtures/legacy-notification-effects.ts',
  import.meta.url,
).pathname;
const legacyPostDeleteWorkflowPath = new URL(
  './test-fixtures/legacy-post-delete.ts',
  import.meta.url,
).pathname;
const mediaUploadNexusWorkflowPath = new URL(
  './test-fixtures/media-upload-nexus-operation.ts',
  import.meta.url,
).pathname;

type ActivityName =
  | 'createNotificationActivity'
  | 'createReactionNotificationActivity'
  | 'sendReactionActivity'
  | 'deleteReactionNotificationActivity'
  | 'sendReactionUndoActivity';

type ActivityCall = {
  readonly name: ActivityName;
  readonly argument: unknown;
};

type LegacyProfileFollowPairTransitionInput = ProfileFollowPairTransitionInput & {
  readonly candidateRowId?: string;
  readonly followCandidateId?: string;
};

type ReplayScenario = {
  readonly name: string;
  readonly pair: {
    readonly followerProfileId: string;
    readonly followeeProfileId: string;
  };
  readonly updates: readonly {
    readonly command: ProfileFollowPairCommand;
    readonly execution: Extract<ProfileFollowPairTransitionExecution, { readonly ok: true }>;
  }[];
};

const reactionDeleteInput = (id: string, origin: ReactionDeleteEffectsInput['origin']) => ({
  id,
  profileId: '00000000-0000-8000-8000-000000000002',
  postId: '00000000-0000-8000-8000-000000000003',
  type: '❤️',
  createdAt: '2026-08-18T00:00:00.000Z',
  origin,
});

test('settleEffects는 실패 뒤에도 모든 sibling effect 정산을 기다린다', async () => {
  let releaseEffect!: () => void;
  const heldEffect = new Promise<void>((resolve) => {
    releaseEffect = resolve;
  });
  let settled = false;
  const result = settleEffects([Promise.reject(new Error('effect failed')), heldEffect]).finally(
    () => {
      settled = true;
    },
  );

  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(settled, false);

  releaseEffect();
  await assert.rejects(result, /effect failed/);
  assert.equal(settled, true);
});

test(
  'Remote Featured Workflow uses lookup children, shares the byte budget, and preserves pins on failure',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    const workerCleanup: { worker?: Worker; run?: Promise<void> } = {};
    t.after(async () => {
      try {
        if (workerCleanup.worker?.getState() === 'RUNNING') {
          workerCleanup.worker.shutdown();
        }
        await workerCleanup.run;
      } finally {
        await environment.teardown();
      }
    });
    const taskQueue = `${KOSMO_TASK_QUEUE}-remote-profile-featured-${process.pid}`;
    const profileId = '00000000-0000-8000-8000-000000000201';
    const signingProfileId = '00000000-0000-8000-8000-000000000202';
    const orderedPostIds = [
      '00000000-0000-8000-8000-000000000301',
      '00000000-0000-8000-8000-000000000302',
    ];
    const itemUris = ['https://remote.example/notes/first', 'https://remote.example/notes/second'];
    const wrongOwnerUri = 'https://remote.example/notes/wrong-owner';
    const collectionCalls: RemoteProfileFeaturedSyncInput[] = [];
    const lookupCalls: Array<RemotePostLookupInput & { readonly maxDocumentBytes: number }> = [];
    const replacementCalls: Array<{ profileId: string; postIds: readonly string[] }> = [];
    let pinSnapshot = ['00000000-0000-8000-8000-000000000399'];
    let failNextNonemptyReplacement = true;
    const worker = await Worker.create({
      activities: {
        collectRemoteFeaturedItemsActivity: async (input: RemoteProfileFeaturedSyncInput) => {
          collectionCalls.push(input);
          if (input.actorUri.endsWith('/missing')) {
            return null;
          }
          if (input.actorUri.endsWith('/empty')) {
            return { documentBytes: 7, itemUris: [] };
          }
          if (input.actorUri.endsWith('/aggregate-overflow')) {
            return {
              documentBytes: REMOTE_POST_LOOKUP_MAX_DOCUMENT_BYTES - 40,
              itemUris,
              signingProfileId,
            };
          }
          if (input.actorUri.endsWith('/wrong-owner')) {
            return { documentBytes: 1, itemUris: [wrongOwnerUri], signingProfileId };
          }
          return { documentBytes: 100, itemUris, signingProfileId };
        },
        prepareRemotePostActivity: async (
          input: RemotePostLookupInput & { readonly maxDocumentBytes: number },
        ) => {
          lookupCalls.push(input);
          if (input.objectUri === itemUris[1] && input.maxDocumentBytes === 15) {
            return {
              result: {
                documentBytes: 16,
                reason: 'document_budget_exceeded',
                status: 'rejected',
              },
              status: 'rejected',
            } as const;
          }

          const documentBytes =
            input.objectUri === itemUris[0] ? 25 : input.objectUri === wrongOwnerUri ? 10 : 15;
          return {
            documentBytes,
            input: {
              document: {
                version: 1,
                summary: null,
                body: {
                  type: 'doc',
                  content: [
                    { type: 'paragraph', content: [{ type: 'text', text: 'Remote Note' }] },
                  ],
                },
              },
              hashtagNames: [],
              media: [],
              mentionProfileIds: [],
              objectUri: input.objectUri,
              origin: 'ACTIVITYPUB',
              profileId,
              publishedAt: '2026-10-29T00:00:00.000Z',
              receivedAt: '2026-10-29T00:00:01.000Z',
              visibility: PostVisibility.PUBLIC,
            } satisfies ActivityPubPostCreateInput,
            requestId: crypto.randomUUID(),
            status: 'prepared',
          } as const;
        },
        generatePostIdActivity: async () => crypto.randomUUID(),
        createPostActivity: async ({ input }: { input: ActivityPubPostCreateInput }) => {
          if (input.objectUri === itemUris[0]) {
            return {
              ok: true,
              result: {
                authorProfileId: profileId,
                postId: orderedPostIds[0]!,
                status: 'created',
              },
            } satisfies PostCreateActivityResult;
          }
          if (input.objectUri === itemUris[1]) {
            return {
              ok: true,
              result: {
                authorProfileId: profileId,
                postId: orderedPostIds[1]!,
                status: 'duplicate',
              },
            } satisfies PostCreateActivityResult;
          }
          if (input.objectUri === wrongOwnerUri) {
            return {
              ok: true,
              result: {
                authorProfileId: '00000000-0000-8000-8000-000000000299',
                postId: orderedPostIds[0]!,
                status: 'duplicate',
              },
            } satisfies PostCreateActivityResult;
          }
          throw new Error(`Unexpected remote Note URI: ${input.objectUri}`);
        },
        createNotificationActivity: async () => undefined,
        fanoutHomeTimelinePostActivity: async () => undefined,
        loadHomeTimelineRecipientPageActivity: async () => ({ profileIds: [], nextCursor: null }),
        insertHomeTimelinePostActivity: async () => undefined,
        replaceRemoteFeaturedActivity: async (input: {
          profileId: string;
          postIds: readonly string[];
        }) => {
          replacementCalls.push(input);
          if (input.postIds.length > 0 && failNextNonemptyReplacement) {
            failNextNonemptyReplacement = false;
            throw new Error('temporary Featured replacement failure');
          }
          pinSnapshot = [...input.postIds];
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });
    workerCleanup.worker = worker;
    workerCleanup.run = worker.run();
    const inputs: RemoteProfileFeaturedSyncInput[] = [
      'missing',
      'empty',
      'retry',
      'aggregate-overflow',
      'wrong-owner',
    ].map((suffix) => ({
      actorUri: `https://remote.example/users/${suffix}`,
      featuredUri: `https://remote.example/users/${suffix}/featured`,
      profileId,
    }));
    const execute = (input: RemoteProfileFeaturedSyncInput, id: string) =>
      environment.client.workflow.execute<(input: RemoteProfileFeaturedSyncInput) => Promise<void>>(
        'remoteProfileFeaturedWorkflow',
        {
          args: [input],
          taskQueue,
          workflowId: `${taskQueue}:${id}`,
        },
      );

    await (async () => {
      await execute(inputs[0]!, 'missing');
      assert.deepEqual(pinSnapshot, ['00000000-0000-8000-8000-000000000399']);
      await execute(inputs[1]!, 'empty');
      assert.deepEqual(pinSnapshot, []);
      await execute(inputs[2]!, 'retry');
      assert.deepEqual(pinSnapshot, orderedPostIds);

      pinSnapshot = ['00000000-0000-8000-8000-000000000398'];
      await assert.rejects(
        execute(inputs[3]!, 'aggregate-overflow'),
        (error: unknown) =>
          error instanceof WorkflowFailedError &&
          error.cause instanceof ApplicationFailure &&
          error.cause.nonRetryable &&
          error.cause.type === 'RemoteFeaturedNoteRejected',
      );
      assert.deepEqual(pinSnapshot, ['00000000-0000-8000-8000-000000000398']);

      await assert.rejects(
        execute(inputs[4]!, 'wrong-owner'),
        (error: unknown) =>
          error instanceof WorkflowFailedError &&
          error.cause instanceof ApplicationFailure &&
          error.cause.nonRetryable &&
          error.cause.type === 'RemoteFeaturedPostOwnerMismatch',
      );
      assert.deepEqual(pinSnapshot, ['00000000-0000-8000-8000-000000000398']);

      assert.deepEqual(collectionCalls, inputs);
      assert.deepEqual(replacementCalls, [
        { profileId, postIds: [] },
        { profileId, postIds: orderedPostIds },
        { profileId, postIds: orderedPostIds },
      ]);
      assert.deepEqual(
        lookupCalls.map(
          ({ objectUri, signingProfileId: signer, advertisingActorUri, maxDocumentBytes }) => ({
            objectUri,
            signingProfileId: signer,
            advertisingActorUri,
            maxDocumentBytes,
          }),
        ),
        [
          {
            objectUri: itemUris[0],
            signingProfileId,
            advertisingActorUri: inputs[2]!.actorUri,
            maxDocumentBytes: REMOTE_POST_LOOKUP_MAX_DOCUMENT_BYTES - 100,
          },
          {
            objectUri: itemUris[1],
            signingProfileId,
            advertisingActorUri: inputs[2]!.actorUri,
            maxDocumentBytes: REMOTE_POST_LOOKUP_MAX_DOCUMENT_BYTES - 125,
          },
          {
            objectUri: itemUris[0],
            signingProfileId,
            advertisingActorUri: inputs[3]!.actorUri,
            maxDocumentBytes: 40,
          },
          {
            objectUri: itemUris[1],
            signingProfileId,
            advertisingActorUri: inputs[3]!.actorUri,
            maxDocumentBytes: 15,
          },
          {
            objectUri: wrongOwnerUri,
            signingProfileId,
            advertisingActorUri: inputs[4]!.actorUri,
            maxDocumentBytes: REMOTE_POST_LOOKUP_MAX_DOCUMENT_BYTES - 1,
          },
        ],
      );
    })();

    const events =
      (await environment.client.workflow.getHandle(`${taskQueue}:retry`).fetchHistory()).events ??
      [];
    const collectionScheduledEventId = events
      .find(
        (event) =>
          event.activityTaskScheduledEventAttributes?.activityType?.name ===
          'collectRemoteFeaturedItemsActivity',
      )
      ?.eventId?.toString();
    assert.ok(collectionScheduledEventId);
    assert.ok(
      events.some(
        (event) =>
          event.activityTaskCompletedEventAttributes?.scheduledEventId?.toString() ===
          collectionScheduledEventId,
      ),
    );
    assert.equal(
      events.filter(
        (event) =>
          event.childWorkflowExecutionStartedEventAttributes?.workflowType?.name ===
          'remotePostLookupWorkflow',
      ).length,
      2,
    );
  },
);

test(
  'Remote Featured Workflow replays a retained non-deprecated patch marker',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = [KOSMO_TASK_QUEUE, 'remote-profile-featured-replay', process.pid].join('-');
    const profileId = '00000000-0000-8000-8000-000000000221';
    const input: RemoteProfileFeaturedSyncInput = {
      actorUri: 'https://remote.example/users/alice',
      featuredUri: 'https://remote.example/users/alice/featured',
      profileId,
    };
    const calls: string[] = [];
    const worker = await Worker.create({
      activities: {
        collectRemoteFeaturedItemsActivity: async (received: RemoteProfileFeaturedSyncInput) => {
          calls.push('collectRemoteFeaturedItemsActivity');
          assert.deepEqual(received, input);
          return { documentBytes: 0, itemUris: [] };
        },
        replaceRemoteFeaturedActivity: async (received: {
          readonly profileId: string;
          readonly postIds: readonly string[];
        }) => {
          calls.push('replaceRemoteFeaturedActivity');
          assert.deepEqual(received, { profileId, postIds: [] });
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      const workflowId = taskQueue + ':retained-patch';
      const handle = await environment.client.workflow.start('remoteProfileFeaturedWorkflow', {
        args: [input],
        taskQueue,
        workflowId,
      });
      await handle.result();

      const history = await handle.fetchHistory();
      const patchId = 'remote-profile-featured-post-lookup-v1';
      const patchPayload = history.events
        ?.flatMap(({ markerRecordedEventAttributes: marker }) =>
          marker?.markerName === 'core_patch'
            ? (marker.details?.['patch-data']?.payloads ?? [])
            : [],
        )
        .find(
          ({ data }) =>
            data && (JSON.parse(Buffer.from(data).toString()) as { id: string }).id === patchId,
        );
      assert.ok(patchPayload);
      patchPayload.data = Buffer.from(JSON.stringify({ id: patchId, deprecated: false }));
      await Worker.runReplayHistory(testWorkflowSource, history, workflowId);
    });

    assert.deepEqual(calls, [
      'collectRemoteFeaturedItemsActivity',
      'replaceRemoteFeaturedActivity',
    ]);
  },
);

test(
  'Quote resolution Workflow는 transient Activity 실패를 최대 10회만 재시도한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await TestWorkflowEnvironment.createTimeSkipping();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-quote-resolution-test-${process.pid}`;
    let attempts = 0;
    const worker = await Worker.create({
      activities: {
        resolveActivityPubQuoteActivity: async () => {
          attempts += 1;
          throw ApplicationFailure.retryable('temporary quote lookup outage');
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      workflowsPath,
    });

    await worker.runUntil(async () => {
      await assert.rejects(
        environment.client.workflow.execute('activitypubQuoteResolutionWorkflow', {
          args: [
            {
              postId: '00000000-0000-8000-8000-000000000792',
              targetUri: 'https://source.example/notes/1',
              format: 'FEP_044F',
              approvalUri: null,
              expectedStatus: 'PENDING',
              expectedApprovalUri: null,
              expectedRepostSourceId: null,
            },
          ],
          taskQueue,
          workflowId: 'activitypub-quote-resolution:retry-cap',
        }),
      );
    });
    assert.equal(attempts, 10);
  },
);

test(
  'Quote resolution은 Source 연결 결과를 다음 retry 입력으로 보존한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await TestWorkflowEnvironment.createTimeSkipping();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-quote-input-test-${process.pid}`;
    const seen: Array<{ expectedRepostSourceId: string | null }> = [];
    const worker = await Worker.create({
      activities: {
        resolveActivityPubQuoteActivity: async (input: {
          expectedRepostSourceId: string | null;
        }) => {
          seen.push(input);
          return seen.length === 1
            ? {
                retryable: true,
                status: 'PENDING',
                retryInput: { ...input, expectedRepostSourceId: 'stored-source' },
              }
            : { retryable: false, status: 'APPROVED' };
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      workflowsPath,
    });
    await worker.runUntil(() =>
      environment.client.workflow.execute('activitypubQuoteResolutionWorkflow', {
        args: [
          {
            postId: 'quote',
            targetUri: 'https://source.example/notes/1',
            format: 'FEP_044F',
            approvalUri: 'https://source.example/authorization/1',
            expectedStatus: 'PENDING',
            expectedApprovalUri: 'https://source.example/authorization/1',
            expectedRepostSourceId: null,
          },
        ],
        taskQueue,
        workflowId: 'quote-retry-input',
      }),
    );
    assert.deepEqual(
      seen.map((input) => input.expectedRepostSourceId),
      [null, 'stored-source'],
    );
  },
);

for (const scenario of ['pending-limit', 'stale-signal', 'limit-new-signal'] as const) {
  test(
    `Quote resolution ${scenario}은 재시도를 보존하고 한도에서 실행을 종료한다`,
    { timeout: 120_000 },
    async (t) => {
      const environment = await TestWorkflowEnvironment.createTimeSkipping();
      t.after(() => environment.teardown());
      const taskQueue = `${KOSMO_TASK_QUEUE}-quote-${scenario}-${process.pid}`;
      const input = {
        postId: 'quote',
        targetUri: 'https://source.example/notes/1',
        format: 'FEP_044F',
        approvalUri: 'https://source.example/authorization/new',
        expectedStatus: 'PENDING',
        expectedApprovalUri: 'https://source.example/authorization/new',
        expectedRepostSourceId: null,
      };
      const seen: string[] = [];
      let entered!: () => void;
      let release!: () => void;
      const activityEntered = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const activityReleased = new Promise<void>((resolve) => {
        release = resolve;
      });
      const worker = await Worker.create({
        activities: {
          resolveActivityPubQuoteActivity: async (current: typeof input) => {
            seen.push(current.approvalUri);
            if (scenario === 'limit-new-signal') {
              if (seen.length === 10) {
                entered();
                await activityReleased;
              }
              if (seen.length > 10) {
                return { retryable: false, status: 'APPROVED' };
              }
            }
            if (scenario === 'stale-signal') {
              if (seen.length === 1) {
                entered();
                await activityReleased;
              } else {
                return {
                  retryable: false,
                  status: current.approvalUri === input.approvalUri ? 'APPROVED' : 'PENDING',
                };
              }
            }
            return { retryable: true, status: 'PENDING', retryInput: current };
          },
        },
        connection: environment.nativeConnection,
        namespace: environment.namespace,
        taskQueue,
        workflowsPath,
      });
      await worker.runUntil(async () => {
        const handle = await environment.client.workflow.start(
          'activitypubQuoteResolutionWorkflow',
          {
            args: [input],
            taskQueue,
            workflowId: `quote-${scenario}`,
          },
        );
        const completion = handle.result();
        if (scenario === 'pending-limit') {
          await assert.rejects(completion);
        } else {
          await activityEntered;
          await handle.signal('resolveQuote', {
            ...input,
            approvalUri: 'https://source.example/authorization/old',
            expectedApprovalUri: 'https://source.example/authorization/old',
          });
          release();
          await completion;
        }
      });
      if (scenario === 'pending-limit') {
        assert.equal(seen.length, 10);
      } else if (scenario === 'limit-new-signal') {
        assert.equal(seen.length, 11);
        assert.equal(seen[10], 'https://source.example/authorization/old');
      } else {
        assert.deepEqual(seen, [
          input.approvalUri,
          'https://source.example/authorization/old',
          input.approvalUri,
        ]);
      }
    },
  );
}

test(
  'Reaction Effects Workflow의 origin 분기와 sibling Activity 격리를 검증한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-reaction-effects-test-${process.pid}`;
    const calls: ActivityCall[] = [];
    const terminalFailures = new Set<ActivityName>();

    const record = async (name: ActivityName, argument: unknown): Promise<void> => {
      calls.push({ name, argument });
      if (terminalFailures.has(name)) {
        throw ApplicationFailure.nonRetryable(`${name} terminal failure`);
      }
    };

    const worker = await Worker.create({
      activities: {
        createNotificationActivity: (input: CreateNotificationInput) =>
          record('createNotificationActivity', input),
        createReactionNotificationActivity: (reactionId: string) =>
          record('createReactionNotificationActivity', reactionId),
        sendReactionActivity: (reactionId: string) => record('sendReactionActivity', reactionId),
        deleteReactionNotificationActivity: (reactionId: string) =>
          record('deleteReactionNotificationActivity', reactionId),
        sendReactionUndoActivity: (input: unknown) => record('sendReactionUndoActivity', input),
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    const executeCreate = (input: ReactionCreateEffectsInput) =>
      environment.client.workflow.execute('reactionCreateEffectsWorkflow', {
        args: [input],
        taskQueue,
        workflowId: `reaction-create-effects-test:${input.reactionId}`,
      });
    const executeDelete = (input: ReactionDeleteEffectsInput) =>
      environment.client.workflow.execute('reactionDeleteEffectsWorkflow', {
        args: [input],
        taskQueue,
        workflowId: `reaction-delete-effects-test:${input.id}`,
      });

    await worker.runUntil(async () => {
      const localCreateId = '00000000-0000-8000-8000-000000000101';
      calls.length = 0;
      await executeCreate({ reactionId: localCreateId, origin: 'LOCAL' });
      assert.deepEqual(
        calls.map(({ name, argument }) => `${name}:${JSON.stringify(argument)}`).sort(),
        [
          `createNotificationActivity:${JSON.stringify({
            kind: NotificationKind.REACTION,
            sourceId: localCreateId,
          })}`,
          `sendReactionActivity:${JSON.stringify(localCreateId)}`,
        ].sort(),
      );

      const remoteCreateId = '00000000-0000-8000-8000-000000000102';
      calls.length = 0;
      await executeCreate({ reactionId: remoteCreateId, origin: 'ACTIVITYPUB' });
      assert.deepEqual(calls, [
        {
          name: 'createNotificationActivity',
          argument: { kind: NotificationKind.REACTION, sourceId: remoteCreateId },
        },
      ]);

      const localDeleteId = '00000000-0000-8000-8000-000000000103';
      const localDelete = reactionDeleteInput(localDeleteId, 'LOCAL');
      calls.length = 0;
      await executeDelete(localDelete);
      assert.deepEqual(
        calls.map(({ name, argument }) => `${name}:${JSON.stringify(argument)}`).sort(),
        [
          `deleteReactionNotificationActivity:${JSON.stringify(localDeleteId)}`,
          `sendReactionUndoActivity:${JSON.stringify({
            id: localDelete.id,
            profileId: localDelete.profileId,
            postId: localDelete.postId,
            type: localDelete.type,
            createdAt: localDelete.createdAt,
          })}`,
        ].sort(),
      );

      const remoteDeleteId = '00000000-0000-8000-8000-000000000104';
      calls.length = 0;
      const remoteDelete = reactionDeleteInput(remoteDeleteId, 'ACTIVITYPUB');
      await executeDelete(remoteDelete);
      assert.deepEqual(calls, [
        { name: 'deleteReactionNotificationActivity', argument: remoteDeleteId },
      ]);

      const createFailureId = '00000000-0000-8000-8000-000000000105';
      terminalFailures.add('createNotificationActivity');
      calls.length = 0;
      await assert.rejects(executeCreate({ reactionId: createFailureId, origin: 'LOCAL' }));
      assert.deepEqual(
        new Set(calls.map(({ name, argument }) => `${name}:${JSON.stringify(argument)}`)),
        new Set([
          `createNotificationActivity:${JSON.stringify({
            kind: NotificationKind.REACTION,
            sourceId: createFailureId,
          })}`,
          `sendReactionActivity:${JSON.stringify(createFailureId)}`,
        ]),
      );
      terminalFailures.clear();

      const deleteFailureId = '00000000-0000-8000-8000-000000000106';
      terminalFailures.add('deleteReactionNotificationActivity');
      calls.length = 0;
      const deleteFailure = reactionDeleteInput(deleteFailureId, 'LOCAL');
      await assert.rejects(executeDelete(deleteFailure));
      assert.deepEqual(
        new Set(calls.map(({ name }) => name)),
        new Set(['deleteReactionNotificationActivity', 'sendReactionUndoActivity']),
      );
    });
  },
);

test(
  'Post Delete Workflows settle notification cleanup and protocol effects for both origins',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-post-delete-effects-${process.pid}`;
    const calls: string[] = [];
    const cleanupAttempts = new Map<string, number>();
    const retryCleanupIds = new Set<string>();
    const failedCleanupIds = new Set<string>();
    const failedPostDeleteIds = new Set<string>();
    const failedRepostUndoIds = new Set<string>();
    const worker = await Worker.create({
      activities: {
        removeHomeTimelinePostActivity: async ({ postId }: { readonly postId: string }) =>
          calls.push(`remove:${postId}`),
        deletePostRelatedNotificationsActivity: async (postId: string) => {
          calls.push(`cleanup:${postId}`);
          const attempt = (cleanupAttempts.get(postId) ?? 0) + 1;
          cleanupAttempts.set(postId, attempt);
          if (retryCleanupIds.has(postId) && attempt === 1) {
            throw new Error('Transient Notification cleanup failure');
          }
          if (failedCleanupIds.has(postId)) {
            throw ApplicationFailure.nonRetryable('Notification cleanup failed');
          }
        },
        deleteRepostNotificationActivity: async (postId: string) => {
          calls.push(`legacy-repost-cleanup:${postId}`);
        },
        sendLocalPostDeleteActivity: async (postId: string) => {
          calls.push(`post-delete:${postId}`);
          if (failedPostDeleteIds.has(postId)) {
            throw ApplicationFailure.nonRetryable('Post Delete protocol effect failed');
          }
        },
        sendRepostUndoActivity: async (postId: string) => {
          calls.push(`repost-undo:${postId}`);
          if (failedRepostUndoIds.has(postId)) {
            throw ApplicationFailure.nonRetryable('Repost Undo protocol effect failed');
          }
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });
    const start = (workflow: string, postId: string, origin: 'LOCAL' | 'ACTIVITYPUB') =>
      environment.client.workflow.start(workflow, {
        args: [{ postId, origin }],
        taskQueue,
        workflowId: `${taskQueue}:${workflow}:${origin}:${postId}`,
      });
    const replay = async (handle: Awaited<ReturnType<typeof start>>) =>
      Worker.runReplayHistory({ workflowsPath }, await handle.fetchHistory(), handle.workflowId);

    await worker.runUntil(async () => {
      for (const workflow of ['postDeleteWorkflow', 'repostDeleteWorkflow'] as const) {
        for (const origin of ['LOCAL', 'ACTIVITYPUB'] as const) {
          const postId = `${workflow}:${origin}:success`;
          calls.length = 0;
          const handle = await start(workflow, postId, origin);
          await handle.result();
          assert.deepEqual(
            calls.toSorted(),
            [
              `remove:${postId}`,
              `cleanup:${postId}`,
              ...(origin === 'LOCAL'
                ? [
                    workflow === 'postDeleteWorkflow'
                      ? `post-delete:${postId}`
                      : `repost-undo:${postId}`,
                  ]
                : []),
            ].toSorted(),
          );
          await replay(handle);
        }
      }

      const cleanupFailureId = 'postDeleteWorkflow:LOCAL:cleanup-failure';
      failedCleanupIds.add(cleanupFailureId);
      calls.length = 0;
      const cleanupFailure = await start('postDeleteWorkflow', cleanupFailureId, 'LOCAL');
      await assert.rejects(cleanupFailure.result());
      assert.deepEqual(
        calls.toSorted(),
        [
          `cleanup:${cleanupFailureId}`,
          `remove:${cleanupFailureId}`,
          `post-delete:${cleanupFailureId}`,
        ].toSorted(),
      );

      const protocolFailureId = 'postDeleteWorkflow:LOCAL:protocol-failure';
      failedPostDeleteIds.add(protocolFailureId);
      calls.length = 0;
      const protocolFailure = await start('postDeleteWorkflow', protocolFailureId, 'LOCAL');
      await assert.rejects(protocolFailure.result());
      assert.deepEqual(
        calls.toSorted(),
        [
          `cleanup:${protocolFailureId}`,
          `remove:${protocolFailureId}`,
          `post-delete:${protocolFailureId}`,
        ].toSorted(),
      );

      const repostCleanupFailureId = 'repostDeleteWorkflow:LOCAL:cleanup-failure';
      failedCleanupIds.add(repostCleanupFailureId);
      calls.length = 0;
      const repostCleanupFailure = await start(
        'repostDeleteWorkflow',
        repostCleanupFailureId,
        'LOCAL',
      );
      await assert.rejects(repostCleanupFailure.result());
      assert.deepEqual(
        calls.toSorted(),
        [
          `cleanup:${repostCleanupFailureId}`,
          `remove:${repostCleanupFailureId}`,
          `repost-undo:${repostCleanupFailureId}`,
        ].toSorted(),
      );

      const repostProtocolFailureId = 'repostDeleteWorkflow:LOCAL:protocol-failure';
      failedRepostUndoIds.add(repostProtocolFailureId);
      calls.length = 0;
      const repostProtocolFailure = await start(
        'repostDeleteWorkflow',
        repostProtocolFailureId,
        'LOCAL',
      );
      await assert.rejects(repostProtocolFailure.result());
      assert.deepEqual(
        calls.toSorted(),
        [
          `cleanup:${repostProtocolFailureId}`,
          `remove:${repostProtocolFailureId}`,
          `repost-undo:${repostProtocolFailureId}`,
        ].toSorted(),
      );

      const retryId = 'postDeleteWorkflow:LOCAL:cleanup-retry';
      retryCleanupIds.add(retryId);
      calls.length = 0;
      const retriedCleanup = await start('postDeleteWorkflow', retryId, 'LOCAL');
      await retriedCleanup.result();
      assert.equal(cleanupAttempts.get(retryId), 2);
      assert.equal(calls.filter((call) => call === `cleanup:${retryId}`).length, 2);
      assert.equal(calls.filter((call) => call === `remove:${retryId}`).length, 1);
      assert.equal(calls.filter((call) => call === `post-delete:${retryId}`).length, 1);
      await replay(retriedCleanup);

      const repostRetryId = 'repostDeleteWorkflow:LOCAL:cleanup-retry';
      retryCleanupIds.add(repostRetryId);
      calls.length = 0;
      const retriedRepostCleanup = await start('repostDeleteWorkflow', repostRetryId, 'LOCAL');
      await retriedRepostCleanup.result();
      assert.equal(cleanupAttempts.get(repostRetryId), 2);
      assert.equal(calls.filter((call) => call === `cleanup:${repostRetryId}`).length, 2);
      assert.equal(calls.filter((call) => call === `remove:${repostRetryId}`).length, 1);
      assert.equal(calls.filter((call) => call === `repost-undo:${repostRetryId}`).length, 1);
      await replay(retriedRepostCleanup);
    });
  },
);

test(
  'Post Delete Workflows replay their pre-cleanup Activity command traces',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-post-delete-replay-${process.pid}`;
    const calls: string[] = [];
    const worker = await Worker.create({
      activities: {
        deleteRepostNotificationActivity: async (postId: string) => {
          calls.push(`repost-notification:${postId}`);
        },
        sendLocalPostDeleteActivity: async (postId: string) => {
          calls.push(`post-delete:${postId}`);
        },
        sendRepostUndoActivity: async (postId: string) => {
          calls.push(`repost-undo:${postId}`);
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      workflowsPath: legacyPostDeleteWorkflowPath,
    });

    await worker.runUntil(async () => {
      for (const origin of ['LOCAL', 'ACTIVITYPUB'] as const) {
        const postId = `legacy:${origin}:${process.pid}`;
        calls.length = 0;
        const postDelete = await environment.client.workflow.start('postDeleteWorkflow', {
          args: [{ postId, origin }],
          taskQueue,
          workflowId: `${taskQueue}:postDeleteWorkflow:${origin}`,
        });
        await postDelete.result();
        assert.deepEqual(calls, origin === 'LOCAL' ? [`post-delete:${postId}`] : []);
        await Worker.runReplayHistory(
          { workflowsPath },
          await postDelete.fetchHistory(),
          postDelete.workflowId,
        );

        calls.length = 0;
        const repostDelete = await environment.client.workflow.start('repostDeleteWorkflow', {
          args: [{ postId, origin }],
          taskQueue,
          workflowId: `${taskQueue}:repostDeleteWorkflow:${origin}`,
        });
        await repostDelete.result();
        assert.deepEqual(
          calls.toSorted(),
          [
            `repost-notification:${postId}`,
            ...(origin === 'LOCAL' ? [`repost-undo:${postId}`] : []),
          ].toSorted(),
        );
        await Worker.runReplayHistory(
          { workflowsPath },
          await repostDelete.fetchHistory(),
          repostDelete.workflowId,
        );
      }
    });
  },
);

test(
  'Post Create Effects Workflow는 공통 Notification Activity로 Reply, Quote, Mention을 실행한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-post-create-effects-test-${process.pid}`;
    const localPostId = '00000000-0000-8000-8000-000000000301';
    const remotePostId = '00000000-0000-8000-8000-000000000304';
    const calls: string[] = [];
    let mentionAttempts = 0;
    let retryFirstMention = false;
    let failMention = false;

    const worker = await Worker.create({
      activities: {
        createNotificationActivity: async (input: CreateNotificationInput) => {
          calls.push(`${input.kind}:${input.sourceId}`);
          if (input.kind !== NotificationKind.MENTION) {
            return;
          }
          mentionAttempts += 1;
          if (retryFirstMention) {
            retryFirstMention = false;
            throw new Error('Transient Mention notification failure');
          }
          if (failMention) {
            throw ApplicationFailure.nonRetryable('Mention notification failed');
          }
        },
        capturePostCreatedActivity: async ({
          analyticsPlatform,
          postId,
        }: {
          readonly analyticsPlatform: 'web' | 'native';
          readonly postId: string;
        }) => calls.push(`capture:${analyticsPlatform}:${postId}`),
        fanoutHomeTimelinePostActivity: async ({ postId }: { readonly postId: string }) =>
          calls.push(`legacy-fanout:${postId}`),
        loadHomeTimelineRecipientPageActivity: async ({ postId }: { readonly postId: string }) => {
          calls.push(`fanout:${postId}`);
          return { profileIds: [], nextCursor: null };
        },
        insertHomeTimelinePostActivity: async () => undefined,
        sendLocalPostCreateActivity: async (id: string) => calls.push(`send:${id}`),
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      for (const origin of ['LOCAL', 'ACTIVITYPUB'] as const) {
        const postId = origin === 'LOCAL' ? localPostId : remotePostId;
        calls.length = 0;
        mentionAttempts = 0;
        retryFirstMention = origin === 'ACTIVITYPUB';
        const handle = await environment.client.workflow.start('postCreateEffectsWorkflow', {
          args: [
            {
              postId,
              origin,
              ...(origin === 'ACTIVITYPUB' ? { analyticsPlatform: 'web' } : {}),
            },
          ],
          taskQueue,
          workflowId: `post-create-effects-test:${origin}:${postId}`,
        });
        await handle.result();
        await environment.client.workflow.getHandle(`home-timeline-fanout:${postId}`).result();
        assert.deepEqual(
          calls.toSorted(),
          (origin === 'LOCAL'
            ? [
                `${NotificationKind.MENTION}:${postId}`,
                `${NotificationKind.QUOTE}:${postId}`,
                `${NotificationKind.REPLY}:${postId}`,
                `fanout:${postId}`,
                `send:${postId}`,
              ]
            : [
                `${NotificationKind.QUOTE}:${postId}`,
                `${NotificationKind.REPLY}:${postId}`,
                `${NotificationKind.MENTION}:${postId}`,
                `${NotificationKind.MENTION}:${postId}`,
                `fanout:${postId}`,
              ]
          ).toSorted(),
        );
        assert.equal(mentionAttempts, origin === 'LOCAL' ? 1 : 2);
        await Worker.runReplayHistory(
          { workflowsPath },
          await handle.fetchHistory(),
          handle.workflowId,
        );
      }

      const capturedPostId = '00000000-0000-8000-8000-000000000305';
      calls.length = 0;
      mentionAttempts = 0;
      retryFirstMention = false;
      const capturedHandle = await environment.client.workflow.start('postCreateEffectsWorkflow', {
        args: [{ analyticsPlatform: 'native', origin: 'LOCAL', postId: capturedPostId }],
        taskQueue,
        workflowId: `post-create-effects-test:LOCAL:captured:${capturedPostId}`,
      });
      await capturedHandle.result();
      await environment.client.workflow
        .getHandle(`home-timeline-fanout:${capturedPostId}`)
        .result();
      assert.deepEqual(
        calls.toSorted(),
        [
          `${NotificationKind.MENTION}:${capturedPostId}`,
          `${NotificationKind.QUOTE}:${capturedPostId}`,
          `${NotificationKind.REPLY}:${capturedPostId}`,
          `fanout:${capturedPostId}`,
          `capture:native:${capturedPostId}`,
          `send:${capturedPostId}`,
        ].toSorted(),
      );
      await Worker.runReplayHistory(
        { workflowsPath },
        await capturedHandle.fetchHistory(),
        capturedHandle.workflowId,
      );

      const failingPostId = '00000000-0000-8000-8000-000000000302';
      failMention = true;
      mentionAttempts = 0;
      calls.length = 0;
      const failingHandle = await environment.client.workflow.start('postCreateEffectsWorkflow', {
        args: [{ postId: failingPostId, origin: 'ACTIVITYPUB' }],
        taskQueue,
        workflowId: `post-create-effects-test:ACTIVITYPUB:failed-mention:${failingPostId}`,
      });
      await assert.rejects(failingHandle.result());
      await environment.client.workflow.getHandle(`home-timeline-fanout:${failingPostId}`).result();
      failMention = false;
      assert.deepEqual(
        calls.toSorted(),
        [
          `${NotificationKind.QUOTE}:${failingPostId}`,
          `${NotificationKind.REPLY}:${failingPostId}`,
          `${NotificationKind.MENTION}:${failingPostId}`,
          `fanout:${failingPostId}`,
        ].toSorted(),
      );
      assert.equal(mentionAttempts, 1);
    });
  },
);

test(
  'Post Create Effects Workflow는 Quote 도입 전 Local·Remote history를 재생한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-post-create-replay-${process.pid}`;
    const worker = await Worker.create({
      activities: {
        createReplyNotificationActivity: async () => undefined,
        sendLocalPostCreateActivity: async () => undefined,
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      workflowsPath: new URL('./test-fixtures/legacy-post-create.ts', import.meta.url).pathname,
    });
    await worker.runUntil(async () => {
      for (const origin of ['LOCAL', 'ACTIVITYPUB'] as const) {
        const handle = await environment.client.workflow.start('postCreateEffectsWorkflow', {
          args: [{ postId: crypto.randomUUID(), origin }],
          taskQueue,
          workflowId: `post-create-replay:${origin}:${process.pid}`,
        });
        await handle.result();
        await Worker.runReplayHistory(
          { workflowsPath },
          await handle.fetchHistory(),
          handle.workflowId,
        );
      }
    });
  },
);

test(
  'Post Repost Effects Workflow는 공통 Notification Activity를 실행한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-post-repost-effects-${process.pid}`;
    const postId = '00000000-0000-8000-8000-000000000401';
    const calls: string[] = [];
    const worker = await Worker.create({
      activities: {
        createNotificationActivity: async (input: CreateNotificationInput) =>
          calls.push(`${input.kind}:${input.sourceId}`),
        fanoutHomeTimelinePostActivity: async ({ postId }: { readonly postId: string }) =>
          calls.push(`legacy-fanout:${postId}`),
        loadHomeTimelineRecipientPageActivity: async ({ postId }: { readonly postId: string }) => {
          calls.push(`fanout:${postId}`);
          return { profileIds: [], nextCursor: null };
        },
        insertHomeTimelinePostActivity: async () => undefined,
        sendRepostAnnounceActivity: async (id: string) => calls.push(`announce:${id}`),
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      const handle = await environment.client.workflow.start('postRepostWorkflow', {
        args: [{ postId, origin: 'LOCAL' }],
        taskQueue,
        workflowId: `post-repost-effects:${postId}`,
      });
      await handle.result();
      await environment.client.workflow.getHandle(`home-timeline-fanout:${postId}`).result();
      assert.deepEqual(
        calls.toSorted(),
        [
          `${NotificationKind.REPOST}:${postId}`,
          `fanout:${postId}`,
          `announce:${postId}`,
        ].toSorted(),
      );
      await Worker.runReplayHistory(
        { workflowsPath },
        await handle.fetchHistory(),
        handle.workflowId,
      );
    });
  },
);

test(
  'Pre-push Reaction, Repost, Follow CREATE history는 이전 Activity 이름으로 재생된다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-notification-legacy-replay-${process.pid}`;
    const pair = {
      followerProfileId: '00000000-0000-8000-8000-000000000451',
      followeeProfileId: '00000000-0000-8000-8000-000000000452',
    };
    const followId = '00000000-0000-8000-8000-000000000453';
    const calls: string[] = [];
    const followExecution = {
      ok: true as const,
      nextState: 'ESTABLISHED' as const,
      result: {
        commandKind: 'FOLLOW' as const,
        created: true,
        kind: 'ESTABLISHED' as const,
        ...pair,
        profileFollowId: followId,
      },
      effectPlan: [
        {
          kind: 'CREATE' as const,
          input: {
            sendActivityPub: true,
            sourceId: followId,
            sourceKind: 'FOLLOW' as const,
          },
        },
      ],
    };
    const worker = await Worker.create({
      activities: {
        createReactionNotificationActivity: async (id: string) => calls.push(`reaction:${id}`),
        sendReactionActivity: async (id: string) => calls.push(`send-reaction:${id}`),
        createRepostNotificationActivity: async (id: string) => calls.push(`repost:${id}`),
        sendRepostAnnounceActivity: async (id: string) => calls.push(`announce:${id}`),
        loadPendingFollowRequestIdActivity: async () => undefined,
        executeProfileFollowPairTransitionActivity: async () => followExecution,
        createFollowNotificationActivity: async (id: string) => calls.push(`follow:${id}`),
        sendProfileFollowActivity: async (input: unknown) =>
          calls.push(`send-follow:${JSON.stringify(input)}`),
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      workflowsPath: legacyNotificationEffectsWorkflowPath,
    });

    await worker.runUntil(async () => {
      const reactionId = '00000000-0000-8000-8000-000000000454';
      const reaction = await environment.client.workflow.start('reactionCreateEffectsWorkflow', {
        args: [{ reactionId, origin: 'LOCAL' }],
        taskQueue,
        workflowId: `legacy-reaction:${reactionId}`,
      });
      await reaction.result();
      assert.deepEqual(
        new Set(calls.splice(0)),
        new Set([`reaction:${reactionId}`, `send-reaction:${reactionId}`]),
      );
      await Worker.runReplayHistory(
        { workflowsPath },
        await reaction.fetchHistory(),
        reaction.workflowId,
      );

      const repostId = '00000000-0000-8000-8000-000000000455';
      const repost = await environment.client.workflow.start('postRepostWorkflow', {
        args: [{ postId: repostId, origin: 'LOCAL' }],
        taskQueue,
        workflowId: `legacy-repost:${repostId}`,
      });
      await repost.result();
      assert.deepEqual(
        new Set(calls.splice(0)),
        new Set([`repost:${repostId}`, `announce:${repostId}`]),
      );
      await Worker.runReplayHistory(
        { workflowsPath },
        await repost.fetchHistory(),
        repost.workflowId,
      );

      const startWorkflowOperation = new WithStartWorkflowOperation('profileFollowPairWorkflow', {
        args: [pair],
        taskQueue,
        workflowId: `legacy-follow:${pair.followerProfileId}`,
        workflowIdConflictPolicy: 'USE_EXISTING',
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
      });
      const updateResult = await environment.client.workflow.executeUpdateWithStart(
        'profileFollowPairUpdate',
        {
          args: [{ kind: 'FOLLOW', origin: 'LOCAL' }],
          updateId: 'legacy-follow-create',
          startWorkflowOperation,
        },
      );
      assert.deepEqual(updateResult, { ok: true, result: followExecution.result });
      const follow = await startWorkflowOperation.workflowHandle();
      await follow.result();
      assert.deepEqual(
        new Set(calls.splice(0)),
        new Set([
          `follow:${followId}`,
          `send-follow:${JSON.stringify({ sourceId: followId, sourceKind: 'FOLLOW' })}`,
        ]),
      );
      await Worker.runReplayHistory(
        { workflowsPath },
        await follow.fetchHistory(),
        follow.workflowId,
      );
    });
  },
);

test(
  'Push delivery는 per-installation Activity를 재시도하고 확인된 형제 send를 다시 호출하지 않는다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-push-delivery-retry-${process.pid}`;
    const notificationId = '00000000-0000-8000-8000-000000000311';
    const attempts = new Map<string, number>();
    const worker = await Worker.create({
      activities: {
        listPushNotificationInstallationsActivity: async (id: string) => {
          assert.equal(id, notificationId);
          return ['installation-a', 'installation-b'];
        },
        sendPushNotificationActivity: async (id: string, installationId: string) => {
          assert.equal(id, notificationId);
          const nextAttempt = (attempts.get(installationId) ?? 0) + 1;
          attempts.set(installationId, nextAttempt);
          if (installationId === 'installation-a' && nextAttempt === 1) {
            throw new Error('temporary provider failure');
          }
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      await environment.client.workflow.execute('pushNotificationDeliveryWorkflow', {
        args: [{ notificationId }],
        taskQueue,
        workflowId: `push-delivery-retry:${notificationId}`,
      });
    });

    assert.deepEqual([...attempts.entries()].sort(), [
      ['installation-a', 2],
      ['installation-b', 1],
    ]);
  },
);

test(
  'Notification child start is detached and a stable completed ID cannot reopen',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-push-detached-${process.pid}`;
    const notificationId = '00000000-0000-8000-8000-000000000312';
    const installationId = 'installation-a';
    let releaseSend!: () => void;
    let sendStarted!: () => void;
    const sendGate = new Promise<void>((resolve) => {
      releaseSend = resolve;
    });
    const sendStartedPromise = new Promise<void>((resolve) => {
      sendStarted = resolve;
    });
    let listCalls = 0;
    let sendCalls = 0;
    const startNotificationDelivery = async (notificationId: string) => {
      try {
        await environment.client.workflow.start('pushNotificationDeliveryWorkflow', {
          args: [{ notificationId }],
          taskQueue,
          workflowId: `push-notification:${notificationId}`,
          workflowIdConflictPolicy: 'USE_EXISTING',
          workflowIdReusePolicy: 'REJECT_DUPLICATE',
        });
      } catch (error) {
        if (!(error instanceof Error && error.name === 'WorkflowExecutionAlreadyStartedError')) {
          throw error;
        }
      }
    };
    const worker = await Worker.create({
      activities: {
        createNotificationActivity: async (input: CreateNotificationInput) => {
          assert.equal(input.kind, NotificationKind.REACTION);
          assert.match(input.sourceId, /^reaction-/);
          await startNotificationDelivery(notificationId);
        },
        sendReactionActivity: async () => undefined,
        listPushNotificationInstallationsActivity: async () => {
          listCalls += 1;
          return [installationId];
        },
        sendPushNotificationActivity: async () => {
          sendCalls += 1;
          sendStarted();
          await sendGate;
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      try {
        const firstParent = environment.client.workflow.execute('reactionCreateEffectsWorkflow', {
          args: [{ reactionId: 'reaction-a', origin: 'LOCAL' }],
          taskQueue,
          workflowId: 'reaction-create-push-parent-a',
        });
        await sendStartedPromise;
        const child = environment.client.workflow.getHandle(`push-notification:${notificationId}`);
        assert.equal((await child.describe()).status.name, 'RUNNING');
        assert.equal(
          await Promise.race([
            firstParent.then(() => true),
            new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3_000)),
          ]),
          true,
        );

        await environment.client.workflow.execute('reactionCreateEffectsWorkflow', {
          args: [{ reactionId: 'reaction-b', origin: 'LOCAL' }],
          taskQueue,
          workflowId: 'reaction-create-push-parent-b',
        });
        releaseSend();
        await child.result();

        await environment.client.workflow.execute('reactionCreateEffectsWorkflow', {
          args: [{ reactionId: 'reaction-c', origin: 'LOCAL' }],
          taskQueue,
          workflowId: 'reaction-create-push-parent-c',
        });
      } finally {
        releaseSend();
      }
    });

    assert.equal(listCalls, 1);
    assert.equal(sendCalls, 1);
  },
);

test(
  'Profile Update Effects Workflow는 production registry에서 stable input으로 Activity를 재시도한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-profile-update-test-${process.pid}`;
    const profileId = '00000000-0000-8000-8000-000000000201';
    const updateId = '00000000-0000-8000-8000-000000000202';
    const calls: Array<{ readonly profileId: string; readonly updateId: string }> = [];
    let attempts = 0;

    const worker = await Worker.create({
      activities: {
        sendLocalProfileUpdateActivity: async (input: { profileId: string; updateId: string }) => {
          attempts += 1;
          calls.push(input);
          if (attempts === 1) {
            throw ApplicationFailure.retryable('queue handoff failed');
          }
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      await environment.client.workflow.execute('profileUpdateEffectsWorkflow', {
        args: [{ profileId, updateId }],
        taskQueue,
        workflowId: updateId,
      });
    });

    assert.equal(attempts, 2);
    assert.deepEqual(calls, [
      { profileId, updateId },
      { profileId, updateId },
    ]);
  },
);

test(
  'Profile Delete Effects Workflow는 production registry에서 stable input으로 Activity를 재시도한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-profile-delete-test-${process.pid}`;
    const profileId = '00000000-0000-8000-8000-000000000211';
    const deleteId = '00000000-0000-8000-8000-000000000212';
    const calls: Array<{ readonly deleteId: string; readonly profileId: string }> = [];
    let attempts = 0;

    const worker = await Worker.create({
      activities: {
        sendLocalProfileDeleteActivity: async (input: { deleteId: string; profileId: string }) => {
          attempts += 1;
          calls.push(input);
          if (attempts === 1) {
            throw ApplicationFailure.retryable('queue handoff failed');
          }
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      await environment.client.workflow.execute('profileDeleteEffectsWorkflow', {
        args: [{ deleteId, profileId }],
        taskQueue,
        workflowId: deleteId,
      });
    });

    assert.equal(attempts, 2);
    assert.deepEqual(calls, [
      { deleteId, profileId },
      { deleteId, profileId },
    ]);
  },
);

test(
  'Profile Suspension Effects Workflow는 정지 여부를 그대로 Activity에 전달한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-profile-suspension-test-${process.pid}`;
    const input = {
      profileId: '00000000-0000-8000-8000-000000000221',
      suspended: true,
      updateId: '00000000-0000-8000-8000-000000000222',
    };
    const calls: unknown[] = [];

    const worker = await Worker.create({
      activities: {
        sendLocalProfileSuspensionUpdateActivity: async (received: unknown) => {
          calls.push(received);
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      await environment.client.workflow.execute('profileSuspensionEffectsWorkflow', {
        args: [input],
        taskQueue,
        workflowId: input.updateId,
      });
    });

    assert.deepEqual(calls, [input]);
  },
);

test(
  'Pair Follow Update는 pending request ID를 history에 보존하고 effects보다 먼저 반환한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());

    const taskQueue = KOSMO_TASK_QUEUE + '-follow-pair-early-' + process.pid;
    const pair = {
      followerProfileId: '00000000-0000-8000-8000-000000000601',
      followeeProfileId: '00000000-0000-8000-8000-000000000602',
    };
    const requestId = '00000000-0000-8000-8000-000000000604';
    const followId = '00000000-0000-8000-8000-000000000603';
    const actorAccountId = '00000000-0000-8000-8000-000000000605';
    const calls: string[] = [];
    let releaseEffect!: () => void;
    const effectReleased = new Promise<void>((resolve) => {
      releaseEffect = resolve;
    });
    let admissionAttempts = 0;
    let effectStarted!: () => void;
    const effectStartedPromise = new Promise<void>((resolve) => {
      effectStarted = resolve;
    });

    const execution = {
      ok: true as const,
      nextState: 'ESTABLISHED' as const,
      result: {
        commandKind: 'FOLLOW' as const,
        created: true,
        kind: 'ESTABLISHED' as const,
        ...pair,
        profileFollowId: followId,
      },
      effectPlan: [
        {
          kind: 'DELETE' as const,
          input: {
            sourceId: requestId,
            sourceKind: 'FOLLOW_REQUEST' as const,
            ...pair,
          },
        },
        {
          kind: 'CREATE' as const,
          input: {
            sendActivityPub: true,
            sourceId: followId,
            sourceKind: 'FOLLOW' as const,
          },
        },
      ],
    };

    const worker = await Worker.create({
      activities: {
        executeProfileFollowPairTransitionActivity: async (
          input: ProfileFollowPairTransitionInput,
        ) => {
          assert.equal(input.pendingRequestId, requestId);
          assert.equal(input.command.kind, 'FOLLOW');
          if (input.command.kind === 'FOLLOW') {
            assert.equal(input.command.actorAccountId, actorAccountId);
          }
          assert.equal('candidateRowId' in input, false);
          assert.equal('followCandidateId' in input, false);
          return execution;
        },
        admitHomeTimelineFollowReconciliationActivity: async (input: {
          readonly profileId: string;
          readonly followeeProfileId: string;
        }) => {
          assert.equal(input.profileId, pair.followerProfileId);
          assert.equal(input.followeeProfileId, pair.followeeProfileId);
          admissionAttempts += 1;
          if (admissionAttempts === 1) {
            throw ApplicationFailure.create({
              message: 'reconciliation admission response was lost',
              nextRetryDelay: '1ms',
            });
          }
          calls.push('admit:' + input.profileId);
        },
        loadPendingFollowRequestIdActivity: async () => requestId,
        deleteFollowRequestNotificationActivity: async (sourceId: string) => {
          calls.push('delete:' + sourceId);
        },
        createNotificationActivity: async (input: CreateNotificationInput) => {
          assert.equal(input.kind, NotificationKind.FOLLOW);
          calls.push('notification:' + input.sourceId);
          effectStarted();
          await effectReleased;
        },
        sendProfileFollowActivity: async (input: unknown) => {
          calls.push('follow:' + JSON.stringify(input));
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      try {
        const startWorkflowOperation = new WithStartWorkflowOperation('profileFollowPairWorkflow', {
          args: [pair],
          taskQueue,
          workflowId:
            'profile-follow-pair:' + pair.followerProfileId + ':' + pair.followeeProfileId,
          workflowIdConflictPolicy: 'USE_EXISTING',
          workflowIdReusePolicy: 'ALLOW_DUPLICATE',
        });
        const updateResultPromise = environment.client.workflow.executeUpdateWithStart(
          'profileFollowPairUpdate',
          {
            args: [
              {
                actorAccountId,
                kind: 'FOLLOW' as const,
                origin: 'LOCAL' as const,
              },
            ],
            startWorkflowOperation,
          },
        );

        await effectStartedPromise;
        assert.deepEqual(await updateResultPromise, { ok: true, result: execution.result });
        assert.equal(calls.includes('notification:' + followId), true);

        releaseEffect();
        const handle = await startWorkflowOperation.workflowHandle();
        await handle.result();
        assert.equal(admissionAttempts, 2);
        assert.deepEqual(
          new Set(calls),
          new Set([
            'admit:' + pair.followerProfileId,
            'delete:' + requestId,
            'notification:' + followId,
            'follow:' + JSON.stringify({ sourceId: followId, sourceKind: 'FOLLOW' }),
          ]),
        );
      } finally {
        releaseEffect();
      }
    });
  },
);

test(
  'Pair Follow ACCEPT는 Activity 재시도 후 성공하고 타임라인 재조정을 한 번 요청한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());

    const taskQueue = KOSMO_TASK_QUEUE + '-follow-pair-transition-retry-' + process.pid;
    const pair = {
      followerProfileId: '00000000-0000-8000-8000-000000000671',
      followeeProfileId: '00000000-0000-8000-8000-000000000672',
    };
    const requestId = '00000000-0000-8000-8000-000000000673';
    const followId = '00000000-0000-8000-8000-000000000674';
    const effectCalls: string[] = [];
    let failNextTransition = true;

    const worker = await Worker.create({
      activities: {
        executeProfileFollowPairTransitionActivity: async (
          input: ProfileFollowPairTransitionInput,
        ) => {
          assert.equal(input.pendingRequestId, requestId);
          if (failNextTransition) {
            failNextTransition = false;
            throw ApplicationFailure.retryable('transient transition failure');
          }
          return {
            ok: true as const,
            nextState: 'ESTABLISHED' as const,
            result: {
              commandKind: 'ACCEPT' as const,
              kind: 'ACCEPTED' as const,
              ...pair,
              profileFollowId: followId,
            },
            effectPlan: [],
          };
        },
        admitHomeTimelineFollowReconciliationActivity: async (input: {
          readonly profileId: string;
          readonly followeeProfileId: string;
        }) => {
          assert.equal(input.profileId, pair.followerProfileId);
          assert.equal(input.followeeProfileId, pair.followeeProfileId);
          effectCalls.push('reconciliation');
        },
        loadPendingFollowRequestIdActivity: async () => requestId,
        createNotificationActivity: async () => {
          effectCalls.push('notification');
        },
        sendProfileFollowActivity: async () => {
          effectCalls.push('follow');
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      const startWorkflowOperation = new WithStartWorkflowOperation('profileFollowPairWorkflow', {
        args: [pair],
        taskQueue,
        workflowId: 'profile-follow-pair:' + pair.followerProfileId + ':' + pair.followeeProfileId,
        workflowIdConflictPolicy: 'USE_EXISTING',
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
      });
      const result = (await environment.client.workflow.executeUpdateWithStart(
        'profileFollowPairUpdate',
        {
          args: [
            {
              kind: 'ACCEPT' as const,
              expectedRowId: requestId,
              origin: 'ACTIVITYPUB' as const,
            },
          ],
          updateId: 'accept-transition-retry',
          startWorkflowOperation,
        },
      )) as ProfileFollowPairTransitionOutcome;

      assert.deepEqual(result, {
        ok: true,
        result: {
          commandKind: 'ACCEPT',
          kind: 'ACCEPTED',
          ...pair,
          profileFollowId: followId,
        },
      });
      const handle = await startWorkflowOperation.workflowHandle();
      await handle.result();
      assert.deepEqual(effectCalls, ['reconciliation']);
    });
  },
);

test(
  'Inbound Follow Accept는 같은 request generation의 최신 envelope를 쓰고 누락 시 fallback에 넘긴다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());

    const taskQueue = KOSMO_TASK_QUEUE + '-follow-accept-envelope-' + process.pid;
    const pairs = [
      {
        followerProfileId: '00000000-0000-8000-8000-000000000701',
        followeeProfileId: '00000000-0000-8000-8000-000000000702',
      },
      {
        followerProfileId: '00000000-0000-8000-8000-000000000703',
        followeeProfileId: '00000000-0000-8000-8000-000000000704',
      },
    ] as const;
    const requestIds = [
      '00000000-0000-8000-8000-000000000705',
      '00000000-0000-8000-8000-000000000706',
      '00000000-0000-8000-8000-000000000707',
    ] as const;
    const profileFollowIds = [
      '00000000-0000-8000-8000-000000000708',
      '00000000-0000-8000-8000-000000000709',
    ] as const;
    const followCounts = new Map<string, number>();
    const acceptInputs: ProfileFollowAcceptEffectInput[] = [];
    const reconciliationInputs: {
      readonly profileId: string;
      readonly followeeProfileId: string;
    }[] = [];

    const worker = await Worker.create({
      activities: {
        executeProfileFollowPairTransitionActivity: async (
          input: ProfileFollowPairTransitionInput,
        ) => {
          if (input.command.kind === 'FOLLOW') {
            const followCount = (followCounts.get(input.pair.followerProfileId) ?? 0) + 1;
            followCounts.set(input.pair.followerProfileId, followCount);
            const pairIndex: 0 | 1 =
              input.pair.followerProfileId === pairs[0].followerProfileId ? 0 : 1;
            const requestId =
              pairIndex === 0 ? requestIds[0] : followCount === 1 ? requestIds[1] : requestIds[2];
            return {
              ok: true as const,
              nextState: 'PENDING' as const,
              result: {
                commandKind: 'FOLLOW' as const,
                created: followCount === 1,
                kind: 'PENDING' as const,
                ...input.pair,
                profileFollowRequestId: requestId,
              },
              effectPlan: [],
              pendingRequestId: requestId,
            };
          }

          if (input.command.kind !== 'APPROVE') {
            throw new Error('Unexpected profile follow command');
          }
          assert.equal(input.acceptInboundFollow, true);
          const pairIndex: 0 | 1 =
            input.pair.followerProfileId === pairs[0].followerProfileId ? 0 : 1;
          const requestId = input.command.expectedRowId;
          const profileFollowId = profileFollowIds[pairIndex];
          return {
            ok: true as const,
            nextState: 'ESTABLISHED' as const,
            result: {
              commandKind: 'APPROVE' as const,
              kind: 'ACCEPTED' as const,
              ...input.pair,
              profileFollowId,
              profileFollowRequestId: requestId,
            },
            effectPlan: [
              {
                kind: 'ACCEPT_INBOUND_FOLLOW' as const,
                input: { ...input.pair, pendingRequestId: requestId, profileFollowId },
              },
            ],
          };
        },
        loadPendingFollowRequestIdActivity: async () => undefined,
        admitHomeTimelineFollowReconciliationActivity: async (input: {
          readonly profileId: string;
          readonly followeeProfileId: string;
        }) => {
          reconciliationInputs.push(input);
        },
        sendProfileFollowAcceptActivity: async (input: ProfileFollowAcceptEffectInput) => {
          acceptInputs.push(input);
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      const firstPair = pairs[0];
      const firstStart = new WithStartWorkflowOperation('profileFollowPairWorkflow', {
        args: [firstPair],
        taskQueue,
        workflowId: `profile-follow-accept-envelope:first:${process.pid}`,
        workflowIdConflictPolicy: 'USE_EXISTING',
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
      });
      const firstStartHandle = firstStart.workflowHandle();
      const firstResult = (await environment.client.workflow.executeUpdateWithStart(
        'profileFollowPairUpdate',
        {
          args: [
            {
              kind: 'FOLLOW',
              origin: 'ACTIVITYPUB',
            },
            {
              actorUri: 'https://remote.example/users/actor',
              objectUri: 'https://local.example/ap/actor/first',
              activityUri: 'https://remote.example/activities/first',
              published: '2026-09-29T00:03:00Z',
            },
          ],
          startWorkflowOperation: firstStart,
        },
      )) as ProfileFollowPairTransitionOutcome;
      assert.equal(firstResult.ok, true);
      if (!firstResult.ok) {
        return;
      }
      if (firstResult.result.commandKind !== 'FOLLOW') {
        throw new Error('Unexpected first Follow result');
      }
      assert.equal(firstResult.result.kind, 'PENDING');
      assert.deepEqual(reconciliationInputs, []);
      const firstHandle = await firstStartHandle;
      await firstHandle.executeUpdate('profileFollowPairUpdate', {
        args: [
          {
            kind: 'FOLLOW',
            origin: 'ACTIVITYPUB',
          },
          {
            actorUri: 'https://remote.example/users/actor',
            objectUri: 'https://local.example/ap/actor/first',
            activityUri: 'https://remote.example/activities/latest',
            published: '2026-09-29T00:04:00Z',
          },
        ],
      });
      assert.deepEqual(
        await firstHandle.executeUpdate('profileFollowPairUpdate', {
          args: [
            {
              kind: 'APPROVE',
              actorProfileId: firstPair.followeeProfileId,
              expectedRowId: requestIds[0],
              origin: 'LOCAL',
            },
          ],
        }),
        {
          ok: true,
          result: {
            commandKind: 'APPROVE',
            kind: 'ACCEPTED',
            ...firstPair,
            profileFollowId: profileFollowIds[0],
            profileFollowRequestId: requestIds[0],
          },
        },
      );
      await firstHandle.result();
      assert.deepEqual(reconciliationInputs, [
        {
          profileId: firstPair.followerProfileId,
          followeeProfileId: firstPair.followeeProfileId,
        },
      ]);
      assert.equal(
        acceptInputs[0]?.inboundFollow?.activityUri,
        'https://remote.example/activities/latest',
      );
      assert.equal(acceptInputs[0]?.inboundFollow?.published, '2026-09-29T00:04:00Z');

      const secondPair = pairs[1];
      const secondStart = new WithStartWorkflowOperation('profileFollowPairWorkflow', {
        args: [secondPair],
        taskQueue,
        workflowId: `profile-follow-accept-envelope:changed-generation:${process.pid}`,
        workflowIdConflictPolicy: 'USE_EXISTING',
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
      });
      const secondStartHandle = secondStart.workflowHandle();
      await environment.client.workflow.executeUpdateWithStart('profileFollowPairUpdate', {
        args: [
          {
            kind: 'FOLLOW',
            origin: 'ACTIVITYPUB',
          },
          {
            actorUri: 'https://remote.example/users/actor',
            objectUri: 'https://local.example/ap/actor/second',
            activityUri: 'https://remote.example/activities/old-generation',
          },
        ],
        startWorkflowOperation: secondStart,
      });
      const secondHandle = await secondStartHandle;
      await secondHandle.executeUpdate('profileFollowPairUpdate', {
        args: [{ kind: 'FOLLOW', origin: 'ACTIVITYPUB' }],
      });
      assert.deepEqual(reconciliationInputs, [
        {
          profileId: firstPair.followerProfileId,
          followeeProfileId: firstPair.followeeProfileId,
        },
      ]);
      assert.deepEqual(
        await secondHandle.executeUpdate('profileFollowPairUpdate', {
          args: [
            {
              kind: 'APPROVE',
              actorProfileId: secondPair.followeeProfileId,
              expectedRowId: requestIds[2],
              origin: 'LOCAL',
            },
          ],
        }),
        {
          ok: true,
          result: {
            commandKind: 'APPROVE',
            kind: 'ACCEPTED',
            ...secondPair,
            profileFollowId: profileFollowIds[1],
            profileFollowRequestId: requestIds[2],
          },
        },
      );
      await secondHandle.result();
      assert.deepEqual(reconciliationInputs, [
        {
          profileId: firstPair.followerProfileId,
          followeeProfileId: firstPair.followeeProfileId,
        },
        {
          profileId: secondPair.followerProfileId,
          followeeProfileId: secondPair.followeeProfileId,
        },
      ]);
      assert.equal(acceptInputs[1]?.pendingRequestId, requestIds[2]);
      assert.equal(acceptInputs[1]?.inboundFollow, undefined);
    });
  },
);

test(
  'Open/Pending/Approve 이전 Profile Follow history를 현재 Workflow bundle로 replay한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());

    const taskQueue = KOSMO_TASK_QUEUE + '-follow-pair-replay-' + process.pid;
    const openPair = {
      followerProfileId: '00000000-0000-8000-8000-000000000681',
      followeeProfileId: '00000000-0000-8000-8000-000000000682',
    };
    const openFollowId = '00000000-0000-8000-8000-000000000683';
    const pendingPair = {
      followerProfileId: '00000000-0000-8000-8000-000000000685',
      followeeProfileId: '00000000-0000-8000-8000-000000000686',
    };
    const pendingRequestId = '00000000-0000-8000-8000-000000000687';
    const approvePair = {
      followerProfileId: '00000000-0000-8000-8000-000000000689',
      followeeProfileId: '00000000-0000-8000-8000-000000000690',
    };
    const approveRequestId = '00000000-0000-8000-8000-000000000691';
    const approveFollowId = '00000000-0000-8000-8000-000000000692';
    const replayScenarios: ReplayScenario[] = [
      {
        name: 'open',
        pair: openPair,
        updates: [
          {
            command: { kind: 'FOLLOW', origin: 'LOCAL' },
            execution: {
              ok: true,
              nextState: 'ESTABLISHED',
              result: {
                commandKind: 'FOLLOW',
                created: true,
                kind: 'ESTABLISHED',
                ...openPair,
                profileFollowId: openFollowId,
              },
              effectPlan: [],
            },
          },
        ],
      },
      {
        name: 'pending',
        pair: pendingPair,
        updates: [
          {
            command: { kind: 'FOLLOW', origin: 'ACTIVITYPUB' },
            execution: {
              ok: true,
              nextState: 'PENDING',
              result: {
                commandKind: 'FOLLOW',
                created: true,
                kind: 'PENDING',
                ...pendingPair,
                profileFollowRequestId: pendingRequestId,
              },
              effectPlan: [],
              pendingRequestId,
            },
          },
          {
            command: {
              kind: 'REJECT',
              actorProfileId: pendingPair.followeeProfileId,
              expectedRowId: pendingRequestId,
              origin: 'LOCAL',
            },
            execution: {
              ok: true,
              nextState: 'REJECTED',
              result: {
                commandKind: 'REJECT',
                changed: true,
                ...pendingPair,
                profileFollowRequestId: pendingRequestId,
              },
              effectPlan: [],
            },
          },
        ],
      },
      {
        name: 'approve',
        pair: approvePair,
        updates: [
          {
            command: { kind: 'FOLLOW', origin: 'LOCAL' },
            execution: {
              ok: true,
              nextState: 'PENDING',
              result: {
                commandKind: 'FOLLOW',
                created: true,
                kind: 'PENDING',
                ...approvePair,
                profileFollowRequestId: approveRequestId,
              },
              effectPlan: [],
              pendingRequestId: approveRequestId,
            },
          },
          {
            command: {
              kind: 'APPROVE',
              actorProfileId: approvePair.followeeProfileId,
              expectedRowId: approveRequestId,
              origin: 'LOCAL',
            },
            execution: {
              ok: true,
              nextState: 'ESTABLISHED',
              result: {
                commandKind: 'APPROVE',
                kind: 'ACCEPTED',
                ...approvePair,
                profileFollowId: approveFollowId,
                profileFollowRequestId: approveRequestId,
              },
              effectPlan: [],
            },
          },
        ],
      },
    ];
    const scenarioByFollower = new Map(
      replayScenarios.map((scenario) => [scenario.pair.followerProfileId, scenario]),
    );
    const transitionCallCounts = new Map<string, number>();

    const worker = await Worker.create({
      activities: {
        loadPendingFollowRequestIdActivity: async (input: {
          readonly pair: { readonly followerProfileId: string; readonly followeeProfileId: string };
          readonly expectedRowId?: string;
        }) => input.expectedRowId,
        executeProfileFollowPairTransitionActivity: async (
          input: ProfileFollowPairTransitionInput,
        ) => {
          const scenario = scenarioByFollower.get(input.pair.followerProfileId);
          assert.ok(scenario);
          const callIndex = transitionCallCounts.get(input.pair.followerProfileId) ?? 0;
          const update = scenario.updates[callIndex];
          assert.ok(update);
          assert.deepEqual(input.command, update.command);
          const legacyInput = input as LegacyProfileFollowPairTransitionInput;
          assert.equal(legacyInput.candidateRowId !== undefined, input.command.kind === 'FOLLOW');
          assert.equal(
            legacyInput.followCandidateId !== undefined,
            input.command.kind === 'APPROVE' || input.command.kind === 'ACCEPT',
          );
          transitionCallCounts.set(input.pair.followerProfileId, callIndex + 1);
          return update.execution;
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      workflowsPath: legacyProfileFollowWorkflowPath,
    });

    await worker.runUntil(async () => {
      for (const [scenarioIndex, scenario] of replayScenarios.entries()) {
        const startWorkflowOperation = new WithStartWorkflowOperation('profileFollowPairWorkflow', {
          args: [scenario.pair],
          taskQueue,
          workflowId: 'profile-follow-pair:legacy-replay:' + scenario.name + ':' + process.pid,
          workflowIdConflictPolicy: 'USE_EXISTING',
          workflowIdReusePolicy: 'ALLOW_DUPLICATE',
        });
        const [firstUpdate, ...remainingUpdates] = scenario.updates;
        assert.ok(firstUpdate);
        const legacyInboundFollow = {
          actorUri: 'https://remote.example/users/legacy-actor',
          objectUri: 'https://local.example/ap/actor/legacy-followee',
          activityUri: 'https://remote.example/activities/legacy-follow',
          published: '2026-09-29T00:05:00Z',
        };
        const firstResult = await environment.client.workflow.executeUpdateWithStart(
          'profileFollowPairUpdate',
          {
            args:
              scenario.name === 'pending'
                ? [firstUpdate.command, legacyInboundFollow]
                : [firstUpdate.command],
            updateId: `legacy-replay-${scenario.name}-${scenarioIndex}-0`,
            startWorkflowOperation,
          },
        );
        assert.deepEqual(firstResult, { ok: true, result: firstUpdate.execution.result });

        const handle = await startWorkflowOperation.workflowHandle();
        if (scenario.name === 'pending') {
          const acceptedUpdate = (await handle.fetchHistory()).events?.find(
            (event) =>
              event.workflowExecutionUpdateAcceptedEventAttributes?.acceptedRequest?.input?.name ===
              'profileFollowPairUpdate',
          );
          assert.ok(acceptedUpdate);
          const acceptedArgs =
            acceptedUpdate.workflowExecutionUpdateAcceptedEventAttributes?.acceptedRequest?.input
              ?.args?.payloads;
          assert.equal(acceptedArgs?.length, 2);
          assert.deepEqual(
            acceptedArgs?.map((payload) =>
              JSON.parse(new TextDecoder().decode(payload.data ?? new Uint8Array())),
            ),
            [firstUpdate.command, legacyInboundFollow],
          );
        }
        for (const [updateIndex, update] of remainingUpdates.entries()) {
          const result = await handle.executeUpdate('profileFollowPairUpdate', {
            args: [update.command],
            updateId: `legacy-replay-${scenario.name}-${scenarioIndex}-${updateIndex + 1}`,
          });
          assert.deepEqual(result, { ok: true, result: update.execution.result });
        }
        await handle.result();
        const history = await handle.fetchHistory();
        await Worker.runReplayHistory({ workflowsPath }, history, handle.workflowId);
      }

      for (const scenario of replayScenarios) {
        assert.equal(
          transitionCallCounts.get(scenario.pair.followerProfileId),
          scenario.updates.length,
        );
      }
    });
  },
);

test(
  'Pending pair는 effect failure와 terminal NOOP 뒤 같은 명령을 재실행한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());

    const taskQueue = KOSMO_TASK_QUEUE + '-follow-pair-pending-' + process.pid;
    const pair = {
      followerProfileId: '00000000-0000-8000-8000-000000000611',
      followeeProfileId: '00000000-0000-8000-8000-000000000612',
    };
    const requestId = '00000000-0000-8000-8000-000000000613';
    const calls: string[] = [];
    let transactionCalls = 0;
    let effectFailureResolve!: () => void;
    const effectFailed = new Promise<void>((resolve) => {
      effectFailureResolve = resolve;
    });

    const worker = await Worker.create({
      activities: {
        executeProfileFollowPairTransitionActivity: async () => {
          transactionCalls += 1;
          if (transactionCalls === 1) {
            return {
              ok: true as const,
              nextState: 'PENDING' as const,
              result: {
                commandKind: 'FOLLOW' as const,
                created: true,
                kind: 'PENDING' as const,
                ...pair,
                profileFollowRequestId: requestId,
              },
              effectPlan: [
                {
                  kind: 'CREATE' as const,
                  input: {
                    sendActivityPub: true,
                    sourceId: requestId,
                    sourceKind: 'FOLLOW_REQUEST' as const,
                  },
                },
              ],
            };
          }
          if (transactionCalls === 2) {
            return {
              ok: true as const,
              nextState: 'PENDING' as const,
              result: {
                commandKind: 'REJECT' as const,
                changed: false,
                ...pair,
                profileFollowRequestId: requestId,
              },
              effectPlan: [],
              pendingRequestId: requestId,
            };
          }
          return {
            ok: true as const,
            nextState: 'REJECTED' as const,
            result: {
              commandKind: 'REJECT' as const,
              changed: true,
              ...pair,
              profileFollowRequestId: requestId,
            },
            effectPlan: [
              {
                kind: 'DELETE' as const,
                input: {
                  followerProfileId: pair.followerProfileId,
                  followeeProfileId: pair.followeeProfileId,
                  sourceId: requestId,
                  sourceKind: 'FOLLOW_REQUEST' as const,
                },
              },
            ],
          };
        },
        loadPendingFollowRequestIdActivity: async () => undefined,
        createNotificationActivity: async (input: CreateNotificationInput) => {
          assert.equal(input.kind, NotificationKind.FOLLOW_REQUEST);
          calls.push('create:' + input.sourceId);
          effectFailureResolve();
          throw ApplicationFailure.nonRetryable('pending notification failed');
        },
        sendProfileFollowActivity: async () => undefined,
        deleteFollowRequestNotificationActivity: async (sourceId: string) => {
          calls.push('delete:' + sourceId);
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      const startWorkflowOperation = new WithStartWorkflowOperation('profileFollowPairWorkflow', {
        args: [pair],
        taskQueue,
        workflowId: 'profile-follow-pair:' + pair.followerProfileId + ':' + pair.followeeProfileId,
        workflowIdConflictPolicy: 'USE_EXISTING',
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
      });
      const handlePromise = startWorkflowOperation.workflowHandle();
      const first = (await environment.client.workflow.executeUpdateWithStart(
        'profileFollowPairUpdate',
        {
          args: [
            {
              kind: 'FOLLOW' as const,
              origin: 'LOCAL' as const,
            },
          ],
          startWorkflowOperation,
        },
      )) as ProfileFollowPairTransitionOutcome;
      assert.equal(first.ok, true);
      const handle = await handlePromise;
      await effectFailed;
      const terminalCommand = {
        kind: 'REJECT' as const,
        expectedRowId: requestId,
        origin: 'LOCAL' as const,
        actorProfileId: pair.followeeProfileId,
      };
      assert.deepEqual(
        await handle.executeUpdate('profileFollowPairUpdate', {
          args: [terminalCommand],
        }),
        {
          ok: true,
          result: {
            commandKind: 'REJECT',
            changed: false,
            ...pair,
            profileFollowRequestId: requestId,
          },
        },
      );
      const terminal = (await handle.executeUpdate('profileFollowPairUpdate', {
        args: [terminalCommand],
      })) as ProfileFollowPairTransitionOutcome;
      assert.equal(terminal.ok, true);
      assert.equal(terminal.result.commandKind, 'REJECT');

      await assert.rejects(() => handle.result());
      assert.deepEqual(calls, ['create:' + requestId, 'delete:' + requestId]);
    });
  },
);

test(
  'Pair Workflow의 terminal transaction Activity non-retryable failure는 PENDING 대기를 닫는다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());

    const taskQueue = KOSMO_TASK_QUEUE + '-follow-pair-terminal-failure-' + process.pid;
    const pair = {
      followerProfileId: '00000000-0000-8000-8000-000000000641',
      followeeProfileId: '00000000-0000-8000-8000-000000000642',
    };
    const requestId = '00000000-0000-8000-8000-000000000643';
    let transactionCalls = 0;

    const worker = await Worker.create({
      activities: {
        executeProfileFollowPairTransitionActivity: async () => {
          transactionCalls += 1;
          if (transactionCalls === 1) {
            return {
              ok: true as const,
              nextState: 'PENDING' as const,
              result: {
                commandKind: 'FOLLOW' as const,
                created: true,
                kind: 'PENDING' as const,
                ...pair,
                profileFollowRequestId: requestId,
              },
              effectPlan: [],
            };
          }
          throw ApplicationFailure.nonRetryable('terminal transaction failure');
        },
        loadPendingFollowRequestIdActivity: async () => undefined,
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      const startWorkflowOperation = new WithStartWorkflowOperation('profileFollowPairWorkflow', {
        args: [pair],
        taskQueue,
        workflowId: 'profile-follow-pair:' + pair.followerProfileId + ':' + pair.followeeProfileId,
        workflowIdConflictPolicy: 'USE_EXISTING',
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
      });
      const handlePromise = startWorkflowOperation.workflowHandle();
      const first = (await environment.client.workflow.executeUpdateWithStart(
        'profileFollowPairUpdate',
        {
          args: [
            {
              kind: 'FOLLOW' as const,
              origin: 'LOCAL' as const,
            },
          ],
          updateId: 'follow',
          startWorkflowOperation,
        },
      )) as ProfileFollowPairTransitionOutcome;
      assert.equal(first.ok, true);

      const handle = await handlePromise;
      await assert.rejects(
        handle.executeUpdate('profileFollowPairUpdate', {
          args: [
            {
              kind: 'REJECT' as const,
              expectedRowId: requestId,
              origin: 'LOCAL' as const,
              actorProfileId: pair.followeeProfileId,
            },
          ],
        }),
      );
      await assert.rejects(handle.result());
      assert.equal(transactionCalls, 2);
    });
  },
);

test(
  'Pair Workflow의 terminal transaction Activity retry exhaustion은 PENDING Workflow를 닫는다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());

    const taskQueue = KOSMO_TASK_QUEUE + '-follow-pair-retry-exhaustion-' + process.pid;
    const pair = {
      followerProfileId: '00000000-0000-8000-8000-000000000651',
      followeeProfileId: '00000000-0000-8000-8000-000000000652',
    };
    const requestId = '00000000-0000-8000-8000-000000000653';
    let transactionCalls = 0;

    const worker = await Worker.create({
      activities: {
        executeProfileFollowPairTransitionActivity: async () => {
          transactionCalls += 1;
          if (transactionCalls === 1) {
            return {
              ok: true as const,
              nextState: 'PENDING' as const,
              result: {
                commandKind: 'FOLLOW' as const,
                created: true,
                kind: 'PENDING' as const,
                ...pair,
                profileFollowRequestId: requestId,
              },
              effectPlan: [],
            };
          }
          throw ApplicationFailure.create({
            message: 'retryable terminal transaction failure',
            nextRetryDelay: '1ms',
          });
        },
        loadPendingFollowRequestIdActivity: async () => undefined,
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      const startWorkflowOperation = new WithStartWorkflowOperation('profileFollowPairWorkflow', {
        args: [pair],
        taskQueue,
        workflowId: 'profile-follow-pair:' + pair.followerProfileId + ':' + pair.followeeProfileId,
        workflowIdConflictPolicy: 'USE_EXISTING',
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
      });
      const handlePromise = startWorkflowOperation.workflowHandle();
      const first = (await environment.client.workflow.executeUpdateWithStart(
        'profileFollowPairUpdate',
        {
          args: [
            {
              kind: 'FOLLOW' as const,
              origin: 'LOCAL' as const,
            },
          ],
          updateId: 'follow',
          startWorkflowOperation,
        },
      )) as ProfileFollowPairTransitionOutcome;
      assert.equal(first.ok, true);

      const handle = await handlePromise;
      await assert.rejects(
        handle.executeUpdate('profileFollowPairUpdate', {
          args: [
            {
              kind: 'REJECT' as const,
              expectedRowId: requestId,
              origin: 'LOCAL' as const,
              actorProfileId: pair.followeeProfileId,
            },
          ],
        }),
      );
      await assert.rejects(handle.result());
      assert.equal(transactionCalls, 11);
    });
  },
);

test(
  'Pair Workflow의 INITIAL orphan guard는 Update 없는 직접 시작을 닫는다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = KOSMO_TASK_QUEUE + '-follow-pair-orphan-' + process.pid;
    const pair = {
      followerProfileId: '00000000-0000-8000-8000-000000000621',
      followeeProfileId: '00000000-0000-8000-8000-000000000622',
    };

    const worker = await Worker.create({
      activities: {
        executeProfileFollowPairTransitionActivity: async () => {
          throw new Error('orphan must not execute transaction');
        },
        loadPendingFollowRequestIdActivity: async () => undefined,
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      await environment.client.workflow.execute('profileFollowPairWorkflow', {
        args: [pair],
        taskQueue,
        workflowId:
          'profile-follow-pair-orphan:' + pair.followerProfileId + ':' + pair.followeeProfileId,
      });
    });
  },
);

test(
  'Follow Workflow Update validator는 malformed wire input을 Activity 전에 거부한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = KOSMO_TASK_QUEUE + '-follow-validation-' + process.pid;
    const pair = {
      followerProfileId: '00000000-0000-8000-8000-000000000661',
      followeeProfileId: '00000000-0000-8000-8000-000000000662',
    };
    const calls = {
      transition: 0,
      removal: 0,
      deleteNotification: 0,
      sendUndo: 0,
    };

    const worker = await Worker.create({
      activities: {
        executeProfileFollowPairTransitionActivity: async () => {
          calls.transition += 1;
          throw new Error('malformed pair command must not execute');
        },
        executeProfileFollowRemovalActivity: async () => {
          calls.removal += 1;
          throw new Error('malformed removal input must not execute');
        },
        verifyProfileFollowRemovalActivity: async () => undefined,
        deleteFollowNotificationActivity: async () => {
          calls.deleteNotification += 1;
        },
        sendProfileUnfollowActivity: async () => {
          calls.sendUndo += 1;
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      const pairHandle = await environment.client.workflow.start('profileFollowPairWorkflow', {
        args: [pair],
        taskQueue,
        workflowId: 'profile-follow-pair-validation:' + process.pid,
      });
      await assert.rejects(
        pairHandle.executeUpdate('profileFollowPairUpdate', {
          args: [
            {
              kind: 'FOLLOW',
              origin: 'LOCAL',
              command: {
                kind: 'FOLLOW',
                origin: 'LOCAL',
              },
            } as never,
          ],
        }),
      );
      await assert.rejects(
        pairHandle.executeUpdate('profileFollowPairUpdate', {
          args: [
            {
              kind: 'FOLLOW',
              origin: 'ACTIVITYPUB',
            },
            {
              actorUri: 'not-a-url',
              objectUri: 'https://local.example/ap/actor/profile',
            },
          ],
        }),
      );
      await assert.rejects(
        pairHandle.executeUpdate('profileFollowPairUpdate', {
          args: [
            { kind: 'FOLLOW', origin: 'LOCAL' },
            {
              actorUri: 'https://remote.example/users/actor',
              objectUri: 'https://local.example/ap/actor/profile',
            },
          ],
        }),
      );
      assert.equal(calls.transition, 0);
      await pairHandle.cancel();
      await assert.rejects(pairHandle.result());

      const removalHandle = await environment.client.workflow.start(
        'profileFollowRemovalWorkflow',
        {
          args: [pair],
          taskQueue,
          workflowId: 'profile-follow-removal-validation:' + process.pid,
        },
      );
      await assert.rejects(
        removalHandle.executeUpdate('profileFollowRemovalUpdate', {
          args: [
            {
              ...pair,
              expectedRowId: 'follow',
              origin: 'LOCAL',
              extra: true,
            } as never,
          ],
        }),
      );
      assert.deepEqual(calls, {
        transition: 0,
        removal: 0,
        deleteNotification: 0,
        sendUndo: 0,
      });
      assert.deepEqual(
        await removalHandle.executeUpdate('profileFollowRemovalUpdate', {
          args: [
            {
              ...pair,
              expectedRowId: 'follow',
              origin: 'LOCAL',
            },
          ],
          updateId: 'missing-verification',
        }),
        {
          ok: true,
          changed: false,
          profileFollowId: null,
          followerProfileId: pair.followerProfileId,
          followeeProfileId: pair.followeeProfileId,
        },
      );
      await removalHandle.result();
    });
  },
);

test(
  'Separate removal Workflow는 exact source를 검증하고 commit retry 뒤 effects를 한 번 drain한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = KOSMO_TASK_QUEUE + '-follow-removal-' + process.pid;
    const pair = {
      followerProfileId: '00000000-0000-8000-8000-000000000631',
      followeeProfileId: '00000000-0000-8000-8000-000000000632',
    };
    const followId = '00000000-0000-8000-8000-000000000633';
    const input = {
      ...pair,
      expectedRowId: followId,
      origin: 'LOCAL' as const,
    };
    const execution = {
      ok: true as const,
      changed: true,
      profileFollowId: followId,
      followerProfileId: pair.followerProfileId,
      followeeProfileId: pair.followeeProfileId,
      effectPlan: [
        {
          kind: 'DELETE' as const,
          input: {
            ...pair,
            sendActivityPub: true,
            sourceId: followId,
            sourceKind: 'FOLLOW' as const,
          },
        },
      ],
    };
    const calls: string[] = [];
    let removalAttempts = 0;
    let releaseEffect!: () => void;
    const effectReleased = new Promise<void>((resolve) => {
      releaseEffect = resolve;
    });
    let effectStarted!: () => void;
    const effectStartedPromise = new Promise<void>((resolve) => {
      effectStarted = resolve;
    });

    const worker = await Worker.create({
      activities: {
        verifyProfileFollowRemovalActivity: async () => {
          calls.push('verify:' + followId);
          return followId;
        },
        executeProfileFollowRemovalActivity: async () => {
          calls.push('remove:' + followId);
          removalAttempts += 1;
          if (removalAttempts === 1) {
            throw ApplicationFailure.create({
              message: 'removal completion lost after commit',
              nextRetryDelay: '1ms',
            });
          }
          return execution;
        },
        deleteFollowNotificationActivity: async (sourceId: string) => {
          calls.push('delete:' + sourceId);
          effectStarted();
          await effectReleased;
        },
        admitHomeTimelineFollowReconciliationActivity: async (value: {
          readonly profileId: string;
          readonly followeeProfileId: string;
        }) => {
          assert.equal(value.profileId, pair.followerProfileId);
          assert.equal(value.followeeProfileId, pair.followeeProfileId);
          calls.push('admit:' + value.profileId);
        },
        sendProfileUnfollowActivity: async (input: unknown) => {
          calls.push('undo:' + JSON.stringify(input));
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      try {
        const startWorkflowOperation = new WithStartWorkflowOperation(
          'profileFollowRemovalWorkflow',
          {
            args: [pair],
            taskQueue,
            workflowId:
              'profile-follow-unfollow:' +
              pair.followerProfileId +
              ':' +
              pair.followeeProfileId +
              ':' +
              followId,
            workflowIdConflictPolicy: 'USE_EXISTING',
            workflowIdReusePolicy: 'ALLOW_DUPLICATE',
          },
        );
        const updateResultPromise = environment.client.workflow.executeUpdateWithStart(
          'profileFollowRemovalUpdate',
          {
            args: [input],
            updateId: 'removal:' + followId,
            startWorkflowOperation,
          },
        );
        await effectStartedPromise;
        const updateResult = {
          ok: true,
          changed: execution.changed,
          profileFollowId: execution.profileFollowId,
          followerProfileId: execution.followerProfileId,
          followeeProfileId: execution.followeeProfileId,
        };
        assert.deepEqual(await updateResultPromise, updateResult);
        const handle = await startWorkflowOperation.workflowHandle();
        assert.deepEqual(
          await handle.executeUpdate('profileFollowRemovalUpdate', {
            args: [input],
            updateId: 'removal:' + followId,
          }),
          updateResult,
        );
        releaseEffect();
        await handle.result();
        assert.equal(calls.length, 6);
        assert.deepEqual(calls.slice(0, 3), [
          'verify:' + followId,
          'remove:' + followId,
          'remove:' + followId,
        ]);
        assert.deepEqual(
          new Set(calls.slice(3)),
          new Set([
            'admit:' + pair.followerProfileId,
            'delete:' + followId,
            'undo:' +
              JSON.stringify({
                ...pair,
                sendActivityPub: true,
                sourceId: followId,
                sourceKind: 'FOLLOW',
              }),
          ]),
        );
      } finally {
        releaseEffect();
      }
    });
  },
);

test(
  'Separate removal Workflow는 transaction Activity retry exhaustion을 Update와 Workflow 실패로 남긴다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = KOSMO_TASK_QUEUE + '-follow-removal-failure-' + process.pid;
    const pair = {
      followerProfileId: '00000000-0000-8000-8000-000000000634',
      followeeProfileId: '00000000-0000-8000-8000-000000000635',
    };
    const followId = '00000000-0000-8000-8000-000000000636';
    const input = {
      ...pair,
      expectedRowId: followId,
      origin: 'LOCAL' as const,
    };
    let removalAttempts = 0;
    let effectCalls = 0;

    const worker = await Worker.create({
      activities: {
        verifyProfileFollowRemovalActivity: async () => followId,
        executeProfileFollowRemovalActivity: async () => {
          removalAttempts += 1;
          throw ApplicationFailure.create({
            message: 'removal transaction unavailable',
            nextRetryDelay: '1ms',
          });
        },
        deleteFollowNotificationActivity: async () => {
          effectCalls += 1;
        },
        sendProfileUnfollowActivity: async () => {
          effectCalls += 1;
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      const startWorkflowOperation = new WithStartWorkflowOperation(
        'profileFollowRemovalWorkflow',
        {
          args: [pair],
          taskQueue,
          workflowId:
            'profile-follow-unfollow:' +
            pair.followerProfileId +
            ':' +
            pair.followeeProfileId +
            ':' +
            followId,
          workflowIdConflictPolicy: 'USE_EXISTING',
          workflowIdReusePolicy: 'ALLOW_DUPLICATE',
        },
      );
      const updateResultPromise = environment.client.workflow.executeUpdateWithStart(
        'profileFollowRemovalUpdate',
        {
          args: [input],
          updateId: 'removal:' + followId,
          startWorkflowOperation,
        },
      );
      const handle = await startWorkflowOperation.workflowHandle();

      await assert.rejects(updateResultPromise);
      await assert.rejects(handle.result());
      assert.equal(removalAttempts, 10);
      assert.equal(effectCalls, 0);
    });
  },
);

test(
  'Notification Cleanup Workflow는 cleanup Activity를 한 번만 호출한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-notification-cleanup-test-${process.pid}`;
    let activityCalls = 0;
    const worker = await Worker.create({
      activities: {
        cleanupUnavailableNotificationsActivity: async () => {
          activityCalls += 1;
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      await environment.client.workflow.execute('notificationCleanupWorkflow', {
        args: [],
        taskQueue,
        workflowId: `notification-cleanup-boundary:${process.pid}`,
      });
    });

    assert.equal(activityCalls, 1);
  },
);

test(
  'Database Counts Snapshot Workflow는 같은 스냅샷과 run ID로 capture를 재시도하고 dev 결과는 건너뛴다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-database-counts-test-${process.pid}`;
    const snapshot: DatabaseCountsSnapshot = {
      snapshotAt: '2026-10-03T12:34:56.000Z',
      profileCount: 120,
      profileLocalCount: 80,
      profileRemoteCount: 40,
      profileActiveCount: 110,
      profileDisabledCount: 7,
      profileSuspendedCount: 3,
      postCount: 900,
      postLocalCount: 650,
      postRemoteCount: 250,
      postActiveCount: 875,
      postDeletedCount: 25,
    };
    const captured: Array<{ snapshot: DatabaseCountsSnapshot; eventId: string }> = [];
    let snapshotAvailable = true;
    const worker = await Worker.create({
      activities: {
        loadDatabaseCountsSnapshotActivity: async () => (snapshotAvailable ? snapshot : null),
        captureDatabaseCountsSnapshotActivity: async (input: {
          snapshot: DatabaseCountsSnapshot;
          eventId: string;
        }) => {
          captured.push(input);
          if (captured.length === 1) {
            throw new Error('temporary PostHog failure');
          }
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      await environment.client.workflow.execute('databaseCountsSnapshotWorkflow', {
        args: [],
        taskQueue,
        workflowId: `database-counts-prod:${process.pid}`,
      });
      assert.equal(captured.length, 2);
      assert.deepEqual(captured[0]?.snapshot, snapshot);
      assert.deepEqual(captured[1]?.snapshot, snapshot);
      assert.equal(captured[0]?.eventId, captured[1]?.eventId);
      assert.match(
        captured[0]?.eventId ?? '',
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );

      snapshotAvailable = false;
      await environment.client.workflow.execute('databaseCountsSnapshotWorkflow', {
        args: [],
        taskQueue,
        workflowId: `database-counts-dev:${process.pid}`,
      });
      assert.equal(captured.length, 2);
    });
  },
);

test(
  'Account deletion Workflow는 accountId를 transaction Activity에 전달하고 결과를 반환한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = `${KOSMO_TASK_QUEUE}-account-deletion-test-${process.pid}`;
    const eligibleAccountId = '00000000-0000-8000-8000-000000000901';
    const blockedAccountId = '00000000-0000-8000-8000-000000000902';
    const calls: Array<{ readonly accountId: string }> = [];
    const worker = await Worker.create({
      activities: {
        deleteAccountActivity: async (input: { readonly accountId: string }) => {
          calls.push(input);
          return input.accountId === eligibleAccountId;
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      assert.equal(
        await environment.client.workflow.execute('accountDeletionWorkflow', {
          args: [{ accountId: eligibleAccountId }],
          taskQueue,
          workflowId: `account-deletion:${eligibleAccountId}`,
        }),
        true,
      );
      assert.equal(
        await environment.client.workflow.execute('accountDeletionWorkflow', {
          args: [{ accountId: blockedAccountId }],
          taskQueue,
          workflowId: `account-deletion:${blockedAccountId}`,
        }),
        false,
      );
    });

    assert.deepEqual(calls, [{ accountId: eligibleAccountId }, { accountId: blockedAccountId }]);
  },
);

test(
  'Profile Block Update는 effect 실패 시 accepted duplicate handler 완료까지 Workflow를 유지한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());

    const taskQueue = KOSMO_TASK_QUEUE + '-profile-block-success-' + process.pid;
    const input = {
      ownerProfileId: '00000000-0000-8000-8000-000000000701',
      targetProfileId: '00000000-0000-8000-8000-000000000702',
      origin: 'LOCAL' as const,
    };
    const effectInput = {
      sourceId: '00000000-0000-8000-8000-000000000703',
      followerProfileId: input.ownerProfileId,
      followeeProfileId: input.targetProfileId,
    };
    const execution = {
      ok: true as const,
      result: {
        created: true,
        profileBlockId: '00000000-0000-7000-8000-000000000704',
        ownerProfileId: input.ownerProfileId,
        targetProfileId: input.targetProfileId,
      },
      unfollowInputs: [effectInput],
    };
    const calls: string[] = [];
    let releaseEffect!: () => void;
    const effectReleased = new Promise<void>((resolve) => {
      releaseEffect = resolve;
    });
    let effectStarted!: () => void;
    const effectStartedPromise = new Promise<void>((resolve) => {
      effectStarted = resolve;
    });
    const duplicateTransitionExecuted = Promise.withResolvers<void>();
    const duplicateTransitionReleased = Promise.withResolvers<void>();
    let holdDuplicateTransition = false;

    const worker = await Worker.create({
      activities: {
        executeProfileBlockTransitionActivity: async (value: unknown) => {
          assert.deepEqual(value, input);
          if (holdDuplicateTransition) {
            holdDuplicateTransition = false;
            duplicateTransitionExecuted.resolve();
            await duplicateTransitionReleased.promise;
            return { ...execution, result: { ...execution.result, created: false } };
          }
          return execution;
        },
        invalidateHomeTimelinesActivity: async (value: {
          readonly profileIds?: readonly string[];
        }) => {
          const profileIds = value.profileIds ?? [];
          assert.deepEqual(profileIds, [input.ownerProfileId, input.targetProfileId]);
          calls.push('invalidate:' + profileIds.join(','));
        },
        sendProfileUnfollowActivity: async (value: unknown) => {
          calls.push('undo:' + JSON.stringify(value));
          effectStarted();
          await effectReleased;
          throw ApplicationFailure.nonRetryable('ActivityPub effect failed');
        },
        sendProfileBlockActivity: async (profileBlockId: string) => {
          assert.equal(profileBlockId, execution.result.profileBlockId);
          calls.push('block:' + profileBlockId);
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      try {
        const workflowId = 'profile-block-test:' + process.pid + ':effect-failure';
        const startWorkflowOperation = new WithStartWorkflowOperation('profileBlockWorkflow', {
          args: [input],
          taskQueue,
          workflowId,
          workflowIdConflictPolicy: 'USE_EXISTING',
          workflowIdReusePolicy: 'ALLOW_DUPLICATE',
        });
        const updateResultPromise = environment.client.workflow.executeUpdateWithStart(
          PROFILE_BLOCK_UPDATE_NAME,
          {
            args: [input],
            updateId: PROFILE_BLOCK_UPDATE_ID,
            startWorkflowOperation,
          },
        );

        await effectStartedPromise;
        assert.deepEqual(await updateResultPromise, execution.result);
        assert.ok(calls.includes('undo:' + JSON.stringify(effectInput)));

        const conflictingInput = { ...input, origin: 'ACTIVITYPUB' as const };
        const conflictingStart = new WithStartWorkflowOperation('profileBlockWorkflow', {
          args: [conflictingInput],
          taskQueue,
          workflowId,
          workflowIdConflictPolicy: 'USE_EXISTING',
          workflowIdReusePolicy: 'ALLOW_DUPLICATE',
        });
        await assert.rejects(
          environment.client.workflow.executeUpdateWithStart(PROFILE_BLOCK_UPDATE_NAME, {
            args: [conflictingInput],
            updateId: PROFILE_BLOCK_UPDATE_ID + ':conflicting-origin',
            startWorkflowOperation: conflictingStart,
          }),
        );

        holdDuplicateTransition = true;
        const duplicate = await environment.client.workflow.startUpdateWithStart(
          PROFILE_BLOCK_UPDATE_NAME,
          {
            args: [input],
            updateId: PROFILE_BLOCK_UPDATE_ID + ':duplicate',
            waitForStage: 'ACCEPTED',
            startWorkflowOperation: new WithStartWorkflowOperation('profileBlockWorkflow', {
              args: [input],
              taskQueue,
              workflowId,
              workflowIdConflictPolicy: 'USE_EXISTING',
              workflowIdReusePolicy: 'ALLOW_DUPLICATE',
            }),
          },
        );
        await duplicateTransitionExecuted.promise;

        releaseEffect();
        const handle = environment.client.workflow.getHandle(workflowId, duplicate.workflowRunId);
        for (;;) {
          const events = (await handle.fetchHistory()).events ?? [];
          const effectScheduledEventId = events
            .find(
              (event) =>
                event.activityTaskScheduledEventAttributes?.activityType?.name ===
                'sendProfileUnfollowActivity',
            )
            ?.eventId?.toString();
          const effectFailedEvent = events.find(
            (event) =>
              effectScheduledEventId !== undefined &&
              event.activityTaskFailedEventAttributes?.scheduledEventId?.toString() ===
                effectScheduledEventId,
          );
          if (
            effectFailedEvent?.eventId != null &&
            events.some(
              (event) =>
                event.workflowTaskCompletedEventAttributes != null &&
                event.eventId != null &&
                BigInt(event.eventId.toString()) > BigInt(effectFailedEvent.eventId!.toString()),
            )
          ) {
            break;
          }
        }

        assert.equal((await handle.describe()).status.name, 'RUNNING');
        duplicateTransitionReleased.resolve();
        assert.deepEqual(await duplicate.result(), { ...execution.result, created: false });
        await assert.rejects(handle.result());
        assert.deepEqual(
          new Set(calls),
          new Set([
            `invalidate:${input.ownerProfileId},${input.targetProfileId}`,
            'undo:' + JSON.stringify(effectInput),
            'block:' + execution.result.profileBlockId,
          ]),
        );
      } finally {
        releaseEffect();
        duplicateTransitionReleased.resolve();
      }
    });
  },
);
test(
  'Profile Unblock Workflow passes only the exact Profile Block row ID and preserves a stale replacement',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());

    const taskQueue = KOSMO_TASK_QUEUE + '-profile-unblock-exact-' + process.pid;
    const input = {
      ownerProfileId: '00000000-0000-8000-8000-000000000801',
      targetProfileId: '00000000-0000-8000-8000-000000000802',
      profileBlockId: '00000000-0000-8000-8000-000000000803',
    };
    const result = {
      removed: false,
      profileBlockId: null,
      ownerProfileId: input.ownerProfileId,
      targetProfileId: input.targetProfileId,
    };
    let receivedInput: unknown;
    let invalidationCalls = 0;

    const worker = await Worker.create({
      activities: {
        executeProfileUnblockTransitionActivity: async (value: unknown) => {
          receivedInput = value;
          return { ok: true as const, result };
        },
        invalidateHomeTimelinesActivity: async () => {
          invalidationCalls += 1;
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      const startWorkflowOperation = new WithStartWorkflowOperation('profileUnblockWorkflow', {
        args: [input],
        taskQueue,
        workflowId: 'profile-unblock-test:' + process.pid + ':exact',
        workflowIdConflictPolicy: 'USE_EXISTING',
        workflowIdReusePolicy: 'REJECT_DUPLICATE',
      });
      assert.deepEqual(
        await environment.client.workflow.executeUpdateWithStart(PROFILE_UNBLOCK_UPDATE_NAME, {
          args: [input],
          updateId: PROFILE_UNBLOCK_UPDATE_ID_PREFIX + input.profileBlockId,
          startWorkflowOperation,
        }),
        result,
      );
      assert.deepEqual(receivedInput, {
        ownerProfileId: input.ownerProfileId,
        targetProfileId: input.targetProfileId,
        profileBlockId: input.profileBlockId,
        origin: 'LOCAL',
      });
      assert.equal(invalidationCalls, 0);
      const handle = await startWorkflowOperation.workflowHandle();
      await handle.result();
    });
  },
);

test(
  'Profile Unblock Update는 committed result를 반환하고 Undo effect 실패는 Workflow 실패로 남긴다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());

    const taskQueue = KOSMO_TASK_QUEUE + '-profile-unblock-effect-failure-' + process.pid;
    const input = {
      ownerProfileId: '00000000-0000-8000-8000-000000000811',
      targetProfileId: '00000000-0000-8000-8000-000000000812',
      profileBlockId: '00000000-0000-8000-8000-000000000813',
    };
    const result = {
      removed: true,
      profileBlockId: input.profileBlockId,
      ownerProfileId: input.ownerProfileId,
      targetProfileId: input.targetProfileId,
    };
    let invalidatedProfileIds: readonly string[] | undefined;

    const worker = await Worker.create({
      activities: {
        executeProfileUnblockTransitionActivity: async () => ({ ok: true as const, result }),
        invalidateHomeTimelinesActivity: async (value: {
          readonly profileIds?: readonly string[];
        }) => {
          invalidatedProfileIds = value.profileIds;
        },
        sendProfileBlockUndoActivity: async () => {
          throw ApplicationFailure.nonRetryable('Undo effect failed');
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      const startWorkflowOperation = new WithStartWorkflowOperation('profileUnblockWorkflow', {
        args: [input],
        taskQueue,
        workflowId: 'profile-unblock-test:' + process.pid + ':effect-failure',
        workflowIdConflictPolicy: 'USE_EXISTING',
        workflowIdReusePolicy: 'REJECT_DUPLICATE',
      });
      assert.deepEqual(
        await environment.client.workflow.executeUpdateWithStart(PROFILE_UNBLOCK_UPDATE_NAME, {
          args: [input],
          updateId: PROFILE_UNBLOCK_UPDATE_ID_PREFIX + input.profileBlockId,
          startWorkflowOperation,
        }),
        result,
      );
      const handle = await startWorkflowOperation.workflowHandle();
      await assert.rejects(handle.result());
      assert.deepEqual(invalidatedProfileIds, [input.ownerProfileId, input.targetProfileId]);
    });
  },
);

test(
  'Profile Migration Move Workflow는 준비 후 이전하고 Continue-As-New에서 준비 결과를 재사용한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());
    const taskQueue = KOSMO_TASK_QUEUE + '-profile-migration-' + process.pid;
    const sourceProfileId = '00000000-0000-8000-8000-000000000701';
    const targetProfileId = '00000000-0000-8000-8000-000000000702';
    const sourceActorUri = 'https://source.example/users/alice';
    const targetActorUri = 'https://target.example/users/alice';
    const rejectedSourceActorUri = 'https://source.example/users/rejected';
    const rejectedTargetActorUri = 'https://target.example/users/rejected';
    const selfFollow = {
      followerProfileId: targetProfileId,
      sourceFollowId: '00000000-0000-8000-8000-000000000703',
    };
    const regularFollow = {
      followerProfileId: '00000000-0000-8000-8000-000000000704',
      sourceFollowId: '00000000-0000-8000-8000-000000000705',
    };
    const preparationCalls: Array<{ sourceActorUri: string; targetActorUri: string }> = [];
    const loadedBatches: Array<{
      sourceProfileId: string;
      targetProfileId: string;
      afterSourceFollowId?: string;
      limit: number;
    }> = [];
    const activityOrder: string[] = [];
    const executedFollowers: Array<{
      sourceProfileId: string;
      targetProfileId: string;
      followerProfileId: string;
      sourceFollowId: string;
    }> = [];
    let preparationAttempts = 0;
    let regularAttempts = 0;

    const worker = await Worker.create({
      activities: {
        prepareProfileMigrationMoveActivity: async (input: {
          sourceActorUri: string;
          targetActorUri: string;
        }) => {
          preparationCalls.push(input);
          if (input.sourceActorUri === rejectedSourceActorUri) {
            activityOrder.push('prepare:rejected');
            return null;
          }
          activityOrder.push('prepare:transfer');
          if (preparationAttempts++ === 0) {
            throw new Error('temporary Move preparation failure');
          }
          return { sourceProfileId, targetProfileId };
        },
        loadProfileMigrationMoveFollowerBatchActivity: async (input: {
          sourceProfileId: string;
          targetProfileId: string;
          afterSourceFollowId?: string;
          limit: number;
        }) => {
          loadedBatches.push(input);
          activityOrder.push('load');
          return input.afterSourceFollowId === undefined ? [selfFollow, regularFollow] : [];
        },
        executeProfileMigrationMoveFollowerActivity: async (input: {
          sourceProfileId: string;
          targetProfileId: string;
          followerProfileId: string;
          sourceFollowId: string;
        }) => {
          activityOrder.push('execute');
          executedFollowers.push(input);
          if (
            input.followerProfileId === regularFollow.followerProfileId &&
            regularAttempts++ === 0
          ) {
            throw new Error('temporary move follower failure');
          }
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      await assert.rejects(
        environment.client.workflow.execute('profileMigrationMoveWorkflow', {
          args: [{ sourceActorUri, targetActorUri: sourceActorUri }],
          taskQueue,
          workflowId: 'profile-migration-move-invalid-test:' + process.pid,
        }),
      );
      await assert.rejects(
        environment.client.workflow.execute('profileMigrationMoveWorkflow', {
          args: [{ sourceActorUri: 'not a URL', targetActorUri }],
          taskQueue,
          workflowId: 'profile-migration-move-malformed-test:' + process.pid,
        }),
      );
      await environment.client.workflow.execute('profileMigrationMoveWorkflow', {
        args: [
          {
            sourceActorUri: rejectedSourceActorUri,
            targetActorUri: rejectedTargetActorUri,
          },
        ],
        taskQueue,
        workflowId: 'profile-migration-move-rejected-test:' + process.pid,
      });
      await environment.client.workflow.execute('profileMigrationMoveWorkflow', {
        args: [{ sourceActorUri, targetActorUri }],
        taskQueue,
        workflowId: 'profile-migration-move-test:' + sourceProfileId + ':' + targetProfileId,
      });
    });

    assert.deepEqual(preparationCalls, [
      { sourceActorUri: rejectedSourceActorUri, targetActorUri: rejectedTargetActorUri },
      { sourceActorUri, targetActorUri },
      { sourceActorUri, targetActorUri },
    ]);
    assert.deepEqual(activityOrder.slice(0, 4), [
      'prepare:rejected',
      'prepare:transfer',
      'prepare:transfer',
      'load',
    ]);
    assert.deepEqual(executedFollowers, [
      { sourceProfileId, targetProfileId, ...selfFollow },
      { sourceProfileId, targetProfileId, ...regularFollow },
      { sourceProfileId, targetProfileId, ...regularFollow },
    ]);
    assert.equal(regularAttempts, 2);
    assert.deepEqual(loadedBatches, [
      { sourceProfileId, targetProfileId, limit: 50 },
      {
        sourceProfileId,
        targetProfileId,
        afterSourceFollowId: regularFollow.sourceFollowId,
        limit: 50,
      },
    ]);
  },
);

test(
  'Operational Notification Workflow는 수신자를 한 번 캡처하고 다음 페이지에서 이어서 처리한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    t.after(() => environment.teardown());

    const sendId = '00000000-0000-4000-8000-000000000101';
    const invalidSendId = '00000000-0000-4000-8000-000000000103';
    const mismatchedSendId = '00000000-0000-4000-8000-000000000104';
    const normalizedInvalidSendId = '00000000-0000-4000-8000-000000000105';
    const taskQueue = `${KOSMO_TASK_QUEUE}-operational-notification-${process.pid}`;
    const captures: unknown[] = [];
    const pages: unknown[] = [];
    const data = {
      body: 'Maintenance starts soon',
      href: ' /account/settings?tab=security#top ',
      title: ' Scheduled maintenance ',
    };

    const worker = await Worker.create({
      activities: {
        captureOperationalNotificationAudienceActivity: async (input: unknown) => {
          captures.push(input);
          return true;
        },
        dispatchOperationalNotificationPageActivity: async (input: unknown) => {
          pages.push(input);
          if (pages.length === 1) {
            return {
              afterNotificationId: '00000000-0000-4000-8000-000000000102',
              hasMore: true,
            };
          }
          return { afterNotificationId: null, hasMore: false };
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      ...testWorkflowSource,
    });

    await worker.runUntil(async () => {
      await environment.client.workflow.execute('operationalNotificationDeliveryWorkflow', {
        args: [{ sendId, data }],
        taskQueue,
        workflowId: operationalNotificationWorkflow.workflowIdFromArgs({ sendId, data }),
      });

      await assert.rejects(
        environment.client.workflow.execute('operationalNotificationDeliveryWorkflow', {
          args: [{ sendId: invalidSendId, data: { ...data, href: '//outside.example/path' } }],
          taskQueue,
          workflowId: operationalNotificationWorkflow.workflowIdFromArgs({
            sendId: invalidSendId,
            data,
          }),
        }),
      );
      const normalizedInvalidData = { ...data, href: '/.//status.example' };
      await assert.rejects(
        environment.client.workflow.execute('operationalNotificationDeliveryWorkflow', {
          args: [{ sendId: normalizedInvalidSendId, data: normalizedInvalidData }],
          taskQueue,
          workflowId: operationalNotificationWorkflow.workflowIdFromArgs({
            sendId: normalizedInvalidSendId,
            data: normalizedInvalidData,
          }),
        }),
        (error: unknown) =>
          error instanceof WorkflowFailedError &&
          error.cause instanceof ApplicationFailure &&
          error.cause.nonRetryable,
      );
      await assert.rejects(
        environment.client.workflow.execute('operationalNotificationDeliveryWorkflow', {
          args: [{ sendId: mismatchedSendId, data }],
          taskQueue,
          workflowId: 'operational-notification:wrong-id',
        }),
      );
    });

    assert.equal(captures.length, 1);
    assert.deepEqual(captures[0], {
      sendId,
      data: {
        body: 'Maintenance starts soon',
        href: '/account/settings?tab=security#top',
        title: 'Scheduled maintenance',
      },
    });
    assert.deepEqual(pages, [
      { sendId },
      { afterNotificationId: '00000000-0000-4000-8000-000000000102', sendId },
    ]);
  },
);

const nexusMediaUploadTestService = service('media', {
  startUpload: operation<NexusMediaUploadStartInput, MediaUploadWorkflowResult>(),
  applyHope: operation<
    {
      readonly id: string;
      readonly hope: {
        readonly algorithm: string;
        readonly iterations: number;
        readonly intensity: number;
      };
    },
    { readonly id: string }
  >(),
  publishUpload: operation<{ readonly id: string }, { readonly id: string }>(),
});

type NexusMediaUploadStartInput = {
  readonly id: string;
  readonly sourceKey: string;
  readonly contentType: NexusMediaUploadContentType;
  readonly maxBytes: number;
  readonly maxDimension: number;
};

test(
  'Media Upload Workflow는 선택한 Glaze를 await한 뒤 publish하고 원격 결과로 finalize한다',
  { timeout: 120_000 },
  async (t) => {
    const environment = await createTestWorkflowEnvironment();
    let endpointCleanup = () => Promise.resolve();
    t.after(async () => {
      const failures: unknown[] = [];
      try {
        await endpointCleanup();
      } catch (error) {
        failures.push(error);
      }
      try {
        await environment.teardown();
      } catch (error) {
        failures.push(error);
      }
      if (failures.length === 1) {
        throw failures[0];
      }
      if (failures.length > 1) {
        throw new AggregateError(failures, 'Media Upload Workflow test cleanup failed.');
      }
    });

    const callerTaskQueue = `${KOSMO_TASK_QUEUE}-media-upload-caller-${process.pid}`;
    const nexusTaskQueue = `${KOSMO_TASK_QUEUE}-media-upload-nexus-${process.pid}`;
    const nexusEndpoint = await createMediaUploadTestEndpoint(
      environment,
      nexusTaskQueue,
      t.signal,
    );
    endpointCleanup = nexusEndpoint.dispose;
    const createUpload = (
      contentType: NexusMediaUploadStartInput['contentType'],
      shouldFail = false,
      applyNightshade = false,
      shouldFailNightshade = false,
    ) => {
      const uuid = crypto.randomUUID();
      const remoteId = `u_${uuid}`;
      return {
        input: {
          mediaId: crypto.randomUUID(),
          accountId: crypto.randomUUID(),
          ...(applyNightshade ? { applyNightshade } : {}),
        },
        prepared: {
          id: remoteId,
          sourceKey: `uploads/${remoteId}/${uuid}`,
          contentType,
        },
        result: {
          id: remoteId,
          url: `https://media.example/${remoteId}.webp`,
          mediaType: 'image/webp',
        },
        shouldFail,
        shouldFailNightshade,
        publicationAck: Promise.withResolvers<void>(),
      };
    };
    const uploads = [
      createUpload('image/jpeg', false, true),
      createUpload('image/png', true),
      createUpload('image/webp'),
      createUpload('image/png', false, true, true),
    ];
    const [success, failure, cancelled, nightshadeFailure] = uploads;
    const uploadById = new Map<string, (typeof uploads)[number]>(
      uploads.flatMap((upload) => [
        [upload.input.mediaId, upload] as const,
        [upload.prepared.id, upload] as const,
      ]),
    );
    const events: string[] = [];
    const activityCalls: string[] = [];
    const startInputs: NexusMediaUploadStartInput[] = [];
    const hopeInputs: Array<{
      id: string;
      hope: { algorithm: string; iterations: number; intensity: number };
    }> = [];
    const finalized: Array<{
      applyNightshade: boolean;
      mediaId: string;
      result: MediaUploadWorkflowResult;
    }> = [];

    const nexusServiceHandler = serviceHandler(nexusMediaUploadTestService, {
      startUpload: new WorkflowRunOperationHandler<
        NexusMediaUploadStartInput,
        MediaUploadWorkflowResult
      >(async (ctx, input) => {
        startInputs.push(input);
        events.push(`start:${input.id}`);
        const upload = uploadById.get(input.id);
        if (!upload) {
          throw new Error(`Unexpected upload ID: ${input.id}`);
        }
        const operationInput: MockMediaUploadOperationInput = {
          result: upload.result,
          shouldFail: upload.shouldFail,
        };
        const handle = await startWorkflow(ctx, mockMediaUploadNexusOperationWorkflow, {
          workflowId: `mock-media-upload:${input.id}`,
          workflowExecutionTimeout: '25 hours',
          args: [operationInput],
        });
        events.push(`start-ack:${input.id}`);
        return handle;
      }),
      applyHope: async (_ctx, input) => {
        hopeInputs.push(input);
        events.push(`hope:${input.id}`);
        const upload = uploadById.get(input.id);
        assert.ok(upload);
        if (upload.shouldFailNightshade) {
          throw ApplicationFailure.nonRetryable(
            'Mock Nightshade processing failed',
            'HopeProcessingError',
          );
        }
        events.push(`hope-ack:${input.id}`);
        return { id: input.id };
      },
      publishUpload: async (_ctx, { id }) => {
        events.push(`publish:${id}`);
        const upload = uploadById.get(id);
        assert.ok(upload);
        await getClient()
          .workflow.getHandle(`mock-media-upload:${id}`)
          .signal(MEDIA_UPLOAD_TEST_PUBLISHED_SIGNAL);
        events.push(`publish-ack:${id}`);
        upload.publicationAck.resolve();
        return { id };
      },
    });

    const nexusWorker = await Worker.create({
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      nexusServices: [nexusServiceHandler],
      taskQueue: nexusTaskQueue,
      workflowsPath: mediaUploadNexusWorkflowPath,
    });
    const callerWorker = await Worker.create({
      activities: {
        prepareMediaUploadActivity: async (input: MediaUploadWorkflowInput) => {
          activityCalls.push(`prepare:${input.mediaId}`);
          const upload = uploadById.get(input.mediaId);
          assert.ok(upload);
          return upload.prepared;
        },
        finalizeMediaUploadActivity: async ({
          applyNightshade,
          mediaId,
          remoteUploadId,
          result,
        }: {
          readonly applyNightshade: boolean;
          readonly mediaId: string;
          readonly remoteUploadId: string;
          readonly result: MediaUploadWorkflowResult;
        }) => {
          assert.equal(remoteUploadId, result.id);
          activityCalls.push(`finalize:${mediaId}`);
          finalized.push({ applyNightshade, mediaId, result });
          return result;
        },
      },
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue: callerTaskQueue,
      ...testWorkflowSource,
    });

    const nexusWorkerRun = nexusWorker.run();
    void nexusWorkerRun.catch(() => undefined);
    try {
      await callerWorker.runUntil(async () => {
        const successOptions = {
          args: [success.input],
          taskQueue: callerTaskQueue,
          workflowId: mediaUploadWorkflow.workflowIdFromArgs(success.input),
          workflowIdConflictPolicy: WorkflowIdConflictPolicy.USE_EXISTING,
          workflowIdReusePolicy: WorkflowIdReusePolicy.REJECT_DUPLICATE,
        } as const;
        const [successHandle, existingSuccessHandle] = await Promise.all([
          environment.client.workflow.start('mediaUploadWorkflow', successOptions),
          environment.client.workflow.start('mediaUploadWorkflow', successOptions),
        ]);
        assert.equal(successHandle.workflowId, `media-upload:${success.input.mediaId}`);
        assert.equal(existingSuccessHandle.workflowId, successHandle.workflowId);
        assert.equal(existingSuccessHandle.firstExecutionRunId, successHandle.firstExecutionRunId);
        await success.publicationAck.promise;

        const successStartAckIndex = events.indexOf(`start-ack:${success.prepared.id}`);
        const successHopeAckIndex = events.indexOf(`hope-ack:${success.prepared.id}`);
        const successPublishIndex = events.indexOf(`publish:${success.prepared.id}`);
        assert.ok(
          successStartAckIndex >= 0 &&
            successStartAckIndex < successHopeAckIndex &&
            successHopeAckIndex < successPublishIndex,
        );
        assert.equal(
          events.filter((event) => event === `publish:${success.prepared.id}`).length,
          1,
        );
        assert.deepEqual(finalized, []);

        await environment.client.workflow
          .getHandle(`mock-media-upload:${success.prepared.id}`)
          .signal(MEDIA_UPLOAD_TEST_COMPLETE_SIGNAL);
        assert.deepEqual(
          await Promise.all([successHandle.result(), existingSuccessHandle.result()]),
          [success.result, success.result],
        );
        assert.deepEqual(finalized, [
          { applyNightshade: true, mediaId: success.input.mediaId, result: success.result },
        ]);
        await assert.rejects(
          environment.client.workflow.start('mediaUploadWorkflow', successOptions),
        );

        const failureHandle = await environment.client.workflow.start('mediaUploadWorkflow', {
          args: [failure.input],
          taskQueue: callerTaskQueue,
          workflowId: mediaUploadWorkflow.workflowIdFromArgs(failure.input),
        });
        await failure.publicationAck.promise;

        const failureStartAckIndex = events.indexOf(`start-ack:${failure.prepared.id}`);
        const failurePublishIndex = events.indexOf(`publish:${failure.prepared.id}`);
        assert.ok(failureStartAckIndex >= 0 && failureStartAckIndex < failurePublishIndex);
        assert.equal(
          events.filter((event) => event === `publish:${failure.prepared.id}`).length,
          1,
        );
        assert.equal(
          finalized.some(({ mediaId }) => mediaId === failure.input.mediaId),
          false,
        );

        const nightshadeFailureHandle = await environment.client.workflow.start(
          'mediaUploadWorkflow',
          {
            args: [nightshadeFailure.input],
            taskQueue: callerTaskQueue,
            workflowId: mediaUploadWorkflow.workflowIdFromArgs(nightshadeFailure.input),
          },
        );
        await assert.rejects(nightshadeFailureHandle.result(), WorkflowFailedError);
        assert.ok(events.includes(`hope:${nightshadeFailure.prepared.id}`));
        assert.equal(events.includes(`publish:${nightshadeFailure.prepared.id}`), false);
        assert.equal(
          finalized.some(({ mediaId }) => mediaId === nightshadeFailure.input.mediaId),
          false,
        );

        const cancelledHandle = await environment.client.workflow.start('mediaUploadWorkflow', {
          args: [cancelled.input],
          taskQueue: callerTaskQueue,
          workflowId: mediaUploadWorkflow.workflowIdFromArgs(cancelled.input),
        });
        await cancelled.publicationAck.promise;
        assert.equal(
          events.filter((event) => event === `publish:${cancelled.prepared.id}`).length,
          1,
        );
        await cancelledHandle.cancel();
        await assert.rejects(cancelledHandle.result());
        assert.equal(
          finalized.some(({ mediaId }) => mediaId === cancelled.input.mediaId),
          false,
        );

        await environment.client.workflow
          .getHandle(`mock-media-upload:${failure.prepared.id}`)
          .signal(MEDIA_UPLOAD_TEST_COMPLETE_SIGNAL);
        await assert.rejects(failureHandle.result(), WorkflowFailedError);
        assert.equal(
          finalized.some(({ mediaId }) => mediaId === failure.input.mediaId),
          false,
        );
      });
    } finally {
      nexusWorker.shutdown();
      await nexusWorkerRun;
      await nexusEndpoint.dispose();
    }

    assert.deepEqual(
      startInputs,
      [success, failure, nightshadeFailure, cancelled].map(({ prepared }) => ({
        ...prepared,
        maxBytes: 16_777_216,
        maxDimension: 8192,
      })),
    );
    assert.deepEqual(hopeInputs, [
      {
        id: success.prepared.id,
        hope: { algorithm: 'glaze', iterations: 450, intensity: 0.3 },
      },
      {
        id: nightshadeFailure.prepared.id,
        hope: { algorithm: 'glaze', iterations: 450, intensity: 0.3 },
      },
    ]);
    assert.deepEqual(activityCalls, [
      `prepare:${success.input.mediaId}`,
      `finalize:${success.input.mediaId}`,
      `prepare:${failure.input.mediaId}`,
      `prepare:${nightshadeFailure.input.mediaId}`,
      `prepare:${cancelled.input.mediaId}`,
    ]);
  },
);
