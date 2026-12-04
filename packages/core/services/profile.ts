import { WorkflowIdConflictPolicy, WorkflowIdReusePolicy } from '@temporalio/client';
import { and, DrizzleQueryError, eq, exists, sql } from 'drizzle-orm';
import { first, getDatabaseConnection, ProfileFollows, Profiles, Sessions } from '../db';
import { ProfileState } from '../enums';
import { NotFoundError } from '../error';
import { publishProfileDisabled } from '../profile/events';
import { runWorkflow } from '../temporal/client';
import { profileDeleteEffectsWorkflow } from '../temporal/profile-delete';
import { profileSuspensionEffectsWorkflow } from '../temporal/profile-suspension';
import type { Database } from '../db';

const disableProfileOnce = (profileId: string, handle?: Database) =>
  getDatabaseConnection(handle).transaction(async (tx) => {
    const disabled = await tx
      .update(Profiles)
      .set({ state: ProfileState.DISABLED })
      .where(and(eq(Profiles.id, profileId), eq(Profiles.state, ProfileState.ACTIVE)))
      .returning({ id: Profiles.id })
      .then(first);

    if (!disabled) {
      const existing = await tx
        .select({ state: Profiles.state })
        .from(Profiles)
        .where(eq(Profiles.id, profileId))
        .then(first);

      if (existing?.state === ProfileState.DISABLED) {
        return false;
      }

      throw new NotFoundError('Profile not found');
    }

    await tx
      .update(Profiles)
      .set({ followersCount: sql`greatest(${Profiles.followersCount} - 1, 0)` })
      .where(
        and(
          eq(Profiles.state, ProfileState.ACTIVE),
          exists(
            tx
              .select({ id: ProfileFollows.id })
              .from(ProfileFollows)
              .where(
                and(
                  eq(ProfileFollows.followerProfileId, profileId),
                  eq(ProfileFollows.followeeProfileId, Profiles.id),
                ),
              ),
          ),
        ),
      );
    await tx
      .update(Profiles)
      .set({ followingCount: sql`greatest(${Profiles.followingCount} - 1, 0)` })
      .where(
        and(
          eq(Profiles.state, ProfileState.ACTIVE),
          exists(
            tx
              .select({ id: ProfileFollows.id })
              .from(ProfileFollows)
              .where(
                and(
                  eq(ProfileFollows.followerProfileId, Profiles.id),
                  eq(ProfileFollows.followeeProfileId, profileId),
                ),
              ),
          ),
        ),
      );

    await tx
      .update(Sessions)
      .set({ activeProfileId: null })
      .where(eq(Sessions.activeProfileId, profileId));

    return true;
  });

/** Resolves to `true` only when this call moved the Profile from Active to Disabled. */
export const disableProfile = async (profileId: string, handle?: Database): Promise<boolean> => {
  let disabled: boolean;
  try {
    disabled = await disableProfileOnce(profileId, handle);
  } catch (error) {
    const deadlock =
      error instanceof DrizzleQueryError &&
      error.cause &&
      'code' in error.cause &&
      error.cause.code === '40P01';

    if (!deadlock) {
      throw error;
    }

    disabled = await disableProfileOnce(profileId, handle);
  }

  await publishProfileDisabled(profileId);
  return disabled;
};

export const startProfileDeleteEffects = async (profileId: string): Promise<void> => {
  const deleteId = crypto.randomUUID();
  try {
    await runWorkflow(profileDeleteEffectsWorkflow, {
      args: [{ deleteId, profileId }],
      mode: 'start',
      workflowIdConflictPolicy: WorkflowIdConflictPolicy.USE_EXISTING,
      workflowIdReusePolicy: WorkflowIdReusePolicy.REJECT_DUPLICATE,
    });
  } catch (error) {
    // The Profile is already disabled; a failed start must not turn the deletion into an error.
    console.error('Profile Delete effects Workflow start failed', {
      deleteId,
      error,
      profileId,
    });
  }
};

export const startProfileSuspensionEffects = async (
  profileId: string,
  suspended: boolean,
): Promise<void> => {
  const updateId = crypto.randomUUID();
  try {
    await runWorkflow(profileSuspensionEffectsWorkflow, {
      args: [{ profileId, suspended, updateId }],
      mode: 'start',
      workflowIdConflictPolicy: WorkflowIdConflictPolicy.USE_EXISTING,
      workflowIdReusePolicy: WorkflowIdReusePolicy.REJECT_DUPLICATE,
    });
  } catch (error) {
    // The moderation state is already committed; a failed start must not undo or fail it.
    console.error('Profile Suspension effects Workflow start failed', {
      error,
      profileId,
      suspended,
      updateId,
    });
  }
};
