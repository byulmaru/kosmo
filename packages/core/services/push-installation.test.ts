import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { eq, inArray, sql } from 'drizzle-orm';
import {
  AccountProfiles,
  Accounts,
  db,
  firstOrThrow,
  Instances,
  NotificationPreferences,
  Notifications,
  pg,
  Profiles,
  PushInstallations,
  Sessions,
} from '../db';
import {
  AccountProfileRole,
  AccountState,
  InstanceKind,
  InstanceState,
  NotificationKind,
  ProfileFollowPolicy,
  ProfileState,
  PushInstallationPlatform,
  SessionState,
} from '../enums';
import { hashSessionToken } from '../session/credential';
import { findEligiblePushInstallations, invalidatePushInstallation } from './push-installation';
import { revokeCurrentSession } from './session';

after(async () => {
  await pg.end();
});

type Fixture = {
  readonly account: typeof Accounts.$inferSelect;
  readonly profiles: readonly (typeof Profiles.$inferSelect)[];
  readonly sessions: readonly (typeof Sessions.$inferSelect & { readonly token: string })[];
  readonly instance: typeof Instances.$inferSelect;
};

const createFixture = async ({
  profileCount = 1,
  sessionCount = 1,
}: {
  readonly profileCount?: number;
  readonly sessionCount?: number;
} = {}): Promise<Fixture> => {
  const suffix = crypto.randomUUID();
  const account = await db
    .insert(Accounts)
    .values({
      displayName: suffix,
      oidcSubject: `subject-${suffix}`,
      state: AccountState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  const instance = await db
    .insert(Instances)
    .values({
      domain: `${suffix}.example`,
      kind: InstanceKind.LOCAL,
      state: InstanceState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  const profiles = await db
    .insert(Profiles)
    .values(
      Array.from({ length: profileCount }, (_, index) => ({
        displayName: `${suffix}-${index}`,
        followPolicy: ProfileFollowPolicy.OPEN,
        handle: `${suffix}-${index}`,
        instanceId: instance.id,
        normalizedHandle: `${suffix}-${index}`,
        state: ProfileState.ACTIVE,
      })),
    )
    .returning();
  await db.insert(AccountProfiles).values(
    profiles.map((profile) => ({
      accountId: account.id,
      profileId: profile.id,
      role: AccountProfileRole.OWNER,
    })),
  );
  const tokens = Array.from({ length: sessionCount }, (_, index) => `${suffix}-${index}`);
  const sessions = await db
    .insert(Sessions)
    .values(
      tokens.map((token) => ({
        accountId: account.id,
        state: SessionState.ACTIVE,
        tokenHash: hashSessionToken(token),
      })),
    )
    .returning()
    .then((rows) =>
      rows.map((row) => {
        const token = tokens.find((candidate) => hashSessionToken(candidate) === row.tokenHash);
        assert.ok(token);
        return { ...row, token };
      }),
    );

  return { account, instance, profiles, sessions };
};

const cleanupFixture = async ({ account, instance, profiles, sessions }: Fixture) => {
  await db.delete(Notifications).where(
    inArray(
      Notifications.recipientProfileId,
      profiles.map(({ id }) => id),
    ),
  );
  await db.delete(Sessions).where(
    inArray(
      Sessions.id,
      sessions.map(({ id }) => id),
    ),
  );
  await db.delete(AccountProfiles).where(eq(AccountProfiles.accountId, account.id));
  await db.delete(Profiles).where(
    inArray(
      Profiles.id,
      profiles.map(({ id }) => id),
    ),
  );
  await db.delete(Instances).where(eq(Instances.id, instance.id));
  await db.delete(Accounts).where(eq(Accounts.id, account.id));
};

const insertNotification = async ({
  createdAt,
  recipientAccountId,
  recipientProfileId,
}: {
  readonly createdAt: Temporal.Instant;
  readonly recipientAccountId: string;
  readonly recipientProfileId: string;
}) =>
  db
    .insert(Notifications)
    .values({
      createdAt,
      data: {},
      kind: NotificationKind.FOLLOW,
      recipientAccountId,
      recipientProfileId,
      sourceId: crypto.randomUUID(),
    })
    .returning()
    .then(firstOrThrow);

test('eligible delivery enforces epoch, read-state, and TTL boundaries', async () => {
  const fixture = await createFixture({ profileCount: 2 });
  const [session] = fixture.sessions;
  assert.ok(session);
  const historicalEpoch = Temporal.Now.instant().subtract({ hours: 1 });

  try {
    const installation = await db
      .insert(PushInstallations)
      .values({
        accountId: fixture.account.id,
        platform: PushInstallationPlatform.ANDROID,
        registrationEpoch: historicalEpoch,
        sessionId: session.id,
        token: `token-${crypto.randomUUID()}`,
      })
      .returning()
      .then(firstOrThrow);

    const before = await insertNotification({
      createdAt: historicalEpoch.subtract({ seconds: 1 }),
      recipientAccountId: fixture.account.id,
      recipientProfileId: fixture.profiles[0]!.id,
    });
    const after = await insertNotification({
      createdAt: Temporal.Now.instant(),
      recipientAccountId: fixture.account.id,
      recipientProfileId: fixture.profiles[0]!.id,
    });
    const expired = await insertNotification({
      createdAt: Temporal.Now.instant().subtract({ hours: 25 }),
      recipientAccountId: fixture.account.id,
      recipientProfileId: fixture.profiles[0]!.id,
    });
    await db
      .update(Notifications)
      .set({ readAt: Temporal.Now.instant() })
      .where(eq(Notifications.id, after.id));

    assert.deepEqual(
      await findEligiblePushInstallations({
        notificationId: before.id,
      }),
      [],
    );
    assert.equal(
      (
        await findEligiblePushInstallations({
          notificationId: after.id,
        })
      ).length,
      1,
    );
    const expiredEpoch = Temporal.Now.instant().subtract({ hours: 26 });
    await db
      .update(PushInstallations)
      .set({ registrationEpoch: expiredEpoch })
      .where(eq(PushInstallations.id, installation.id));
    assert.deepEqual(
      await findEligiblePushInstallations({
        notificationId: expired.id,
      }),
      [],
    );
  } finally {
    await cleanupFixture(fixture);
  }
});

test('profile Notifications target only installations for their saved Account recipient', async () => {
  const fixture = await createFixture({ profileCount: 2, sessionCount: 2 });
  const [firstSession, secondSession] = fixture.sessions;
  assert.ok(firstSession);
  assert.ok(secondSession);
  const registrationEpoch = Temporal.Now.instant().subtract({ seconds: 1 });

  try {
    const [firstInstallation, secondInstallation] = await db
      .insert(PushInstallations)
      .values([
        {
          accountId: fixture.account.id,
          platform: PushInstallationPlatform.ANDROID,
          registrationEpoch,
          sessionId: firstSession.id,
          token: `token-${crypto.randomUUID()}`,
        },
        {
          accountId: fixture.account.id,
          platform: PushInstallationPlatform.IOS,
          registrationEpoch,
          sessionId: secondSession.id,
          token: `token-${crypto.randomUUID()}`,
        },
      ])
      .returning({ id: PushInstallations.id });
    assert.ok(firstInstallation);
    assert.ok(secondInstallation);
    const notification = await insertNotification({
      createdAt: Temporal.Now.instant(),
      recipientAccountId: fixture.account.id,
      recipientProfileId: fixture.profiles[1]!.id,
    });

    assert.deepEqual(
      (await findEligiblePushInstallations({ notificationId: notification.id }))
        .map(({ id }) => id)
        .sort(),
      [firstInstallation.id, secondInstallation.id].sort(),
    );

    await db
      .update(Sessions)
      .set({ state: SessionState.REVOKED })
      .where(eq(Sessions.id, secondSession.id));
    const revokedSessionNotification = await insertNotification({
      createdAt: Temporal.Now.instant(),
      recipientAccountId: fixture.account.id,
      recipientProfileId: fixture.profiles[1]!.id,
    });
    assert.deepEqual(
      (await findEligiblePushInstallations({ notificationId: revokedSessionNotification.id })).map(
        ({ id }) => id,
      ),
      [firstInstallation.id],
    );

    await db
      .update(Sessions)
      .set({ state: SessionState.ACTIVE })
      .where(eq(Sessions.id, secondSession.id));
    await db
      .update(Profiles)
      .set({ state: ProfileState.DISABLED })
      .where(eq(Profiles.id, fixture.profiles[1]!.id));
    const disabledProfileNotification = await insertNotification({
      createdAt: Temporal.Now.instant(),
      recipientAccountId: fixture.account.id,
      recipientProfileId: fixture.profiles[1]!.id,
    });
    assert.deepEqual(
      await findEligiblePushInstallations({ notificationId: disabledProfileNotification.id }),
      [],
    );

    await db
      .update(Profiles)
      .set({ state: ProfileState.ACTIVE })
      .where(eq(Profiles.id, fixture.profiles[1]!.id));
    await db
      .update(Accounts)
      .set({ state: AccountState.DISABLED })
      .where(eq(Accounts.id, fixture.account.id));
    const disabledAccountNotification = await insertNotification({
      createdAt: Temporal.Now.instant(),
      recipientAccountId: fixture.account.id,
      recipientProfileId: fixture.profiles[0]!.id,
    });
    assert.deepEqual(
      await findEligiblePushInstallations({ notificationId: disabledAccountNotification.id }),
      [],
    );
  } finally {
    await cleanupFixture(fixture);
  }
});

test('shared Profile delivery follows the saved recipient Account and current membership', async () => {
  const fixture = await createFixture();
  const profile = fixture.profiles[0];
  const [firstSession] = fixture.sessions;
  assert.ok(profile);
  assert.ok(firstSession);
  const suffix = crypto.randomUUID();
  const recipientAccount = await db
    .insert(Accounts)
    .values({
      displayName: suffix,
      oidcSubject: `subject-${suffix}`,
      state: AccountState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);

  try {
    await db.insert(AccountProfiles).values({
      accountId: recipientAccount.id,
      profileId: profile.id,
      role: AccountProfileRole.OWNER,
    });
    const recipientSession = await db
      .insert(Sessions)
      .values({
        accountId: recipientAccount.id,
        state: SessionState.ACTIVE,
        tokenHash: hashSessionToken(`token-${suffix}`),
      })
      .returning()
      .then(firstOrThrow);
    const installations = await db
      .insert(PushInstallations)
      .values([
        {
          accountId: fixture.account.id,
          platform: PushInstallationPlatform.ANDROID,
          registrationEpoch: Temporal.Now.instant().subtract({ seconds: 1 }),
          sessionId: firstSession.id,
          token: `token-${crypto.randomUUID()}`,
        },
        {
          accountId: recipientAccount.id,
          platform: PushInstallationPlatform.IOS,
          registrationEpoch: Temporal.Now.instant().subtract({ seconds: 1 }),
          sessionId: recipientSession.id,
          token: `token-${crypto.randomUUID()}`,
        },
      ])
      .returning({ accountId: PushInstallations.accountId, id: PushInstallations.id });
    const firstInstallation = installations.find(
      ({ accountId }) => accountId === fixture.account.id,
    );
    const recipientInstallation = installations.find(
      ({ accountId }) => accountId === recipientAccount.id,
    );
    assert.ok(firstInstallation);
    assert.ok(recipientInstallation);
    const notification = await insertNotification({
      createdAt: Temporal.Now.instant(),
      recipientAccountId: recipientAccount.id,
      recipientProfileId: profile.id,
    });

    assert.deepEqual(
      await findEligiblePushInstallations({ notificationId: notification.id }).then((rows) =>
        rows.map(({ id }) => id),
      ),
      [recipientInstallation.id],
    );

    await db.delete(AccountProfiles).where(eq(AccountProfiles.accountId, recipientAccount.id));
    assert.deepEqual(await findEligiblePushInstallations({ notificationId: notification.id }), []);

    await db.insert(AccountProfiles).values({
      accountId: recipientAccount.id,
      profileId: profile.id,
      role: AccountProfileRole.OWNER,
    });
    assert.deepEqual(
      await findEligiblePushInstallations({ notificationId: notification.id }).then((rows) =>
        rows.map(({ id }) => id),
      ),
      [recipientInstallation.id],
    );
  } finally {
    await db.delete(PushInstallations).where(eq(PushInstallations.accountId, recipientAccount.id));
    await db.delete(Sessions).where(eq(Sessions.accountId, recipientAccount.id));
    await db.delete(AccountProfiles).where(eq(AccountProfiles.accountId, recipientAccount.id));
    await db.delete(Accounts).where(eq(Accounts.id, recipientAccount.id));
    await cleanupFixture(fixture);
  }
});

test('Operational Notifications select the recipient Account installations directly', async () => {
  const fixture = await createFixture();
  const [session] = fixture.sessions;
  assert.ok(session);

  try {
    const installation = await db
      .insert(PushInstallations)
      .values({
        accountId: fixture.account.id,
        platform: PushInstallationPlatform.ANDROID,
        registrationEpoch: Temporal.Now.instant().subtract({ seconds: 1 }),
        sessionId: session.id,
        token: `token-${crypto.randomUUID()}`,
      })
      .returning({ id: PushInstallations.id })
      .then(firstOrThrow);
    const notification = await db
      .insert(Notifications)
      .values({
        data: { href: '/settings', title: 'Scheduled maintenance' },
        kind: NotificationKind.OPERATIONAL,
        recipientAccountId: fixture.account.id,
        sourceId: crypto.randomUUID(),
      })
      .returning()
      .then(firstOrThrow);

    assert.deepEqual(
      (await findEligiblePushInstallations({ notificationId: notification.id })).map(
        ({ id }) => id,
      ),
      [installation.id],
    );

    await db
      .update(Accounts)
      .set({ state: AccountState.DISABLED })
      .where(eq(Accounts.id, fixture.account.id));
    assert.deepEqual(await findEligiblePushInstallations({ notificationId: notification.id }), []);
  } finally {
    await cleanupFixture(fixture);
  }
});

test('Push를 끈 종류와 Profile의 알림만 전달 대상에서 제외한다', async () => {
  const fixture = await createFixture({ profileCount: 2 });
  const accountId = fixture.account.id;
  const [profile, otherProfile] = fixture.profiles;
  const [session] = fixture.sessions;
  assert.ok(profile && otherProfile && session);

  try {
    await db.insert(PushInstallations).values({
      accountId,
      platform: PushInstallationPlatform.ANDROID,
      registrationEpoch: Temporal.Now.instant().subtract({ seconds: 1 }),
      sessionId: session.id,
      token: `token-${crypto.randomUUID()}`,
    });
    await db.insert(NotificationPreferences).values([
      { accountId, kind: NotificationKind.FOLLOW, profileId: profile.id, pushEnabled: false },
      { accountId, kind: NotificationKind.OPERATIONAL, profileId: null, pushEnabled: false },
    ]);
    const createdAt = Temporal.Now.instant();
    const muted = await insertNotification({
      createdAt,
      recipientAccountId: accountId,
      recipientProfileId: profile.id,
    });
    const otherProfileNotification = await insertNotification({
      createdAt,
      recipientAccountId: accountId,
      recipientProfileId: otherProfile.id,
    });
    const operational = await db
      .insert(Notifications)
      .values({
        data: { href: '/settings', title: 'Scheduled maintenance' },
        kind: NotificationKind.OPERATIONAL,
        recipientAccountId: accountId,
        sourceId: crypto.randomUUID(),
      })
      .returning()
      .then(firstOrThrow);

    assert.deepEqual(await findEligiblePushInstallations({ notificationId: muted.id }), []);
    assert.deepEqual(await findEligiblePushInstallations({ notificationId: operational.id }), []);
    assert.equal(
      (await findEligiblePushInstallations({ notificationId: otherProfileNotification.id })).length,
      1,
    );
  } finally {
    await cleanupFixture(fixture);
  }
});

test('Session이 발급 후 365일을 넘기면 push installation을 전달 대상에서 제외한다', async () => {
  const fixture = await createFixture({ sessionCount: 2 });
  const [oldSession, recentSession] = fixture.sessions;
  assert.ok(oldSession);
  assert.ok(recentSession);

  try {
    await db
      .update(Sessions)
      .set({ issuedAt: sql`now() - interval '366 days'` })
      .where(eq(Sessions.id, oldSession.id));
    await db.insert(PushInstallations).values({
      accountId: fixture.account.id,
      platform: PushInstallationPlatform.ANDROID,
      registrationEpoch: Temporal.Now.instant().subtract({ seconds: 1 }),
      sessionId: oldSession.id,
      token: `token-${crypto.randomUUID()}`,
    });
    const recentInstallation = await db
      .insert(PushInstallations)
      .values({
        accountId: fixture.account.id,
        platform: PushInstallationPlatform.IOS,
        registrationEpoch: Temporal.Now.instant().subtract({ seconds: 1 }),
        sessionId: recentSession.id,
        token: `token-${crypto.randomUUID()}`,
      })
      .returning({ id: PushInstallations.id })
      .then(firstOrThrow);
    const notification = await db
      .insert(Notifications)
      .values({
        data: { href: '/settings', title: 'Scheduled maintenance' },
        kind: NotificationKind.OPERATIONAL,
        recipientAccountId: fixture.account.id,
        sourceId: crypto.randomUUID(),
      })
      .returning()
      .then(firstOrThrow);

    assert.deepEqual(
      (await findEligiblePushInstallations({ notificationId: notification.id })).map(
        ({ id }) => id,
      ),
      [recentInstallation.id],
    );
  } finally {
    await cleanupFixture(fixture);
  }
});

test('stale provider invalidation leaves the refreshed token intact', async () => {
  const fixture = await createFixture();
  const [session] = fixture.sessions;
  assert.ok(session);
  const firstToken = `token-${crypto.randomUUID()}`;
  const secondToken = `token-${crypto.randomUUID()}`;

  try {
    const oldInstallation = await db
      .insert(PushInstallations)
      .values({
        accountId: fixture.account.id,
        platform: PushInstallationPlatform.ANDROID,
        sessionId: session.id,
        token: firstToken,
      })
      .returning({ id: PushInstallations.id })
      .then(firstOrThrow);
    await db.delete(PushInstallations).where(eq(PushInstallations.id, oldInstallation.id));

    const refreshedInstallation = await db
      .insert(PushInstallations)
      .values({
        accountId: fixture.account.id,
        platform: PushInstallationPlatform.ANDROID,
        sessionId: session.id,
        token: firstToken,
      })
      .returning({ id: PushInstallations.id })
      .then(firstOrThrow);
    assert.notEqual(refreshedInstallation.id, oldInstallation.id);

    await invalidatePushInstallation({
      accountId: fixture.account.id,
      id: oldInstallation.id,
      token: firstToken,
    });
    assert.deepEqual(
      (
        await db
          .select({ token: PushInstallations.token })
          .from(PushInstallations)
          .where(eq(PushInstallations.id, refreshedInstallation.id))
      )[0],
      { token: firstToken },
    );

    await db
      .update(PushInstallations)
      .set({ token: secondToken })
      .where(eq(PushInstallations.id, refreshedInstallation.id));
    await invalidatePushInstallation({
      accountId: fixture.account.id,
      id: refreshedInstallation.id,
      token: firstToken,
    });
    assert.deepEqual(
      (
        await db
          .select({ token: PushInstallations.token })
          .from(PushInstallations)
          .where(eq(PushInstallations.id, refreshedInstallation.id))
      )[0],
      { token: secondToken },
    );
    await invalidatePushInstallation({
      accountId: fixture.account.id,
      id: refreshedInstallation.id,
      token: secondToken,
    });
    assert.deepEqual(
      await db
        .select({ id: PushInstallations.id })
        .from(PushInstallations)
        .where(eq(PushInstallations.id, refreshedInstallation.id)),
      [],
    );
  } finally {
    await cleanupFixture(fixture);
  }
});

test('session revoke deletes installations for terminal and active sessions', async () => {
  const fixture = await createFixture({ sessionCount: 2 });
  const [oldSession, newSession] = fixture.sessions;
  assert.ok(oldSession);
  assert.ok(newSession);

  try {
    const [expiredInstallation, activeInstallation] = await db
      .insert(PushInstallations)
      .values([
        {
          accountId: fixture.account.id,
          platform: PushInstallationPlatform.ANDROID,
          sessionId: oldSession.id,
          token: `token-${crypto.randomUUID()}`,
        },
        {
          accountId: fixture.account.id,
          platform: PushInstallationPlatform.IOS,
          sessionId: newSession.id,
          token: `token-${crypto.randomUUID()}`,
        },
      ])
      .returning({ id: PushInstallations.id });
    assert.ok(expiredInstallation);
    assert.ok(activeInstallation);

    await db
      .update(Sessions)
      .set({ state: SessionState.EXPIRED })
      .where(eq(Sessions.id, oldSession.id));
    assert.equal(
      (await revokeCurrentSession({ token: oldSession.token })).status,
      'ALREADY_UNAUTHENTICATED',
    );
    assert.deepEqual(
      await db
        .select({ id: PushInstallations.id })
        .from(PushInstallations)
        .where(eq(PushInstallations.id, expiredInstallation.id)),
      [],
    );

    assert.equal((await revokeCurrentSession({ token: newSession.token })).status, 'REVOKED');
    assert.deepEqual(
      await db
        .select({ id: PushInstallations.id })
        .from(PushInstallations)
        .where(eq(PushInstallations.id, activeInstallation.id)),
      [],
    );
  } finally {
    await cleanupFixture(fixture);
  }
});

test('account deletion cascades all installations', async () => {
  const fixture = await createFixture({ sessionCount: 2 });
  const [firstSession, secondSession] = fixture.sessions;
  assert.ok(firstSession);
  assert.ok(secondSession);

  try {
    await db.insert(PushInstallations).values([
      {
        accountId: fixture.account.id,
        platform: PushInstallationPlatform.ANDROID,
        sessionId: firstSession.id,
        token: `token-${crypto.randomUUID()}`,
      },
      {
        accountId: fixture.account.id,
        platform: PushInstallationPlatform.IOS,
        sessionId: secondSession.id,
        token: `token-${crypto.randomUUID()}`,
      },
    ]);
    assert.equal(
      await db.$count(PushInstallations, eq(PushInstallations.accountId, fixture.account.id)),
      2,
    );

    await db.delete(Sessions).where(eq(Sessions.accountId, fixture.account.id));
    await db.delete(Accounts).where(eq(Accounts.id, fixture.account.id));
    assert.equal(
      await db.$count(PushInstallations, eq(PushInstallations.accountId, fixture.account.id)),
      0,
    );
  } finally {
    await cleanupFixture(fixture);
  }
});
