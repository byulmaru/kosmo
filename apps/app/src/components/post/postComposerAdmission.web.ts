export function createPostComposerAdmissionId(): string {
  return `${Date.now()}:${globalThis.crypto.randomUUID()}`;
}
