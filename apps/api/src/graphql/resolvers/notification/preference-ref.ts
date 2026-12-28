import { NotificationKind } from '@kosmo/core/enums';
import { builder } from '@/graphql/builder';

export const NotificationPreference = builder.simpleObject('NotificationPreference', {
  fields: (field) => ({
    enabled: field.boolean(),
    kind: field.field({ type: NotificationKind }),
    pushEnabled: field.boolean({ nullable: true }),
  }),
});
