import { and, eq, inArray, isNotNull, isNull, ne, notExists, or, sql } from 'drizzle-orm';
import {
  ActivityPubPosts,
  db,
  first,
  firstOrThrow,
  getDatabaseConnection,
  Hashtags,
  Instances,
  isUniqueViolation,
  Media,
  PostContentHashtags,
  PostContents,
  PostMentions,
  Posts,
  ProfileBlocks,
  ProfileFollows,
  Profiles,
  uuidv7,
} from '../db';
import {
  InstanceKind,
  InstanceState,
  MediaSource,
  MediaState,
  PostQuoteConsentStatus,
  PostState,
  PostVisibility,
  ProfileState,
} from '../enums';
import { NotFoundError, PermissionDeniedError, ValidationError } from '../error';
import {
  getPostContentMediaIds,
  normalizePostContentPlainText,
  readPostContentDocumentV1,
} from '../post-content';
import {
  applyRemotePostContentHashtags,
  arePostContentRevisionsEqual,
  canonicalizePostContentDocument,
  findRemotePostContentHashtags,
  getPostContentMentionProfileIds,
  postContentDocumentFromTextAndMedia,
  postContentDocumentToText,
  postContentHashtagCandidatesFromText,
  validateLocalPostContentDocument,
} from '../post-content/server';
import { normalizeHashtag } from '../validation/hashtag';
import { postVisibilityCondition } from '../visibility/post';
import { revokePostQuoteConsentsForSource } from './post-quote-consent';
import { validatePostStructure } from './post-structure';
import { assertProfilePairIsNotBlocked } from './profile-block-policy';
import type { DatabaseHandle, Transaction } from '../db';
import type {
  ActivityPubPostInput,
  LegacyLocalPostInput,
  LocalPostInput,
  PostCreateInput,
  PostOrigin,
  RemoteMediaCandidate,
  RepostInput,
} from '../post/inputs';
import type { PostContentDocumentV1 } from '../post-content';
import type {
  PostContentHashtagReference,
  PostContentMentionReference,
} from '../post-content/server';
import type {
  RemotePostEditInput,
  RemotePostEditMediaCandidate,
  RemotePostEditResult,
} from '../temporal/remote-post';

export type RepostResult = {
  readonly created: boolean;
  readonly repost: typeof Posts.$inferSelect;
};

export type CreatedPost = {
  content: typeof PostContents.$inferSelect;
  created: true;
  post: typeof Posts.$inferSelect;
};

export type DuplicatePost = { created: false };

export const resolveActivityPubPostCreatedAt = ({
  publishedAt,
  receivedAt,
}: Pick<ActivityPubPostInput, 'publishedAt' | 'receivedAt'>): Temporal.Instant =>
  publishedAt && Temporal.Instant.compare(publishedAt, receivedAt) < 0 ? publishedAt : receivedAt;

const upsertHashtags = async (
  tx: Transaction,
  namesAndDisplayNames: ReadonlyMap<string, string>,
) => {
  if (namesAndDisplayNames.size === 0) {
    return new Map<string, string>();
  }

  const names = [...namesAndDisplayNames.keys()];
  await tx
    .insert(Hashtags)
    .values(
      [...namesAndDisplayNames]
        .map(([name, displayName]) => ({ displayName, name }))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    )
    .onConflictDoNothing({ target: Hashtags.name });

  const hashtagRows = await tx
    .select({ id: Hashtags.id, name: Hashtags.name })
    .from(Hashtags)
    .where(inArray(Hashtags.name, names));
  return new Map(hashtagRows.map(({ id, name }) => [name, id]));
};

export const resolveLocalPostHashtags = async (
  tx: Transaction,
  bodyText: string,
  mentions: readonly PostContentMentionReference[],
) => {
  const candidates = postContentHashtagCandidatesFromText(bodyText, mentions);
  if (candidates.length === 0) {
    return { hashtagIds: [], references: [] as PostContentHashtagReference[] };
  }

  const namesAndDisplayNames = new Map<string, string>();
  for (const { end, start } of candidates) {
    const { displayName, name } = normalizeHashtag(bodyText.slice(start, end));
    if (!namesAndDisplayNames.has(name)) {
      namesAndDisplayNames.set(name, displayName);
    }
  }
  const hashtagIdsByName = await upsertHashtags(tx, namesAndDisplayNames);
  const references = candidates.map(({ end, start }) => {
    const { name } = normalizeHashtag(bodyText.slice(start, end));
    return { end, hashtagId: hashtagIdsByName.get(name)!, start };
  });

  return {
    hashtagIds: [...new Set(references.map(({ hashtagId }) => hashtagId))],
    references,
  };
};

