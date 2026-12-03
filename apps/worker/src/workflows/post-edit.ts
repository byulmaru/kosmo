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
  postId: z.uuid(),
  sensitiveMedia: z.boolean(),
}) satisfies z.ZodType<PostEditInput>;
const { readPostEditBaseActivity, editPostTransitionActivity, reservePostIdActivity } =
  proxyActivities<typeof activities>(workflowActivityOptions);

// Bounded so a Post under constant concurrent edits fails with CONFLICT instead of looping.
const maxEditAttempts = 3;

export async function postEditWorkflow(input: PostEditInput): Promise<void> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    throw ApplicationFailure.nonRetryable('Invalid Post edit input');
  }
  let received = false;
  let failure: unknown;
  setHandler(
    defineUpdate<PostTransitionOutcome<PostEditResult>>('editPost'),
    async () => {
      received = true;
      try {
        return await editPost(parsed.data);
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
}

async function editPost(input: PostEditInput): Promise<PostTransitionOutcome<PostEditResult>> {
  // One revision id is reserved for the whole update; a raced retry reuses it because a raced
  // attempt writes nothing, so the id cannot collide with a committed revision.
  const contentId = await reservePostIdActivity();
  for (let attempt = 1; attempt <= maxEditAttempts; attempt += 1) {
    const base = await readPostEditBaseActivity({ postId: input.postId });
    if (!base.ok) {
      return base;
    }
    const write = await editPostTransitionActivity({
      ...input,
      contentId,
      expectedContentId: base.result.contentId,
    });
    if (!write.ok) {
      return write;
    }
    if (write.result.status !== 'raced') {
      return {
        ok: true,
        result: {
          postId: input.postId,
          status: write.result.status,
          previousContentId: base.result.contentId,
          contentId: write.result.contentId,
          previousMentionProfileIds: base.result.mentionProfileIds,
        },
      };
    }
  }
  return { ok: false, error: { code: 'CONFLICT', message: 'Post was edited concurrently' } };
}
