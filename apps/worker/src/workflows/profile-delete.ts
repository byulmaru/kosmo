import { proxyActivities } from '@temporalio/workflow';
import { workflowActivityOptions } from './activity-options';
import { settleEffects } from './settle-effects';
import type { ProfileDeleteEffectsInput } from '@kosmo/core/temporal/workflows';
import type * as activities from '../activities';

const { sendLocalProfileDeleteActivity } =
  proxyActivities<typeof activities>(workflowActivityOptions);

export async function profileDeleteEffectsWorkflow({
  deleteId,
  profileId,
}: ProfileDeleteEffectsInput): Promise<void> {
  await settleEffects([sendLocalProfileDeleteActivity({ deleteId, profileId })]);
}
