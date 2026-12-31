import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, mock, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  AccountProfiles,
  Accounts,
  db,
  firstOrThrow,
  Instances,
  pg,
  Profiles,
  Sessions,
} from '../db';
import {
  AccountProfileRole,
  AccountState,
  InstanceKind,
  InstanceState,
  ProfileFollowPolicy,
  ProfileState,
  SessionState,
} from '../enums';
import { PermissionDeniedError } from '../error';
import { hashSessionToken } from '../session/credential';
import type { RedisClientType } from '@redis/client';

const publishedEvents: Array<{ readonly channel: string; readonly message: string }> = [];
let redisUnavailable = false;
const redisClient = {
  publish: async (channel: string, message: string) => {
    publishedEvents.push({ channel, message });
    return 1;
  },
} as unknown as RedisClientType;

mock.module(new URL('../redis/client.ts', import.meta.url), {
  namedExports: {
    runRedisCommand: async <T>(command: (client: RedisClientType) => Promise<T>) => {
      if (redisUnavailable) {
        return null;
      }
      return { value: await command(redisClient) };
    },
  },
});

const { createOidcSession, revokeCurrentSession } = await import('./session.ts');

after(async () => {
  await pg.end();
});

const createIdentity = () => {
  const suffix = crypto.randomUUID();

  return {
    displayName: `display-${suffix}`,
    oidcSubject: `subject-${suffix}`,
  };
};

const loadAccount = (oidcSubject: string) =>
  db
    .select()
    .from(Accounts)
    .where(eq(Accounts.oidcSubject, oidcSubject))
    .limit(1)
    .then(firstOrThrow);

const loadSessions = (accountId: string) =>
  db.select().from(Sessions).where(eq(Sessions.accountId, accountId));

test('신규 OIDC Account와 ACTIVE Session을 생성한다', async () => {
  const identity = createIdentity();

  const token = await createOidcSession(identity);

  const account = await loadAccount(identity.oidcSubject);
  const sessions = await loadSessions(account.id);
  assert.equal(account.displayName, identity.displayName);
  assert.equal(account.state, AccountState.ACTIVE);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0]?.state, SessionState.ACTIVE);
  assert.equal(sessions[0]?.tokenHash, hashSessionToken(token));
});

test('기존 Active Account는 표시 이름을 갱신하고 새 Session을 생성한다', async () => {
  const identity = createIdentity();
  const account = await db
    .insert(Accounts)
    .values({ ...identity, displayName: 'old display name', state: AccountState.ACTIVE })
    .returning()
    .then(firstOrThrow);

  const token = await createOidcSession(identity);

  assert.equal((await loadAccount(identity.oidcSubject)).displayName, identity.displayName);
  assert.deepEqual(
    (await loadSessions(account.id)).map((session) => ({
      state: session.state,
      tokenHash: session.tokenHash,
    })),
    [{ state: SessionState.ACTIVE, tokenHash: hashSessionToken(token) }],
  );
});

for (const profileState of [ProfileState.DISABLED, ProfileState.ACTIVE]) {
  test(`재가입은 Disabled Account를 같은 ID로 활성화하고 ${profileState} Profile을 선택하지 않는다`, async () => {
    const suffix = crypto.randomUUID();
    const identity = createIdentity();
    const instance = await db
      .insert(Instances)
      .values({
        domain: `${suffix}.example`,
        kind: InstanceKind.LOCAL,
        state: InstanceState.ACTIVE,
      })
      .returning()
      .then(firstOrThrow);
    const profile = await db
      .insert(Profiles)
      .values({
        displayName: suffix,
        followPolicy: ProfileFollowPolicy.OPEN,
        handle: suffix,
        instanceId: instance.id,
        normalizedHandle: suffix,
        state: profileState,
      })
      .returning()
      .then(firstOrThrow);
    const account = await db
      .insert(Accounts)
      .values({
        ...identity,
        displayName: 'withdrawn display name',
        featureFlags: ['retained-test-flag'],
        state: AccountState.DISABLED,
      })
      .returning()
      .then(firstOrThrow);
    const oldSession = await db
      .insert(Sessions)
      .values({
        accountId: account.id,
        state: SessionState.REVOKED,
        tokenHash: hashSessionToken(`revoked-${suffix}`),
      })
      .returning()
      .then(firstOrThrow);

    await db.insert(AccountProfiles).values({
      accountId: account.id,
      profileId: profile.id,
      role: AccountProfileRole.OWNER,
    });

    try {
      const token = await createOidcSession(identity);

      const persistedAccount = await loadAccount(identity.oidcSubject);
      const sessions = await loadSessions(account.id);
      const rejoinedSession = sessions.find(
        (session) => session.tokenHash === hashSessionToken(token),
      );
      const revokedSession = sessions.find((session) => session.id === oldSession.id);
      assert.equal(persistedAccount.id, account.id);
      assert.equal(persistedAccount.displayName, identity.displayName);
      assert.equal(persistedAccount.featureFlags[0], 'retained-test-flag');
      assert.equal(persistedAccount.state, AccountState.ACTIVE);
      assert.notEqual(hashSessionToken(token), oldSession.tokenHash);
      assert.equal(sessions.length, 2);
      assert.equal(revokedSession?.state, SessionState.REVOKED);
      assert.equal(rejoinedSession?.state, SessionState.ACTIVE);
      assert.equal(rejoinedSession?.accountId, account.id);
      assert.equal(rejoinedSession?.activeProfileId, null);
      assert.equal(
        (
          await db
            .select({ role: AccountProfiles.role })
            .from(AccountProfiles)
            .where(eq(AccountProfiles.accountId, account.id))
        )[0]?.role,
        AccountProfileRole.OWNER,
      );
      assert.equal(
        (
          await db
            .select({ state: Profiles.state })
            .from(Profiles)
            .where(eq(Profiles.id, profile.id))
        )[0]?.state,
        profileState,
      );
    } finally {
      await cleanup([account.id]);
      await db.delete(Profiles).where(eq(Profiles.id, profile.id));
      await db.delete(Instances).where(eq(Instances.id, instance.id));
    }
  });
}