const resolveRemotePostHashtags = async (
  tx: Transaction,
  document: PostContentDocumentV1,
  hashtagNames: readonly string[],
) => {
  const matches = findRemotePostContentHashtags(document, hashtagNames);
  if (matches.length === 0) {
    return { document, hashtagIds: [] as string[] };
  }

  const namesAndDisplayNames = new Map<string, string>();
  for (const { name: typedName } of matches) {
    const { displayName, name } = normalizeHashtag(typedName);
    if (!namesAndDisplayNames.has(name)) {
      namesAndDisplayNames.set(name, displayName);
    }
  }
  const hashtagIdsByName = await upsertHashtags(tx, namesAndDisplayNames);
  const matchesWithIds = matches.map((match) => ({
    ...match,
    hashtagId: hashtagIdsByName.get(normalizeHashtag(match.name).name)!,
  }));

  return {
    document: applyRemotePostContentHashtags(document, matchesWithIds),
    hashtagIds: [...new Set(matchesWithIds.map(({ hashtagId }) => hashtagId))],
  };
};

export const isActivityPubPostUriConflict = (error: unknown): boolean => {
  if (!isUniqueViolation(error) || !error || typeof error !== 'object' || !('cause' in error)) {
    return false;
  }

  const { cause } = error;
  return (
    !!cause &&
    typeof cause === 'object' &&
    'constraint_name' in cause &&
    cause.constraint_name === 'activitypub_post_uri_key'
  );
};

const findVisiblePost = async (
  tx: Transaction,
  { actorProfileId, postId }: { actorProfileId: string; postId: string },
) =>
  tx
    .select({
      currentContentId: Posts.currentContentId,
      id: Posts.id,
      profileId: Posts.profileId,
      visibility: Posts.visibility,
    })
    .from(Posts)
    .innerJoin(Profiles, eq(Profiles.id, Posts.profileId))
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .leftJoin(
      ProfileFollows,
      and(
        eq(ProfileFollows.followerProfileId, actorProfileId),
        eq(ProfileFollows.followeeProfileId, Posts.profileId),
      ),
    )
    .where(
      and(
        eq(Posts.id, postId),
        postVisibilityCondition({
          columns: {
            authorProfileId: Posts.profileId,
            authorVisible: and(
              eq(Profiles.state, ProfileState.ACTIVE),
              ne(Instances.state, InstanceState.SUSPENDED),
            )!,
            postContentId: Posts.currentContentId,
            postId: Posts.id,
            postState: Posts.state,
            postVisibility: Posts.visibility,
          },
          viewerFollowsAuthor: isNotNull(ProfileFollows.id),
          viewerProfileId: actorProfileId,
        }),
      ),
    )
    .limit(1)
    .then(first);

const findVisibleQuoteSource = async (
  tx: Transaction,
  { actorProfileId, postId }: { actorProfileId: string; postId: string },
) =>
  tx
    .select({
      currentContentId: Posts.currentContentId,
      id: Posts.id,
      instanceKind: Instances.kind,
      profileId: Posts.profileId,
      visibility: Posts.visibility,
    })
    .from(Posts)
    .innerJoin(Profiles, eq(Profiles.id, Posts.profileId))
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .leftJoin(
      ProfileFollows,
      and(
        eq(ProfileFollows.followerProfileId, actorProfileId),
        eq(ProfileFollows.followeeProfileId, Posts.profileId),
      ),
    )
    .where(
      and(
        eq(Posts.id, postId),
        notExists(
          tx
            .select({ id: ProfileBlocks.id })
            .from(ProfileBlocks)
            .where(
              or(
                and(
                  eq(ProfileBlocks.ownerProfileId, actorProfileId),
                  eq(ProfileBlocks.targetProfileId, Posts.profileId),
                ),
                and(
                  eq(ProfileBlocks.ownerProfileId, Posts.profileId),
                  eq(ProfileBlocks.targetProfileId, actorProfileId),
                ),
              ),
            ),
        ),
        postVisibilityCondition({
          columns: {
            authorProfileId: Posts.profileId,
            authorVisible: and(
              eq(Profiles.state, ProfileState.ACTIVE),
              ne(Instances.state, InstanceState.SUSPENDED),
            )!,
            postContentId: Posts.currentContentId,
            postId: Posts.id,
            postState: Posts.state,
            postVisibility: Posts.visibility,
          },
          viewerFollowsAuthor: isNotNull(ProfileFollows.id),
          viewerProfileId: actorProfileId,
        }),
      ),
    )
    .limit(1)
    .for('share', { of: Posts })
    .then(first);

