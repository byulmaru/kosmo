import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { remoteProfileLookupWorkflow } from './remote-profile';
import { hashedWorkflowId, legacyPlainWorkflowId } from './workflow-id';

const longLookupInput = {
  actorUri: 'https://hackers.pub/ap/actors/01959320-e9b1-7535-b3b6-a5347a5765b5',
  contextOrigin: 'https://kos.moe',
  receipt: {
    activityUri:
      'https://hackers.pub/ap/likes/01959320-e9b1-7535-b3b6-a5347a5765b5/01a23542-ce97-733e-bbb4-12dc8460eea2/%E2%9D%A4%EF%B8%8F',
    receivedAt: '2026-12-03T11:45:27.498Z',
  },
};

const sha256Hex = (payload: string): string =>
  createHash('sha256').update(payload, 'utf8').digest('hex');

test('hashedWorkflowId hashes even a short payload with the SHA-256 of the payload', () => {
  assert.equal(hashedWorkflowId('prefix', '["short"]'), `prefix:sha256:${sha256Hex('["short"]')}`);
});

test('hashedWorkflowId output is the same length regardless of payload size', () => {
  const short = hashedWorkflowId('prefix', 'a');
  const long = hashedWorkflowId('prefix', 'b'.repeat(10_000));

  assert.equal(short.length, long.length);
  assert.equal(long, `prefix:sha256:${sha256Hex('b'.repeat(10_000))}`);
});

test('legacyPlainWorkflowId keeps the pre-patch plain format', () => {
  assert.equal(legacyPlainWorkflowId('prefix', '["short"]'), 'prefix:["short"]');
});

test('remote profile lookup Workflow ID is hashed for a short actor input', () => {
  const input = {
    actorUri: 'https://hackers.pub/ap/actors/01959320-e9b1-7535-b3b6-a5347a5765b5',
    contextOrigin: 'https://kos.moe',
  };
  const payload = JSON.stringify([
    input.actorUri,
    'configured-local',
    input.contextOrigin,
    'without-receipt',
  ]);

  assert.equal(
    remoteProfileLookupWorkflow.workflowIdFromArgs(input),
    `remoteProfileLookupWorkflow:sha256:${sha256Hex(payload)}`,
  );
});

test('remote profile lookup Workflow ID is stable for the same input', () => {
  assert.equal(
    remoteProfileLookupWorkflow.workflowIdFromArgs(longLookupInput),
    remoteProfileLookupWorkflow.workflowIdFromArgs({
      ...longLookupInput,
      receipt: { ...longLookupInput.receipt },
    }),
  );
});

test('remote profile lookup Workflow ID differs when the input differs', () => {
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

test('remote profile lookup Workflow ID hashes the hackers.pub Like whose plain ID is 259 characters', () => {
  const payload = JSON.stringify([
    longLookupInput.actorUri,
    'configured-local',
    longLookupInput.contextOrigin,
    longLookupInput.receipt.activityUri,
  ]);
  const plain = `remoteProfileLookupWorkflow:${payload}`;
  const id = remoteProfileLookupWorkflow.workflowIdFromArgs(longLookupInput);

  assert.equal(plain.length, 259);
  assert.equal(id, `remoteProfileLookupWorkflow:sha256:${sha256Hex(payload)}`);
  assert.ok(id.length <= 255);
});

test('remote profile lookup Workflow ID stays within the varchar(255) limit for a padded activity URI', () => {
  const id = remoteProfileLookupWorkflow.workflowIdFromArgs({
    ...longLookupInput,
    receipt: {
      ...longLookupInput.receipt,
      activityUri: `${longLookupInput.receipt.activityUri}${'/padding'.repeat(20)}`,
    },
  });

  assert.ok(id.length <= 255);
  assert.ok(id.startsWith('remoteProfileLookupWorkflow:sha256:'));
});
