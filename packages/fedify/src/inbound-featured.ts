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

// activity의 object는 읽지 않는다. target은 조회 주소일 뿐이고 목록의 신뢰는 Workflow의 작성자 검증이 맡는다.
export const handleInboundFeaturedChange = async (
  _context: InboxContext<void>,
  activity: AddActivity | Remove,
): Promise<void> => {
  const actorUri = activity.actorId;
  const targetUri = activity.targetId;
  const activityType = activity instanceof Add ? 'Add' : 'Remove';

  if (!isHttpUri(actorUri) || !isHttpUri(targetUri) || targetUri.origin !== actorUri.origin) {
    observeInbound({
      outcome: 'rejected',
      activityType,
      actorOrigin: actorUri?.origin,
      handler: 'featured',
      objectUri: targetUri?.href,
      phase: 'validation',
      reasonCode: 'featured_target_origin_mismatch',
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

  // 서명 검증된 수신은 응답성 증거이고, worker의 featured 활동은 ACTIVE 인스턴스만 처리한다.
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
    featuredUri: targetUri.href,
    profileId: stored.profile.id,
  });
};