const validateQuoteSource = async (
  tx: Transaction,
  { actorProfileId, postId }: { actorProfileId: string; postId: string },
) => {
  const source = await findVisibleQuoteSource(tx, { actorProfileId, postId });
  if (!source) {
    throw new NotFoundError('Post not found');
  }
  if (source.currentContentId === null) {
    throw new ValidationError('Post cannot be quoted', { field: 'repostSourceId' });
  }
  if (source.profileId !== actorProfileId && source.visibility === PostVisibility.FOLLOWERS) {
    throw new ValidationError('Post cannot be quoted', { field: 'repostSourceId' });
  }
  if (source.visibility === PostVisibility.DIRECT) {
    throw new ValidationError('Post cannot be quoted', { field: 'repostSourceId' });
  }
  if (source.instanceKind === InstanceKind.ACTIVITYPUB) {
    throw new ValidationError('Quote approval is not available', { field: 'repostSourceId' });
  }
  return source;
};

const resolveRepostVisibility = (
  source: {
    readonly profileId: string;
    readonly visibility: PostVisibility;
  },
  actorProfileId: string,
): PostVisibility => {
  if (
    source.visibility === PostVisibility.PUBLIC ||
    source.visibility === PostVisibility.UNLISTED
  ) {
    return PostVisibility.UNLISTED;
  }
  if (source.visibility === PostVisibility.FOLLOWERS && source.profileId === actorProfileId) {
    return PostVisibility.FOLLOWERS;
  }
  throw new ValidationError('Post cannot be reposted', { field: 'sourceId' });
};

const createOrFindRepost = async (
  tx: Transaction,
  {
    actorAccountId,
    actorProfileId,
    sourcePostId,
  }: {
    readonly actorAccountId: string | null;
    readonly actorProfileId: string;
    readonly sourcePostId: string;
  },
) => {
  const source = await findVisiblePost(tx, {
    actorProfileId,
    postId: sourcePostId,
  });
  if (!source) {
    throw new NotFoundError('Post not found');
  }
  await assertProfilePairIsNotBlocked(tx, {
    notFoundMessage: 'Post not found',
    firstProfileId: actorProfileId,
    secondProfileId: source.profileId,
  });
  if (source.currentContentId === null) {
    throw new ValidationError('Post cannot be reposted', { field: 'sourceId' });
  }

  const visibility = resolveRepostVisibility(source, actorProfileId);
  const inserted = await tx
    .insert(Posts)
    .values({
      actorAccountId,
      profileId: actorProfileId,
      repostSourceId: source.id,
      state: PostState.ACTIVE,
      visibility,
    })
    .onConflictDoNothing()
    .returning()
    .then(first);
  if (inserted) {
    return { created: true as const, repost: inserted };
  }

  const existing = await tx
    .select()
    .from(Posts)
    .where(
      and(
        eq(Posts.profileId, actorProfileId),
        eq(Posts.repostSourceId, source.id),
        eq(Posts.state, PostState.ACTIVE),
        isNull(Posts.currentContentId),
      ),
    )
    .limit(1)
    .then(first);
  if (!existing) {
    throw new Error('Repost not found after insert conflict');
  }

  return { created: false as const, repost: existing };
};

