import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

export const MAX_WORKFLOW_ID_LENGTH = 255;

// Temporal Postgres stores workflow_id as varchar(255). IDs at or under the limit keep the plain
// format so in-flight dedup and replay of already-recorded child Workflow IDs are unchanged.
// The workflow sandbox forbids node:crypto, hence @noble/hashes.
export function boundedWorkflowId(prefix: string, payload: string): string {
  const plain = `${prefix}:${payload}`;
  if (plain.length <= MAX_WORKFLOW_ID_LENGTH) {
    return plain;
  }

  const digest = bytesToHex(sha256(new TextEncoder().encode(payload)));
  return `${prefix}:sha256:${digest}`;
}
