import { Delete, PUBLIC_COLLECTION } from '@fedify/vocab';
import { db, first, Instances, ProfileFollows, Profiles } from '@kosmo/core/db';
import { InstanceKind, InstanceState, ProfileState } from '@kosmo/core/enums';
import { and, eq, isNotNull } from 'drizzle-orm';
import { localOutboundFederation } from './local-outbound-federation';
import { dispatchActivityPubActivity } from './outbound-recipient-dispatch';

export const sendLocalProfileDelete = async ({
  deleteId,
  profileId,
}: {
  readonly deleteId: string;
  readonly profileId: string;
}): Promise<void> => {
  const source = await db
    .select({
      canonicalOrigin: Instances.canonicalOrigin,
      localInstanceId: Instances.id,
    })
    .from(Profiles)
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .where(
      and(
        eq(Profiles.id, profileId),
        // A Profile restored before delivery is usable again, so announcing its deletion would be false.
        eq(Profiles.state, ProfileState.DISABLED),
        eq(Instances.kind, InstanceKind.LOCAL),
        eq(Instances.state, InstanceState.ACTIVE),
        isNotNull(Instances.canonicalOrigin),
      ),
    )
    .limit(1)
    .then(first);
  if (!source?.canonicalOrigin) {
    return;
  }

  const context = localOutboundFederation.createContext(new URL(source.canonicalOrigin), {
    localInstanceId: source.localInstanceId,
  });
  // Without a stored key the actor was never published, so no remote server can know it.
  if ((await context.getActorKeyPairs(profileId)).length === 0) {
    return;
  }

  // Servers of followed actors keep this Profile as a follower and deliver to its inbox,
  // so they need the deletion as much as this Profile's own followers.
  const followeeProfileIds = await db
    .select({ profileId: ProfileFollows.followeeProfileId })
    .from(ProfileFollows)
    .where(eq(ProfileFollows.followerProfileId, profileId))
    .then((rows) => rows.map((row) => row.profileId));

  const actorUri = context.getActorUri(profileId);
  const actorPathname = actorUri.pathname.replace(/\/$/, '');
  const activity = new Delete({
    actor: actorUri,
    id: new URL(`${actorPathname}/deletes/${deleteId}`, actorUri),
    object: actorUri,
    tos: [PUBLIC_COLLECTION],
  });

  await dispatchActivityPubActivity({
    activity,
    actorProfileId: profileId,
    context,
    directProfileIds: followeeProfileIds,
  });
};