test('Suspended Account는 Session을 생성하지 않는다', async () => {
  const identity = createIdentity();
  const account = await db
    .insert(Accounts)
    .values({ ...identity, displayName: 'preserved display name', state: AccountState.SUSPENDED })
    .returning()
    .then(firstOrThrow);

  await assert.rejects(createOidcSession(identity), PermissionDeniedError);

  const persistedAccount = await loadAccount(identity.oidcSubject);
  assert.equal(persistedAccount.displayName, 'preserved display name');
  assert.equal(persistedAccount.state, AccountState.SUSPENDED);
  assert.deepEqual(await loadSessions(account.id), []);
});

const createFixture = async ({
  accountState = AccountState.ACTIVE,
  sessionState = SessionState.ACTIVE,
}: {
  accountState?: AccountState;
  sessionState?: SessionState;
} = {}) => {
  const suffix = crypto.randomUUID();
  const account = await db
    .insert(Accounts)
    .values({ displayName: suffix, oidcSubject: suffix, state: accountState })
    .returning()
    .then(firstOrThrow);
  const token = `token-${suffix}`;
  const session = await db
    .insert(Sessions)
    .values({ accountId: account.id, state: sessionState, tokenHash: hashSessionToken(token) })
    .returning()
    .then(firstOrThrow);

  return { account, session: { ...session, token } };
};

const cleanup = async (accountIds: string[]) => {
  await db.delete(Sessions).where(inArray(Sessions.accountId, accountIds));
  await db.delete(AccountProfiles).where(inArray(AccountProfiles.accountId, accountIds));
  await db.delete(Accounts).where(inArray(Accounts.id, accountIds));
};

const waitUntilBlockedBy = async (blockingPid: number) => {
  for (let attempt = 0; attempt < 250; attempt += 1) {
    const [activity] = await db.execute<{ blocked: boolean }>(sql`
      SELECT EXISTS (
        SELECT 1
        FROM pg_stat_activity
        WHERE ${blockingPid} = ANY(pg_blocking_pids(pid))
      ) AS blocked
    `);

    if (activity?.blocked) {
      return;
    }

    await delay(20);
  }

  assert.fail('Database operation did not wait for the blocking transaction');
};

