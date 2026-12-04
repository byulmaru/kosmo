import type { WorkflowDefinition } from './client';

export const PROFILE_SUSPENSION_EFFECTS_WORKFLOW_TYPE = 'profileSuspensionEffectsWorkflow';

export type ProfileSuspensionEffectsInput = {
  readonly profileId: string;
  readonly suspended: boolean;
  readonly updateId: string;
};

export const profileSuspensionEffectsWorkflow: WorkflowDefinition<
  (input: ProfileSuspensionEffectsInput) => Promise<void>
> = {
  workflow: PROFILE_SUSPENSION_EFFECTS_WORKFLOW_TYPE,
  workflowIdFromArgs: ({ updateId }) => `${PROFILE_SUSPENSION_EFFECTS_WORKFLOW_TYPE}:${updateId}`,
  timeoutMs: 5_000,
};