const saveCurrentAnnounce = async (
  tx: Transaction,
  {
    activityUri,
    actorProfileId,
    postId,
    publishedAt,
    receivedAt,
    sourcePostId,
  }: {
    readonly activityUri: string;
    readonly actorProfileId: string;
    readonly postId: string;
    readonly publishedAt: Temporal.Instant | null;
    readonly receivedAt: Temporal.Instant;
    readonly sourcePostId: string;
  },
): Promise<boolean> => {
  const existing = await tx
    .select({
      currentContentId: Posts.currentContentId,
      mappingId: ActivityPubPosts.id,
      postId: ActivityPubPosts.postId,
      postProfileId: Posts.profileId,
      postRepostSourceId: Posts.repostSourceId,
      postState: Posts.state,
      replyParentId: Posts.replyParentId,
      uri: ActivityPubPosts.uri,
    })
    .from(ActivityPubPosts)
    .innerJoin(Posts, eq(Posts.id, ActivityPubPosts.postId))
    .where(or(eq(ActivityPubPosts.postId, postId), eq(ActivityPubPosts.uri, activityUri)));

  const current = existing.find((row) => row.postId === postId);
  const collision = existing.find((row) => row.uri === activityUri && row.postId !== postId);
  if (collision) {
    const isPriorDeletedGeneration =
      collision.postProfileId === actorProfileId &&
      collision.postRepostSourceId === sourcePostId &&
      collision.currentContentId === null &&
      collision.replyParentId === null &&
      collision.postState === PostState.DELETED;
    if (!isPriorDeletedGeneration) {
      throw new ValidationError('Announce id is already assigned', { field: 'id' });
    }

    await tx.delete(ActivityPubPosts).where(eq(ActivityPubPosts.id, collision.mappingId));
  }

  if (!current) {
    await tx.insert(ActivityPubPosts).values({
      postId,
      publishedAt,
      receivedAt,
      uri: activityUri,
    });
    return true;
  }

  if (
    current.postState !== PostState.ACTIVE ||
    current.currentContentId !== null ||
    current.replyParentId !== null ||
    current.postRepostSourceId !== sourcePostId
  ) {
    return false;
  }

  await tx
    .update(ActivityPubPosts)
    .set({ publishedAt, receivedAt, uri: activityUri })
    .where(eq(ActivityPubPosts.id, current.mappingId));
  return true;
};

const materializeRemoteMedia = async (
  tx: Transaction,
  {
    candidates,
    profileId,
  }: {
    candidates: readonly RemoteMediaCandidate[];
    profileId: string;
  },
) => {
  if (candidates.length > 4) {
    throw new ValidationError('Remote Media cannot be attached', { field: 'media' });
  }

  const materialized: { mediaId: string }[] = [];
  for (const candidate of candidates) {
    const media = await tx
      .insert(Media)
      .values({
        ...candidate,
        profileId,
        source: MediaSource.REMOTE,
        state: MediaState.READY,
      })
      .returning({ id: Media.id })
      .then(firstOrThrow);
    materialized.push({ mediaId: media.id });
  }
  return materialized;
};

export const deletePostPersisted = async ({
  actorProfileId,
  postId,
}: {
  readonly actorProfileId: string;
  readonly origin: PostOrigin;
  readonly postId: string;
}) => {
  return db.transaction(async (tx) => {
    const post = await tx
      .select({
        currentContentId: Posts.currentContentId,
        state: Posts.state,
        profileId: Posts.profileId,
        replyParentId: Posts.replyParentId,
        repostSourceId: Posts.repostSourceId,
      })
      .from(Posts)
      .where(eq(Posts.id, postId))
      .limit(1)
      .for('update')
      .then(first);
    if (!post) {
      throw new NotFoundError('Post not found');
    }

    if (post.profileId !== actorProfileId) {
      throw new PermissionDeniedError('Post author permission is required');
    }

    const deleted = await tx
      .update(Posts)
      .set({ deletedAt: sql`now()`, state: PostState.DELETED })
      .where(
        and(
          eq(Posts.id, postId),
          eq(Posts.profileId, actorProfileId),
          eq(Posts.state, PostState.ACTIVE),
        ),
      )
      .returning({
        id: Posts.id,
      })
      .then(first);

    const revokedQuoteIds =
      (deleted || post.state === PostState.DELETED) && post.currentContentId !== null
        ? (await revokePostQuoteConsentsForSource(tx, postId)).map(({ id }) => id).sort()
        : [];

    const sourcePostId =
      post.currentContentId === null && post.replyParentId === null ? post.repostSourceId : null;
    return {
      deleted,
      revokedQuoteIds,
      result: { postId, replyParentId: post.replyParentId, sourcePostId },
    };
  });
};

