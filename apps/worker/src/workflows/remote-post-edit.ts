import { isPostContentDocumentV1 } from '@kosmo/core/post-content';
import { ApplicationFailure, proxyActivities } from '@temporalio/workflow';
import { z } from 'zod';
import { workflowActivityOptions } from './activity-options';
import { startPostLinkPreviewCollection } from './post-create';
import { settleEffects } from './settle-effects';
import type { RemotePostEditInput, RemotePostEditResult } from '@kosmo/core/temporal/workflows';
import type * as activities from '../activities';

const httpUriSchema = z.url({ protocol: /^https?$/ });
const inputSchema = z.strictObject({
  authorProfileId: z.uuid(),
  document: z.custom<RemotePostEditInput['document']>(isPostContentDocumentV1),
  editedAt: z.iso.datetime({ offset: true }),
  hashtagNames: z.array(z.string()),
  media: z
    .array(
      z.strictObject({
        altText: z.string().nullable(),
        mediaType: z.string().nullable(),
        url: httpUriSchema,
      }),
    )
    .max(4),
  mentionProfileIds: z.array(z.uuid()),
  postId: z.uuid(),
  requestId: z.string().min(1),
}) satisfies z.ZodType<RemotePostEditInput>;

const {
  createPostEditedNotificationsActivity,
  editRemotePostActivity,
  removeIneligibleHomeTimelinePostActivity,
  reserveIdActivity,
} = proxyActivities<typeof activities>(workflowActivityOptions);

export async function remotePostEditWorkflow(
  input: RemotePostEditInput,
): Promise<RemotePostEditResult> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    throw ApplicationFailure.nonRetryable(
      parsed.error.issues[0]?.message ?? 'Remote Post edit input is invalid',
      'RemotePostEditInputInvalid',
    );
  }

  const contentId = await reserveIdActivity();
  const result = await editRemotePostActivity({ ...parsed.data, contentId });
  if (result.status !== 'updated') {
    return result;
  }

  await startPostLinkPreviewCollection(result.postId, result.contentId);
  await settleEffects([
    createPostEditedNotificationsActivity({ accountId: null, contentId: result.contentId }),
    removeIneligibleHomeTimelinePostActivity({ postId: result.postId }),
  ]);
  return result;
}
