import '@kosmo/core/polyfill';

import { QuoteAuthorization, Tombstone } from '@fedify/vocab';
import {
  ActivityPubActors,
  ActivityPubPosts,
  db,
  first,
  Instances,
  Posts,
  Profiles,
} from '@kosmo/core/db';
import { InstanceKind } from '@kosmo/core/enums';
import { deletePost } from '@kosmo/core/services';
import { and, eq, isNotNull } from 'drizzle-orm';
import { isHttpUri, uniqueHref } from './activitypub-uri';
import { applyRemoteActorDeletion, uncachedDocumentLoader } from './inbound-actor-deletion';
import { observeInbound } from './inbound-observability';
import { revokeInboundQuote } from './inbound-quote';
import type { DocumentLoader, InboxContext } from '@fedify/fedify';
import type { Delete } from '@fedify/vocab';

const noNetworkDocumentLoader = async (url: string) => {
  throw new Error(`Network lookup is disabled for inbound Delete: ${url}`);
};

export const handleInboundDelete = async (
  context: InboxContext<void>,
  activity: Delete,
  documentLoader: DocumentLoader = uncachedDocumentLoader,
): Promise<void> => {
  const actorHref = uniqueHref(activity.actorIds);
  const objectHref = uniqueHref(activity.objectIds);
  const actorUri = actorHref ? new URL(actorHref) : null;
  const objectUri = objectHref ? new URL(objectHref) : null;

  if (!isHttpUri(actorUri) || !isHttpUri(objectUri)) {
    observeInbound({
      outcome: 'rejected',
      activityType: 'Delete',
      handler: 'delete',
      phase: 'validation',
      reasonCode: 'invalid_activity_identity',
    });
    return;
  }

  if (actorUri.href === objectUri.href) {
    await applyRemoteActorDeletion(actorUri, documentLoader);
    return;
  }

  const embedded = await activity.getObject({
    crossOrigin: 'trust',
    documentLoader: noNetworkDocumentLoader,
    suppressError: true,
  });
  if (activity.targetIds.length > 1) {
    return;
  }
  if (
    await revokeInboundQuote({
      actorUri: actorUri.href,
      authorizationUri: objectUri.href,
      context,
      activityId: activity.id?.href ?? null,
      targetUri: uniqueHref(activity.targetIds),
      embedded,
    })
  ) {
    return;
  }

  if (embedded instanceof QuoteAuthorization) {
    observeInbound({
      outcome: 'noop',
      activityType: 'Delete',
      actorOrigin: actorUri.origin,
      handler: 'delete',
      objectOrigin: objectUri.origin,
      phase: 'projection',
      reasonCode: 'quote_revocation_target_missing',
    });
    return;
  }
  if (embedded === null && !activity.objectId) {
    observeInbound({
      outcome: 'external_failure',
      activityType: 'Delete',
      actorOrigin: actorUri.origin,
      handler: 'delete',
      objectOrigin: objectUri.origin,
      phase: 'object_lookup',
      reasonCode: 'delete_object_lookup_failed',
    });
    // Without the direct object identity, a failed lookup cannot authenticate the target.
    return;
  }
  if (
    embedded !== null &&
    (!(embedded instanceof Tombstone) || embedded.id?.href !== objectUri.href)
  ) {
    observeInbound({
      outcome: 'rejected',
      activityType: 'Delete',
      actorOrigin: actorUri.origin,
      handler: 'delete',
      objectOrigin: objectUri.origin,
      phase: 'protocol',
      reasonCode: 'delete_object_not_matching_tombstone',
    });
    return;
  }

  const row = await db
    .select({ postId: Posts.id, profileId: Profiles.id })
    .from(ActivityPubPosts)
    .innerJoin(Posts, eq(Posts.id, ActivityPubPosts.postId))
    .innerJoin(Profiles, eq(Profiles.id, Posts.profileId))
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .innerJoin(ActivityPubActors, eq(ActivityPubActors.profileId, Profiles.id))
    .where(
      and(
        eq(ActivityPubPosts.uri, objectUri.href),
        eq(ActivityPubActors.uri, actorUri.href),
        eq(Instances.kind, InstanceKind.ACTIVITYPUB),
        isNotNull(Posts.currentContentId),
      ),
    )
    .limit(1)
    .then(first);

  if (!row) {
    observeInbound({
      outcome: 'noop',
      activityType: 'Delete',
      actorOrigin: actorUri.origin,
      handler: 'delete',
      objectOrigin: objectUri.origin,
      phase: 'projection',
      reasonCode: 'delete_target_missing_or_mismatched',
    });
    return;
  }

  await deletePost({
    actorProfileId: row.profileId,
    origin: 'ACTIVITYPUB',
    postId: row.postId,
  });
};
