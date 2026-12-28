import { and, eq, gt, isNull, lte, ne, notExists, or, sql } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import {
  AccountProfiles,
  Accounts,
  db,
  NotificationPreferences,
  Notifications,
  Profiles,
  PushInstallations,
  Sessions,
} from '../db';
import { AccountState, NotificationKind, ProfileState, SessionState } from '../enums';
import { KosmoError } from '../error';
import { sessionNotExpired } from '../session/credential';

export const invalidatePushInstallation = async (input: {
  readonly accountId: string;
  readonly id: string;
  readonly token: string;
}): Promise<void> => {
  try {
    await db
      .delete(PushInstallations)
      .where(
        and(
          eq(PushInstallations.accountId, input.accountId),
          eq(PushInstallations.id, input.id),
          eq(PushInstallations.token, input.token),
        ),
      );
  } catch (error) {
    if (error instanceof KosmoError) {
      throw error;
    }

    throw new Error('Push installation invalidate failed.');
  }
};

export const findEligiblePushInstallations = async ({
  notificationId,
}: {
  readonly notificationId: string;
}) => {
  const expiryCutoff = Temporal.Now.instant().subtract({ hours: 24 });

  const installationSelection = {
    accountId: PushInstallations.accountId,
    id: PushInstallations.id,
    notificationCreatedAt: Notifications.createdAt,
    platform: PushInstallations.platform,
    sessionId: PushInstallations.sessionId,
    token: PushInstallations.token,
  };

  const pushAllowed = notExists(
    db
      .select({ id: NotificationPreferences.id })
      .from(NotificationPreferences)
      .where(
        and(
          eq(NotificationPreferences.accountId, Notifications.recipientAccountId),
          sql`${NotificationPreferences.profileId} IS NOT DISTINCT FROM ${Notifications.recipientProfileId}`,
          eq(NotificationPreferences.kind, Notifications.kind),
          or(
            eq(NotificationPreferences.enabled, false),
            eq(NotificationPreferences.pushEnabled, false),
          ),
        ),
      ),
  );

  const profileNotifications = db
    .select(installationSelection)
    .from(Notifications)
    .innerJoin(Profiles, eq(Profiles.id, Notifications.recipientProfileId))
    .innerJoin(
      AccountProfiles,
      and(
        eq(AccountProfiles.accountId, Notifications.recipientAccountId),
        eq(AccountProfiles.profileId, Notifications.recipientProfileId),
      ),
    )
    .innerJoin(Accounts, eq(Accounts.id, Notifications.recipientAccountId))
    .innerJoin(PushInstallations, eq(PushInstallations.accountId, Notifications.recipientAccountId))
    .innerJoin(Sessions, eq(Sessions.id, PushInstallations.sessionId))
    .where(
      and(
        eq(Notifications.id, notificationId),
        ne(Notifications.kind, NotificationKind.OPERATIONAL),
        eq(Profiles.state, ProfileState.ACTIVE),
        eq(Accounts.state, AccountState.ACTIVE),
        eq(Sessions.state, SessionState.ACTIVE),
        sessionNotExpired(),
        lte(PushInstallations.registrationEpoch, Notifications.createdAt),
        gt(Notifications.createdAt, expiryCutoff),
        pushAllowed,
      ),
    );

  const operationalNotifications = db
    .select(installationSelection)
    .from(Notifications)
    .innerJoin(Accounts, eq(Accounts.id, Notifications.recipientAccountId))
    .innerJoin(PushInstallations, eq(PushInstallations.accountId, Notifications.recipientAccountId))
    .innerJoin(Sessions, eq(Sessions.id, PushInstallations.sessionId))
    .where(
      and(
        eq(Notifications.id, notificationId),
        eq(Notifications.kind, NotificationKind.OPERATIONAL),
        isNull(Notifications.recipientProfileId),
        eq(Accounts.state, AccountState.ACTIVE),
        eq(Sessions.state, SessionState.ACTIVE),
        sessionNotExpired(),
        lte(PushInstallations.registrationEpoch, Notifications.createdAt),
        gt(Notifications.createdAt, expiryCutoff),
        pushAllowed,
      ),
    );

  return unionAll(profileNotifications, operationalNotifications).orderBy(PushInstallations.id);
};