test('OIDC Session 생성 중 Suspended된 Account는 활성화하지 않고 Session도 생성하지 않는다', async () => {
  const identity = createIdentity();
  const account = await db
    .insert(Accounts)
    .values({ ...identity, displayName: 'preserved display name', state: AccountState.ACTIVE })
    .returning()
    .then(firstOrThrow);
  const suspensionLocked = Promise.withResolvers<number>();
  const allowSuspension = Promise.withResolvers<void>();
  const suspensionTransaction = db.transaction(async (tx) => {
    const [connection] = await tx.execute<{ pid: number }>(
      sql`SELECT pg_backend_pid()::int AS pid`,
    );
    assert.ok(connection);
    await tx
      .select({ id: Accounts.id })
      .from(Accounts)
      .where(eq(Accounts.id, account.id))
      .for('update');
    suspensionLocked.resolve(connection.pid);
    await allowSuspension.promise;

    await tx
      .update(Accounts)
      .set({ state: AccountState.SUSPENDED })
      .where(eq(Accounts.id, account.id));
  });
  let sessionCreation: ReturnType<typeof createOidcSession> | undefined;

  try {
    const blockingPid = await Promise.race([
      suspensionLocked.promise,
      suspensionTransaction.then(() => assert.fail('Suspension transaction ended before locking')),
    ]);
    sessionCreation = createOidcSession(identity);
    await waitUntilBlockedBy(blockingPid);
    allowSuspension.resolve();

    await assert.rejects(sessionCreation, PermissionDeniedError);
    await suspensionTransaction;

    const persistedAccount = await loadAccount(identity.oidcSubject);
    assert.equal(persistedAccount.displayName, 'preserved display name');
    assert.equal(persistedAccount.state, AccountState.SUSPENDED);
    assert.deepEqual(await loadSessions(account.id), []);
  } finally {
    allowSuspension.resolve();
    await Promise.allSettled([
      suspensionTransaction,
      ...(sessionCreation ? [sessionCreation] : []),
    ]);
    await cleanup([account.id]);
  }
});

test('현재 Active Session만 폐기하고 같은 Account의 다른 Session을 보존한다', async () => {
  const { account, session } = await createFixture();
  const other = await db
    .insert(Sessions)
    .values({
      accountId: account.id,
      state: SessionState.ACTIVE,
      tokenHash: hashSessionToken(`other-${crypto.randomUUID()}`),
    })
    .returning()
    .then(firstOrThrow);

  try {
    assert.equal((await revokeCurrentSession({ token: session.token })).status, 'REVOKED');
    assert.equal(
      (
        await db.select({ state: Sessions.state }).from(Sessions).where(eq(Sessions.id, session.id))
      )[0]?.state,
      SessionState.REVOKED,
    );
    assert.equal(
      (
        await db.select({ state: Sessions.state }).from(Sessions).where(eq(Sessions.id, other.id))
      )[0]?.state,
      SessionState.ACTIVE,
    );
  } finally {
    await cleanup([account.id]);
  }
});

test('Suspended Account의 현재 Session은 폐기하고 Disabled Account는 이미 인증 불가로 처리한다', async () => {
  const suspended = await createFixture({ accountState: AccountState.SUSPENDED });
  const disabled = await createFixture({ accountState: AccountState.DISABLED });

  try {
    assert.equal(
      (await revokeCurrentSession({ token: suspended.session.token })).status,
      'REVOKED',
    );
    assert.equal(
      (await revokeCurrentSession({ token: disabled.session.token })).status,
      'ALREADY_UNAUTHENTICATED',
    );
    assert.equal(
      (
        await db
          .select({ state: Sessions.state })
          .from(Sessions)
          .where(eq(Sessions.id, disabled.session.id))
      )[0]?.state,
      SessionState.ACTIVE,
    );
  } finally {
    await cleanup([suspended.account.id, disabled.account.id]);
  }
});

test('Revoked·Expired·missing credential은 terminal 결과를 유지한다', async () => {
  const revoked = await createFixture({ sessionState: SessionState.REVOKED });
  const expired = await createFixture({ sessionState: SessionState.EXPIRED });

  try {
    const results = await Promise.all([
      revokeCurrentSession({ token: revoked.session.token }),
      revokeCurrentSession({ token: expired.session.token }),
      revokeCurrentSession({ token: 'missing-token' }),
      revokeCurrentSession({}),
    ]);
    assert.deepEqual(
      results.map(({ status }) => status),
      [
        'ALREADY_UNAUTHENTICATED',
        'ALREADY_UNAUTHENTICATED',
        'ALREADY_UNAUTHENTICATED',
        'ALREADY_UNAUTHENTICATED',
      ],
    );
  } finally {
    await cleanup([revoked.account.id, expired.account.id]);
  }
});

test('동시 폐기 요청은 하나의 Revoked terminal 결과로 수렴한다', async () => {
  const { account, session } = await createFixture();

  try {
    const results = await Promise.all(
      Array.from({ length: 6 }, () => revokeCurrentSession({ token: session.token })),
    );
    assert.ok(
      results.every(({ status }) => status === 'REVOKED' || status === 'ALREADY_UNAUTHENTICATED'),
    );
    assert.equal(
      (
        await db.select({ state: Sessions.state }).from(Sessions).where(eq(Sessions.id, session.id))
      )[0]?.state,
      SessionState.REVOKED,
    );
  } finally {
    await cleanup([account.id]);
  }
});

