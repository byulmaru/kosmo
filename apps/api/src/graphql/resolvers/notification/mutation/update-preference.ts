import { db, firstOrThrow, NotificationPreferences } from '@kosmo/core/db';
import { NotificationKind } from '@kosmo/core/enums';
import { ValidationError } from '@kosmo/core/error';
import { sql } from 'drizzle-orm';
import { builder } from '@/graphql/builder';
import { Profile } from '@/graphql/resolvers/profile/ref';
import { requireProfileNotificationMembership } from '../access/membership';
import { toNotificationPreference } from '../preference';
import { NotificationPreference } from '../preference-ref';

builder.mutationField('updateNotificationPreference', (t) =>
  t.withAuth({ login: true }).fieldWithInput({
    type: builder.simpleObject('UpdateNotificationPreferencePayload', {
      fields: (field) => ({
        notificationPreference: field.field({ type: NotificationPreference }),
      }),
    }),
    input: {
      enabled: t.input.boolean({ required: false }),
      kind: t.input.field({ type: NotificationKind }),
      profileId: t.input.globalID({ for: Profile, required: false }),
      pushEnabled: t.input.boolean({ required: false }),
    },
    resolve: async (_, { input }, ctx) => {
      const enabled = input.enabled ?? undefined;
      const pushEnabled = input.pushEnabled ?? undefined;
      const profileId = input.profileId?.id ?? null;
      const operational = input.kind === NotificationKind.OPERATIONAL;

      if (operational !== (profileId === null)) {
        throw new ValidationError('Only Operational notifications omit the Profile', {
          field: 'profileId',
        });
      }
      if (operational && enabled !== undefined) {
        throw new ValidationError('Operational notifications cannot be turned off', {
          field: 'enabled',
        });
      }
      if (input.kind === NotificationKind.POST_EDITED && pushEnabled !== undefined) {
        throw new ValidationError('Post Edited notifications have no push', {
          field: 'pushEnabled',
        });
      }
      if (enabled === undefined && pushEnabled === undefined) {
        throw new ValidationError('A preference value is required', { field: 'enabled' });
      }
      if (profileId !== null) {
        await requireProfileNotificationMembership(ctx, profileId);
      }

      const changes = { enabled, pushEnabled };
      const preference = await db
        .insert(NotificationPreferences)
        .values({
          accountId: ctx.session.accountId,
          kind: input.kind,
          profileId,
          ...changes,
        })
        .onConflictDoUpdate({
          target: [
            NotificationPreferences.accountId,
            NotificationPreferences.profileId,
            NotificationPreferences.kind,
          ],
          set: { ...changes, updatedAt: sql`now()` },
        })
        .returning()
        .then(firstOrThrow);

      return { notificationPreference: toNotificationPreference(preference) };
    },
  }),
);