export async function repostPostPersisted(input: RepostInput): Promise<RepostResult> {
  return db.transaction(async (tx) => {
    let materialized = await createOrFindRepost(tx, {
      actorAccountId: input.origin === 'LOCAL' ? (input.actorAccountId ?? null) : null,
      actorProfileId: input.actorProfileId,
      sourcePostId: input.sourcePostId,
    });

    if (input.origin === 'ACTIVITYPUB') {
      const save = (postId: string) =>
        saveCurrentAnnounce(tx, {
          activityUri: input.activityUri,
          actorProfileId: input.actorProfileId,
          postId,
          publishedAt: input.publishedAt,
          receivedAt: input.receivedAt,
          sourcePostId: input.sourcePostId,
        });

      if (!(await save(materialized.repost.id))) {
        materialized = await createOrFindRepost(tx, {
          actorAccountId: null,
          actorProfileId: input.actorProfileId,
          sourcePostId: input.sourcePostId,
        });
        if (!(await save(materialized.repost.id))) {
          throw new Error('Active Repost not found after current Announce materialization');
        }
      }
    }

    return materialized;
  });
}

export const createPostInTransaction = async (
  tx: Transaction,
  input: PostCreateInput | LegacyLocalPostInput,
  postId?: string,
  initialContentId?: string,
): Promise<CreatedPost> => {
  let document: PostContentDocumentV1;
  let postContentHashtagIds: string[] = [];
  if (input.origin === 'LOCAL' && 'document' in input) {
    const canonical = validateLocalPostContentDocument(input.document, input.authoredBodyText);
    const bodyText = postContentDocumentToText(canonical);
    const resolved = await resolveRemotePostHashtags(
      tx,
      canonical,
      postContentHashtagCandidatesFromText(bodyText, []).map(({ start, end }) =>
        bodyText.slice(start, end),
      ),
    );
    document = resolved.document;
    postContentHashtagIds = resolved.hashtagIds;
  } else if (input.origin === 'LOCAL') {
    const bodyText = normalizePostContentPlainText(input.bodyText);
    const mentions = input.mentions ?? [];
    const { hashtagIds, references } = await resolveLocalPostHashtags(tx, bodyText, mentions);
    postContentHashtagIds = hashtagIds;
    document = validateLocalPostContentDocument(
      postContentDocumentFromTextAndMedia(
        bodyText,
        (input.media ?? []).map(({ mediaId }) => ({ mediaId })),
        input.sensitiveMedia ?? false,
        input.contentWarning ?? null,
        mentions,
        references,
      ),
      bodyText,
    );
  } else {
    const resolved = await resolveRemotePostHashtags(tx, input.document, input.hashtagNames ?? []);
    document = resolved.document;
    postContentHashtagIds = resolved.hashtagIds;
  }
  if (
    input.origin === 'LOCAL' &&
    input.replyParentId !== undefined &&
    input.repostSourceId !== undefined
  ) {
    throw new ValidationError('Post cannot have a Reply Parent and Quote Source', {
      field: 'repostSourceId',
    });
  }

  if (input.origin === 'LOCAL') {
    const media = input.media ?? [];
    const mediaIds = media.map(({ mediaId }) => mediaId);
    if (new Set(mediaIds).size !== mediaIds.length) {
      throw new ValidationError('Media cannot be attached', { field: 'media' });
    }
    if (mediaIds.length > 0) {
      if (!input.accountId) {
        throw new ValidationError('Media cannot be attached', { field: 'media' });
      }
      const attachableMedia = await tx
        .select({ id: Media.id })
        .from(Media)
        .where(
          and(
            inArray(Media.id, mediaIds),
            eq(Media.accountId, input.accountId),
            eq(Media.source, MediaSource.LOCAL),
            eq(Media.state, MediaState.READY),
          ),
        );
      if (attachableMedia.length !== mediaIds.length) {
        throw new ValidationError('Media cannot be attached', { field: 'media' });
      }
      for (const { altText, mediaId } of media) {
        await tx.update(Media).set({ altText }).where(eq(Media.id, mediaId));
      }
    }
  }

  if (input.replyParentId !== undefined) {
    const parent =
      input.origin === 'LOCAL'
        ? await findVisiblePost(tx, {
            actorProfileId: input.profileId,
            postId: input.replyParentId,
          })
        : await tx
            .select({
              currentContentId: Posts.currentContentId,
              id: Posts.id,
              profileId: Posts.profileId,
            })
            .from(Posts)
            .where(and(eq(Posts.id, input.replyParentId), eq(Posts.state, PostState.ACTIVE)))
            .limit(1)
            .then(first);
    if (!parent) {
      throw new NotFoundError('Post not found');
    }
    await assertProfilePairIsNotBlocked(tx, {
      notFoundMessage: 'Post not found',
      firstProfileId: input.profileId,
      secondProfileId: parent.profileId,
    });
    if (parent.currentContentId === null) {
      throw new ValidationError('Reply Parent must have content', {
        field: 'replyParentId',
      });
    }
  }

  if (input.origin === 'LOCAL' && input.repostSourceId !== undefined) {
    await validateQuoteSource(tx, {
      actorProfileId: input.profileId,
      postId: input.repostSourceId,
    });
  }

  const createdAt =
    input.origin === 'ACTIVITYPUB' ? resolveActivityPubPostCreatedAt(input) : undefined;
  if (input.origin === 'ACTIVITYPUB') {
    const media = await materializeRemoteMedia(tx, {
      candidates: input.media ?? [],
      profileId: input.profileId,
    });
    if (media.length > 0) {
      document = canonicalizePostContentDocument({
        ...document,
        body: {
          ...document.body,
          content: [
            ...document.body.content,
            ...media.map(({ mediaId }) => ({
              attrs: { mediaId },
              type: 'media' as const,
            })),
          ],
        },
      });
    }
  }

  const bodyMentionProfileIds = getPostContentMentionProfileIds(document);
  const bodyMentionProfileIdSet = new Set(bodyMentionProfileIds);
  const mentionProfileIds = new Set(
    input.origin === 'ACTIVITYPUB'
      ? input.mentionProfileIds.filter((profileId) => bodyMentionProfileIdSet.has(profileId))
      : bodyMentionProfileIds,
  );

  const content = await tx
    .insert(PostContents)
    .values({
      id: initialContentId,
      createdAt: input.origin === 'ACTIVITYPUB' ? input.receivedAt : undefined,
      document,
      postId: null,
    })
    .returning()
    .then(firstOrThrow);

  if (postContentHashtagIds.length > 0) {
    await tx.insert(PostContentHashtags).values(
      postContentHashtagIds.map((hashtagId) => ({
        hashtagId,
        postContentId: content.id,
      })),
    );
  }

  const reserved =
    postId === undefined
      ? undefined
      : await tx.select({ id: Posts.id }).from(Posts).where(eq(Posts.id, postId)).then(first);
  const post =
    reserved === undefined
      ? await tx
          .insert(Posts)
          .values({
            actorAccountId: input.origin === 'LOCAL' ? (input.accountId ?? null) : null,
            createdAt,
            currentContentId: content.id,
            id: postId ?? (createdAt === undefined ? undefined : uuidv7(createdAt.toString())),
            profileId: input.profileId,
            repostSourceId: input.origin === 'LOCAL' ? (input.repostSourceId ?? null) : undefined,
            quoteConsentStatus:
              input.origin === 'LOCAL' && input.repostSourceId !== undefined
                ? PostQuoteConsentStatus.APPROVED
                : undefined,
            state: PostState.ACTIVE,
            visibility: input.visibility,
          })
          .returning()
          .then(firstOrThrow)
      : await tx
          .update(Posts)
          .set({
            currentContentId: content.id,
            ...(createdAt === undefined ? {} : { createdAt }),
            quoteConsentStatus:
              input.origin === 'LOCAL' && input.repostSourceId !== undefined
                ? PostQuoteConsentStatus.APPROVED
                : null,
            repostSourceId: input.origin === 'LOCAL' ? (input.repostSourceId ?? null) : null,
          })
          .where(eq(Posts.id, reserved.id))
          .returning()
          .then(firstOrThrow);

  if (input.origin === 'ACTIVITYPUB') {
    await tx.insert(ActivityPubPosts).values({
      isReply: input.isReply,
      postId: post.id,
      publishedAt: input.publishedAt,
      receivedAt: input.receivedAt,
      uri: input.objectUri,
    });
  }

  if (mentionProfileIds.size > 0) {
    await tx.insert(PostMentions).values(
      [...mentionProfileIds].map((profileId) => ({
        postContentId: content.id,
        postId: post.id,
        profileId,
      })),
    );
  }

  validatePostStructure({
    currentContentId: post.currentContentId,
    id: post.id,
    replyParentId: input.replyParentId ?? null,
    repostSourceId: post.repostSourceId,
  });

  const linkedPost =
    input.replyParentId === undefined
      ? post
      : await tx
          .update(Posts)
          .set({ replyParentId: input.replyParentId })
          .where(eq(Posts.id, post.id))
          .returning()
          .then(firstOrThrow);
  const linkedContent = await tx
    .update(PostContents)
    .set({ postId: post.id })
    .where(eq(PostContents.id, content.id))
    .returning()
    .then(firstOrThrow);

  return { content: linkedContent, created: true, post: linkedPost };
};

