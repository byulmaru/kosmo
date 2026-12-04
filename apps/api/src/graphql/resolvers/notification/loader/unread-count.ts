import { db, Notifications } from '@kosmo/core/db';
import { and, count, inArray, isNull, or } from 'drizzle-orm';
import { visibleViewerNotificationWhere } from '../access/visibility';
import type { UserContext } from '@/context';

type UnreadNotificationCountRow = {
  profileId: string;
  count: number;
};

export const unreadNotificationCountByProfileIdLoader = (ctx: UserContext) =>
  ctx.loader<string, UnreadNotificationCountRow>({
    name: 'notification.unreadCountByProfileId',
    load: async (profileIds) => {
      const groups = await db
        .select({ profileId: Notifications.recipientProfileId, count: count() })
        .from(Notifications)
        .where(
          and(
            visibleViewerNotificationWhere({ ctx }),
            isNull(Notifications.readAt),
            or(
              isNull(Notifications.recipientProfileId),
              inArray(Notifications.recipientProfileId, profileIds),
            ),
          ),
        )
        .groupBy(Notifications.recipientProfileId);

      // The null group holds Account-scoped Operational Notifications, which every Profile feed shows.
      const accountCount = groups.find(({ profileId }) => profileId === null)?.count ?? 0;
      const profileCounts = new Map(groups.map((group) => [group.profileId, group.count]));

      return [...new Set(profileIds)].map((profileId) => ({
        profileId,
        count: (profileCounts.get(profileId) ?? 0) + accountCount,
      }));
    },
    key: (row) => row.profileId,
  });
