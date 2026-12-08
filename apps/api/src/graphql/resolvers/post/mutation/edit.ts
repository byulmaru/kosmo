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
import { publishLocalPostMedia } from '../../post-request/mutation/submit';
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

// replica 지연이 있으면 직전 edit이 추가한 media를 새 첨부로 잘못 분류하므로 primary에서 읽는다.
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

// 기존 media의 Alt Text 변경은 ADR 0035에 따라 아직 받지 않는다.
const assertExistingMediaUnchanged = async (existingMedia: readonly IndexedEditPostMedia[]) => {
  if (existingMedia.length === 0) {
    return;
  }
  const storedRows = await withPrimaryDatabase(async () =>
    db
      .select({ altText: MediaTable.altText, id: MediaTable.id })
      .from(MediaTable)
      .where(
        inArray(
          MediaTable.id,
          existingMedia.map(({ item }) => item.mediaId.id),
        ),
      ),
  );
  const storedAltTextByMediaId = new Map(
    storedRows.map(({ altText, id }) => [id, normalizeAltText(altText)]),
  );
  for (const { index, item } of existingMedia) {
    if (normalizeAltText(item.altText) !== storedAltTextByMediaId.get(item.mediaId.id)) {
      throw new ValidationError('Alt Text of existing Media cannot be changed yet', {
        field: `media.${index}.altText`,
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
          if (item.rights != null) {
            throw new ValidationError('Use Rights of existing Media cannot be changed yet', {
              field: `media.${index}.rights`,
            });
          }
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
      await assertExistingMediaUnchanged(existingMedia);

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
          // publishLocalPostMedia는 새 media 목록 기준 index를 쓰므로 원래 입력 index로 되돌린다.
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