export function createPostPersisted(
  input: LocalPostInput | LegacyLocalPostInput,
  postId?: string,
  handle?: DatabaseHandle,
  initialContentId?: string,
): Promise<CreatedPost>;
export function createPostPersisted(
  input: ActivityPubPostInput,
  postId?: string,
  handle?: DatabaseHandle,
  initialContentId?: string,
): Promise<CreatedPost | DuplicatePost>;
export function createPostPersisted(
  input: PostCreateInput | LegacyLocalPostInput,
  postId?: string,
  handle?: DatabaseHandle,
  initialContentId?: string,
): Promise<CreatedPost | DuplicatePost>;
export async function createPostPersisted(
  input: PostCreateInput | LegacyLocalPostInput,
  postId?: string,
  handle?: DatabaseHandle,
  initialContentId?: string,
): Promise<CreatedPost | DuplicatePost> {
  try {
    return await getDatabaseConnection(handle).transaction(async (tx) => {
      if (postId) {
        const existing = await tx.select().from(Posts).where(eq(Posts.id, postId)).then(first);
        if (existing) {
          if (initialContentId && existing.currentContentId !== initialContentId) {
            throw new ValidationError(
              'Quote admission payload does not match its original submission',
              { field: 'admissionId' },
            );
          }
          if (existing.profileId !== input.profileId || !existing.currentContentId) {
            throw new PermissionDeniedError('Post create identity does not match');
          }
          const content = await tx
            .select()
            .from(PostContents)
            .where(eq(PostContents.id, existing.currentContentId))
            .then(firstOrThrow);
          return { created: true as const, post: existing, content };
        }
      }
      return createPostInTransaction(tx, input, postId, initialContentId);
    });
  } catch (error) {
    if (input.origin !== 'ACTIVITYPUB' || !isActivityPubPostUriConflict(error)) {
      throw error;
    }
    return { created: false };
  }
}

