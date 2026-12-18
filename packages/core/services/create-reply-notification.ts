import { db } from '../db';
import { materializeReplyNotificationIfEligible } from './quote-notification-coordination';
import type { NotificationEventCollector } from '../notification/events';

export const createReplyNotification = async (
  postId: string,
  eventCollector?: NotificationEventCollector,
): Promise<string[]> =>
  db.transaction(async (tx) => {
    const result = await materializeReplyNotificationIfEligible(tx, postId, eventCollector);
    return result?.notificationIds ?? [];
  });
