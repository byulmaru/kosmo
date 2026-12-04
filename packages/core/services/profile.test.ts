import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import {
  Accounts,
  db,
  firstOrThrow,
  Instances,
  pg,
  ProfileFollows,
  Profiles,
  Sessions,
} from '../db';
import {
  AccountState,
  InstanceKind,
  InstanceState,
  ProfileFollowPolicy,
  ProfileState,
  SessionState,
} from '../enums';
import { NotFoundError } from '../error';
import { temporalClient } from '../temporal/client';
import { KOSMO_TASK_QUEUE } from '../temporal/task-queue';
import { followProfile } from './profile-follow.test-helpers';
import type { RedisClientType } from '@redis/client';

const publishedEvents: Array<{ readonly channel: string; readonly message: string }> = [];
const redisCommandOptions: Array<{ readonly waitForReady?: boolean } | undefined> = [];
let redisUnavailable = false;
const redisClient = {
  publish: async (channel: string, message: string) => {
    publishedEvents.push({ channel, message });
    return 1;
  },
} as unknown as RedisClientType;

mock.module(new URL('../redis/client.ts', import.meta.url), {
  namedExports: {
    runRedisCommand: async <T>(
      command: (client: RedisClientType) => Promise<T>,
      options?: { readonly waitForReady?: boolean },
    ) => {
      redisCommandOptions.push(options);
      if (redisUnavailable) {
        return null;
      }
      return { value: await command(redisClient) };
    },
  },
});

const { disableProfile, startProfileDeleteEffects, startProfileSuspensionEffects } =
  await import('./profile.ts');

after(async () => pg.end());

