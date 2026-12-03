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
import { and, eq } from 'drizzle-orm';
import { assertLocalPostRequestAuthorization } from './post-create-authorization';
import type { Transaction } from '@kosmo/core/db';
import type { PostContentMentionReference } from '@kosmo/core/post-content/server';
import type { PostEditInput, PostTransitionOutcome } from '@kosmo/core/temporal/post';

type PostEditBase = { readonly contentId: string; readonly mentionProfileIds: string[] };
type PostEditWriteInput = PostEditInput & {
  readonly expectedContentId: string;
  readonly contentId: string;
};
type PostEditWriteResult = {
  readonly status: 'updated' | 'unchanged' | 'raced';
  readonly contentId: string;
};

const maxPostEditMediaCount = 4;

class PostEditCompareAndSetLost extends Error {}

const mediaValidationError = () =>
  new ValidationError('Media cannot be attached', { field: 'media' });

export const readPostEditBaseActivity = async (input: {
  readonly postId: string;
}): Promise<PostTransitionOutcome<PostEditBase>> => {
  try {
    const post = await db
      .select({ currentContentId: Posts.currentContentId, state: Posts.state })
      .from(Posts)
      .where(eq(Posts.id, input.postId))
      .limit(1)
      .then(first);
    if (!post || post.state !== PostState.ACTIVE) {
      throw new NotFoundError('Post not found');
    }
    if (post.currentContentId === null) {
      throw new ValidationError('Repost cannot be edited', { field: 'id' });
    }
    const mentionRows = await db
      .selectDistinct({ profileId: PostMentions.profileId })
      .from(PostMentions)
      .where(
        currentPostMentionWhere({ postId: input.postId, postContentId: post.currentContentId }),
      );
    return {
      ok: true,
      result: {
        contentId: post.currentContentId,
        mentionProfileIds: mentionRows.map(({ profileId }) => profileId),
      },
    };
  } catch (error) {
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

const editPostInTransaction = async (
  tx: Transaction,
  input: PostEditWriteInput,
): Promise<PostTransitionOutcome<PostEditWriteResult>> => {
  // A committed attempt whose response was lost is recognized by its revision id, so a
  // Temporal retry returns the same result instead of inserting a second revision.
  const existing = await tx
    .select({ postId: PostContents.postId })
    .from(PostContents)
    .where(eq(PostContents.id, input.contentId))
    .then(first);
  if (existing) {
    if (existing.postId !== input.postId) {
      throw new Error('Post edit content identity does not match');
    }
    return { ok: true, result: { status: 'updated', contentId: input.contentId } };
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
  if (post.currentContentId !== input.expectedContentId) {
    return { ok: true, result: { status: 'raced', contentId: input.expectedContentId } };
  }

  const expectedRow = await tx
    .select({ document: PostContents.document })
    .from(PostContents)
    .where(eq(PostContents.id, input.expectedContentId))
    .then(firstOrThrow);
  const expectedDocument = readPostContentDocumentV1(expectedRow.document);
  if (!expectedDocument) {
    throw new Error('Post content document is invalid');
  }

  // Media may only be kept, removed, or reordered; attaching new Media during an edit is not allowed.
  const expectedMediaIds = new Set(getPostContentMediaIds(expectedDocument));
  if (
    new Set(input.mediaIds).size !== input.mediaIds.length ||
    input.mediaIds.length > maxPostEditMediaCount ||
    input.mediaIds.some((mediaId) => !expectedMediaIds.has(mediaId))
  ) {
    throw mediaValidationError();
  }

  const bodyText = normalizePostContentPlainText(input.bodyText);
  const mentions: readonly PostContentMentionReference[] = input.mentions;
  const { hashtagIds, references } = await resolveLocalPostHashtags(tx, bodyText, mentions);
  const document = validateLocalPostContentDocument(
    postContentDocumentFromTextAndMedia(
      bodyText,
      input.mediaIds.map((mediaId) => ({ mediaId })),
      input.sensitiveMedia,
      input.contentWarning,
      mentions,
      references,
    ),
    bodyText,
  );
  if (arePostContentRevisionsEqual(expectedDocument, document)) {
    return { ok: true, result: { status: 'unchanged', contentId: input.expectedContentId } };
  }

  await tx.insert(PostContents).values({
    id: input.contentId,
    document,
    postId: input.postId,
  });
  const updated = await tx
    .update(Posts)
    .set({ currentContentId: input.contentId, lastEditedAt: Temporal.Now.instant() })
    .where(
      and(
        eq(Posts.id, input.postId),
        eq(Posts.state, PostState.ACTIVE),
        eq(Posts.currentContentId, input.expectedContentId),
      ),
    )
    .returning({ id: Posts.id })
    .then(first);
  if (!updated) {
    throw new PostEditCompareAndSetLost();
  }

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

  return { ok: true, result: { status: 'updated', contentId: input.contentId } };
};

export const editPostTransitionActivity = async (
  input: PostEditWriteInput,
): Promise<PostTransitionOutcome<PostEditWriteResult>> => {
  try {
    return await db.transaction((tx) => editPostInTransaction(tx, input));
  } catch (error) {
    if (error instanceof PostEditCompareAndSetLost) {
      const post = await db
        .select({ state: Posts.state })
        .from(Posts)
        .where(eq(Posts.id, input.postId))
        .limit(1)
        .then(first);
      return post?.state === PostState.ACTIVE
        ? { ok: true, result: { status: 'raced', contentId: input.expectedContentId } }
        : { ok: false, error: { code: 'NOT_FOUND', message: 'Post not found' } };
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
