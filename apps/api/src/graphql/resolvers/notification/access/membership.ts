import { PermissionDeniedError } from '@kosmo/core/error';
import { viewerAccountProfileLoader } from '@/graphql/resolvers/profile/loader/membership';
import type { UserContext } from '@/context';

export const requireProfileNotificationMembership = async (ctx: UserContext, profileId: string) => {
  const membership = await viewerAccountProfileLoader(ctx).load(profileId);

  if (!membership) {
    throw new PermissionDeniedError('Profile membership is required');
  }
};