test('disableProfile은 profile lifecycle과 active session 정리를 소유한다', async (t) => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const instance = await db
    .insert(Instances)
    .values({ domain: `${suffix}.example`, kind: InstanceKind.LOCAL, state: InstanceState.ACTIVE })
    .returning()
    .then(firstOrThrow);
  const createProfile = (handle: string) =>
    db
      .insert(Profiles)
      .values({
        displayName: handle,
        followPolicy: ProfileFollowPolicy.OPEN,
        handle,
        instanceId: instance.id,
        normalizedHandle: handle,
        state: ProfileState.ACTIVE,
      })
      .returning()
      .then(firstOrThrow);
  const profile = await createProfile(suffix);
  const followee = await createProfile(`${suffix}-followee`);
  const follower = await createProfile(`${suffix}-follower`);
  const suspended = await createProfile(`${suffix}-suspended`);
  const redisUnavailableProfile = await createProfile(`${suffix}-redis-unavailable`);
  const account = await db
    .insert(Accounts)
    .values({ displayName: suffix, oidcSubject: suffix, state: AccountState.ACTIVE })
    .returning()
    .then(firstOrThrow);
  const session = await db
    .insert(Sessions)
    .values({
      accountId: account.id,
      activeProfileId: profile.id,
      oidcSessionKey: suffix,
      state: SessionState.ACTIVE,
      token: suffix,
    })
    .returning()
    .then(firstOrThrow);

  try {
    const outgoing = await followProfile({
      followerProfileId: profile.id,
      followeeProfileId: followee.id,
    });
    const incoming = await followProfile({
      followerProfileId: follower.id,
      followeeProfileId: profile.id,
    });
    if (outgoing.result.kind !== 'ESTABLISHED' || incoming.result.kind !== 'ESTABLISHED') {
      assert.fail('Expected established profile follows');
    }
    await db.update(Profiles).set({ followersCount: 0 }).where(eq(Profiles.id, followee.id));

    const transitions = await Promise.all([disableProfile(profile.id), disableProfile(profile.id)]);
    assert.deepEqual(transitions.toSorted(), [false, true]);

    assert.deepEqual(
      publishedEvents.filter(({ channel }) => channel === `profileDisabled:${profile.id}`),
      [
        { channel: `profileDisabled:${profile.id}`, message: '{"detail":true}' },
        { channel: `profileDisabled:${profile.id}`, message: '{"detail":true}' },
      ],
    );
    const disabled = await db
      .select()
      .from(Profiles)
      .where(eq(Profiles.id, profile.id))
      .then(firstOrThrow);
    assert.equal(disabled.state, ProfileState.DISABLED);
    assert.equal(
      await db
        .select()
        .from(ProfileFollows)
        .where(
          inArray(ProfileFollows.id, [
            outgoing.result.profileFollow.id,
            incoming.result.profileFollow.id,
          ]),
        )
        .then((rows) => rows.length),
      2,
    );
    assert.equal(
      await db
        .select()
        .from(Profiles)
        .where(eq(Profiles.id, followee.id))
        .then(firstOrThrow)
        .then(({ followersCount }) => followersCount),
      0,
    );
    assert.equal(
      await db
        .select()
        .from(Profiles)
        .where(eq(Profiles.id, follower.id))
        .then(firstOrThrow)
        .then(({ followingCount }) => followingCount),
      0,
    );

    await followProfile({
      followerProfileId: follower.id,
      followeeProfileId: followee.id,
    });
    await followProfile({
      followerProfileId: followee.id,
      followeeProfileId: follower.id,
    });
    assert.equal(await disableProfile(profile.id), false);
    assert.equal(
      publishedEvents.filter(({ channel }) => channel === `profileDisabled:${profile.id}`).length,
      3,
    );
    assert.equal(
      await db
        .select()
        .from(Profiles)
        .where(eq(Profiles.id, followee.id))
        .then(firstOrThrow)
        .then(({ followersCount }) => followersCount),
      1,
    );
    assert.equal(
      await db
        .select()
        .from(Profiles)
        .where(eq(Profiles.id, follower.id))
        .then(firstOrThrow)
        .then(({ followingCount }) => followingCount),
      1,
    );

    await db
      .update(Profiles)
      .set({ state: ProfileState.SUSPENDED })
      .where(eq(Profiles.id, suspended.id));
    const publishedBeforeFailures = publishedEvents.length;
    await assert.rejects(disableProfile(suspended.id), NotFoundError);
    await assert.rejects(disableProfile(crypto.randomUUID()), NotFoundError);
    assert.equal(publishedEvents.length, publishedBeforeFailures);

    t.mock.method(console, 'error', () => undefined);
    const publishedBeforeRedisFailure = publishedEvents.length;
    redisUnavailable = true;
    try {
      await disableProfile(redisUnavailableProfile.id);
    } finally {
      redisUnavailable = false;
    }
    assert.equal(publishedEvents.length, publishedBeforeRedisFailure);
    assert.equal(
      await db
        .select({ state: Profiles.state })
        .from(Profiles)
        .where(eq(Profiles.id, redisUnavailableProfile.id))
        .then(firstOrThrow)
        .then(({ state }) => state),
      ProfileState.DISABLED,
    );
    assert.ok(redisCommandOptions.every((options) => options?.waitForReady === true));
    await pg`create sequence profile_disable_attempts`;
    await pg`
      create function delay_profile_disable() returns trigger
      language plpgsql as $function$
      declare
        attempt bigint;
      begin
        attempt := nextval('profile_disable_attempts');
        if attempt <= 2 then
          while (select last_value from profile_disable_attempts) < 2 loop
            perform pg_sleep(0.01);
          end loop;
        end if;
        return new;
      end
      $function$
    `;
    await pg`
      create trigger delay_profile_disable
      after update of state on profile
      for each row
      when (new.state = 'DISABLED' and old.state <> 'DISABLED')
      execute function delay_profile_disable()
    `;

    try {
      await Promise.all([disableProfile(follower.id), disableProfile(followee.id)]);
      const [{ attempts }] = await pg<
        { attempts: number }[]
      >`select last_value::integer as attempts from profile_disable_attempts`;
      assert.equal(attempts, 3);
    } finally {
      await pg`drop trigger delay_profile_disable on profile`;
      await pg`drop function delay_profile_disable()`;
      await pg`drop sequence profile_disable_attempts`;
    }

    const concurrentlyDisabled = await db
      .select()
      .from(Profiles)
      .where(inArray(Profiles.id, [follower.id, followee.id]));
    assert.ok(concurrentlyDisabled.every(({ state }) => state === ProfileState.DISABLED));
    const preservedDisabled = await db
      .select()
      .from(Profiles)
      .where(eq(Profiles.id, profile.id))
      .then(firstOrThrow);
    assert.equal(preservedDisabled.followersCount, 1);
    assert.equal(preservedDisabled.followingCount, 1);
    assert.equal(
      await db
        .select()
        .from(Sessions)
        .where(eq(Sessions.activeProfileId, profile.id))
        .then((rows) => rows.length),
      0,
    );
  } finally {
    await db.delete(Sessions).where(eq(Sessions.id, session.id));
    await db.delete(Accounts).where(eq(Accounts.id, account.id));
    await db
      .delete(Profiles)
      .where(
        inArray(Profiles.id, [
          profile.id,
          followee.id,
          follower.id,
          suspended.id,
          redisUnavailableProfile.id,
        ]),
      );
    await db.delete(Instances).where(eq(Instances.id, instance.id));
  }
});

