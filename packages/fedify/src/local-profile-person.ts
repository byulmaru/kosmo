import { Endpoints, Image, Person } from '@fedify/vocab';
import { ProfileFollowPolicy } from '@kosmo/core/enums';
import { isHttpUri } from './activitypub-uri';
import type { ActorKeyPair, Context } from '@fedify/fedify';
import type { LocalProfileActorMedia, LocalProfileActorProfile } from './local-profile-actor';

export interface CreateLocalProfilePersonOptions<TContextData> {
  readonly context: Context<TContextData>;
  readonly profile: LocalProfileActorProfile;
  readonly keyPairs: readonly ActorKeyPair[];
  readonly suspended?: boolean;
}

const getPublicKeyAlgorithmName = (keyPair: ActorKeyPair): string =>
  keyPair.publicKey.algorithm.name;

const createProfileImage = (media: LocalProfileActorMedia | null): Image | null => {
  if (!media) {
    return null;
  }

  try {
    const url = new URL(media.url);
    return isHttpUri(url) ? new Image({ mediaType: media.mediaType, url }) : null;
  } catch {
    return null;
  }
};

export const createLocalProfilePerson = <TContextData>({
  context,
  keyPairs,
  profile,
  suspended = false,
}: CreateLocalProfilePersonOptions<TContextData>): Person => {
  const rsaKeyPair = keyPairs.find(
    (keyPair) => getPublicKeyAlgorithmName(keyPair) === 'RSASSA-PKCS1-v1_5',
  );
  const ed25519KeyPairs = keyPairs.filter(
    (keyPair) => getPublicKeyAlgorithmName(keyPair) === 'Ed25519',
  );

  if (rsaKeyPair == null) {
    throw new Error(`Local ActivityPub actor ${profile.id} is missing an RSA key pair.`);
  }

  const actorUri = context.getActorUri(profile.id);
  const actorPathname = actorUri.pathname.replace(/\/$/, '');
  const inboxUri = new URL(`${actorPathname}/inbox`, actorUri);
  const outboxUri = new URL(`${actorPathname}/outbox`, actorUri);
  const featuredUri = context.getFeaturedUri(profile.id);
  const sharedInboxUri = new URL('/inbox', context.canonicalOrigin);
  const profileUri = new URL(`/@${encodeURIComponent(profile.handle)}`, context.canonicalOrigin);
  const migrationSourceAliases = profile.migrationSourceUri
    ? [new URL(profile.migrationSourceUri)]
    : [];

  const identity = {
    id: actorUri,
    preferredUsername: profile.handle,
    url: profileUri,
    published: profile.createdAt,
    inbox: inboxUri,
    outbox: outboxUri,
    followers: context.getFollowersUri(profile.id),
    following: context.getFollowingUri(profile.id),
    publicKey: rsaKeyPair.cryptographicKey,
    assertionMethods: ed25519KeyPairs.map((keyPair) => keyPair.multikey),
    manuallyApprovesFollowers: profile.followPolicy === ProfileFollowPolicy.APPROVAL_REQUIRED,
    endpoints: new Endpoints({ sharedInbox: sharedInboxUri }),
  };

  if (suspended) {
    // Suspension blocks public display, so remote copies get only what they need to
    // keep verifying signatures and addressing the actor.
    return new Person({ ...identity, suspended: true });
  }

  return new Person({
    ...identity,
    icon: createProfileImage(profile.avatar),
    image: createProfileImage(profile.header),
    name: profile.name,
    summary: profile.bio,
    featured: featuredUri,
    aliases: migrationSourceAliases,
  });
};
