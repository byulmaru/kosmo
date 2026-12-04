import { FetchError, getDocumentLoader } from '@fedify/vocab-runtime';
import { ActivityPubActors, db, first, Instances, Profiles } from '@kosmo/core/db';
import { InstanceKind, ProfileState } from '@kosmo/core/enums';
import { disableProfile } from '@kosmo/core/services';
import { and, eq } from 'drizzle-orm';
import { isHttpUri, uniqueHref } from './activitypub-uri';
import { observeInbound } from './inbound-observability';
import type { DocumentLoader, RequestContext, UnverifiedActivityReason } from '@fedify/fedify';
import type { Delete } from '@fedify/vocab';

export type RemoteActorDeletionResult = 'disabled' | 'not_tracked' | 'not_gone';

const goneStatuses = new Set([404, 410]);

// The context loader caches responses for minutes, which could hide a deletion that happened after the cached fetch.
export const uncachedDocumentLoader = getDocumentLoader({ allowPrivateAddress: false });

// A Delete whose object is the actor itself is the only shape that can end an
// actor's presence here. Both object and actor must resolve to the same HTTP(S) URI.
export const readSelfActorDeleteUri = (activity: Delete): URL | null => {
  const actorHref = uniqueHref(activity.actorIds);
  const objectHref = uniqueHref(activity.objectIds);
  if (!actorHref || actorHref !== objectHref) {
    return null;
  }

  const actorUri = new URL(actorHref);
  return isHttpUri(actorUri) ? actorUri : null;
};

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

// The Delete itself is not trusted: the actor URI must independently report that it is gone.
// Any other outcome (live actor, network failure, 5xx, 401/403) keeps the profile active.
const isActorGone = async (documentLoader: DocumentLoader, actorUri: URL): Promise<boolean> => {
  try {
    const remote = await documentLoader(actorUri.href);
    return isTombstoneDocument(remote.document);
  } catch (error) {
    return (
      error instanceof FetchError &&
      error.response !== undefined &&
      goneStatuses.has(error.response.status)
    );
  }
};

export const applyRemoteActorDeletion = async (
  actorUri: URL,
  documentLoader: DocumentLoader = uncachedDocumentLoader,
): Promise<RemoteActorDeletionResult> => {
  // Check local tracking before fetching, so Deletes for unknown actors cost no network request.
  const profileId = await findActiveRemoteActorProfileId(actorUri);
  if (!profileId) {
    return 'not_tracked';
  }

  if (!(await isActorGone(documentLoader, actorUri))) {
    observeInbound({
      activityType: 'Delete',
      actorOrigin: actorUri.origin,
      handler: 'delete',
      objectOrigin: actorUri.origin,
      outcome: 'noop',
      phase: 'object_lookup',
      reasonCode: 'delete_actor_still_reachable',
    });
    return 'not_gone';
  }

  // Profile data is kept; disabling hides it through the ACTIVE filter.
  await disableProfile(profileId);
  return 'disabled';
};

// Called when the Delete's signature could not be verified because its key could not be fetched,
// which is the normal state after the remote server has removed the actor.
export const handleUnverifiedRemoteActorDelete = async (
  context: RequestContext<void>,
  activity: Delete,
  reason: UnverifiedActivityReason,
  documentLoader: DocumentLoader = uncachedDocumentLoader,
): Promise<boolean> => {
  if (reason.type !== 'keyFetchError') {
    return false;
  }

  const actorUri = readSelfActorDeleteUri(activity);
  if (!actorUri || reason.keyId.origin !== actorUri.origin) {
    return false;
  }

  const result = await applyRemoteActorDeletion(actorUri, documentLoader);
  return result === 'disabled';
};