test('폐기가 Active를 조회한 뒤 만료가 확정돼도 Expired terminal 상태를 보존한다', async () => {
  const { account, session } = await createFixture();
  const expirationLocked = Promise.withResolvers<number>();
  const allowExpiration = Promise.withResolvers<void>();
  const expirationTransaction = db.transaction(async (tx) => {
    const [connection] = await tx.execute<{ pid: number }>(
      sql`SELECT pg_backend_pid()::int AS pid`,
    );
    assert.ok(connection);
    await tx
      .select({ id: Sessions.id })
      .from(Sessions)
      .where(eq(Sessions.id, session.id))
      .for('update');
    expirationLocked.resolve(connection.pid);
    await allowExpiration.promise;

    return tx
      .update(Sessions)
      .set({ state: SessionState.EXPIRED })
      .where(and(eq(Sessions.id, session.id), eq(Sessions.state, SessionState.ACTIVE)))
      .returning({ id: Sessions.id });
  });
  let revokeResult: ReturnType<typeof revokeCurrentSession> | undefined;

  try {
    const blockingPid = await Promise.race([
      expirationLocked.promise,
      expirationTransaction.then(() => assert.fail('Expiration transaction ended before locking')),
    ]);
    revokeResult = revokeCurrentSession({ token: session.token });
    await waitUntilBlockedBy(blockingPid);
    allowExpiration.resolve();

    const [revoked, expired] = await Promise.all([revokeResult, expirationTransaction]);
    const finalState = await db
      .select({ state: Sessions.state })
      .from(Sessions)
      .where(eq(Sessions.id, session.id))
      .then((rows) => rows[0]?.state);

    assert.equal(expired.length, 1);
    assert.equal(revoked.status, 'ALREADY_UNAUTHENTICATED');
    assert.equal(finalState, SessionState.EXPIRED);
  } finally {
    allowExpiration.resolve();
    await Promise.allSettled([expirationTransaction, ...(revokeResult ? [revokeResult] : [])]);
    await cleanup([account.id]);
  }
});

test('호출 transaction이 rollback되면 Session 폐기도 rollback된다', async () => {
  publishedEvents.length = 0;
  const { account, session } = await createFixture();

  try {
    await assert.rejects(
      db.transaction(async (tx) => {
        assert.equal((await revokeCurrentSession({ token: session.token }, tx)).status, 'REVOKED');
        throw new Error('rollback');
      }),
      /rollback/,
    );
    assert.equal(
      (
        await db.select({ state: Sessions.state }).from(Sessions).where(eq(Sessions.id, session.id))
      )[0]?.state,
      SessionState.ACTIVE,
    );
    assert.deepEqual(publishedEvents, []);
  } finally {
    await cleanup([account.id]);
  }
});

test('폐기 post-commit은 해당 Session만 한 번 알리고 새 terminal 재시도는 다시 알린다', async () => {
  publishedEvents.length = 0;
  const { account, session } = await createFixture();
  const expired = await createFixture({ sessionState: SessionState.EXPIRED });
  const disabled = await createFixture({ accountState: AccountState.DISABLED });

  try {
    const revoked = await revokeCurrentSession({ token: session.token });
    assert.equal(revoked.status, 'REVOKED');
    await Promise.all([revoked.postCommit(), revoked.postCommit()]);
    assert.deepEqual(publishedEvents, [
      { channel: `sessionEnded:${session.id}`, message: '{"detail":true}' },
    ]);

    const retry = await revokeCurrentSession({ token: session.token });
    assert.equal(retry.status, 'ALREADY_UNAUTHENTICATED');
    await retry.postCommit();

    const expiredRetry = await revokeCurrentSession({ token: expired.session.token });
    assert.equal(expiredRetry.status, 'ALREADY_UNAUTHENTICATED');
    await expiredRetry.postCommit();

    const disabledResult = await revokeCurrentSession({ token: disabled.session.token });
    assert.equal(disabledResult.status, 'ALREADY_UNAUTHENTICATED');
    await disabledResult.postCommit();

    const missing = await revokeCurrentSession({ token: 'missing-token' });
    assert.equal(missing.status, 'ALREADY_UNAUTHENTICATED');
    await missing.postCommit();

    assert.deepEqual(publishedEvents, [
      { channel: `sessionEnded:${session.id}`, message: '{"detail":true}' },
      { channel: `sessionEnded:${session.id}`, message: '{"detail":true}' },
      { channel: `sessionEnded:${expired.session.id}`, message: '{"detail":true}' },
      { channel: `sessionEnded:${disabled.session.id}`, message: '{"detail":true}' },
    ]);
  } finally {
    await cleanup([account.id, expired.account.id, disabled.account.id]);
  }
});

