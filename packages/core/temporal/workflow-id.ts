import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

// Gates the hashed Workflow ID for child starts computed inside Workflow code. Earlier histories
// recorded the plain ID, so replay must keep producing it until those executions are gone.
export const HASHED_WORKFLOW_ID_PATCH = 'hashed-remote-workflow-id-v1';

// Temporal Postgres stores workflow_id as varchar(255). URI and handle payloads have no upper
// bound, so they are always hashed instead of switching formats at a length threshold.
// The workflow sandbox forbids node:crypto, hence @noble/hashes.
export function hashedWorkflowId(prefix: string, payload: string): string {
  return `${prefix}:sha256:${bytesToHex(sha256(new TextEncoder().encode(payload)))}`;
}

// Only for replaying child starts recorded before HASHED_WORKFLOW_ID_PATCH. Do not use for new starts.
export function legacyPlainWorkflowId(prefix: string, payload: string): string {
  return `${prefix}:${payload}`;
}
