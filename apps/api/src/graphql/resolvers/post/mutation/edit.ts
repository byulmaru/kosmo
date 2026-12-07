import { randomUUID } from 'node:crypto';
import { AccountProfileRole } from '@kosmo/core/enums';
import { MediaProcessingError, ValidationError } from '@kosmo/core/error';
import { isValidMediaPublicationRights } from '@kosmo/core/media-metadata';
import { normalizePostContentPlainText } from '@kosmo/core/post-content';
import { runWorkflow } from '@kosmo/core/temporal/client';
import { postEditWorkflow, unwrapPostTransition } from '@kosmo/core/temporal/post';
import { postBodyTextOrEmptySchema } from '@kosmo/core/validation';
import { builder } from '@/graphql/builder';
import { Media } from '../../media/ref';
import { publishLocalPostMedia } from '../../post-request/mutation/submit';
import { Post } from '../ref';
import {
  CreatePostMediaRightsInput,
  CreatePostMentionInput,
  localPostCreateInputSchema,
  localPostMediaArraySchema,
  resolveLocalPostMentionReferences,
} from './prepare-local-input';

const EditPostNewMediaInput = builder.inputType('EditPostNewMediaInput', {
  fields: (t) => ({
    altText: t.string({ required: false }),
    mediaId: t.globalID({ for: Media }),
    rights: t.field({ type: CreatePostMediaRightsInput, required: false }),
  }),
});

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
      media: t.input.globalIDList({
        for: Media,
        validate: localPostMediaArraySchema,
      }),
      newMedia: t.input.field({
        type: [EditPostNewMediaInput],
        required: false,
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

      const newMedia = input.newMedia ?? [];
      const requestedMediaIds = new Set(input.media.map(({ id }) => id));
      const seenNewMediaIds = new Set<string>();
      for (const [index, item] of newMedia.entries()) {
        if (seenNewMediaIds.has(item.mediaId.id) || !requestedMediaIds.has(item.mediaId.id)) {
          throw new ValidationError('New Media must be unique and listed in media', {
            field: `newMedia.${index}`,
          });
        }
        seenNewMediaIds.add(item.mediaId.id);
        if (item.rights && !isValidMediaPublicationRights(item.rights)) {
          throw new ValidationError('Media use permissions are invalid', {
            field: `newMedia.${index}.rights`,
          });
        }
      }

      if (newMedia.length > 0) {
        let publications;
        try {
          publications = await publishLocalPostMedia({
            accountId: ctx.session.accountId,
            media: newMedia.map((item) => ({
              altText: item.altText ?? null,
              applyAiProhibitFilter: false,
              mediaId: item.mediaId.id,
              ...(item.rights == null ? {} : { rights: item.rights }),
            })),
            profileId: actorProfileId,
          });
        } catch (error) {
          if (error instanceof ValidationError && error.field?.startsWith('media.')) {
            throw new ValidationError(error.message, {
              field: error.field.replace(/^media\./, 'newMedia.'),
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
              mediaIds: input.media.map((media) => media.id),
              ...(newMedia.length === 0
                ? {}
                : {
                    newMedia: newMedia.map((item) => ({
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
