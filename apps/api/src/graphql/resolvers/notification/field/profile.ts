import { db, Notifications } from '@kosmo/core/db';
import { PermissionDeniedError } from '@kosmo/core/error';
import { resolveCursorConnection } from '@pothos/plugin-relay';
import { and, asc, desc, getColumns, gt, lt } from 'drizzle-orm';
import { builder } from '@/graphql/builder';
import { viewerAccountProfileLoader } from '@/graphql/resolvers/profile/loader/membership';
import { Profile } from '@/graphql/resolvers/profile/ref';
import { visibleViewerNotificationWhere } from '../access/visibility';
import { unreadNotificationCountByProfileIdLoader } from '../loader/unread-count';
import { Notification, NotificationConnection } from '../ref';
import type { UserContext } from '@/context';
import type { NotificationRow } from '../ref';

export const requireProfileNotificationMembership = async (ctx: UserContext, profileId: string) => {
  const membership = await viewerAccountProfileLoader(ctx).load(profileId);

  if (!membership) {
    throw new PermissionDeniedError('Profile membership is required');
  }
};

builder.objectField(Profile, 'notifications', (t) =>
  t.withAuth({ login: true }).connection(
    {
      type: Notification,
      resolve: async (profile, args, ctx) => {
        await requireProfileNotificationMembership(ctx, profile.id);

        return resolveCursorConnection<Promise<NotificationRow[]>>(
          { args, toCursor: ({ id }) => id },
          ({ before, after, limit, inverted }) =>
            db
              .select(getColumns(Notifications))
              .from(Notifications)
              .where(
                and(
                  visibleViewerNotificationWhere({ ctx, profileId: profile.id }),
                  before ? gt(Notifications.id, before) : undefined,
                  after ? lt(Notifications.id, after) : undefined,
                ),
              )
              .orderBy(inverted ? asc(Notifications.id) : desc(Notifications.id))
              .limit(limit),
        );
      },
    },
    NotificationConnection as never,
  ),
);

builder.objectField(Profile, 'unreadNotificationCount', (t) =>
  t.withAuth({ login: true }).field({
    type: 'Int',
    nullable: true,
    resolve: async (profile, _, ctx) => {
      await requireProfileNotificationMembership(ctx, profile.id);

      const { count } = await unreadNotificationCountByProfileIdLoader(ctx).load(profile.id);
      return count;
    },
  }),
);
