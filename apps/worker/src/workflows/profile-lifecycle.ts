import { PROFILE_LIFECYCLE_UPDATE_NAME } from '@kosmo/core/temporal/profile-lifecycle';
import {
  allHandlersFinished,
  ApplicationFailure,
  condition,
  defineUpdate,
  proxyActivities,
  setHandler,
  uuid4,
} from '@temporalio/workflow';
import { z } from 'zod';
import { workflowActivityOptions } from './activity-options';
import { settleEffects } from './settle-effects';
import type {
  ProfileLifecycleCommand,
  ProfileLifecycleInput,
  ProfileLifecycleTransitionResult,
} from '@kosmo/core/temporal/profile-lifecycle';
import type * as activities from '../activities';
import type { ProfileLifecycleEffect } from '../activities/profile-lifecycle';

export const PROFILE_LIFECYCLE_ORPHAN_GUARD = '1 minute';

const profileIdSchema = z
  .string({ error: 'Profile lifecycle requires a non-empty profile ID' })
  .min(1, 'Profile lifecycle requires a non-empty profile ID');

const profileLifecycleInputSchema = z.object({
  profileId: profileIdSchema,
}) satisfies z.ZodType<ProfileLifecycleInput>;

const profileLifecycleCommandSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('DELETE') }),
  z.object({ kind: z.literal('SUSPEND'), reason: z.string().nullable() }),
  z.object({ kind: z.literal('RESTORE') }),
  z.object({ kind: z.literal('SYNC') }),
]) satisfies z.ZodType<ProfileLifecycleCommand>;

const {
  sendLocalProfileDeleteActivity,
  sendLocalProfileSuspensionUpdateActivity,
  transitionProfileLifecycleActivity,
} = proxyActivities<typeof activities>(workflowActivityOptions);

type PendingProfileLifecycleEffect = ProfileLifecycleEffect & { readonly id: string };

type EffectFailure = {
  readonly effectId: string;
  readonly message: string;
};

const parseProfileLifecycleInput = (value: unknown): ProfileLifecycleInput => {
  const result = profileLifecycleInputSchema.safeParse(value);
  if (result.success) {
    return result.data;
  }

  throw ApplicationFailure.nonRetryable(
    result.error.issues[0]?.message ?? 'Profile lifecycle input is invalid',
  );
};

const parseProfileLifecycleCommand = (value: unknown): ProfileLifecycleCommand => {
  const result = profileLifecycleCommandSchema.safeParse(value);
  if (result.success) {
    return result.data;
  }

  throw ApplicationFailure.nonRetryable(
    result.error.issues[0]?.message ?? 'Profile lifecycle command is invalid',
  );
};

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const runEffect = (effect: PendingProfileLifecycleEffect, profileId: string): Promise<unknown> => {
  switch (effect.kind) {
    case 'DELETE_ACTOR':
      return sendLocalProfileDeleteActivity({ deleteId: effect.id, profileId });
    case 'SUSPENSION_UPDATE':
      return sendLocalProfileSuspensionUpdateActivity({
        profileId,
        suspended: effect.suspended,
        updateId: effect.id,
      });
  }
};

/**
 * Commits one Profile lifecycle transition per Update and drains the federation
 * effects it returns in FIFO order. The Update resolves with the committed
 * result before those effects are delivered.
 */
export async function profileLifecycleWorkflow(input: ProfileLifecycleInput): Promise<void> {
  const { profileId } = parseProfileLifecycleInput(input);
  let updateReceived = false;
  let transitionInFlight = false;
  const effectQueue: PendingProfileLifecycleEffect[] = [];
  const effectFailures: EffectFailure[] = [];

  setHandler(
    defineUpdate<ProfileLifecycleTransitionResult, [ProfileLifecycleCommand]>(
      PROFILE_LIFECYCLE_UPDATE_NAME,
    ),
    async (command) => {
      const parsedCommand = parseProfileLifecycleCommand(command);
      updateReceived = true;

      // Temporal wakes every waiting condition together, so the flag must be
      // checked again after each wake-up before this handler takes it.
      while (transitionInFlight) {
        await condition(() => !transitionInFlight);
      }
      transitionInFlight = true;

      try {
        const execution = await transitionProfileLifecycleActivity({
          profileId,
          command: parsedCommand,
        });
        if (execution.effect !== null) {
          effectQueue.push({ ...execution.effect, id: uuid4() });
        }
        return execution.result;
      } finally {
        transitionInFlight = false;
      }
    },
    {
      validator: (command) => {
        parseProfileLifecycleCommand(command);
      },
    },
  );

  if (!(await condition(() => updateReceived, PROFILE_LIFECYCLE_ORPHAN_GUARD))) {
    return;
  }

  while (true) {
    await condition(() => effectQueue.length > 0 || allHandlersFinished());

    const effect = effectQueue.shift();
    if (effect === undefined) {
      if (effectFailures.length > 0) {
        throw ApplicationFailure.nonRetryable(
          'Profile lifecycle effect failure: ' +
            effectFailures
              .map(({ effectId, message }) => 'effect=' + effectId + ': ' + message)
              .join('; '),
        );
      }
      return;
    }

    try {
      await settleEffects([runEffect(effect, profileId)]);
    } catch (error) {
      effectFailures.push({ effectId: effect.id, message: errorMessage(error) });
    }
  }
}
