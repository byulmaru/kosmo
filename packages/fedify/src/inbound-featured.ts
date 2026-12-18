import '@kosmo/core/polyfill';

import { Add } from '@fedify/vocab';
import { db, Instances } from '@kosmo/core/db';
import { InstanceState, ProfileState } from '@kosmo/core/enums';
import { and, eq } from 'drizzle-orm';
import { isHttpUri } from './activitypub-uri';
import { observeInbound } from './inbound-observability';
import {
  findStoredRemoteProfileActorByUri,
  startRemoteFeaturedSync,
} from './remote-actor-materialization';
import type { InboxContext } from '@fedify/fedify';
import type { Add as AddActivity, Remove } from '@fedify/vocab';

export const handleInboundFeaturedChange = async (
  _context: InboxContext<void>,
  activity: AddActivity | Remove,
): Promise<void> => {
  const actorUri = activity.actorId;
  const targetUri = activity.targetId;
  const activityType = activity instanceof Add ? 'Add' : 'Remove';

  if (!isHttpUri(actorUri)) {
    observeInbound({
      outcome: 'rejected',
      activityType,
      handler: 'featured',
      phase: 'validation',
      reasonCode: 'featured_target_mismatch',
    });
    return;
  }

  const stored = await findStoredRemoteProfileActorByUri(actorUri);
  if (
    !stored ||
    stored.profile.state !== ProfileState.ACTIVE ||
    (stored.instance.state !== InstanceState.ACTIVE &&
      stored.instance.state !== InstanceState.UNRESPONSIVE)
  ) {
    observeInbound({
      outcome: 'noop',
      activityType,
      actorOrigin: actorUri.origin,
      handler: 'featured',
      phase: 'actor_lookup',
      reasonCode: 'unusable_actor',
    });
    return;
  }

  const advertisedFeaturedUri = stored.actor.featuredUri;
  if (
    advertisedFeaturedUri === null ||
    !isHttpUri(targetUri) ||
    targetUri.href !== advertisedFeaturedUri
  ) {
    observeInbound({
      outcome: 'noop',
      activityType,
      actorOrigin: actorUri.origin,
      handler: 'featured',
      objectUri: isHttpUri(targetUri) ? targetUri.href : undefined,
      phase: 'validation',
      reasonCode: 'featured_target_mismatch',
    });
    return;
  }

  if (stored.instance.state === InstanceState.UNRESPONSIVE) {
    await db
      .update(Instances)
      .set({ state: InstanceState.ACTIVE })
      .where(
        and(eq(Instances.id, stored.instance.id), eq(Instances.state, InstanceState.UNRESPONSIVE)),
      );
  }

  await startRemoteFeaturedSync({
    actorUri: actorUri.href,
    featuredUri: advertisedFeaturedUri,
    profileId: stored.profile.id,
  });
};
