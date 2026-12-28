import {
  and,
  arrayContains,
  eq,
  exists,
  gt,
  inArray,
  isNull,
  ne,
  not,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import {
  AccountProfiles,
  HashtagMuteRules,
  NotificationPreferences,
  Notifications,
  ProfileBlocks,
  ProfileHashtags,
  ProfileMutes,
} from '../db';
import { HashtagMuteScope, NotificationKind } from '../enums';
import { profileBlockPairWhere } from '../visibility/profile-block';
import type { DatabaseHandle } from '../db';
import type { NotificationEventCollector } from '../notification/events';

type MaterializeNotificationInput = {
  readonly actorAccountId: string | null;
  readonly fallbackFrom?: NotificationKind;
  readonly kind: NotificationKind;
  readonly recipientProfileId: string;
  readonly relatedProfileId: string;
  readonly sourceId: string;
};

const postNotificationKinds: readonly NotificationKind[] = [
  NotificationKind.REPLY,
  NotificationKind.MENTION,
  NotificationKind.QUOTE,
];

export const materializeNotification = async (
  database: DatabaseHandle,
  {
    actorAccountId,
    fallbackFrom,
    kind,
    recipientProfileId,
    relatedProfileId,
    sourceId,
  }: MaterializeNotificationInput,
  eventCollector?: NotificationEventCollector,
): Promise<string[]> => {
  if (await isNotificationSuppressed(database, recipientProfileId, relatedProfileId)) {
    return [];
  }

  const turnedOff = (preferenceKind: NotificationKind) =>
    exists(
      database
        .select({ id: NotificationPreferences.id })
        .from(NotificationPreferences)
        .where(
          and(
            eq(NotificationPreferences.accountId, AccountProfiles.accountId),
            eq(NotificationPreferences.profileId, AccountProfiles.profileId),
            eq(NotificationPreferences.kind, preferenceKind),
            eq(NotificationPreferences.enabled, false),
          ),
        ),
    );

  const recipientAccountIds = await database
    .select({ id: AccountProfiles.accountId })
    .from(AccountProfiles)
    .where(
      and(
        eq(AccountProfiles.profileId, recipientProfileId),
        actorAccountId === null ? undefined : ne(AccountProfiles.accountId, actorAccountId),
        not(turnedOff(kind)),
        fallbackFrom === undefined ? undefined : turnedOff(fallbackFrom),
        postNotificationKinds.includes(kind)
          ? notExists(
              database
                .select({ id: Notifications.id })
                .from(Notifications)
                .where(
                  and(
                    eq(Notifications.recipientAccountId, AccountProfiles.accountId),
                    eq(Notifications.recipientProfileId, AccountProfiles.profileId),
                    eq(Notifications.sourceId, sourceId),
                    ne(Notifications.kind, kind),
                    inArray(Notifications.kind, postNotificationKinds),
                  ),
                ),
            )
          : undefined,
      ),
    )
    .orderBy(AccountProfiles.accountId)
    .then((rows) => rows.map(({ id }) => id));

  if (recipientAccountIds.length === 0) {
    return [];
  }

  const inserted = await database
    .insert(Notifications)
    .values(
      recipientAccountIds.map((recipientAccountId) => ({
        data: {},
        kind,
        recipientAccountId,
        recipientProfileId,
        sourceId,
      })),
    )
    .onConflictDoNothing()
    .returning({
      notificationId: Notifications.id,
      recipientAccountId: Notifications.recipientAccountId,
      recipientProfileId: Notifications.recipientProfileId,
    });

  eventCollector?.push(...inserted);

  return database
    .select({ id: Notifications.id })
    .from(Notifications)
    .where(
      and(
        eq(Notifications.kind, kind),
        eq(Notifications.recipientProfileId, recipientProfileId),
        eq(Notifications.sourceId, sourceId),
        inArray(Notifications.recipientAccountId, recipientAccountIds),
      ),
    )
    .orderBy(Notifications.recipientAccountId, Notifications.id)
    .then((rows) => rows.map(({ id }) => id));
};

export const isNotificationSuppressed = async (
  database: DatabaseHandle,
  recipientProfileId: string,
  relatedProfileId: string,
): Promise<boolean> => {
  const [result] = await database.execute<{ suppressed: boolean }>(sql`
    SELECT ${or(
      exists(
        database
          .select({ id: ProfileBlocks.id })
          .from(ProfileBlocks)
          .where(profileBlockPairWhere(recipientProfileId, relatedProfileId)),
      ),
      exists(
        database
          .select({ id: ProfileMutes.id })
          .from(ProfileMutes)
          .where(
            and(
              eq(ProfileMutes.ownerProfileId, recipientProfileId),
              eq(ProfileMutes.targetProfileId, relatedProfileId),
              or(
                isNull(ProfileMutes.expiresAt),
                gt(ProfileMutes.expiresAt, sql`CURRENT_TIMESTAMP`),
              ),
            ),
          ),
      ),
      exists(
        database
          .select({ id: HashtagMuteRules.id })
          .from(HashtagMuteRules)
          .innerJoin(
            ProfileHashtags,
            eq(HashtagMuteRules.targetHashtagId, ProfileHashtags.hashtagId),
          )
          .where(
            and(
              eq(HashtagMuteRules.ownerProfileId, recipientProfileId),
              eq(ProfileHashtags.profileId, relatedProfileId),
              arrayContains(HashtagMuteRules.scopes, [HashtagMuteScope.NOTIFICATION]),
              or(
                isNull(HashtagMuteRules.expiresAt),
                gt(HashtagMuteRules.expiresAt, sql`CURRENT_TIMESTAMP`),
              ),
            ),
          ),
      ),
    )} AS suppressed
  `);

  return Boolean(result?.suppressed);
};
