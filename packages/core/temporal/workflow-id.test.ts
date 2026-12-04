import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { remoteProfileLookupWorkflow } from './remote-profile';
import { boundedWorkflowId, MAX_WORKFLOW_ID_LENGTH } from './workflow-id';

const longLookupInput = {
  actorUri: 'https://hackers.pub/ap/actors/01959320-e9b1-7535-b3b6-a5347a5765b5',
  contextOrigin: 'https://kos.moe',
  receipt: {
    activityUri:
      'https://hackers.pub/ap/likes/01959320-e9b1-7535-b3b6-a5347a5765b5/01a23542-ce97-733e-bbb4-12dc8460eea2/%E2%9D%A4%EF%B8%8F',
    receivedAt: '2026-12-03T11:45:27.498Z',
  },
};

test('boundedWorkflowId returns the plain ID when it fits the limit', () => {
  assert.equal(boundedWorkflowId('prefix', '["short"]'), 'prefix:["short"]');
});

test('boundedWorkflowId keeps a payload whose plain ID is exactly at the limit', () => {
  const prefix = 'prefix';
  const payload = 'x'.repeat(MAX_WORKFLOW_ID_LENGTH - prefix.length - 1);
  const id = boundedWorkflowId(prefix, payload);

  assert.equal(id, `${prefix}:${payload}`);
  assert.equal(id.length, MAX_WORKFLOW_ID_LENGTH);
});

test('boundedWorkflowId hashes an over-limit payload with the SHA-256 of the payload', () => {
  const prefix = 'prefix';
  const payload = 'y'.repeat(MAX_WORKFLOW_ID_LENGTH);
  const digest = createHash('sha256').update(payload, 'utf8').digest('hex');

  assert.equal(boundedWorkflowId(prefix, payload), `${prefix}:sha256:${digest}`);
});

test('remote profile lookup Workflow ID stays bounded for a long Like receipt', () => {
  const id = remoteProfileLookupWorkflow.workflowIdFromArgs(longLookupInput);

  assert.ok(id.length <= MAX_WORKFLOW_ID_LENGTH);
  assert.ok(id.startsWith('remoteProfileLookupWorkflow:sha256:'));
});

test('remote profile lookup Workflow ID is stable for the same long input', () => {
  assert.equal(
    remoteProfileLookupWorkflow.workflowIdFromArgs(longLookupInput),
    remoteProfileLookupWorkflow.workflowIdFromArgs({
      ...longLookupInput,
      receipt: { ...longLookupInput.receipt },
    }),
  );
});

test('remote profile lookup Workflow ID differs when a long input differs', () => {
  const id = remoteProfileLookupWorkflow.workflowIdFromArgs(longLookupInput);

  assert.notEqual(
    remoteProfileLookupWorkflow.workflowIdFromArgs({
      ...longLookupInput,
      receipt: {
        ...longLookupInput.receipt,
        activityUri: `${longLookupInput.receipt.activityUri}x`,
      },
    }),
    id,
  );
  assert.notEqual(
    remoteProfileLookupWorkflow.workflowIdFromArgs({
      ...longLookupInput,
      actorUri: `${longLookupInput.actorUri}x`,
    }),
    id,
  );
});

test('boundedWorkflowId hashes a payload one character over the limit', () => {
  const prefix = 'prefix';
  const payload = 'z'.repeat(MAX_WORKFLOW_ID_LENGTH - prefix.length);
  const digest = createHash('sha256').update(payload, 'utf8').digest('hex');

  assert.equal(boundedWorkflowId(prefix, payload), `${prefix}:sha256:${digest}`);
});

test('remote profile lookup Workflow ID keeps the plain format for a short input', () => {
  const input = {
    actorUri: 'https://hackers.pub/ap/actors/01959320-e9b1-7535-b3b6-a5347a5765b5',
    contextOrigin: 'https://kos.moe',
  };

  assert.equal(
    remoteProfileLookupWorkflow.workflowIdFromArgs(input),
    `remoteProfileLookupWorkflow:${JSON.stringify([
      input.actorUri,
      'configured-local',
      input.contextOrigin,
      'without-receipt',
    ])}`,
  );
});

test('remote profile lookup Workflow ID hashes the hackers.pub Like whose plain ID is 259 characters', () => {
  const payload = JSON.stringify([
    longLookupInput.actorUri,
    'configured-local',
    longLookupInput.contextOrigin,
    longLookupInput.receipt.activityUri,
  ]);
  const plain = `remoteProfileLookupWorkflow:${payload}`;
  const digest = createHash('sha256').update(payload, 'utf8').digest('hex');
  const id = remoteProfileLookupWorkflow.workflowIdFromArgs(longLookupInput);

  assert.equal(plain.length, 259);
  assert.equal(id, `remoteProfileLookupWorkflow:sha256:${digest}`);
  assert.ok(id.length <= MAX_WORKFLOW_ID_LENGTH);
});

test('remote profile lookup Workflow ID stays bounded when the activity URI path is padded further', () => {
  const id = remoteProfileLookupWorkflow.workflowIdFromArgs({
    ...longLookupInput,
    receipt: {
      ...longLookupInput.receipt,
      activityUri: `${longLookupInput.receipt.activityUri}${'/padding'.repeat(20)}`,
    },
  });

  assert.ok(id.length <= MAX_WORKFLOW_ID_LENGTH);
  assert.ok(id.startsWith('remoteProfileLookupWorkflow:sha256:'));
});