type RemotePostEditWriteInput = RemotePostEditInput & { readonly contentId: string };

class RemotePostEditUnchanged extends Error {
  readonly postId: string;

  constructor(postId: string) {
    super('Remote Post edit content is unchanged');
    this.postId = postId;
  }
}

const resolveRemotePostEditMediaIds = async (
  tx: Transaction,
  {
    candidates,
    currentDocument,
    profileId,
  }: {
    readonly candidates: readonly RemotePostEditMediaCandidate[];
    readonly currentDocument: PostContentDocumentV1;
    readonly profileId: string;
  },
): Promise<string[]> => {
  if (candidates.length > 4) {
    throw new ValidationError('Remote Media cannot be attached', { field: 'media' });
  }

  const currentMediaIds = [...new Set(getPostContentMediaIds(currentDocument))];
  const reusable =
    currentMediaIds.length === 0
      ? []
      : await tx
          .select({
            altText: Media.altText,
            id: Media.id,
            mediaType: Media.mediaType,
            url: Media.url,
          })
          .from(Media)
          .where(inArray(Media.id, currentMediaIds));

  const mediaIds: string[] = [];
  for (const candidate of candidates) {
    const reusableIndex = reusable.findIndex(
      (media) =>
        media.url === candidate.url &&
        media.altText === candidate.altText &&
        media.mediaType === candidate.mediaType,
    );
    if (reusableIndex !== -1) {
      mediaIds.push(reusable[reusableIndex]!.id);
      reusable.splice(reusableIndex, 1);
      continue;
    }

    const media = await tx
      .insert(Media)
      .values({
        ...candidate,
        profileId,
        source: MediaSource.REMOTE,
        state: MediaState.READY,
      })
      .returning({ id: Media.id })
      .then(firstOrThrow);
    mediaIds.push(media.id);
  }
  return mediaIds;
};

