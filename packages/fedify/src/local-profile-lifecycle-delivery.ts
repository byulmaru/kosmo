import { Delete, PUBLIC_COLLECTION, Update } from '@fedify/vocab';
import { db, first, Instances, ProfileFollows, Profiles } from '@kosmo/core/db';
import { InstanceKind, InstanceState, ProfileState } from '@kosmo/core/enums';
import { and, eq, isNotNull } from 'drizzle-orm';
import { ensureDrizzleLocalProfileActor } from './local-actor-store';
import { localOutboundFederation } from './local-outbound-federation';
import { createLocalProfilePerson } from './local-profile-person';
import { dispatchActivityPubActivity } from './outbound-recipient-dispatch';
import type { Activity } from '@fedify/vocab';

// Deliveries that replace the same actor's remote representation must keep their order,
// otherwise a retried older suspension/update can land after a newer one.
export const getProfileActorOrderingKey = (profileId: string): string =>
  `profile-actor:${profileId}`;

const findLocalProfileInState = (profileId: string, state: ProfileState) =>
  db
    .select({
      canonicalOrigin: Instances.canonicalOrigin,
      localInstanceId: Instances.id,
      profile: Profiles,
    })
    .from(Profiles)
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .where(
      and(
        eq(Profiles.id, profileId),
        eq(Profiles.state, state),
        eq(Instances.kind, InstanceKind.LOCAL),
        eq(Instances.state, InstanceState.ACTIVE),
        isNotNull(Instances.canonicalOrigin),
      ),
    )
    .limit(1)
    .then(first);

const createLocalContext = (source: { canonicalOrigin: string; localInstanceId: string }) =>
  localOutboundFederation.createContext(new URL(source.canonicalOrigin), {
    localInstanceId: source.localInstanceId,
  });

// Servers of followed actors keep this Profile as a follower and keep delivering to its
// inbox, so a lifecycle change must reach them as well as this Profile's own followers.
const dispatchToFollowersAndFollowees = async ({
  activity,
  context,
  profileId,
}: {
  readonly activity: Activity;
  readonly context: ReturnType<typeof createLocalContext>;
  readonly profileId: string;
}) => {
  const followeeProfileIds = await db
    .select({ profileId: ProfileFollows.followeeProfileId })
    .from(ProfileFollows)
    .where(eq(ProfileFollows.followerProfileId, profileId))
    .then((rows) => rows.map((row) => row.profileId));

  await dispatchActivityPubActivity({
    activity,
    actorProfileId: profileId,
    context,
    directProfileIds: followeeProfileIds,
    orderingKey: getProfileActorOrderingKey(profileId),
  });
};

export const sendLocalProfileDelete = async ({
  deleteId,
  profileId,
}: {
  readonly deleteId: string;
  readonly profileId: string;
}): Promise<void> => {
  // A Profile restored before delivery is usable again, so announcing its deletion would be false.
  const source = await findLocalProfileInState(profileId, ProfileState.DISABLED);
  if (!source?.canonicalOrigin) {
    return;
  }

  const context = createLocalContext({ ...source, canonicalOrigin: source.canonicalOrigin });
  // Without a stored key the actor was never published, so no remote server can know it.
  if ((await context.getActorKeyPairs(profileId)).length === 0) {
    return;
  }

  const actorUri = context.getActorUri(profileId);
  const actorPathname = actorUri.pathname.replace(/\/$/, '');
  await dispatchToFollowersAndFollowees({
    activity: new Delete({
      actor: actorUri,
      id: new URL(`${actorPathname}/deletes/${deleteId}`, actorUri),
      object: actorUri,
      tos: [PUBLIC_COLLECTION],
    }),
    context,
    profileId,
  });
};

export const sendLocalProfileSuspensionUpdate = async ({
  profileId,
  suspended,
  updateId,
}: {
  readonly profileId: string;
  readonly suspended: boolean;
  readonly updateId: string;
}): Promise<void> => {
  // A later suspension change starts its own delivery, so a stale one must not override it.
  const source = await findLocalProfileInState(
    profileId,
    suspended ? ProfileState.SUSPENDED : ProfileState.ACTIVE,
  );
  if (!source?.canonicalOrigin) {
    return;
  }

  const context = createLocalContext({ ...source, canonicalOrigin: source.canonicalOrigin });
  const keyPairs = await context.getActorKeyPairs(profileId);
  if (keyPairs.length === 0) {
    return;
  }

  const actorUri = context.getActorUri(profileId);
  const object = suspended
    ? createLocalProfilePerson({
        context,
        keyPairs,
        profile: {
          avatar: null,
          bio: null,
          createdAt: source.profile.createdAt,
          followPolicy: source.profile.followPolicy,
          handle: source.profile.handle,
          header: null,
          id: profileId,
          migrationSourceUri: null,
          name: source.profile.displayName,
        },
        suspended: true,
      })
    : await ensureDrizzleLocalProfileActor({
        actorUri,
        localInstanceId: source.localInstanceId,
        profileId,
      }).then((projection) =>
        projection
          ? createLocalProfilePerson({ context, keyPairs, profile: projection.profile })
          : null,
      );
  if (!object) {
    return;
  }

  const actorPathname = actorUri.pathname.replace(/\/$/, '');
  await dispatchToFollowersAndFollowees({
    activity: new Update({
      actor: actorUri,
      id: new URL(`${actorPathname}/updates/${updateId}`, actorUri),
      object,
      tos: [context.getFollowersUri(profileId)],
    }),
    context,
    profileId,
  });
};
