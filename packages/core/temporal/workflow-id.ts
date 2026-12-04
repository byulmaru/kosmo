import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

export const MAX_BOUNDED_WORKFLOW_ID_LENGTH = 128;

// Temporal Postgres stores workflow_id as varchar(255), and the workflow sandbox forbids node:crypto.
export function boundedWorkflowId(prefix: string, payload: string): string {
  const plain = `${prefix}:${payload}`;
  if (plain.length <= MAX_BOUNDED_WORKFLOW_ID_LENGTH) {
    return plain;
  }

  const digest = bytesToHex(sha256(new TextEncoder().encode(payload)));
  return `${prefix}:sha256:${digest}`;
}