const editRemotePostInTransaction = async (
  tx: Transaction,
  input: RemotePostEditWriteInput,
): Promise<RemotePostEditResult> => {
  const committedRevision = await tx
    .select({ id: PostContents.id })
    .from(PostContents)
    .where(eq(PostContents.id, input.contentId))
    .then(first);
  if (committedRevision) {
    return { status: 'updated', postId: input.postId, contentId: input.contentId };
  }

  const post = await tx
    .select({
      currentContentId: Posts.currentContentId,
      lastEditedAt: Posts.lastEditedAt,
      profileId: Posts.profileId,
      state: Posts.state,
    })
    .from(Posts)
    .where(eq(Posts.id, input.postId))
    .limit(1)
    .for('update')
    .then(first);
  if (
    !post ||
    post.state !== PostState.ACTIVE ||
    post.currentContentId === null ||
    post.profileId !== input.authorProfileId
  ) {
    return { status: 'inactive', postId: input.postId };
  }

  const editedAt = Temporal.Instant.from(input.editedAt);
  if (post.lastEditedAt !== null && Temporal.Instant.compare(editedAt, post.lastEditedAt) <= 0) {
    return { status: 'stale', postId: input.postId };
  }

  const currentRow = await tx
    .select({ document: PostContents.document })
    .from(PostContents)
    .where(eq(PostContents.id, post.currentContentId))
    .then(firstOrThrow);
  const currentDocument = readPostContentDocumentV1(currentRow.document);
  if (!currentDocument) {
    throw new Error('Post content document is invalid');
  }

  const resolved = await resolveRemotePostHashtags(tx, input.document, input.hashtagNames);
  const mediaIds = await resolveRemotePostEditMediaIds(tx, {
    candidates: input.media,
    currentDocument,
    profileId: input.authorProfileId,
  });
  let document = resolved.document;
  if (mediaIds.length > 0) {
    document = canonicalizePostContentDocument({
      ...document,
      body: {
        ...document.body,
        content: [
          ...document.body.content,
          ...mediaIds.map((mediaId) => ({
            attrs: { mediaId },
            type: 'media' as const,
          })),
        ],
      },
    });
  }

  if (arePostContentRevisionsEqual(currentDocument, document)) {
    throw new RemotePostEditUnchanged(input.postId);
  }

  await tx.insert(PostContents).values({
    id: input.contentId,
    createdAt: sql`clock_timestamp()`,
    document,
    postId: input.postId,
  });
  await tx
    .update(Posts)
    .set({ currentContentId: input.contentId, lastEditedAt: editedAt })
    .where(eq(Posts.id, input.postId));

  if (resolved.hashtagIds.length > 0) {
    await tx.insert(PostContentHashtags).values(
      resolved.hashtagIds.map((hashtagId) => ({
        hashtagId,
        postContentId: input.contentId,
      })),
    );
  }

  await tx.update(PostMentions).set({ postId: null }).where(eq(PostMentions.postId, input.postId));
  const bodyMentionProfileIds = new Set(getPostContentMentionProfileIds(document));
  const mentionProfileIds = [...new Set(input.mentionProfileIds)].filter((profileId) =>
    bodyMentionProfileIds.has(profileId),
  );
  if (mentionProfileIds.length > 0) {
    await tx.insert(PostMentions).values(
      mentionProfileIds.map((profileId) => ({
        postContentId: input.contentId,
        postId: input.postId,
        profileId,
      })),
    );
  }

  return { status: 'updated', postId: input.postId, contentId: input.contentId };
};

export const editRemotePostPersisted = async (
  input: RemotePostEditWriteInput,
): Promise<RemotePostEditResult> => {
  try {
    return await db.transaction((tx) => editRemotePostInTransaction(tx, input));
  } catch (error) {
    if (error instanceof RemotePostEditUnchanged) {
      return { status: 'unchanged', postId: error.postId };
    }
    throw error;
  }
};
