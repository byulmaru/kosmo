import type { WorkflowUpdateDefinition } from './client';

export const PROFILE_LIFECYCLE_WORKFLOW_TYPE = 'profileLifecycleWorkflow';
export const PROFILE_LIFECYCLE_UPDATE_NAME = 'profileLifecycleUpdate';

export type ProfileLifecycleInput = {
  readonly profileId: string;
};

export type ProfileLifecycleCommand =
  | { readonly kind: 'DELETE' }
  | { readonly kind: 'SUSPEND'; readonly reason: string | null }
  | { readonly kind: 'RESTORE' }
  // Re-announces the current state without a transition, for Profiles whose
  // transition happened before lifecycle federation existed.
  | { readonly kind: 'SYNC' };

export type ProfileLifecycleTransitionResult = {
  readonly kind: 'TRANSITIONED' | 'UNCHANGED' | 'CONFLICT' | 'NOT_FOUND';
};

/**
 * One Workflow per Profile serializes delete, suspend and restore so their
 * federation reaches remote servers in commit order. ALLOW_DUPLICATE lets a
 * finished lifecycle run start again for the next transition.
 */
export const profileLifecycleWorkflow: WorkflowUpdateDefinition<
  (input: ProfileLifecycleInput) => Promise<void>,
  ProfileLifecycleTransitionResult,
  [ProfileLifecycleCommand]
> = {
  workflow: PROFILE_LIFECYCLE_WORKFLOW_TYPE,
  update: PROFILE_LIFECYCLE_UPDATE_NAME,
  workflowIdFromArgs: ({ profileId }) => `profile-lifecycle:${profileId}`,
};
