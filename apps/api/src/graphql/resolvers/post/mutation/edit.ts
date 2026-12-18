import { randomUUID } from 'node:crypto';
import { db, Media as MediaTable, PostContents, Posts, withPrimaryDatabase } from '@kosmo/core/db';
import { AccountProfileRole } from '@kosmo/core/enums';
import {
  MediaProcessingError,
  NotFoundError,
  PermissionDeniedError,
  ValidationError,
} from '@kosmo/core/error';
import { isValidMediaPublicationRights } from '@kosmo/core/media-metadata';
import {
  getPostContentMediaIds,
  normalizePostContentPlainText,
  readPostContentDocumentV1,
} from '@kosmo/core/post-content';
import { runWorkflow } from '@kosmo/core/temporal/client';
import { postEditWorkflow, unwrapPostTransition } from '@kosmo/core/temporal/post';
import { postBodyTextOrEmptySchema } from '@kosmo/core/validation';
import { eq, inArray } from 'drizzle-orm';
import { builder } from '@/graphql/builder';
import { publishLocalPostMedia, samePublicationRights } from '../../post-request/mutation/submit';
import { Post } from '../ref';
import {
  CreatePostMediaInput,
  CreatePostMentionInput,
  localPostCreateInputSchema,
  localPostMediaArraySchema,
  resolveLocalPostMentionReferences,
} from './prepare-local-input';

type EditPostMediaItem = {
  altText?: string | null;
  applyAiProhibitFilter?: boolean | null;
  mediaId: { readonly id: string };
  rights?: Parameters<typeof isValidMediaPublicationRights>[0] | null;
};
type IndexedEditPostMedia = { readonly index: number; readonly item: EditPostMediaItem };

const normalizeAltText = (altText: string | null | undefined) => altText?.trim() || null;

const loadCurrentRevisionMediaIds = async (postId: string, actorProfileId: string) => {
  const [current] = await withPrimaryDatabase(async () =>
    db
      .select({ document: PostContents.document, profileId: Posts.profileId })
      .from(Posts)
      .innerJoin(PostContents, eq(PostContents.id, Posts.currentContentId))
      .where(eq(Posts.id, postId)),
  );
  if (!current) {
    throw new NotFoundError('Post not found');
  }
  if (current.profileId !== actorProfileId) {
    throw new PermissionDeniedError('Post author permission is required');
  }
  const document = readPostContentDocumentV1(current.document);
  if (!document) {
    throw new Error('Post content document is invalid');
  }
  return new Set(getPostContentMediaIds(document));
};

const assertMediaMetadataUnchanged = async (
  accountId: string,
  existingMedia: readonly IndexedEditPostMedia[],
  newMedia: readonly IndexedEditPostMedia[],
) => {
  const submittedMedia = [...existingMedia, ...newMedia];
  if (submittedMedia.length === 0) {
    return;
  }
  const storedRows = await withPrimaryDatabase(async () =>
    db
      .select({
        accountId: MediaTable.accountId,
        altText: MediaTable.altText,
        id: MediaTable.id,
        publicationMetadata: MediaTable.publicationMetadata,
      })
      .from(MediaTable)
      .where(
        inArray(
          MediaTable.id,
          submittedMedia.map(({ item }) => item.mediaId.id),
        ),
      ),
  );
  const storedByMediaId = new Map(storedRows.map((row) => [row.id, row]));
  for (const { index, item } of existingMedia) {
    const stored = storedByMediaId.get(item.mediaId.id);
    if (!stored || normalizeAltText(item.altText) !== normalizeAltText(stored.altText)) {
      throw new ValidationError('Alt Text of existing Media cannot be changed yet', {
        field: `media.${index}.altText`,
      });
    }
    if (
      item.rights != null &&
      !samePublicationRights(stored.publicationMetadata?.rights, item.rights)
    ) {
      throw new ValidationError('Use Rights of existing Media cannot be changed yet', {
        field: `media.${index}.rights`,
      });
    }
  }
  for (const { index, item } of newMedia) {
    const stored = storedByMediaId.get(item.mediaId.id);

    if (!stored || stored.accountId !== accountId || stored.publicationMetadata === null) {
      continue;
    }
    if (!samePublicationRights(stored.publicationMetadata.rights, item.rights ?? undefined)) {
      throw new ValidationError('Use Rights of published Media cannot be changed', {
        field: `media.${index}.rights`,
      });
    }
  }
};

