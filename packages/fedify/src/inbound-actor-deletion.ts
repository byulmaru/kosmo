import { FetchError } from '@fedify/fedify/runtime';
import { Delete } from '@fedify/vocab';
import { ActivityPubActors, db, first, Instances, Profiles } from '@kosmo/core/db';
import { InstanceKind, ProfileState } from '@kosmo/core/enums';
import { disableProfile } from '@kosmo/core/services';
import { and, eq } from 'drizzle-orm';
import { uniqueHref } from './activitypub-uri';
import { observeInbound } from './inbound-observability';
import { localInstanceActorIdentifier } from './local-instance-actor-store';
import type { Context, UnverifiedActivityReason } from '@fedify/fedify';
import type { Activity } from '@fedify/vocab';

type SignedFetchContext = Pick<Context<void>, 'getActorKeyPairs' | 'getDocumentLoader'>;

const findActiveRemoteActorProfileId = (actorUri: URL): Promise<string | null> =>
  db
    .select({ profileId: Profiles.id })
    .from(ActivityPubActors)
    .innerJoin(Profiles, eq(Profiles.id, ActivityPubActors.profileId))
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .where(
      and(
        eq(ActivityPubActors.uri, actorUri.href),
        eq(Instances.kind, InstanceKind.ACTIVITYPUB),
        eq(Profiles.state, ProfileState.ACTIVE),
      ),
    )
    .limit(1)
    .then(first)
    .then((row) => row?.profileId ?? null);

const isTombstoneDocument = (document: unknown): boolean => {
  if (typeof document !== 'object' || document === null || !('type' in document)) {
    return false;
  }

  const types: unknown[] = Array.isArray(document.type) ? document.type : [document.type];
  return types.includes('Tombstone');
};

// Servers with authorized fetch answer unsigned requests with 404 even for live actors.
const isActorGone = async (context: SignedFetchContext, actorUri: URL): Promise<boolean> => {
  const keyPairs = await context.getActorKeyPairs(localInstanceActorIdentifier);
  const keyPair = keyPairs.find(
    ({ publicKey }) => publicKey.algorithm.name === 'RSASSA-PKCS1-v1_5',
  );
  if (!keyPair) {
    return false;
  }

  try {
    const { document } = await context.getDocumentLoader(keyPair)(actorUri.href);
    return isTombstoneDocument(document);
  } catch (error) {
    const status = error instanceof FetchError ? error.response?.status : undefined;
    return status === 404 || status === 410;
  }
};

export const disableRemoteActorIfGone = async (
  context: SignedFetchContext,
  actorUri: URL,
): Promise<boolean> => {
  const profileId = await findActiveRemoteActorProfileId(actorUri);
  if (!profileId) {
    return false;
  }

  if (!(await isActorGone(context, actorUri))) {
    observeInbound({
      activityType: 'Delete',
      actorOrigin: actorUri.origin,
      handler: 'delete',
      objectOrigin: actorUri.origin,
      outcome: 'noop',
      phase: 'object_lookup',
      reasonCode: 'delete_actor_still_reachable',
    });
    return false;
  }

  await disableProfile(profileId);
  return true;
};

// A deleted actor's key can no longer be fetched, so its own Delete arrives unverified.
export const handleUnverifiedRemoteActorDelete = async (
  context: SignedFetchContext,
  activity: Activity,
  reason: UnverifiedActivityReason,
): Promise<Response | undefined> => {
  if (!(activity instanceof Delete) || reason.type !== 'keyFetchError') {
    return undefined;
  }

  const actorHref = uniqueHref(activity.actorIds);
  if (!actorHref || actorHref !== uniqueHref(activity.objectIds)) {
    return undefined;
  }

  const actorUri = new URL(actorHref);
  if (reason.keyId.origin !== actorUri.origin) {
    return undefined;
  }

  return (await disableRemoteActorIfGone(context, actorUri))
    ? new Response(null, { status: 202 })
    : undefined;
};
