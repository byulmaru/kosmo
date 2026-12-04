import assert from 'node:assert/strict';
import test from 'node:test';
import { linkPreviewCollectionWorkflowDefinition } from './workflows/link-preview';

const postId = '01950000-0000-7000-8000-000000000021';
const contentId = '01950000-0000-7000-8000-000000000022';

test('Link preview 수집 Workflow ID는 contentId가 없으면 Post 단위로 유지한다', () => {
  assert.equal(
    linkPreviewCollectionWorkflowDefinition.workflowIdFromArgs({ postId }),
    `post-link-preview:${postId}`,
  );
});

test('Link preview 수집 Workflow ID는 contentId가 있으면 revision마다 분리한다', () => {
  assert.equal(
    linkPreviewCollectionWorkflowDefinition.workflowIdFromArgs({ contentId, postId }),
    `post-link-preview:${postId}:${contentId}`,
  );
});
