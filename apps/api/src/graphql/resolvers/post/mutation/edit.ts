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
        description: '수정 후 본문 전체다. 부분 patch가 아니다.',
      }),
      contentWarning: t.input.string({
        required: false,
        description: '수정 후 내용 경고 전체다. 생략, null, 빈 문자열은 내용 경고 없음이다.',
      }),
      sensitiveMedia: t.input.boolean({
        description: '수정 후 첨부 미디어의 민감 여부 전체다.',
      }),
      media: t.input.globalIDList({
        for: Media,
        description:
          '수정 후 첨부 Media 전체다. 현재 글에 이미 첨부된 Media만 허용하며 순서 변경과 일부 제거는 가능하다. 새 Media는 추가할 수 없다.',
        validate: localPostMediaArraySchema,
      }),
      mentions: t.input.field({
        type: [CreatePostMentionInput],
        required: false,
        description: '수정 후 Mention 전체다. 생략하면 선택 Mention이 없다.',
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
