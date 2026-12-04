import { quoteInteraction } from '@fedify/interaction-controls';
import { Create, Delete, Note, PUBLIC_COLLECTION, Update } from '@fedify/vocab';
import {
  ActivityPubActors,
  db,
  first,
  Instances,
  PostContents,
  PostMentions,
  Posts,
  Profiles,
} from '@kosmo/core/db';
import {
  InstanceKind,
  InstanceState,
  PostQuoteConsentStatus,
  PostState,
  PostVisibility,
  ProfileState,
} from '@kosmo/core/enums';
import { loadQuoteConsentForPost } from '@kosmo/core/services';
import { currentPostMentionWhere, profileBlockVisibilityWhere } from '@kosmo/core/visibility';
import { and, eq, inArray, isNotNull, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { isHttpUri } from './activitypub-uri';
import { localOutboundFederation } from './local-outbound-federation';
import { projectLocalPostNote, projectLocalPostQuoteRequestInstrument } from './local-post-note';
import { dispatchActivityPubActivity } from './outbound-recipient-dispatch';
import type { Recipient } from '@fedify/vocab';

const ReplyParents = alias(Posts, 'local_post_delivery_reply_parent');
const ReplyParentProfiles = alias(Profiles, 'local_post_delivery_reply_parent_profile');
const ReplyParentInstances = alias(Instances, 'local_post_delivery_reply_parent_instance');
const noteUri = (canonicalOrigin: string | URL, postId: string): URL =>
  new URL(`/ap/note/${postId}`, canonicalOrigin);

const getFollowersUri = (actorUri: URL): URL =>
  new URL(`${actorUri.pathname.replace(/\/$/, '')}/followers`, actorUri);

const parseHttpUri = (value: string | null): URL | null => {
  try {
    const uri = new URL(value ?? '');
    return isHttpUri(uri) ? uri : null;
  } catch {
    return null;
  }
};

const getMentionDeliveryRecipients = async (postId: string, contentId: string) => {
  const mentions = await db
    .select({
      inboxUri: ActivityPubActors.inboxUri,
      profileId: Profiles.id,
      uri: ActivityPubActors.uri,
    })
    .from(Posts)
    .innerJoin(
      PostMentions,
      currentPostMentionWhere({
        postId: Posts.id,
        postContentId: Posts.currentContentId,
      }),
    )
    .innerJoin(Profiles, eq(Profiles.id, PostMentions.profileId))
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .innerJoin(ActivityPubActors, eq(ActivityPubActors.profileId, Profiles.id))
    .where(
      and(
        eq(Posts.id, postId),
        eq(Posts.currentContentId, contentId),
        inArray(Posts.visibility, [
          PostVisibility.DIRECT,
          PostVisibility.PUBLIC,
          PostVisibility.UNLISTED,
        ]),
        eq(Profiles.state, ProfileState.ACTIVE),
        eq(Instances.kind, InstanceKind.ACTIVITYPUB),
        eq(Instances.state, InstanceState.ACTIVE),
        isNotNull(ActivityPubActors.inboxUri),
        // Mastodon처럼 작성자가 Block한 대상 서버에는 보내지 않는다. 반대 방향은 수신 측이 막는다.
        profileBlockVisibilityWhere({
          database: db,
          ownerProfileId: Posts.profileId,
          targetProfileId: PostMentions.profileId,
        }),
      ),
    );
  const profileIds = new Set<string>();
  const actorUris = new Map<string, URL>();
  for (const mention of mentions) {
    const actorUri = parseHttpUri(mention.uri);
    if (!actorUri || !parseHttpUri(mention.inboxUri)) {
      continue;
    }
    profileIds.add(mention.profileId);
    actorUris.set(actorUri.href, actorUri);
  }
  return {
    actorUris: [...actorUris.values()],
    profileIds: [...profileIds],
  };
};

const getMentionedProfileIdsAcrossRevisions = async (postId: string): Promise<string[]> => {
  const rows = await db
    .selectDistinct({ profileId: PostMentions.profileId })
    .from(PostMentions)
    .innerJoin(PostContents, eq(PostContents.id, PostMentions.postContentId))
    .innerJoin(Posts, eq(Posts.id, postId))
    .where(
      and(
        or(eq(PostMentions.postId, postId), eq(PostContents.postId, postId)),
        // 이전 revision의 Mention 대상이라도 작성자가 Block했다면 Update를 보내지 않는다.
        profileBlockVisibilityWhere({
          database: db,
          ownerProfileId: Posts.profileId,
          targetProfileId: PostMentions.profileId,
        }),
      ),
    );
  return rows.map(({ profileId }) => profileId);
};

const sendLocalPostNote = async (
  postId: string,
  update?: { readonly contentId: string },
): Promise<void> => {
  const source = await db
    .select({
      canonicalOrigin: Instances.canonicalOrigin,
      contentId: Posts.currentContentId,
      localInstanceId: Instances.id,
      parentInstanceKind: ReplyParentInstances.kind,
      parentProfileId: ReplyParentProfiles.id,
      visibility: Posts.visibility,
    })
    .from(Posts)
    .innerJoin(Profiles, eq(Profiles.id, Posts.profileId))
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .leftJoin(ReplyParents, eq(ReplyParents.id, Posts.replyParentId))
    .leftJoin(ReplyParentProfiles, eq(ReplyParentProfiles.id, ReplyParents.profileId))
    .leftJoin(ReplyParentInstances, eq(ReplyParentInstances.id, ReplyParentProfiles.instanceId))
    .where(
      and(
        eq(Posts.id, postId),
        eq(Posts.state, PostState.ACTIVE),
        isNotNull(Posts.currentContentId),
        eq(Instances.kind, InstanceKind.LOCAL),
        eq(Instances.state, InstanceState.ACTIVE),
        isNotNull(Instances.canonicalOrigin),
        eq(Profiles.state, ProfileState.ACTIVE),
      ),
    )
    .limit(1)
    .then(first);
  if (!source?.canonicalOrigin || !source.contentId) {
    return;
  }

  const mentionRecipients =
    source.visibility === PostVisibility.DIRECT ||
    source.visibility === PostVisibility.PUBLIC ||
    source.visibility === PostVisibility.UNLISTED
      ? await getMentionDeliveryRecipients(postId, source.contentId)
      : null;
  const historicalMentionProfileIds =
    update && mentionRecipients ? await getMentionedProfileIdsAcrossRevisions(postId) : [];
  if (
    source.visibility === PostVisibility.DIRECT &&
    !mentionRecipients?.profileIds.length &&
    !historicalMentionProfileIds.length
  ) {
    return;
  }

  const context = localOutboundFederation.createContext(new URL(source.canonicalOrigin), {
    localInstanceId: source.localInstanceId,
  });
  const projection = await projectLocalPostNote(
    context,
    postId,
    source.visibility === PostVisibility.DIRECT && mentionRecipients
      ? { directRecipientUris: mentionRecipients.actorUris }
      : undefined,
  );
  if (!projection) {
    return;
  }
  if (
    (mentionRecipients && projection.contentId !== source.contentId) ||
    (source.visibility === PostVisibility.DIRECT && projection.visibility !== PostVisibility.DIRECT)
  ) {
    return;
  }

  const objectUri = noteUri(projection.canonicalOrigin, postId);
  const activity = new (update ? Update : Create)({
    actor: context.getActorUri(projection.authorProfileId),
    ccs: projection.object.ccIds,
    id: new URL(update ? `#update-${encodeURIComponent(update.contentId)}` : '#create', objectUri),
    object: projection.object,
    published: (update && projection.lastEditedAt) ?? projection.createdAt,
    tos: projection.object.toIds,
  });
  const directProfileId =
    projection.replyParentId &&
    (projection.visibility === PostVisibility.PUBLIC ||
      projection.visibility === PostVisibility.UNLISTED) &&
    source.parentInstanceKind === InstanceKind.ACTIVITYPUB
      ? source.parentProfileId
      : null;
  await dispatchActivityPubActivity({
    activity,
    actorProfileId: projection.authorProfileId,
    context,
    directProfileIds: [
      ...(mentionRecipients?.profileIds ?? []),
      ...historicalMentionProfileIds,
      ...(directProfileId ? [directProfileId] : []),
    ],
    ...(source.visibility === PostVisibility.DIRECT ? { directOnly: true } : {}),
  });
};

export const sendLocalPostCreate = (postId: string): Promise<void> => sendLocalPostNote(postId);

export const sendLocalPostUpdate = (input: {
  readonly postId: string;
  readonly contentId: string;
}): Promise<void> => sendLocalPostNote(input.postId, { contentId: input.contentId });

export type QuoteConsentEffect = {
  readonly postId: string;
  readonly sourcePostId: string;
  readonly effectId: string;
  readonly requestUri?: string;
  readonly status?: PostQuoteConsentStatus;
};

const loadParticipant = async (postId: string) =>
  db
    .select({
      profileId: Profiles.id,
      profileState: Profiles.state,
      instanceState: Instances.state,
      kind: Instances.kind,
      canonicalOrigin: Instances.canonicalOrigin,
      instanceId: Instances.id,
      actorUri: ActivityPubActors.uri,
      inboxUri: ActivityPubActors.inboxUri,
      sharedInboxUri: ActivityPubActors.sharedInboxUri,
      postState: Posts.state,
      currentContentId: Posts.currentContentId,
    })
    .from(Posts)
    .innerJoin(Profiles, eq(Profiles.id, Posts.profileId))
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .leftJoin(ActivityPubActors, eq(ActivityPubActors.profileId, Profiles.id))
    .where(eq(Posts.id, postId))
    .limit(1)
    .then(first);

export const sendLocalPostConsentUpdate = async (effect: QuoteConsentEffect): Promise<void> => {
  const consent = await loadQuoteConsentForPost(db, effect.postId, effect.sourcePostId);
  if (!consent || (effect.status && consent.status !== effect.status)) {
    return;
  }
  const quote = await loadParticipant(effect.postId);
  if (
    !quote?.canonicalOrigin ||
    quote.kind !== InstanceKind.LOCAL ||
    quote.postState !== PostState.ACTIVE
  ) {
    return;
  }
  const forQuoteRevocation = consent.status === PostQuoteConsentStatus.REVOKED;
  if (
    !forQuoteRevocation &&
    (quote.profileState !== ProfileState.ACTIVE || quote.instanceState !== InstanceState.ACTIVE)
  ) {
    return;
  }
  const context = localOutboundFederation.createContext(new URL(quote.canonicalOrigin), {
    localInstanceId: quote.instanceId,
  });
  const projection = await projectLocalPostNote(context, effect.postId, { forQuoteRevocation });
  if (!projection) {
    if (forQuoteRevocation) {
      throw new Error(`Cannot project Quote revocation for ${effect.postId}`);
    }
    return;
  }
  const activity = new Update({
    actor: context.getActorUri(projection.authorProfileId),
    ccs: projection.object.ccIds,
    id: new URL(
      `#quote-consent-${encodeURIComponent(effect.effectId)}`,
      noteUri(projection.canonicalOrigin, effect.postId),
    ),
    object: projection.object,
    published: projection.createdAt,
    tos: projection.object.toIds,
  });
  await dispatchActivityPubActivity({
    activity,
    actorProfileId: projection.authorProfileId,
    context,
    directProfileIds: [],
  });
};

export const sendLocalPostQuoteRequest = async (effect: QuoteConsentEffect): Promise<void> => {
  const consent = await loadQuoteConsentForPost(db, effect.postId, effect.sourcePostId);
  if (!consent || consent.status !== PostQuoteConsentStatus.PENDING || !consent.requestUri) {
    return;
  }
  const [quote, source] = await Promise.all([
    loadParticipant(effect.postId),
    loadParticipant(effect.sourcePostId),
  ]);
  if (
    !quote?.canonicalOrigin ||
    quote.kind !== InstanceKind.LOCAL ||
    source?.kind !== InstanceKind.ACTIVITYPUB ||
    source.postState !== PostState.ACTIVE ||
    source.currentContentId === null ||
    source.profileState !== ProfileState.ACTIVE ||
    source.instanceState !== InstanceState.ACTIVE ||
    quote.profileState !== ProfileState.ACTIVE ||
    quote.instanceState !== InstanceState.ACTIVE
  ) {
    return;
  }
  if (!source.actorUri || !source.inboxUri) {
    throw new Error('Pending QuoteRequest delivery identity is incomplete');
  }
  const context = localOutboundFederation.createContext(new URL(quote.canonicalOrigin), {
    localInstanceId: quote.instanceId,
  });
  const instrument = await projectLocalPostQuoteRequestInstrument(
    context,
    effect.postId,
    consent.sourceUri,
    source.actorUri,
  );
  if (!instrument || instrument.id?.href !== consent.quoteUri) {
    return;
  }
  const activity = quoteInteraction.createRequest({
    actor: context.getActorUri(quote.profileId),
    id: new URL(consent.requestUri),
    instrument,
    object: new URL(consent.sourceUri),
    to: [new URL(source.actorUri)],
  });
  await dispatchActivityPubActivity({
    activity,
    actorProfileId: quote.profileId,
    context,
    directProfileIds: [source.profileId],
    includeFollowers: false,
  });
};

export const sendLocalPostQuoteDecision = async (effect: QuoteConsentEffect): Promise<void> => {
  const consent = await loadQuoteConsentForPost(db, effect.postId, effect.sourcePostId);
  if (
    !consent ||
    !effect.requestUri ||
    (consent.status !== PostQuoteConsentStatus.APPROVED &&
      consent.status !== PostQuoteConsentStatus.REJECTED) ||
    (effect.status && effect.status !== consent.status)
  ) {
    return;
  }
  const [quote, source] = await Promise.all([
    loadParticipant(effect.postId),
    loadParticipant(effect.sourcePostId),
  ]);
  if (
    !source?.canonicalOrigin ||
    source.kind !== InstanceKind.LOCAL ||
    source.postState !== PostState.ACTIVE ||
    source.currentContentId === null ||
    source.profileState !== ProfileState.ACTIVE ||
    source.instanceState !== InstanceState.ACTIVE ||
    quote?.kind !== InstanceKind.ACTIVITYPUB ||
    quote.profileState !== ProfileState.ACTIVE ||
    quote.instanceState !== InstanceState.ACTIVE
  ) {
    return;
  }
  const context = localOutboundFederation.createContext(new URL(source.canonicalOrigin), {
    localInstanceId: source.instanceId,
  });
  const actor = new URL(consent.sourceAuthorActorUri),
    quoteActor = new URL(consent.quoteAuthorActorUri),
    requestUri = new URL(effect.requestUri);
  const request = quoteInteraction.createRequest({
    actor: quoteActor,
    id: requestUri,
    instrument: new Note({
      attribution: quoteActor,
      id: new URL(consent.quoteUri),
      quote: new URL(consent.sourceUri),
      quoteUrl: new URL(consent.sourceUri),
    }),
    object: new URL(consent.sourceUri),
    to: [actor],
  });
  const activity =
    consent.status === PostQuoteConsentStatus.APPROVED
      ? quoteInteraction.createAccept({
          mode: 'polite',
          actor,
          id: new URL(`#accept-${encodeURIComponent(effect.effectId)}`, requestUri),
          request,
          authorization: quoteInteraction.createAuthorization({
            attributedTo: actor,
            id: new URL(`/ap/quote-authorization/${effect.postId}`, source.canonicalOrigin),
            interactingObject: new URL(consent.quoteUri),
            interactionTarget: new URL(consent.sourceUri),
          }),
          to: [quoteActor],
        })
      : quoteInteraction.createReject({
          mode: 'polite',
          actor,
          id: new URL(`#reject-${encodeURIComponent(effect.effectId)}`, requestUri),
          request,
          to: [quoteActor],
        });
  await dispatchActivityPubActivity({
    activity,
    actorProfileId: source.profileId,
    context,
    directProfileIds: [quote.profileId],
    includeFollowers: false,
  });
};

export const sendLocalPostQuoteRevocation = async (effect: QuoteConsentEffect): Promise<void> => {
  const consent = await loadQuoteConsentForPost(db, effect.postId, effect.sourcePostId);
  if (!consent || consent.status !== PostQuoteConsentStatus.REVOKED) {
    return;
  }
  const [quote, source] = await Promise.all([
    loadParticipant(effect.postId),
    loadParticipant(effect.sourcePostId),
  ]);
  if (!quote || !source) {
    return;
  }
  if (quote.kind === InstanceKind.LOCAL) {
    await sendLocalPostConsentUpdate({ ...effect, status: PostQuoteConsentStatus.REVOKED });
    return;
  }
  if (
    source.kind !== InstanceKind.LOCAL ||
    !source.canonicalOrigin ||
    !quote.actorUri ||
    !quote.inboxUri
  ) {
    return;
  }
  const context = localOutboundFederation.createContext(new URL(source.canonicalOrigin), {
    localInstanceId: source.instanceId,
  });
  const authorizationUri = new URL(
    `/ap/quote-authorization/${effect.postId}`,
    source.canonicalOrigin,
  );
  const activity = new Delete({
    actor: context.getActorUri(source.profileId),
    id: new URL(`#revoke-${encodeURIComponent(effect.effectId)}`, authorizationUri),
    object: authorizationUri,
    target: new URL(consent.sourceUri),
    tos: [new URL(quote.actorUri)],
  });
  const recipient: Recipient = {
    endpoints: quote.sharedInboxUri ? { sharedInbox: new URL(quote.sharedInboxUri) } : null,
    id: new URL(quote.actorUri),
    inboxId: new URL(quote.inboxUri),
  };
  await context.sendActivity({ identifier: source.profileId }, [recipient], activity, {
    preferSharedInbox: true,
  });
};

export const sendLocalPostQuoteRevocations = async (sourcePostId: string): Promise<void> => {
  const source = await loadParticipant(sourcePostId);
  if (source?.postState !== PostState.DELETED) {
    return;
  }
  const quotes = await db
    .select({ postId: Posts.id })
    .from(Posts)
    .where(
      and(
        eq(Posts.repostSourceId, sourcePostId),
        eq(Posts.quoteConsentStatus, PostQuoteConsentStatus.REVOKED),
      ),
    );
  let firstFailure: unknown;
  for (const quote of quotes) {
    try {
      await sendLocalPostQuoteRevocation({
        postId: quote.postId,
        sourcePostId,
        effectId: `source-delete:${sourcePostId}:quote-revoke:${quote.postId}`,
      });
    } catch (error) {
      firstFailure ??= error;
    }
  }
  if (firstFailure) {
    throw firstFailure;
  }
};

export const sendLocalPostDelete = async (postId: string): Promise<void> => {
  const source = await db
    .select({
      authorProfileId: Profiles.id,
      canonicalOrigin: Instances.canonicalOrigin,
      contentId: Posts.currentContentId,
      deletedAt: Posts.deletedAt,
      localInstanceId: Instances.id,
      parentInstanceKind: ReplyParentInstances.kind,
      parentProfileId: ReplyParentProfiles.id,
      replyParentId: Posts.replyParentId,
      visibility: Posts.visibility,
    })
    .from(Posts)
    .innerJoin(Profiles, eq(Profiles.id, Posts.profileId))
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .leftJoin(ReplyParents, eq(ReplyParents.id, Posts.replyParentId))
    .leftJoin(ReplyParentProfiles, eq(ReplyParentProfiles.id, ReplyParents.profileId))
    .leftJoin(ReplyParentInstances, eq(ReplyParentInstances.id, ReplyParentProfiles.instanceId))
    .where(
      and(
        eq(Posts.id, postId),
        eq(Posts.state, PostState.DELETED),
        isNotNull(Posts.currentContentId),
        isNotNull(Posts.deletedAt),
        eq(Instances.kind, InstanceKind.LOCAL),
        eq(Instances.state, InstanceState.ACTIVE),
        isNotNull(Instances.canonicalOrigin),
      ),
    )
    .limit(1)
    .then(first);
  if (!source?.canonicalOrigin || !source.contentId || !source.deletedAt) {
    return;
  }

  const mentionRecipients =
    source.visibility === PostVisibility.DIRECT ||
    source.visibility === PostVisibility.PUBLIC ||
    source.visibility === PostVisibility.UNLISTED
      ? await getMentionDeliveryRecipients(postId, source.contentId)
      : null;
  if (source.visibility === PostVisibility.DIRECT && !mentionRecipients?.profileIds.length) {
    return;
  }

  const context = localOutboundFederation.createContext(new URL(source.canonicalOrigin), {
    localInstanceId: source.localInstanceId,
  });
  const actorUri = context.getActorUri(source.authorProfileId);
  const followersUri = getFollowersUri(actorUri);
  const objectUri = noteUri(source.canonicalOrigin, postId);
  const activity = new Delete({
    actor: actorUri,
    ccs:
      source.visibility === PostVisibility.PUBLIC
        ? [followersUri, ...(mentionRecipients?.actorUris ?? [])]
        : source.visibility === PostVisibility.UNLISTED
          ? [PUBLIC_COLLECTION, ...(mentionRecipients?.actorUris ?? [])]
          : [],
    id: new URL('#delete', objectUri),
    object: objectUri,
    published: source.deletedAt,
    tos:
      source.visibility === PostVisibility.DIRECT && mentionRecipients
        ? mentionRecipients.actorUris
        : source.visibility === PostVisibility.PUBLIC
          ? [PUBLIC_COLLECTION]
          : [followersUri],
  });
  const directProfileId =
    source.replyParentId &&
    (source.visibility === PostVisibility.PUBLIC ||
      source.visibility === PostVisibility.UNLISTED) &&
    source.parentInstanceKind === InstanceKind.ACTIVITYPUB
      ? source.parentProfileId
      : null;
  await dispatchActivityPubActivity({
    activity,
    actorProfileId: source.authorProfileId,
    context,
    directProfileIds: [
      ...(mentionRecipients?.profileIds ?? []),
      ...(directProfileId ? [directProfileId] : []),
    ],
    ...(source.visibility === PostVisibility.DIRECT ? { directOnly: true } : {}),
  });
};
