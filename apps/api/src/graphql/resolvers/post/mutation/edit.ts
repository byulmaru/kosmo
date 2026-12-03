import { randomUUID } from 'node:crypto';
import { AccountProfileRole } from '@kosmo/core/enums';
import { normalizePostContentPlainText } from '@kosmo/core/post-content';
import { runWorkflow } from '@kosmo/core/temporal/client';
import { postEditWorkflow, unwrapPostTransition } from '@kosmo/core/temporal/post';
import { postBodyTextOrEmptySchema } from '@kosmo/core/validation';
import { builder } from '@/graphql/builder';
import { Media } from '../../media/ref';
import { Post } from '../ref';
import {
  CreatePostMentionInput,
  localPostInputBaseSchema,
  localPostMediaArraySchema,
  resolveLocalPostMentionReferences,
  withLocalPostContentValidation,
} from './prepare-local-input';

const editPostInputSchema = withLocalPostContentValidation(localPostInputBaseSchema);

builder.mutationField('editPost', (t) =>
  t.withAuth({ profileRole: AccountProfileRole.MEMBER }).fieldWithInput({
    type: builder.simpleObject('EditPostPayload', {
      fields: (field) => ({
        post: field.field({ type: Post }),
      }),
    }),
    typeOptions: { validate: editPostInputSchema },
    input: {
      id: t.input.globalID({ for: Post }),
      bodyText: t.input.string({
        validate: postBodyTextOrEmptySchema,
      }),
      contentWarning: t.input.string({
        required: false,
      }),
      sensitiveMedia: t.input.boolean({}),
      media: t.input.globalIDList({
        for: Media,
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
        profileId: actorProfileId,
        rawBodyText: input.bodyText,
      });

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
