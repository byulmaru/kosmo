import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

export function hashedWorkflowId(prefix: string, payload: string): string {
  return `${prefix}:sha256:${bytesToHex(sha256(new TextEncoder().encode(payload)))}`;
}
