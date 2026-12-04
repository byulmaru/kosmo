import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import {
  AccountProfiles,
  Accounts,
  db,
  firstOrThrow,
  Instances,
  pg,
  Profiles,
} from '@kosmo/core/db';
import {
  AccountProfileRole,
  AccountState,
  InstanceKind,
  InstanceState,
  ProfileFollowPolicy,
  ProfileState,
} from '@kosmo/core/enums';
import { eq, inArray } from 'drizzle-orm';
import { transitionProfileLifecycleActivity } from './profile-lifecycle';

const profileIds = new Set<string>();
const instanceIds = new Set<string>();
const accountIds = new Set<string>();

const createProfile = async ({
  instanceKind = InstanceKind.LOCAL,
  state = ProfileState.ACTIVE,
}: {
  readonly instanceKind?: InstanceKind;
  readonly state?: ProfileState;
} = {}) => {
  const suffix = crypto.randomUUID();
  const account = await db
    .insert(Accounts)
    .values({ displayName: suffix, oidcSubject: `subject-${suffix}`, state: AccountState.ACTIVE })
    .returning()
    .then(firstOrThrow);
  accountIds.add(account.id);
  const instance = await db
    .insert(Instances)
    .values({
      domain: `${suffix}.example`,
      kind: instanceKind,
      state: InstanceState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  instanceIds.add(instance.id);

  const profile = await db
    .insert(Profiles)
    .values({
      displayName: suffix,
      followPolicy: ProfileFollowPolicy.OPEN,
      handle: suffix,
      instanceId: instance.id,
      normalizedHandle: suffix,
      state,
    })
    .returning()
    .then(firstOrThrow);
  profileIds.add(profile.id);
  await db.insert(AccountProfiles).values({
    accountId: account.id,
    profileId: profile.id,
    role: AccountProfileRole.OWNER,
  });
  return profile;
};

const readProfile = (profileId: string) =>
  db
    .select({ state: Profiles.state, suspensionReason: Profiles.suspensionReason })
    .from(Profiles)
    .where(eq(Profiles.id, profileId))
    .then(firstOrThrow);

test('DELETE on a local Active Profile transitions it and plans a DELETE_ACTOR effect', async () => {
  const profile = await createProfile();

  const execution = await transitionProfileLifecycleActivity({
    profileId: profile.id,
    command: { kind: 'DELETE' },
  });

  assert.deepEqual(execution, {
    result: { kind: 'TRANSITIONED' },
    effect: { kind: 'DELETE_ACTOR' },
  });
  assert.equal((await readProfile(profile.id)).state, ProfileState.DISABLED);
});

test('DELETE on a remote Active Profile transitions it without a federation effect', async () => {
  const profile = await createProfile({ instanceKind: InstanceKind.ACTIVITYPUB });

  const execution = await transitionProfileLifecycleActivity({
    profileId: profile.id,
    command: { kind: 'DELETE' },
  });

  assert.deepEqual(execution, { result: { kind: 'TRANSITIONED' }, effect: null });
  assert.equal((await readProfile(profile.id)).state, ProfileState.DISABLED);
});

test('DELETE retried after the transition returns UNCHANGED and still plans a DELETE_ACTOR effect', async () => {
  const profile = await createProfile();
  await transitionProfileLifecycleActivity({ profileId: profile.id, command: { kind: 'DELETE' } });

  const retry = await transitionProfileLifecycleActivity({
    profileId: profile.id,
    command: { kind: 'DELETE' },
  });

  assert.deepEqual(retry, { result: { kind: 'UNCHANGED' }, effect: { kind: 'DELETE_ACTOR' } });
  assert.equal((await readProfile(profile.id)).state, ProfileState.DISABLED);
});

test('DELETE on a missing Profile returns NOT_FOUND', async () => {
  const execution = await transitionProfileLifecycleActivity({
    profileId: crypto.randomUUID(),
    command: { kind: 'DELETE' },
  });

  assert.deepEqual(execution, { result: { kind: 'NOT_FOUND' }, effect: null });
});

test('SUSPEND on a local Active Profile stores the reason and plans a suspended update', async () => {
  const profile = await createProfile();

  const execution = await transitionProfileLifecycleActivity({
    profileId: profile.id,
    command: { kind: 'SUSPEND', reason: 'spam' },
  });

  assert.deepEqual(execution, {
    result: { kind: 'TRANSITIONED' },
    effect: { kind: 'SUSPENSION_UPDATE', suspended: true },
  });
  assert.deepEqual(await readProfile(profile.id), {
    state: ProfileState.SUSPENDED,
    suspensionReason: 'spam',
  });
});

test('SUSPEND on a remote Active Profile transitions it without a federation effect', async () => {
  const profile = await createProfile({ instanceKind: InstanceKind.ACTIVITYPUB });

  const execution = await transitionProfileLifecycleActivity({
    profileId: profile.id,
    command: { kind: 'SUSPEND', reason: null },
  });

  assert.deepEqual(execution, { result: { kind: 'TRANSITIONED' }, effect: null });
  assert.equal((await readProfile(profile.id)).state, ProfileState.SUSPENDED);
});

test('SUSPEND retried on an already Suspended local Profile returns CONFLICT, keeps the first reason, and still plans a suspended update', async () => {
  const profile = await createProfile();
  await transitionProfileLifecycleActivity({
    profileId: profile.id,
    command: { kind: 'SUSPEND', reason: 'spam' },
  });

  const retry = await transitionProfileLifecycleActivity({
    profileId: profile.id,
    command: { kind: 'SUSPEND', reason: 'again' },
  });

  assert.deepEqual(retry, {
    result: { kind: 'CONFLICT' },
    effect: { kind: 'SUSPENSION_UPDATE', suspended: true },
  });
  assert.deepEqual(await readProfile(profile.id), {
    state: ProfileState.SUSPENDED,
    suspensionReason: 'spam',
  });
});

test('SUSPEND on a local Disabled Profile returns CONFLICT without an effect and writes nothing', async () => {
  const profile = await createProfile({ state: ProfileState.DISABLED });

  const execution = await transitionProfileLifecycleActivity({
    profileId: profile.id,
    command: { kind: 'SUSPEND', reason: 'again' },
  });

  assert.deepEqual(execution, { result: { kind: 'CONFLICT' }, effect: null });
  assert.deepEqual(await readProfile(profile.id), {
    state: ProfileState.DISABLED,
    suspensionReason: null,
  });
});

test('RESTORE on a local Suspended Profile clears the reason and plans a restored update', async () => {
  const profile = await createProfile();
  await transitionProfileLifecycleActivity({
    profileId: profile.id,
    command: { kind: 'SUSPEND', reason: 'spam' },
  });

  const execution = await transitionProfileLifecycleActivity({
    profileId: profile.id,
    command: { kind: 'RESTORE' },
  });

  assert.deepEqual(execution, {
    result: { kind: 'TRANSITIONED' },
    effect: { kind: 'SUSPENSION_UPDATE', suspended: false },
  });
  assert.deepEqual(await readProfile(profile.id), {
    state: ProfileState.ACTIVE,
    suspensionReason: null,
  });
});

test('RESTORE retried on an already Active local Profile returns CONFLICT and still plans a restored update', async () => {
  const profile = await createProfile();

  const execution = await transitionProfileLifecycleActivity({
    profileId: profile.id,
    command: { kind: 'RESTORE' },
  });

  assert.deepEqual(execution, {
    result: { kind: 'CONFLICT' },
    effect: { kind: 'SUSPENSION_UPDATE', suspended: false },
  });
  assert.equal((await readProfile(profile.id)).state, ProfileState.ACTIVE);
});

test('RESTORE on a local Disabled Profile returns CONFLICT without an effect and writes nothing', async () => {
  const profile = await createProfile({ state: ProfileState.DISABLED });

  const execution = await transitionProfileLifecycleActivity({
    profileId: profile.id,
    command: { kind: 'RESTORE' },
  });

  assert.deepEqual(execution, { result: { kind: 'CONFLICT' }, effect: null });
  assert.equal((await readProfile(profile.id)).state, ProfileState.DISABLED);
});

test('SYNC re-announces the current state for each Profile state without writing', async () => {
  const active = await createProfile();
  const suspended = await createProfile({ state: ProfileState.SUSPENDED });
  const disabled = await createProfile({ state: ProfileState.DISABLED });

  assert.deepEqual(
    await transitionProfileLifecycleActivity({
      profileId: active.id,
      command: { kind: 'SYNC' },
    }),
    {
      result: { kind: 'UNCHANGED' },
      effect: { kind: 'SUSPENSION_UPDATE', suspended: false },
    },
  );
  assert.deepEqual(
    await transitionProfileLifecycleActivity({
      profileId: suspended.id,
      command: { kind: 'SYNC' },
    }),
    {
      result: { kind: 'UNCHANGED' },
      effect: { kind: 'SUSPENSION_UPDATE', suspended: true },
    },
  );
  assert.deepEqual(
    await transitionProfileLifecycleActivity({
      profileId: disabled.id,
      command: { kind: 'SYNC' },
    }),
    { result: { kind: 'UNCHANGED' }, effect: { kind: 'DELETE_ACTOR' } },
  );
  assert.equal((await readProfile(suspended.id)).state, ProfileState.SUSPENDED);
  assert.equal((await readProfile(disabled.id)).state, ProfileState.DISABLED);
});

test('SYNC on a remote Profile returns no effect', async () => {
  const profile = await createProfile({ instanceKind: InstanceKind.ACTIVITYPUB });

  const execution = await transitionProfileLifecycleActivity({
    profileId: profile.id,
    command: { kind: 'SYNC' },
  });

  assert.deepEqual(execution, { result: { kind: 'UNCHANGED' }, effect: null });
});

test('SYNC on a missing Profile returns NOT_FOUND', async () => {
  const execution = await transitionProfileLifecycleActivity({
    profileId: crypto.randomUUID(),
    command: { kind: 'SYNC' },
  });

  assert.deepEqual(execution, { result: { kind: 'NOT_FOUND' }, effect: null });
});

afterEach(async () => {
  if (profileIds.size > 0) {
    await db.delete(Profiles).where(inArray(Profiles.id, [...profileIds]));
  }
  if (instanceIds.size > 0) {
    await db.delete(Instances).where(inArray(Instances.id, [...instanceIds]));
  }
  if (accountIds.size > 0) {
    await db.delete(Accounts).where(inArray(Accounts.id, [...accountIds]));
  }
  profileIds.clear();
  instanceIds.clear();
  accountIds.clear();
});

after(async () => {
  await pg.end();
});
