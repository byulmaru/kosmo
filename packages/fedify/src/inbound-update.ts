import '@kosmo/core/polyfill';

import { isActor, Note } from '@fedify/vocab';
import { InstanceState, ProfileState } from '@kosmo/core/enums';
import { ConflictError, NotFoundError } from '@kosmo/core/error';
import { runWorkflow } from '@kosmo/core/temporal/client';
import { remoteProfileUpdateWorkflow } from '@kosmo/core/temporal/workflows';
import { findRemotePostByActivityPubUri } from './activitypub-post-uri';
import { isHttpUri, uniqueHref } from './activitypub-uri';
import { handleInboundNoteUpdate } from './inbound-create-note';
import { observeInbound } from './inbound-observability';
import type { InboundObservation } from './inbound-observability';
import { handleInboundQuote, hasInboundQuote } from './inbound-quote';
import {
  findStoredRemoteProfileActorByUri,
  RemoteActorMaterializationError,
  rethrowRemoteActorWorkflowError,
  serializeReceipt,
} from './remote-actor-materialization';
import type { InboxContext } from '@fedify/fedify';
import type { Update } from '@fedify/vocab';
import type { RemoteProfileUpdateInput } from '@kosmo/core/temporal/workflows';

const noNetworkDocumentLoader = async (url: string) => {
  throw new Error(`Network lookup is disabled for inbound Update: ${url}`);
};

const observeNoteUpdate = (
  observation: Pick<InboundObservation, 'outcome' | 'phase' | 'reasonCode'>,
  { actorUri, objectUri }: { actorUri: URL; objectUri: URL },
) =>
  observeInbound({
    ...observation,
    activityType: 'Update',
    actorOrigin: actorUri.origin,
    handler: 'update',
    objectOrigin: objectUri.origin,
  });

// Note 갱신과 인용 승인 갱신은 같은 Update에서 함께 일어나므로, 내용 갱신이
// 거절되거나 순서가 뒤바뀌었으면 인용 승인도 건드리지 않는다.
const handleInboundNoteObjectUpdate = async ({
  activityId,
  actorUri,
  context,
  note,
  objectUri,
  receivedAt,
}: {
  activityId?: string;
  actorUri: URL;
  context: InboxContext<void>;
  note: Note;
  objectUri: URL;
  receivedAt: Temporal.Instant;
}): Promise<void> => {
  if (note.id?.href !== objectUri.href || uniqueHref(note.attributionIds) !== actorUri.href) {
    observeNoteUpdate(
      { outcome: 'rejected', phase: 'protocol', reasonCode: 'note_update_object_mismatch' },
      { actorUri, objectUri },
    );
    return;
  }

  const identity = await findRemotePostByActivityPubUri(context, objectUri, actorUri);
  if (identity.status === 'missing') {
    observeNoteUpdate(
      { outcome: 'noop', phase: 'projection', reasonCode: 'note_update_target_missing' },
      { actorUri, objectUri },
    );
    return;
  }
  if (identity.status === 'author_mismatch') {
    observeNoteUpdate(
      { outcome: 'rejected', phase: 'validation', reasonCode: 'stored_author_mismatch' },
      { actorUri, objectUri },
    );
    return;
  }

  const storedActor = await findStoredRemoteProfileActorByUri(actorUri);
  if (
    !storedActor ||
    storedActor.profile.state !== ProfileState.ACTIVE ||
    (storedActor.instance.state !== InstanceState.ACTIVE &&
      storedActor.instance.state !== InstanceState.UNRESPONSIVE)
  ) {
    observeNoteUpdate(
      { outcome: 'noop', phase: 'actor_lookup', reasonCode: 'unusable_author' },
      { actorUri, objectUri },
    );
    return;
  }

  const result = await handleInboundNoteUpdate({
    activityId,
    authorProfileId: storedActor.profile.id,
    context,
    note,
    postId: identity.postId,
    receivedAt,
  });
  if (result.status === 'rejected') {
    observeNoteUpdate(
      { outcome: 'rejected', phase: 'projection', reasonCode: result.reason },
      { actorUri, objectUri },
    );
    return;
  }
  if (result.status === 'stale') {
    observeNoteUpdate(
      { outcome: 'noop', phase: 'projection', reasonCode: 'note_update_stale' },
      { actorUri, objectUri },
    );
    return;
  }
  if (result.status === 'inactive') {
    observeNoteUpdate(
      { outcome: 'noop', phase: 'projection', reasonCode: 'note_update_target_inactive' },
      { actorUri, objectUri },
    );
    return;
  }

  const hasQuote = await hasInboundQuote({ context, note });
  if (!hasQuote) {
    if (result.status === 'unchanged') {
      observeNoteUpdate(
        { outcome: 'noop', phase: 'projection', reasonCode: 'note_update_unchanged' },
        { actorUri, objectUri },
      );
    }
    return;
  }

  await handleInboundQuote({
    authorizationUpdate: true,
    actorUri: actorUri.href,
    commandId: activityId,
    context,
    note,
    postId: identity.postId,
    receivedAt,
  });
};

