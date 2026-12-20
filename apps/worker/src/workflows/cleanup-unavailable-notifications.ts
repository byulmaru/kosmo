import { proxyActivities } from '@temporalio/workflow';
import type * as activities from '../activities';

const { cleanupUnavailableNotificationsActivity } = proxyActivities<typeof activities>({
  scheduleToCloseTimeout: '5 minutes',
  startToCloseTimeout: '30 seconds',
});

export async function notificationCleanupWorkflow(): Promise<void> {
  await cleanupUnavailableNotificationsActivity();
}
