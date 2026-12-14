import {
  db,
  first,
  firstOrThrow,
  Instances,
  Media,
  PostContentHashtags,
  PostContents,
  PostMentions,
  Posts,
  Profiles,
} from '@kosmo/core/db';
import { InstanceKind, MediaSource, MediaState, PostState } from '@kosmo/core/enums';
import {
  KosmoError,
  NotFoundError,
  PermissionDeniedError,
  ValidationError,
} from '@kosmo/core/error';
import { resolveLocalPostHashtags } from '@kosmo/core/post/persistence';
import {
  getPostContentMediaIds,
  normalizePostContentPlainText,
  readPostContentDocumentV1,
} from '@kosmo/core/post-content';
import {
  arePostContentRevisionsEqual,
  getPostContentMentionProfileIds,
  postContentDocumentFromTextAndMedia,
  validateLocalPostContentDocument,
} from '@kosmo/core/post-content/server';
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { assertLocalPostRequestAuthorization } from './post-create-authorization';
import type { Transaction } from '@kosmo/core/db';
import type {
  PostEditInput,
  PostEditResult,
  PostTransitionOutcome,
} from '@kosmo/core/temporal/post';

type PostEditWriteInput = PostEditInput & { readonly contentId: string };
type PostEditWriteResult = Omit<PostEditResult, 'postId'>;

class PostEditUnchanged extends Error {
  readonly contentId: string;

  constructor(contentId: string) {
    super('Post edit content is unchanged');
    this.contentId = contentId;
  }
}

const editPostInTransaction = async (
  tx: Transaction,
  input: PostEditWriteInput,
): Promise<PostTransitionOutcome<PostEditWriteResult>> => {
  const alreadyCommittedRevision = await tx
    .select({ id: PostContents.id })
    .from(PostContents)
    .where(eq(PostContents.id, input.contentId))
    .then(first);
  if (alreadyCommittedRevision) {
    return {
      ok: true,
      result: { status: 'updated', contentId: input.contentId },
    };
  }

  await assertLocalPostRequestAuthorization(tx, {
    origin: 'LOCAL',
    accountId: input.accountId,
    profileId: input.actorProfileId,
  });

  const post = await tx
    .select({
      currentContentId: Posts.currentContentId,
      instanceKind: Instances.kind,
      profileId: Posts.profileId,
      state: Posts.state,
    })
    .from(Posts)
    .innerJoin(Profiles, eq(Profiles.id, Posts.profileId))
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .where(eq(Posts.id, input.postId))
    .limit(1)
    .then(first);
  if (!post) {
    throw new NotFoundError('Post not found');
  }
  if (post.profileId !== input.actorProfileId) {
    throw new PermissionDeniedError('Post author permission is required');
  }
  if (post.state !== PostState.ACTIVE) {
    throw new NotFoundError('Post not found');
  }
  if (post.instanceKind !== InstanceKind.LOCAL) {
    throw new PermissionDeniedError('Post author permission is required');
  }
  if (post.currentContentId === null) {
    throw new ValidationError('Repost cannot be edited', { field: 'id' });
  }

  const locked = await tx
    .update(Posts)
    .set({ lastEditedAt: Temporal.Now.instant() })
    .where(
      and(
        eq(Posts.id, input.postId),
        eq(Posts.state, PostState.ACTIVE),
        isNotNull(Posts.currentContentId),
      ),
    )
    .returning({ currentContentId: Posts.currentContentId })
    .then(first);
  if (!locked || locked.currentContentId === null) {
    throw new NotFoundError('Post not found');
  }
  const currentContentId = locked.currentContentId;

  const currentRow = await tx
    .select({ document: PostContents.document })
    .from(PostContents)
    .where(eq(PostContents.id, currentContentId))
    .then(firstOrThrow);
  const currentDocument = readPostContentDocumentV1(currentRow.document);
  if (!currentDocument) {
    throw new Error('Post content document is invalid');
  }

  const currentMediaIds = new Set(getPostContentMediaIds(currentDocument));
  const newMedia = input.newMedia ?? [];
  const newMediaIds = new Set(newMedia.map(({ mediaId }) => mediaId));
  const requestedMediaIds = new Set(input.mediaIds);
  if (
    requestedMediaIds.size !== input.mediaIds.length ||
    newMediaIds.size !== newMedia.length ||
    input.mediaIds.some((mediaId) => !currentMediaIds.has(mediaId) && !newMediaIds.has(mediaId)) ||
    newMedia.some(({ mediaId }) => currentMediaIds.has(mediaId) || !requestedMediaIds.has(mediaId))
  ) {
    throw new ValidationError('Media cannot be attached', { field: 'media' });
  }
  if (newMedia.length > 0) {
    const attachableMedia = await tx
      .select({ id: Media.id })
      .from(Media)
      .where(
        and(
          inArray(
            Media.id,
            newMedia.map(({ mediaId }) => mediaId),
          ),
          eq(Media.accountId, input.accountId),
          eq(Media.source, MediaSource.LOCAL),
          eq(Media.state, MediaState.READY),
        ),
      );
    if (attachableMedia.length !== newMedia.length) {
      throw new ValidationError('Media cannot be attached', { field: 'media' });
    }
  }

  const bodyText = normalizePostContentPlainText(input.bodyText);
  const { hashtagIds, references } = await resolveLocalPostHashtags(tx, bodyText, input.mentions);
  const document = validateLocalPostContentDocument(
    postContentDocumentFromTextAndMedia(
      bodyText,
      input.mediaIds.map((mediaId) => ({ mediaId })),
      input.sensitiveMedia,
      input.contentWarning,
      input.mentions,
      references,
    ),
    bodyText,
  );
  if (arePostContentRevisionsEqual(currentDocument, document)) {
    throw new PostEditUnchanged(currentContentId);
  }

  for (const { altText, mediaId } of newMedia) {
    await tx.update(Media).set({ altText }).where(eq(Media.id, mediaId));
  }
  await tx.insert(PostContents).values({
    id: input.contentId,
    createdAt: sql`clock_timestamp()`,
    document,
    postId: input.postId,
  });
  await tx
    .update(Posts)
    .set({ currentContentId: input.contentId })
    .where(eq(Posts.id, input.postId));

  if (hashtagIds.length > 0) {
    await tx
      .insert(PostContentHashtags)
      .values(hashtagIds.map((hashtagId) => ({ hashtagId, postContentId: input.contentId })));
  }

  await tx.update(PostMentions).set({ postId: null }).where(eq(PostMentions.postId, input.postId));
  const mentionProfileIds = getPostContentMentionProfileIds(document);
  if (mentionProfileIds.length > 0) {
    await tx.insert(PostMentions).values(
      mentionProfileIds.map((profileId) => ({
        postContentId: input.contentId,
        postId: input.postId,
        profileId,
      })),
    );
  }

  return { ok: true, result: { status: 'updated', contentId: input.contentId } };
};

export const editPostTransitionActivity = async (
  input: PostEditWriteInput,
): Promise<PostTransitionOutcome<PostEditWriteResult>> => {
  try {
    return await db.transaction((tx) => editPostInTransaction(tx, input));
  } catch (error) {
    if (error instanceof PostEditUnchanged) {
      return {
        ok: true,
        result: {
          status: 'unchanged',
          contentId: error.contentId,
        },
      };
    }
    if (!(error instanceof KosmoError)) {
      throw error;
    }
    return {
      ok: false,
      error: {
        code: error.code,
        message: error.message,
        ...('field' in error && typeof error.field === 'string' ? { field: error.field } : {}),
      },
    };
  }
};
