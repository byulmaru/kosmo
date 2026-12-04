import { db, first, Instances, Profiles } from '@kosmo/core/db';
import { InstanceKind, ProfileState } from '@kosmo/core/enums';
import { NotFoundError } from '@kosmo/core/error';
import { disableProfile } from '@kosmo/core/services';
import { and, eq } from 'drizzle-orm';
import { match } from 'ts-pattern';
import type { Transaction } from '@kosmo/core/db';
import type {
  ProfileLifecycleCommand,
  ProfileLifecycleTransitionResult,
} from '@kosmo/core/temporal/profile-lifecycle';

/** Post-commit federation plan. Delivery executes it as committed and does not re-judge the Profile state. */
export type ProfileLifecycleEffect =
  | { readonly kind: 'DELETE_ACTOR' }
  | { readonly kind: 'SUSPENSION_UPDATE'; readonly suspended: boolean };

export type ProfileLifecycleActivityInput = {
  readonly profileId: string;
  readonly command: ProfileLifecycleCommand;
};

export type ProfileLifecycleExecution = {
  readonly result: ProfileLifecycleTransitionResult;
  readonly effect: ProfileLifecycleEffect | null;
};

const localEffect = (
  isLocal: boolean,
  effect: ProfileLifecycleEffect,
): ProfileLifecycleEffect | null => (isLocal ? effect : null);

const isLocalProfile = async (tx: Transaction, profileId: string): Promise<boolean> =>
  tx
    .select({ kind: Instances.kind })
    .from(Profiles)
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .where(eq(Profiles.id, profileId))
    .then(first)
    .then((row) => row?.kind === InstanceKind.LOCAL);

const executeDelete = async (profileId: string): Promise<ProfileLifecycleExecution> => {
  // Read before the transition: a failed read after commit would make the retry
  // return UNCHANGED and lose the Delete effect.
  const isLocal = await db.transaction((tx) => isLocalProfile(tx, profileId));

  let transitioned: boolean;
  try {
    transitioned = await disableProfile(profileId);
  } catch (error) {
    if (error instanceof NotFoundError) {
      return { result: { kind: 'NOT_FOUND' }, effect: null };
    }
    throw error;
  }

  if (!transitioned) {
    return { result: { kind: 'UNCHANGED' }, effect: null };
  }

  return {
    result: { kind: 'TRANSITIONED' },
    effect: localEffect(isLocal, { kind: 'DELETE_ACTOR' }),
  };
};

const executeSuspend = (
  profileId: string,
  reason: string | null,
): Promise<ProfileLifecycleExecution> =>
  db.transaction(async (tx) => {
    const suspended = await tx
      .update(Profiles)
      .set({ state: ProfileState.SUSPENDED, suspensionReason: reason })
      .where(and(eq(Profiles.id, profileId), eq(Profiles.state, ProfileState.ACTIVE)))
      .returning({ id: Profiles.id })
      .then(first);
    if (!suspended) {
      return { result: { kind: 'CONFLICT' }, effect: null };
    }

    const isLocal = await isLocalProfile(tx, profileId);
    return {
      result: { kind: 'TRANSITIONED' },
      effect: localEffect(isLocal, { kind: 'SUSPENSION_UPDATE', suspended: true }),
    };
  });

const executeRestore = (profileId: string): Promise<ProfileLifecycleExecution> =>
  db.transaction(async (tx) => {
    const restored = await tx
      .update(Profiles)
      .set({ state: ProfileState.ACTIVE, suspensionReason: null })
      .where(and(eq(Profiles.id, profileId), eq(Profiles.state, ProfileState.SUSPENDED)))
      .returning({ id: Profiles.id })
      .then(first);
    if (!restored) {
      return { result: { kind: 'CONFLICT' }, effect: null };
    }

    const isLocal = await isLocalProfile(tx, profileId);
    return {
      result: { kind: 'TRANSITIONED' },
      effect: localEffect(isLocal, { kind: 'SUSPENSION_UPDATE', suspended: false }),
    };
  });

/** Re-announces the current state for Profiles whose change predates lifecycle federation. No write. */
const executeSync = (profileId: string): Promise<ProfileLifecycleExecution> =>
  db.transaction(async (tx) => {
    const row = await tx
      .select({ state: Profiles.state, kind: Instances.kind })
      .from(Profiles)
      .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
      .where(eq(Profiles.id, profileId))
      .then(first);
    if (!row) {
      return { result: { kind: 'NOT_FOUND' }, effect: null };
    }

    const isLocal = row.kind === InstanceKind.LOCAL;
    const effect = match(row.state)
      .with(ProfileState.DISABLED, (): ProfileLifecycleEffect => ({ kind: 'DELETE_ACTOR' }))
      .with(
        ProfileState.SUSPENDED,
        (): ProfileLifecycleEffect => ({
          kind: 'SUSPENSION_UPDATE',
          suspended: true,
        }),
      )
      .with(
        ProfileState.ACTIVE,
        (): ProfileLifecycleEffect => ({
          kind: 'SUSPENSION_UPDATE',
          suspended: false,
        }),
      )
      .exhaustive();
    return { result: { kind: 'UNCHANGED' }, effect: localEffect(isLocal, effect) };
  });

/**
 * Owns the Profile lifecycle transition. Each attempt evaluates the current
 * state and returns the committed result with the effect plan it implies.
 */
export const transitionProfileLifecycleActivity = async ({
  profileId,
  command,
}: ProfileLifecycleActivityInput): Promise<ProfileLifecycleExecution> => {
  switch (command.kind) {
    case 'DELETE':
      return executeDelete(profileId);
    case 'SUSPEND':
      return executeSuspend(profileId, command.reason);
    case 'RESTORE':
      return executeRestore(profileId);
    case 'SYNC':
      return executeSync(profileId);
  }
};