test('post-commit event 오류가 폐기 성공을 실패로 바꾸지 않는다', async (t) => {
  publishedEvents.length = 0;
  redisUnavailable = true;
  t.mock.method(console, 'error', () => undefined);
  const { account, session } = await createFixture();

  try {
    const result = await revokeCurrentSession({ token: session.token });
    await result.postCommit();

    assert.equal(result.status, 'REVOKED');
    assert.deepEqual(publishedEvents, []);
    assert.equal(
      (
        await db.select({ state: Sessions.state }).from(Sessions).where(eq(Sessions.id, session.id))
      )[0]?.state,
      SessionState.REVOKED,
    );
  } finally {
    redisUnavailable = false;
    await cleanup([account.id]);
  }
});

test('OIDC Session은 평문 token을 저장하지 않고 token의 SHA-256 해시만 저장한다', async () => {
  const identity = createIdentity();

  const token = await createOidcSession(identity);

  const account = await loadAccount(identity.oidcSubject);
  try {
    const [session] = await loadSessions(account.id);
    const [stored] = await db.execute<{ row: string }>(sql`
      SELECT to_jsonb(s)::text AS row FROM session s WHERE s.account_id = ${account.id}
    `);
    assert.equal(session?.tokenHash, createHash('sha256').update(token).digest('hex'));
    assert.ok(stored);
    assert.equal(stored.row.includes(token), false);
  } finally {
    await cleanup([account.id]);
  }
});

test('token 해시가 일치하면 현재 Session을 폐기한다', async () => {
  const { account, session } = await createFixture();
  const presented = `presented-${crypto.randomUUID()}`;

  try {
    await db
      .update(Sessions)
      .set({ tokenHash: hashSessionToken(presented) })
      .where(eq(Sessions.id, session.id));

    assert.equal((await revokeCurrentSession({ token: presented })).status, 'REVOKED');
    assert.equal(
      (
        await db.select({ state: Sessions.state }).from(Sessions).where(eq(Sessions.id, session.id))
      )[0]?.state,
      SessionState.REVOKED,
    );
  } finally {
    await cleanup([account.id]);
  }
});

test('저장된 token 해시를 token으로 제시해도 Session을 폐기하지 않는다', async () => {
  const { account, session } = await createFixture();
  const stored = hashSessionToken(`plain-${crypto.randomUUID()}`);

  try {
    await db.update(Sessions).set({ tokenHash: stored }).where(eq(Sessions.id, session.id));

    const result = await revokeCurrentSession({ token: stored });
    assert.equal(result.status, 'ALREADY_UNAUTHENTICATED');
    await result.postCommit();
    assert.equal(
      (
        await db.select({ state: Sessions.state }).from(Sessions).where(eq(Sessions.id, session.id))
      )[0]?.state,
      SessionState.ACTIVE,
    );
  } finally {
    await cleanup([account.id]);
  }
});

test('token 해시가 있는 366일 전 Session도 현재 Session 폐기는 허용한다', async () => {
  const { account, session } = await createFixture();

  try {
    await db
      .update(Sessions)
      .set({ issuedAt: sql`now() - interval '366 days'` })
      .where(eq(Sessions.id, session.id));

    assert.equal((await revokeCurrentSession({ token: session.token })).status, 'REVOKED');
  } finally {
    await cleanup([account.id]);
  }
});

test('tokenHash가 없는 Session은 현재 Session 폐기 대상으로 찾지 못한다', async () => {
  const suffix = crypto.randomUUID();
  const account = await db
    .insert(Accounts)
    .values({ displayName: suffix, oidcSubject: suffix, state: AccountState.ACTIVE })
    .returning()
    .then(firstOrThrow);
  const session = await db
    .insert(Sessions)
    .values({ accountId: account.id, state: SessionState.ACTIVE })
    .returning()
    .then(firstOrThrow);

  try {
    const result = await revokeCurrentSession({ token: `legacy-${suffix}` });
    assert.equal(result.status, 'ALREADY_UNAUTHENTICATED');
    await result.postCommit();
    assert.equal(
      (
        await db.select({ state: Sessions.state }).from(Sessions).where(eq(Sessions.id, session.id))
      )[0]?.state,
      SessionState.ACTIVE,
    );
  } finally {
    await cleanup([account.id]);
  }
});
