import assert from 'node:assert/strict';
import test from 'node:test';
import { WithStartWorkflowOperation } from '@temporalio/client';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';

const workflowsPath = new URL('./workflows/index.ts', import.meta.url).pathname;
const postId = '01950000-0000-7000-8000-000000000011';
const profileId = '01950000-0000-7000-8000-000000000012';
const accountId = '01950000-0000-7000-8000-000000000013';
const baseContentId = '01950000-0000-7000-8000-000000000014';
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

test('Post edit는 base revision과 이전 Mention 대상을 담아 updated 결과를 반환한다', async (t) => {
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
      readPostEditBaseActivity: async () => ({
        ok: true,
        result: { contentId: baseContentId, mentionProfileIds: [mentionProfileId] },
      }),
      editPostTransitionActivity: async () => ({
        ok: true,
        result: { status: 'updated', contentId: newContentId },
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
          previousContentId: baseContentId,
          contentId: newContentId,
          previousMentionProfileIds: [mentionProfileId],
        },
      },
    );
    await (await operation.workflowHandle()).result();
  });
});

test('Post edit는 raced 후 base를 다시 읽어 같은 contentId로 재시도한다', async (t) => {
  const environment = await TestWorkflowEnvironment.createLocal({
    server: { executable: { type: 'cached-download', version: 'v1.8.2' } },
  });
  t.after(() => environment.teardown());
  const taskQueue = `post-edit-raced-${process.pid}`;
  let reserved = 0;
  const expectedIds: string[] = [];
  const writtenContentIds: string[] = [];
  let currentBase = baseContentId;
  const worker = await Worker.create({
    connection: environment.nativeConnection,
    taskQueue,
    workflowsPath,
    activities: {
      reservePostIdActivity: async () => {
        reserved += 1;
        return newContentId;
      },
      readPostEditBaseActivity: async () => ({
        ok: true,
        result: { contentId: currentBase, mentionProfileIds: [] },
      }),
      editPostTransitionActivity: async (write: {
        contentId: string;
        expectedContentId: string;
      }) => {
        expectedIds.push(write.expectedContentId);
        writtenContentIds.push(write.contentId);
        if (expectedIds.length === 1) {
          // A concurrent edit landed between the read and the write.
          currentBase = mentionProfileId;
          return { ok: true, result: { status: 'raced', contentId: write.expectedContentId } };
        }
        return { ok: true, result: { status: 'updated', contentId: newContentId } };
      },
    },
  });
  await worker.runUntil(async () => {
    const operation = new WithStartWorkflowOperation('postEditWorkflow', {
      taskQueue,
      workflowId: `post-edit:${input.editId}:raced`,
      workflowIdConflictPolicy: 'USE_EXISTING',
      args: [input],
    });
    const result: { ok: boolean } = await environment.client.workflow.executeUpdateWithStart(
      'editPost',
      {
        updateId: 'edit',
        startWorkflowOperation: operation,
      },
    );
    assert.equal(result.ok, true);
    assert.equal(reserved, 1);
    assert.deepEqual(expectedIds, [baseContentId, mentionProfileId]);
    assert.deepEqual(writtenContentIds, [newContentId, newContentId]);
    await (await operation.workflowHandle()).result();
  });
});