builder.mutationField('editPost', (t) =>
  t.withAuth({ profileRole: AccountProfileRole.MEMBER }).fieldWithInput({
    type: builder.simpleObject('EditPostPayload', {
      fields: (field) => ({
        post: field.field({ type: Post }),
      }),
    }),
    typeOptions: { validate: localPostCreateInputSchema },
    input: {
      id: t.input.globalID({ for: Post }),
      bodyText: t.input.string({
        validate: postBodyTextOrEmptySchema,
      }),
      contentWarning: t.input.string({
        required: false,
      }),
      sensitiveMedia: t.input.boolean(),
      media: t.input.field({
        type: [CreatePostMediaInput],
        validate: localPostMediaArraySchema,
      }),
      mentions: t.input.field({
        type: [CreatePostMentionInput],
        required: false,
      }),
    },
    resolve: async (_, { input }, ctx) => {
      const actorProfileId = ctx.session.profile.id;
      const bodyText = normalizePostContentPlainText(input.bodyText);
      const contentWarning = normalizePostContentPlainText(input.contentWarning ?? '') || null;
      const mentions = input.mentions ?? [];
      const mentionReferences = await resolveLocalPostMentionReferences({
        bodyText,
        mentions,
        rawBodyText: input.bodyText,
      });

      const mediaIds = input.media.map(({ mediaId }) => mediaId.id);
      if (new Set(mediaIds).size !== mediaIds.length) {
        throw new ValidationError('Post edit media must be unique', { field: 'media' });
      }

      const currentMediaIds = await loadCurrentRevisionMediaIds(input.id.id, actorProfileId);
      const newMedia: IndexedEditPostMedia[] = [];
      const existingMedia: IndexedEditPostMedia[] = [];
      for (const [index, item] of input.media.entries()) {
        if (item.applyAiProhibitFilter) {
          throw new ValidationError('AI prohibit filter cannot be applied in a Post edit', {
            field: `media.${index}.applyAiProhibitFilter`,
          });
        }
        if (currentMediaIds.has(item.mediaId.id)) {
          existingMedia.push({ index, item });
          continue;
        }
        if (item.rights && !isValidMediaPublicationRights(item.rights)) {
          throw new ValidationError('Media use permissions are invalid', {
            field: `media.${index}.rights`,
          });
        }
        newMedia.push({ index, item });
      }
      await assertMediaMetadataUnchanged(ctx.session.accountId, existingMedia, newMedia);

      if (newMedia.length > 0) {
        let publications;
        try {
          publications = await publishLocalPostMedia({
            accountId: ctx.session.accountId,
            media: newMedia.map(({ item }) => ({
              altText: item.altText ?? null,
              applyAiProhibitFilter: false,
              mediaId: item.mediaId.id,
              ...(item.rights == null ? {} : { rights: item.rights }),
            })),
            profileId: actorProfileId,
          });
        } catch (error) {
          const fieldMatch = /^media\.(\d+)(.*)$/.exec(
            error instanceof ValidationError ? (error.field ?? '') : '',
          );
          const originalIndex = fieldMatch ? newMedia[Number(fieldMatch[1])]?.index : undefined;
          if (error instanceof ValidationError && fieldMatch && originalIndex !== undefined) {
            throw new ValidationError(error.message, {
              field: `media.${originalIndex}${fieldMatch[2]}`,
            });
          }
          throw error;
        }
        if (publications.some(({ status }) => status === 'processing')) {
          throw new MediaProcessingError();
        }
      }

      const result = unwrapPostTransition(
        await runWorkflow(postEditWorkflow, {
          args: [
            {
              accountId: ctx.session.accountId,
              actorProfileId,
              bodyText,
              contentWarning,
              editId: randomUUID(),
              mediaIds,
              ...(newMedia.length === 0
                ? {}
                : {
                    newMedia: newMedia.map(({ item }) => ({
                      altText: item.altText ?? null,
                      mediaId: item.mediaId.id,
                    })),
                  }),
              mentions: mentionReferences,
              postId: input.id.id,
              sensitiveMedia: input.sensitiveMedia,
            },
          ],
          mode: 'update-with-start',
          updateId: 'edit',
          workflowIdConflictPolicy: 'USE_EXISTING',
          workflowIdReusePolicy: 'REJECT_DUPLICATE',
        }),
      );

      return { post: result.postId };
    },
  }),
);
