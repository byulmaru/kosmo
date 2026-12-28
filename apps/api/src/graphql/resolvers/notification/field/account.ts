import { builder } from '@/graphql/builder';
import { Account } from '@/graphql/resolvers/account/ref';
import { readNotificationPreferences } from '../preference';
import { NotificationPreference } from '../preference-ref';

builder.objectField(Account, 'notificationPreferences', (t) =>
  t.field({
    type: [NotificationPreference],
    resolve: (account) => readNotificationPreferences(account.id, null),
  }),
);
