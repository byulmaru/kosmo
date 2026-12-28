import { db, NotificationPreferences } from '@kosmo/core/db';
import { NotificationKind } from '@kosmo/core/enums';
import { and, eq, isNull } from 'drizzle-orm';

type StoredPreference = Pick<
  typeof NotificationPreferences.$inferSelect,
  'enabled' | 'kind' | 'pushEnabled'
>;

export const toNotificationPreference = ({ enabled, kind, pushEnabled }: StoredPreference) => ({
  enabled,
  kind,
  pushEnabled: kind === NotificationKind.POST_EDITED ? null : pushEnabled,
});

export const readNotificationPreferences = async (accountId: string, profileId: string | null) => {
  const stored = await db
    .select({
      enabled: NotificationPreferences.enabled,
      kind: NotificationPreferences.kind,
      pushEnabled: NotificationPreferences.pushEnabled,
    })
    .from(NotificationPreferences)
    .where(
      and(
        eq(NotificationPreferences.accountId, accountId),
        profileId === null
          ? isNull(NotificationPreferences.profileId)
          : eq(NotificationPreferences.profileId, profileId),
      ),
    );

  return Object.values(NotificationKind)
    .filter((kind) => (kind === NotificationKind.OPERATIONAL) === (profileId === null))
    .map((kind) =>
      toNotificationPreference(
        stored.find((preference) => preference.kind === kind) ?? {
          enabled: true,
          kind,
          pushEnabled: true,
        },
      ),
    );
};
