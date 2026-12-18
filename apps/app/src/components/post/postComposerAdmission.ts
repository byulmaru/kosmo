import { randomUUID } from 'expo-crypto';

export function createPostComposerAdmissionId(): string {
  return `${Date.now()}:${randomUUID()}`;
}
