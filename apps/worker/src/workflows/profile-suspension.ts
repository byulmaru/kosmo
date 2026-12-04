import { proxyActivities } from '@temporalio/workflow';
import { workflowActivityOptions } from './activity-options';
import { settleEffects } from './settle-effects';
import type { ProfileSuspensionEffectsInput } from '@kosmo/core/temporal/workflows';
import type * as activities from '../activities';

const { sendLocalProfileSuspensionUpdateActivity } =
  proxyActivities<typeof activities>(workflowActivityOptions);

export async function profileSuspensionEffectsWorkflow(
  input: ProfileSuspensionEffectsInput,
): Promise<void> {
  await settleEffects([sendLocalProfileSuspensionUpdateActivity(input)]);
}
