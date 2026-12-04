import type { WorkflowDefinition } from './client';

export const PROFILE_DELETE_EFFECTS_WORKFLOW_TYPE = 'profileDeleteEffectsWorkflow';

export type ProfileDeleteEffectsInput = {
  readonly deleteId: string;
  readonly profileId: string;
};

export const profileDeleteEffectsWorkflow: WorkflowDefinition<
  (input: ProfileDeleteEffectsInput) => Promise<void>
> = {
  workflow: PROFILE_DELETE_EFFECTS_WORKFLOW_TYPE,
  workflowIdFromArgs: ({ deleteId }) => `${PROFILE_DELETE_EFFECTS_WORKFLOW_TYPE}:${deleteId}`,
  timeoutMs: 5_000,
};
