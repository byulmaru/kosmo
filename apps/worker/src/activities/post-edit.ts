import {
  db,
  first,
  firstOrThrow,
  Instances,
  PostContentHashtags,
  PostContents,
  PostMentions,
  Posts,
  Profiles,
} from '@kosmo/core/db';
import { InstanceKind, PostState } from '@kosmo/core/enums';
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
import { currentPostMentionWhere } from '@kosmo/core/visibility';
import { and, eq, isNotNull } from 'drizzle-orm';
import { assertLocalPostRequestAuthorization } from './post-create-authorization';
import type { Transaction } from '@kosmo/core/db';
import type {
  PostEditInput,
  PostEditResult,
  PostTransitionOutcome,
} from '@kosmo/core/temporal/post';

type PostEditWriteInput = PostEditInput & { readonly contentId: string };
type PostEditWriteResult = Omit<PostEditResult, 'postId'>;
type PostEditPrevious = NonNullable<PostEditResult['previous']>;

// Thrown to roll back the transaction (including last_edited_at) when the edit changes nothing.
class PostEditUnchanged extends Error {
  readonly previous: PostEditPrevious;

  constructor(previous: PostEditPrevious) {
    super('Post edit content is unchanged');
    this.previous = previous;
  }
}

const editPostInTransaction = async (
  tx: Transaction,
  input: PostEditWriteInput,
): Promise<PostTransitionOutcome<PostEditWriteResult>> => {
  // A committed attempt whose response was lost is recognized by its revision id, so a
  // Temporal retry returns the same result instead of inserting a second revision.
  const existing = await tx
    .select({ id: PostContents.id })
    .from(PostContents)
    .where(eq(PostContents.id, input.contentId))
    .then(first);
  if (existing) {
    return {
      ok: true,
      result: { status: 'updated', contentId: input.contentId, previous: null },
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

  // This write is done first so concurrent edits of the same Post queue on the row, and the
  // state read next is the latest committed one (last write wins, no explicit lock).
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

  const currentMentionRows = await tx
    .selectDistinct({ profileId: PostMentions.profileId })
    .from(PostMentions)
    .where(currentPostMentionWhere({ postId: input.postId, postContentId: currentContentId }));
  const previous: PostEditPrevious = {
    contentId: currentContentId,
    mentionProfileIds: currentMentionRows.map(({ profileId }) => profileId),
  };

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
  if (
    new Set(input.mediaIds).size !== input.mediaIds.length ||
    input.mediaIds.some((mediaId) => !currentMediaIds.has(mediaId))
  ) {
    throw new ValidationError('Media cannot be attached', { field: 'media' });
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
    throw new PostEditUnchanged(previous);
  }

  await tx.insert(PostContents).values({
    id: input.contentId,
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

  // currentPostMentionWhere treats any row stamped with post_id as current regardless of
  // revision, so the previous revision's rows must be unstamped first or a removed Mention
  // would keep granting access.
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

  return { ok: true, result: { status: 'updated', contentId: input.contentId, previous } };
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
          contentId: error.previous.contentId,
          previous: error.previous,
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