export const handleInboundUpdate = async (
  context: InboxContext<void>,
  update: Update,
  receivedAt: Temporal.Instant = Temporal.Now.instant(),
): Promise<void> => {
  const actorHref = uniqueHref(update.actorIds);
  const objectHref = uniqueHref(update.objectIds);
  const actorUri = actorHref ? new URL(actorHref) : null;
  const objectUri = objectHref ? new URL(objectHref) : null;

  if (!isHttpUri(actorUri) || !isHttpUri(objectUri)) {
    observeInbound({
      outcome: 'rejected',
      activityType: 'Update',
      actorOrigin: actorUri?.origin,
      handler: 'update',
      objectOrigin: objectUri?.origin,
      phase: 'validation',
      reasonCode: 'update_actor_object_mismatch',
    });
    return;
  }

  const object =
    actorUri.href !== objectUri.href
      ? await update.getObject({
          crossOrigin: 'trust',
          documentLoader: noNetworkDocumentLoader,
          suppressError: true,
        })
      : null;

  if (object instanceof Note) {
    await handleInboundNoteObjectUpdate({
      activityId: update.id?.href,
      actorUri,
      context,
      note: object,
      objectUri,
      receivedAt,
    });
    return;
  }

  if (actorUri.href !== objectUri.href) {
    observeInbound({
      outcome: 'rejected',
      activityType: 'Update',
      actorOrigin: actorUri.origin,
      handler: 'update',
      objectOrigin: objectUri.origin,
      phase: 'validation',
      reasonCode: 'update_actor_object_mismatch',
    });
    return;
  }

  const actorObject = await update.getObject({
    crossOrigin: 'trust',
    documentLoader: noNetworkDocumentLoader,
    suppressError: true,
  });
  if (actorObject === null) {
    observeInbound({
      outcome: 'external_failure',
      activityType: 'Update',
      actorOrigin: actorUri?.origin,
      handler: 'update',
      objectOrigin: objectUri?.origin,
      phase: 'object_lookup',
      reasonCode: 'update_object_lookup_failed',
    });
    return;
  }

  if (!isActor(actorObject) || actorObject.id?.href !== actorUri.href) {
    observeInbound({
      outcome: 'rejected',
      activityType: 'Update',
      actorOrigin: actorUri.origin,
      handler: 'update',
      objectOrigin: objectUri.origin,
      phase: 'protocol',
      reasonCode: 'update_object_not_matching_actor',
    });
    return;
  }

  let actorJsonLd: unknown;
  try {
    actorJsonLd = await actorObject.toJsonLd({
      contextLoader: noNetworkDocumentLoader,
      format: 'expand',
    });
  } catch (error) {
    observeInbound({
      outcome: 'external_failure',
      activityType: 'Update',
      actorOrigin: actorUri.origin,
      error,
      handler: 'update',
      objectOrigin: objectUri.origin,
      phase: 'projection',
      reasonCode: 'remote_actor_projection_rejected',
    });
    return;
  }

  try {
    const input: RemoteProfileUpdateInput = {
      actorUri: actorUri.href,
      actorJsonLd,
      receipt: serializeReceipt({ activityUri: update.id, receivedAt }),
    };
    const profileId = await runWorkflow(remoteProfileUpdateWorkflow, {
      args: [input],
      mode: 'execute',
      workflowIdConflictPolicy: 'USE_EXISTING',
      workflowIdReusePolicy: 'ALLOW_DUPLICATE',
    }).catch(rethrowRemoteActorWorkflowError);

    if (profileId === null) {
      throw new NotFoundError('Profile not found');
    }
  } catch (error) {
    if (error instanceof NotFoundError) {
      observeInbound({
        outcome: 'noop',
        activityType: 'Update',
        actorOrigin: actorUri.origin,
        handler: 'update',
        objectOrigin: objectUri.origin,
        phase: 'actor_lookup',
        reasonCode: 'remote_actor_missing',
      });
      return;
    }

    if (error instanceof ConflictError || error instanceof RemoteActorMaterializationError) {
      observeInbound({
        outcome: 'external_failure',
        activityType: 'Update',
        actorOrigin: actorUri.origin,
        handler: 'update',
        objectOrigin: objectUri.origin,
        phase: 'projection',
        reasonCode: 'remote_actor_projection_rejected',
      });
      return;
    }
    throw error;
  }
};
