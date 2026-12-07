import {
  allHandlersFinished,
  ApplicationFailure,
  condition,
  defineUpdate,
  proxyActivities,
  setHandler,
} from '@temporalio/workflow';
import { z } from 'zod';
import { workflowActivityOptions } from './activity-options';
import { startPostLinkPreviewCollection } from './post-create';
import { settleEffects } from './settle-effects';
import type {
  PostEditInput,
  PostEditResult,
  PostTransitionOutcome,
} from '@kosmo/core/temporal/post';
import type * as activities from '../activities';

const mentionSchema = z.strictObject({
  end: z.number().int().nonnegative(),
  handle: z.string(),
  profileId: z.uuid(),
  relativeHandle: z.string(),
  start: z.number().int().nonnegative(),
});
const inputSchema = z.strictObject({
  accountId: z.uuid(),
  actorProfileId: z.uuid(),
  bodyText: z.string(),
  contentWarning: z.string().nullable(),
  editId: z.string().min(1),
  mediaIds: z.array(z.uuid()),
  mentions: z.array(mentionSchema),
  newMedia: z
    .array(z.strictObject({ altText: z.string().nullable(), mediaId: z.uuid() }))
    .optional(),
  postId: z.uuid(),
  sensitiveMedia: z.boolean(),
}) satisfies z.ZodType<PostEditInput>;
const {
  createPostEditedNotificationsActivity,
  editPostTransitionActivity,
  removeIneligibleHomeTimelinePostActivity,
  reserveIdActivity,
  sendLocalPostUpdateActivity,
} = proxyActivities<typeof activities>(workflowActivityOptions);

export async function postEditWorkflow(input: PostEditInput): Promise<void> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    throw ApplicationFailure.nonRetryable('Invalid Post edit input');
  }
  let received = false;
  let execution: PostTransitionOutcome<PostEditResult> | undefined;
  let failure: unknown;
  setHandler(
    defineUpdate<PostTransitionOutcome<PostEditResult>>('editPost'),
    async () => {
      received = true;
      try {
        execution = await editPost(parsed.data);
        return execution;
      } catch (error) {
        failure = error;
        throw error;
      }
    },
    {
      validator: () => {
        if (received) {
          throw ApplicationFailure.nonRetryable('Post edit already admitted');
        }
      },
    },
  );
  if (!(await condition(() => received, '1 minute'))) {
    return;
  }
  await condition(allHandlersFinished);
  if (failure) {
    throw failure;
  }
  if (!execution?.ok || execution.result.status !== 'updated') {
    return;
  }
  const { contentId, postId } = execution.result;
  await startPostLinkPreviewCollection(postId, contentId);
  await settleEffects([
    createPostEditedNotificationsActivity({ accountId: parsed.data.accountId, contentId }),
    sendLocalPostUpdateActivity({ contentId, postId }),
    removeIneligibleHomeTimelinePostActivity({ postId }),
  ]);
}

async function editPost(input: PostEditInput): Promise<PostTransitionOutcome<PostEditResult>> {
  const contentId = await reserveIdActivity();
  const write = await editPostTransitionActivity({ ...input, contentId });
  if (!write.ok) {
    return write;
  }
  return { ok: true, result: { postId: input.postId, ...write.result } };
}
