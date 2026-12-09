import assert from 'node:assert/strict';
import test from 'node:test';
import { ApplicationFailure } from '@temporalio/activity';
import { WithStartWorkflowOperation } from '@temporalio/client';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import type { TestContext } from 'node:test';
import type { PostEditResult, PostTransitionOutcome } from '@kosmo/core/temporal/post';

const workflowsPath = new URL('./workflows/index.ts', import.meta.url).pathname;
const postId = '01950000-0000-7000-8000-000000000011';
const profileId = '01950000-0000-7000-8000-000000000012';
const accountId = '01950000-0000-7000-8000-000000000013';
const priorContentId = '01950000-0000-7000-8000-000000000014';
const newContentId = '01950000-0000-7000-8000-000000000015';
const input = {
  accountId,
  actorProfileId: profileId,
  bodyText: 'edited body',
  contentWarning: null,
  editId: 'post-edit-workflow-test',
  mediaIds: [],
  mentions: [],
  postId,
  sensitiveMedia: false,
};
const updatedOutcome = {
  ok: true,
  result: {
    status: 'updated',
    contentId: newContentId,
  },
};

type EffectCalls = {
  linkPreview: unknown[];
  edited: unknown[];
  homeRemoval: unknown[];
  update: unknown[];
};

const effectCalls = (): EffectCalls => ({
  linkPreview: [],
  edited: [],
  homeRemoval: [],
  update: [],
});

const effectActivities = (calls: EffectCalls) => ({
  collectPostLinkPreviewActivity: async (args: unknown) => {
    calls.linkPreview.push(args);
  },
  createPostEditedNotificationsActivity: async (args: unknown) => {
    calls.edited.push(args);
  },
  removeIneligibleHomeTimelinePostActivity: async (args: unknown) => {
    calls.homeRemoval.push(args);
  },
  sendLocalPostUpdateActivity: async (args: unknown) => {
    calls.update.push(args);
  },
});

const runPostEdit = async (
  t: TestContext,
  {
    activities,
    editId = input.editId,
    afterWorkflow,
    extraInput = {},
  }: {
    readonly activities: Record<string, (...args: never[]) => unknown>;
    readonly editId?: string;
    readonly afterWorkflow?: (client: TestWorkflowEnvironment['client']) => Promise<void>;
    readonly extraInput?: Record<string, unknown>;
  },
) => {
  const environment = await TestWorkflowEnvironment.createLocal({
    server: { executable: { type: 'cached-download', version: 'v1.8.2' } },
  });
  t.after(() => environment.teardown());
  const taskQueue = `post-edit-${editId}-${process.pid}`;
  const worker = await Worker.create({
    activities: { reserveIdActivity: async () => newContentId, ...activities },
    connection: environment.nativeConnection,
    taskQueue,
    workflowsPath,
  });
  return worker.runUntil(async () => {
    const operation = new WithStartWorkflowOperation('postEditWorkflow', {
      args: [{ ...input, ...extraInput, editId }],
      taskQueue,
      workflowId: `post-edit:${editId}`,
      workflowIdConflictPolicy: 'USE_EXISTING',
    });
    const outcome = (await environment.client.workflow.executeUpdateWithStart('editPost', {
      startWorkflowOperation: operation,
      updateId: 'edit',
    })) as PostTransitionOutcome<PostEditResult>;
    const handle = await operation.workflowHandle();
    const workflowError = await handle.result().then(
      () => undefined,
      (error: unknown) => error,
    );
    await afterWorkflow?.(environment.client);
    return { outcome, workflowError };
  });
};

test('Post edit updated는 revision 기준 link preview와 edited 알림, Update 전파, Home 정리를 시작한다', async (t) => {
  const calls = effectCalls();
  const { outcome, workflowError } = await runPostEdit(t, {
    activities: {
      ...effectActivities(calls),
      editPostTransitionActivity: async () => updatedOutcome,
    },
    afterWorkflow: async (client) => {
      await client.workflow.getHandle(`post-link-preview:${postId}:${newContentId}`).result();
    },
    editId: 'post-edit-workflow-success',
  });
  assert.equal(workflowError, undefined);
  assert.deepEqual(outcome, {
    ok: true,
    result: {
      postId,
      status: 'updated',
      contentId: newContentId,
    },
  });
  assert.deepEqual(calls.edited, [{ accountId: input.accountId, contentId: newContentId }]);
  assert.deepEqual(calls.update, [{ contentId: newContentId, postId }]);
  assert.deepEqual(calls.homeRemoval, [{ postId }]);
  assert.deepEqual(calls.linkPreview, [{ contentId: newContentId, postId }]);
});

test('Post edit는 새 Media 입력을 편집 activity에 그대로 전달한다', async (t) => {
  const newMediaId = '01950000-0000-7000-8000-000000000016';
  const received: unknown[] = [];
  const { outcome, workflowError } = await runPostEdit(t, {
    activities: {
      ...effectActivities(effectCalls()),
      editPostTransitionActivity: async (args: unknown) => {
        received.push(args);
        return updatedOutcome;
      },
    },
    editId: 'post-edit-workflow-new-media',
    extraInput: {
      mediaIds: [newMediaId],
      newMedia: [{ altText: '설명', mediaId: newMediaId }],
    },
  });
  assert.equal(workflowError, undefined);
  assert.equal(outcome.ok, true);
  assert.equal(received.length, 1);
  assert.deepEqual((received[0] as { newMedia?: unknown }).newMedia, [
    { altText: '설명', mediaId: newMediaId },
  ]);
});

test('Post edit unchanged는 새 revision이 없으므로 effects와 link preview를 시작하지 않는다', async (t) => {
  const calls = effectCalls();
  const { outcome, workflowError } = await runPostEdit(t, {
    activities: {
      ...effectActivities(calls),
      editPostTransitionActivity: async () => ({
        ok: true,
        result: {
          status: 'unchanged',
          contentId: priorContentId,
        },
      }),
    },
    editId: 'post-edit-workflow-unchanged',
  });
  assert.equal(workflowError, undefined);
  assert.deepEqual(outcome, {
    ok: true,
    result: {
      postId,
      status: 'unchanged',
      contentId: priorContentId,
    },
  });
  assert.deepEqual(calls, effectCalls());
});

test('Post edit 실패 결과는 effects를 시작하지 않는다', async (t) => {
  const calls = effectCalls();
  const { outcome, workflowError } = await runPostEdit(t, {
    activities: {
      ...effectActivities(calls),
      editPostTransitionActivity: async () => ({
        ok: false,
        error: { code: 'PERMISSION_DENIED', message: 'denied' },
      }),
    },
    editId: 'post-edit-workflow-denied',
  });
  assert.equal(workflowError, undefined);
  assert.deepEqual(outcome, {
    ok: false,
    error: { code: 'PERMISSION_DENIED', message: 'denied' },
  });
  assert.deepEqual(calls, effectCalls());
});

test('Post edit effect 실패는 Workflow 실패로 드러나되 다른 effect 호출을 막지 않는다', async (t) => {
  const calls = effectCalls();
  const { outcome, workflowError } = await runPostEdit(t, {
    activities: {
      ...effectActivities(calls),
      createPostEditedNotificationsActivity: async () => {
        throw ApplicationFailure.nonRetryable('edited effect failed');
      },
      editPostTransitionActivity: async () => updatedOutcome,
    },
    editId: 'post-edit-workflow-effect-failure',
  });
  assert.equal(outcome.ok, true);
  assert.notEqual(workflowError, undefined);
  assert.equal(calls.update.length, 1);
});