test('startProfileDeleteEffects는 삭제 연합 Workflow를 새 delete identity로 시작한다', async (t) => {
  const start = t.mock.method(temporalClient.workflow, 'start', async () => undefined as never);
  const profileId = crypto.randomUUID();

  await startProfileDeleteEffects(profileId);
  await startProfileDeleteEffects(profileId);

  assert.equal(start.mock.callCount(), 2);
  const [first, second] = start.mock.calls.map((call) => call.arguments);
  assert.equal(first?.[0], 'profileDeleteEffectsWorkflow');
  assert.equal(first?.[1]?.taskQueue, KOSMO_TASK_QUEUE);
  const firstArgs = first?.[1]?.args?.[0] as { deleteId: string; profileId: string };
  const secondArgs = second?.[1]?.args?.[0] as { deleteId: string; profileId: string };
  assert.equal(firstArgs.profileId, profileId);
  assert.equal(first?.[1]?.workflowId, `profileDeleteEffectsWorkflow:${firstArgs.deleteId}`);
  assert.notEqual(firstArgs.deleteId, secondArgs.deleteId);
});

test('startProfileDeleteEffects는 Workflow start 실패를 삭제 결과로 전파하지 않는다', async (t) => {
  t.mock.method(temporalClient.workflow, 'start', async () => {
    throw new Error('temporal unavailable');
  });
  const errors = t.mock.method(console, 'error', () => undefined);

  await startProfileDeleteEffects(crypto.randomUUID());

  assert.equal(errors.mock.callCount(), 1);
  assert.equal(errors.mock.calls[0]?.arguments[0], 'Profile Delete effects Workflow start failed');
});

test('startProfileSuspensionEffects는 정지 여부를 담아 연합 Workflow를 시작한다', async (t) => {
  const start = t.mock.method(temporalClient.workflow, 'start', async () => undefined as never);
  const profileId = crypto.randomUUID();

  await startProfileSuspensionEffects(profileId, true);
  await startProfileSuspensionEffects(profileId, false);

  assert.equal(start.mock.callCount(), 2);
  const [suspend, restore] = start.mock.calls.map((call) => call.arguments);
  assert.equal(suspend?.[0], 'profileSuspensionEffectsWorkflow');
  assert.equal(suspend?.[1]?.taskQueue, KOSMO_TASK_QUEUE);
  const suspendArgs = suspend?.[1]?.args?.[0] as {
    profileId: string;
    suspended: boolean;
    updateId: string;
  };
  const restoreArgs = restore?.[1]?.args?.[0] as typeof suspendArgs;
  assert.deepEqual(
    { profileId: suspendArgs.profileId, suspended: suspendArgs.suspended },
    { profileId, suspended: true },
  );
  assert.equal(
    suspend?.[1]?.workflowId,
    `profileSuspensionEffectsWorkflow:${suspendArgs.updateId}`,
  );
  assert.equal(restoreArgs.suspended, false);
  assert.notEqual(suspendArgs.updateId, restoreArgs.updateId);
});
