import assert from 'node:assert/strict';
import test from 'node:test';
import { WithStartWorkflowOperation } from '@temporalio/client';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';

const workflowsPath = new URL('./workflows/index.ts', import.meta.url).pathname;
const postId = '01950000-0000-7000-8000-000000000011';
const profileId = '01950000-0000-7000-8000-000000000012';
const accountId = '01950000-0000-7000-8000-000000000013';
const priorContentId = '01950000-0000-7000-8000-000000000014';
const newContentId = '01950000-0000-7000-8000-000000000015';
const mentionProfileId = '01950000-0000-7000-8000-000000000016';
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

test('Post edit는 이전 revision과 이전 Mention 대상을 담아 updated 결과를 반환한다', async (t) => {
  const environment = await TestWorkflowEnvironment.createLocal({
    server: { executable: { type: 'cached-download', version: 'v1.8.2' } },
  });
  t.after(() => environment.teardown());
  const taskQueue = `post-edit-success-${process.pid}`;
  const worker = await Worker.create({
    connection: environment.nativeConnection,
    taskQueue,
    workflowsPath,
    activities: {
      reservePostIdActivity: async () => newContentId,
      editPostTransitionActivity: async () => ({
        ok: true,
        result: {
          status: 'updated',
          contentId: newContentId,
          previous: { contentId: priorContentId, mentionProfileIds: [mentionProfileId] },
        },
      }),
    },
  });
  await worker.runUntil(async () => {
    const operation = new WithStartWorkflowOperation('postEditWorkflow', {
      taskQueue,
      workflowId: `post-edit:${input.editId}`,
      workflowIdConflictPolicy: 'USE_EXISTING',
      args: [input],
    });
    assert.deepEqual(
      await environment.client.workflow.executeUpdateWithStart('editPost', {
        updateId: 'edit',
        startWorkflowOperation: operation,
      }),
      {
        ok: true,
        result: {
          postId,
          status: 'updated',
          contentId: newContentId,
          previous: { contentId: priorContentId, mentionProfileIds: [mentionProfileId] },
        },
      },
    );
    await (await operation.workflowHandle()).result();
  });
});
