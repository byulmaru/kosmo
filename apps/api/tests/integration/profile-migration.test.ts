import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import {
  AccountProfileRole,
  AccountState,
  InstanceKind,
  InstanceState,
  ProfileFollowPolicy,
  ProfileState,
  SessionState,
} from '@kosmo/core/enums';
import { encodeGlobalId as globalId } from '@kosmo/core/global-id';
import { temporalClient } from '@kosmo/core/temporal/client';
import { normalizeHandle } from '@kosmo/core/utils';
import { ApplicationFailure } from '@temporalio/client';
import { and, eq, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import type * as CoreDb from '@kosmo/core/db';
import type * as CoreSeed from '@kosmo/core/db/seed';
import type * as CoreCredential from '@kosmo/core/session/credential';
import type { deriveContext as DeriveContext, Env } from '../../src/context';
import type { yoga as YogaRouter } from '../../src/graphql';

const publicOrigin = 'http://127.0.0.1:4173';
const remoteDomain = 'remote.example';
const databaseUrl = process.env.DATABASE_URL ?? 'postgres://kosmo:kosmo@localhost:54329/kosmo_test';

let AccountProfiles: typeof CoreDb.AccountProfiles;
let Accounts: typeof CoreDb.Accounts;
let ActivityPubActors: typeof CoreDb.ActivityPubActors;
let db: typeof CoreDb.db;
let firstOrThrow: typeof CoreDb.firstOrThrow;
let Instances: typeof CoreDb.Instances;
let pg: typeof CoreDb.pg;
let ProfileFollowRequests: typeof CoreDb.ProfileFollowRequests;
let ProfileFollows: typeof CoreDb.ProfileFollows;
let ProfileMigrations: typeof CoreDb.ProfileMigrations;
let Profiles: typeof CoreDb.Profiles;
let Sessions: typeof CoreDb.Sessions;
let hashSessionToken: typeof CoreCredential.hashSessionToken;
let seedDatabase: typeof CoreSeed.seedDatabase;
let deriveContext: typeof DeriveContext;
let yoga: typeof YogaRouter;
let app: Hono<Env>;
let localInstanceId: string;

type GraphQLErrorResult = {
  extensions?: { code?: string; field?: string };
  message: string;
};

type GraphQLResult<TData = Record<string, unknown>> = {
  data?: TData | null;
  errors?: GraphQLErrorResult[];
};

const registerSourceMutation = `mutation RegisterProfileMigrationSource($input: RegisterProfileMigrationSourceInput!) {
  registerProfileMigrationSource(input: $input) {
    profile {
      id
      hasMigrationSource
      displayName
      relativeHandle
      migrationSource {
        id
        displayName
        relativeHandle
      }
    }
  }
}`;

const unregisterSourceMutation = `mutation UnregisterProfileMigrationSource {
  unregisterProfileMigrationSource {
    profile {
      id
      hasMigrationSource
      displayName
      relativeHandle
      migrationSource { id }
    }
  }
}`;

const hasMigrationSourceQuery = `query HasMigrationSource($id: ID!) {
  node(id: $id) { ... on Profile { id hasMigrationSource } }
}`;

describe('GraphQL profile migration', () => {
  before(async () => {
    process.env.DATABASE_URL = databaseUrl;
    process.env.NODE_ENV = 'production';
    process.env.PUBLIC_ORIGIN = publicOrigin;

    ({
      AccountProfiles,
      Accounts,
      ActivityPubActors,
      db,
      firstOrThrow,
      Instances,
      pg,
      ProfileFollowRequests,
      ProfileFollows,
      ProfileMigrations,
      Profiles,
      Sessions,
    } = await import('@kosmo/core/db'));
    ({ hashSessionToken } = await import('@kosmo/core/session/credential'));
    ({ seedDatabase } = await import('@kosmo/core/db/seed'));

    await truncateDatabase();
    const { localInstance } = await seedDatabase({ publicOrigin });
    localInstanceId = localInstance.id;

    ({ deriveContext } = await import('../../src/context'));
    ({ yoga } = await import('../../src/graphql'));

    app = new Hono<Env>();
    app.use('*', async (c, next) => {
      c.set('context', await deriveContext(c));
      return next();
    });
    app.route('/graphql', yoga);
  });

  beforeEach(async () => {
    await resetFixtures();
  });

  after(async () => {
    await pg.end();
  });

  test('hasMigrationSource is false without a registered relation', async () => {
    const target = await createProfile({ handle: 'migration-target' });
    const auth = await createAuthenticatedSession({ profileId: target.id });

    const result = await requestGraphQL<{
      node: { hasMigrationSource: boolean; id: string } | null;
    }>(hasMigrationSourceQuery, { id: globalId('Profile', target.id) }, auth.token);

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.node, {
      hasMigrationSource: false,
      id: globalId('Profile', target.id),
    });
  });

  test('hasMigrationSource is available only to the owner of the selected profile', async () => {
    const selectedTarget = await createProfile({ handle: 'selected-target' });
    const otherTarget = await createProfile({ handle: 'other-target' });
    const selectedSource = await createRemoteSource({
      domain: 'selected-source.example',
      handle: 'selected',
    });
    const otherSource = await createRemoteSource({
      domain: 'other-source.example',
      handle: 'other',
    });
    const owner = await createAuthenticatedSession({ profileId: selectedTarget.id });
    await db.insert(AccountProfiles).values({
      accountId: owner.account.id,
      profileId: otherTarget.id,
      role: AccountProfileRole.OWNER,
    });
    await db.insert(ProfileMigrations).values([
      { sourceProfileId: selectedSource.id, targetProfileId: selectedTarget.id },
      { sourceProfileId: otherSource.id, targetProfileId: otherTarget.id },
    ]);
    const member = await createAuthenticatedSession({
      profileId: selectedTarget.id,
      role: AccountProfileRole.MEMBER,
    });

    const ownerResult = await requestGraphQL<{
      node: { hasMigrationSource: boolean | null; id: string } | null;
    }>(hasMigrationSourceQuery, { id: globalId('Profile', selectedTarget.id) }, owner.token);
    const otherProfileResult = await requestGraphQL<{
      node: { hasMigrationSource: boolean | null; id: string } | null;
    }>(hasMigrationSourceQuery, { id: globalId('Profile', otherTarget.id) }, owner.token);

    for (const token of [member.token, undefined]) {
      const unauthorizedResult = await requestGraphQL<{
        node: { hasMigrationSource: boolean | null; id: string } | null;
      }>(hasMigrationSourceQuery, { id: globalId('Profile', selectedTarget.id) }, token);

      assertNoGraphQLErrors(unauthorizedResult);
      assert.deepEqual(unauthorizedResult.data?.node, {
        hasMigrationSource: null,
        id: globalId('Profile', selectedTarget.id),
      });
    }

    assertNoGraphQLErrors(ownerResult);
    assert.deepEqual(ownerResult.data?.node, {
      hasMigrationSource: true,
      id: globalId('Profile', selectedTarget.id),
    });
    assertNoGraphQLErrors(otherProfileResult);
    assert.deepEqual(otherProfileResult.data?.node, {
      hasMigrationSource: null,
      id: globalId('Profile', otherTarget.id),
    });
  });

  test('active owner authentication is required before remote lookup, even when the feature flag is off', async (t) => {
    const target = await createProfile({
      displayName: 'Migration Target',
      handle: 'migration-target',
    });
    const member = await createAuthenticatedSession({
      featureFlags: [],
      profileId: target.id,
      role: AccountProfileRole.MEMBER,
    });
    const inactive = await createAuthenticatedSession({
      accountState: AccountState.DISABLED,
      featureFlags: [],
      profileId: target.id,
      role: AccountProfileRole.OWNER,
    });
    const execute = t.mock.method(temporalClient.workflow, 'execute');

    for (const token of [member.token, inactive.token, undefined]) {
      const result = await requestGraphQL(
        registerSourceMutation,
        {
          input: {
            sourceHandle: `@alice@${remoteDomain}`,
          },
        },
        token,
      );

      assertGraphQLErrorCode(result, 'PERMISSION_DENIED');
    }

    assert.equal(execute.mock.calls.length, 0);
    assert.equal(await countMigrations(), 0);
  });

  test('selected target follow policy does not block remote lookup', async (t) => {
    const target = await createProfile({
      followPolicy: ProfileFollowPolicy.APPROVAL_REQUIRED,
      handle: 'migration-target-approval-required',
    });
    const auth = await createAuthenticatedSession({ profileId: target.id });
    const sourceFixture = await createRemoteSource();
    const execute = t.mock.method(
      temporalClient.workflow,
      'execute',
      async () => sourceFixture.id as never,
    );

    const result = await requestGraphQL(
      registerSourceMutation,
      { input: { sourceHandle: `@alice@${remoteDomain}` } },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.equal(execute.mock.calls.length, 1);
    assert.equal(await countMigrations(), 1);
    assert.equal(await countProfiles(), 2);
  });

  test('remote source lookup failure leaves the target and migration rows unchanged', async (t) => {
    const auth = await createAuthenticatedSession({
      profileId: (await createProfile({ handle: 'migration-target' })).id,
    });
    const execute = t.mock.method(temporalClient.workflow, 'execute', async () => {
      throw ApplicationFailure.nonRetryable('Profile not found', 'NotFoundError');
    });

    const result = await requestGraphQL(
      registerSourceMutation,
      {
        input: {
          sourceHandle: `@missing@${remoteDomain}`,
        },
      },
      auth.token,
    );

    assertGraphQLErrorCode(result, 'VALIDATION');
    assert.equal(result.errors?.[0]?.extensions?.field, 'sourceHandle');
    assert.equal(execute.mock.calls.length, 1);
    assert.equal(await countMigrations(), 0);
    assert.equal(await countProfiles(), 1);
  });

  test('remote source lookup with no matching actor maps null to validation', async (t) => {
    const auth = await createAuthenticatedSession({
      profileId: (await createProfile({ handle: 'migration-target' })).id,
    });
    const execute = t.mock.method(temporalClient.workflow, 'execute', async () => null as never);

    const result = await requestGraphQL(
      registerSourceMutation,
      {
        input: {
          sourceHandle: `@missing@${remoteDomain}`,
        },
      },
      auth.token,
    );

    assertGraphQLErrorCode(result, 'VALIDATION');
    assert.equal(result.errors?.[0]?.extensions?.field, 'sourceHandle');
    assert.equal(execute.mock.calls.length, 1);
    assert.equal(await countMigrations(), 0);
    assert.equal(await countProfiles(), 1);
  });

  test('successful preparation returns the target and resolves migrationSource by target Profile ID', async (t) => {
    const auth = await createAuthenticatedSession({
      profileId: (
        await createProfile({ displayName: 'Migration Target', handle: 'migration-target' })
      ).id,
    });
    const sourceFixture = await createRemoteSource();
    const execute = t.mock.method(
      temporalClient.workflow,
      'execute',
      async () => sourceFixture.id as never,
    );

    const result = await requestGraphQL<{
      registerProfileMigrationSource: {
        profile: {
          displayName: string;
          hasMigrationSource: boolean;
          id: string;
          migrationSource: { displayName: string; id: string; relativeHandle: string };
          relativeHandle: string;
        };
      };
    }>(
      registerSourceMutation,
      {
        input: {
          sourceHandle: `@alice@${remoteDomain}`,
        },
      },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.equal(execute.mock.calls.length, 1);
    const options = execute.mock.calls[0]?.arguments[1];
    assert.ok(options);
    assert.deepEqual(options.args, [
      {
        domain: remoteDomain,
        handle: 'alice',
        profileId: auth.profile.id,
      },
    ]);

    const migration = await db
      .select()
      .from(ProfileMigrations)
      .where(eq(ProfileMigrations.targetProfileId, auth.profile.id))
      .then(firstOrThrow);
    const persistedSource = await db
      .select()
      .from(Profiles)
      .where(eq(Profiles.id, migration.sourceProfileId))
      .then(firstOrThrow);

    assert.deepEqual(result.data?.registerProfileMigrationSource.profile, {
      displayName: 'Migration Target',
      hasMigrationSource: true,
      id: globalId('Profile', auth.profile.id),
      migrationSource: {
        displayName: 'Alice Remote',
        id: globalId('Profile', persistedSource.id),
        relativeHandle: `@alice@${remoteDomain}`,
      },
      relativeHandle: '@migration-target',
    });

    const read = await requestGraphQL<{
      source: {
        hasMigrationSource: boolean | null;
        id: string;
        instance: { canonicalOrigin: string | null };
        migrationSource: null;
      } | null;
      target: {
        hasMigrationSource: boolean | null;
        id: string;
        instance: { canonicalOrigin: string | null };
        migrationSource: { id: string } | null;
      } | null;
    }>(
      `query ReadMigrationSource($sourceId: ID!, $targetId: ID!) {
        target: node(id: $targetId) {
          ... on Profile { id hasMigrationSource migrationSource { id } instance { canonicalOrigin } }
        }
        source: node(id: $sourceId) {
          ... on Profile { id hasMigrationSource migrationSource { id } instance { canonicalOrigin } }
        }
      }`,
      {
        sourceId: globalId('Profile', persistedSource.id),
        targetId: globalId('Profile', auth.profile.id),
      },
      auth.token,
    );

    assertNoGraphQLErrors(read);
    assert.deepEqual(read.data, {
      source: {
        hasMigrationSource: null,
        id: globalId('Profile', persistedSource.id),
        instance: { canonicalOrigin: null },
        migrationSource: null,
      },
      target: {
        hasMigrationSource: true,
        id: globalId('Profile', auth.profile.id),
        instance: { canonicalOrigin: publicOrigin },
        migrationSource: { id: globalId('Profile', persistedSource.id) },
      },
    });
  });

  test('Profile instance returns the selected instance canonical origin, not PUBLIC_ORIGIN', async () => {
    const selectedOrigin = 'https://selected-local.example:8443';
    const selectedInstance = await db
      .insert(Instances)
      .values({
        canonicalOrigin: selectedOrigin,
        domain: 'selected-local.example:8443',
        kind: InstanceKind.LOCAL,
      })
      .returning()
      .then(firstOrThrow);
    const profile = await createProfile({
      handle: 'selected-origin',
      instanceId: selectedInstance.id,
    });
    const auth = await createAuthenticatedSession({ profileId: profile.id });
    const result = await requestGraphQL<{
      node: { instance: { canonicalOrigin: string | null } } | null;
    }>(
      `query SelectedProfileInstanceOrigin($id: ID!) {
        node(id: $id) { ... on Profile { instance { canonicalOrigin } } }
      }`,
      { id: globalId('Profile', profile.id) },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.equal(result.data?.node?.instance.canonicalOrigin, selectedOrigin);
    assert.notEqual(result.data?.node?.instance.canonicalOrigin, publicOrigin);
  });

  test('unregister requires an active owner of the selected profile', async () => {
    const target = await createProfile({ handle: 'migration-target' });
    const source = await createRemoteSource();
    await db.insert(ProfileMigrations).values({
      sourceProfileId: source.id,
      targetProfileId: target.id,
    });
    const member = await createAuthenticatedSession({
      profileId: target.id,
      role: AccountProfileRole.MEMBER,
    });
    const inactive = await createAuthenticatedSession({
      accountState: AccountState.DISABLED,
      profileId: target.id,
      role: AccountProfileRole.OWNER,
    });

    for (const token of [member.token, inactive.token, undefined]) {
      const result = await requestGraphQL(unregisterSourceMutation, {}, token);

      assertGraphQLErrorCode(result, 'PERMISSION_DENIED');
    }

    assert.equal(await countMigrations(), 1);
  });

  test('unregister returns the selected target with no source, preserves prior follows, and allows a different source', async (t) => {
    const target = await createProfile({
      displayName: 'Migration Target',
      handle: 'migration-target',
    });
    const otherTarget = await createProfile({ handle: 'other-target' });
    const source = await createRemoteSource();
    const otherSource = await createRemoteSource({
      domain: 'other-remote.example',
      handle: 'bob',
    });
    const follower = await createProfile({ handle: 'old-source-follower' });
    const requester = await createProfile({ handle: 'old-source-requester' });
    const auth = await createAuthenticatedSession({ profileId: target.id });
    await db.insert(ProfileMigrations).values([
      { sourceProfileId: source.id, targetProfileId: target.id },
      { sourceProfileId: otherSource.id, targetProfileId: otherTarget.id },
    ]);
    const follow = await db
      .insert(ProfileFollows)
      .values({ followerProfileId: follower.id, followeeProfileId: source.id })
      .returning()
      .then(firstOrThrow);
    const request = await db
      .insert(ProfileFollowRequests)
      .values({ followerProfileId: requester.id, followeeProfileId: source.id })
      .returning()
      .then(firstOrThrow);
    const profileCount = await countProfiles();

    const result = await requestGraphQL<{
      unregisterProfileMigrationSource: {
        profile: {
          displayName: string;
          hasMigrationSource: boolean;
          id: string;
          migrationSource: null;
          relativeHandle: string;
        };
      };
    }>(unregisterSourceMutation, {}, auth.token);

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.unregisterProfileMigrationSource.profile, {
      displayName: 'Migration Target',
      hasMigrationSource: false,
      id: globalId('Profile', target.id),
      migrationSource: null,
      relativeHandle: '@migration-target',
    });
    assert.equal(await countProfiles(), profileCount);
    assert.deepEqual(
      await db
        .select({ sourceProfileId: ProfileMigrations.sourceProfileId })
        .from(ProfileMigrations)
        .where(eq(ProfileMigrations.targetProfileId, target.id)),
      [],
    );
    assert.deepEqual(
      await db
        .select({ sourceProfileId: ProfileMigrations.sourceProfileId })
        .from(ProfileMigrations)
        .where(eq(ProfileMigrations.targetProfileId, otherTarget.id)),
      [{ sourceProfileId: otherSource.id }],
    );
    assert.deepEqual(
      await db
        .select({ id: ProfileFollows.id, followerProfileId: ProfileFollows.followerProfileId })
        .from(ProfileFollows)
        .where(eq(ProfileFollows.id, follow.id)),
      [{ id: follow.id, followerProfileId: follower.id }],
    );
    assert.deepEqual(
      await db
        .select({
          followerProfileId: ProfileFollowRequests.followerProfileId,
          id: ProfileFollowRequests.id,
        })
        .from(ProfileFollowRequests)
        .where(eq(ProfileFollowRequests.id, request.id)),
      [{ followerProfileId: requester.id, id: request.id }],
    );

    const repeated = await requestGraphQL(unregisterSourceMutation, {}, auth.token);
    assertNoGraphQLErrors(repeated);
    assert.equal(await countMigrations(), 1);

    const replacement = await createRemoteSource({
      domain: 'replacement.example',
      handle: 'carol',
    });
    t.mock.method(temporalClient.workflow, 'execute', async () => replacement.id as never);
    const registered = await requestGraphQL<{
      registerProfileMigrationSource: {
        profile: { hasMigrationSource: boolean; migrationSource: { id: string } };
      };
    }>(
      registerSourceMutation,
      { input: { sourceHandle: '@carol@replacement.example' } },
      auth.token,
    );

    assertNoGraphQLErrors(registered);
    assert.equal(registered.data?.registerProfileMigrationSource.profile.hasMigrationSource, true);
    assert.equal(
      registered.data?.registerProfileMigrationSource.profile.migrationSource.id,
      globalId('Profile', replacement.id),
    );
  });

  for (const scenario of [
    { label: 'disabled Profile', profileState: ProfileState.DISABLED },
    { label: 'suspended Instance', instanceState: InstanceState.SUSPENDED },
  ] as const) {
    test(`owner can unregister and replace a source hidden by a ${scenario.label}`, async (t) => {
      const target = await createProfile({ handle: 'migration-target' });
      const source = await createRemoteSource();
      const auth = await createAuthenticatedSession({ profileId: target.id });
      await db.insert(ProfileMigrations).values({
        sourceProfileId: source.id,
        targetProfileId: target.id,
      });

      if (scenario.profileState !== undefined) {
        await db
          .update(Profiles)
          .set({ state: scenario.profileState })
          .where(eq(Profiles.id, source.id));
      } else {
        await db
          .update(Instances)
          .set({ state: scenario.instanceState })
          .where(eq(Instances.id, source.instanceId));
      }

      const readHiddenSource = await requestGraphQL<{
        node: {
          hasMigrationSource: boolean | null;
          id: string;
          migrationSource: { id: string } | null;
        } | null;
      }>(
        `query ReadMigrationSource($id: ID!) {
          node(id: $id) { ... on Profile { id hasMigrationSource migrationSource { id } } }
        }`,
        { id: globalId('Profile', target.id) },
        auth.token,
      );

      assertNoGraphQLErrors(readHiddenSource);
      assert.deepEqual(readHiddenSource.data?.node, {
        hasMigrationSource: true,
        id: globalId('Profile', target.id),
        migrationSource: null,
      });
      assert.deepEqual(
        await db
          .select({ sourceProfileId: ProfileMigrations.sourceProfileId })
          .from(ProfileMigrations)
          .where(eq(ProfileMigrations.targetProfileId, target.id)),
        [{ sourceProfileId: source.id }],
      );

      const unregistered = await requestGraphQL<{
        unregisterProfileMigrationSource: {
          profile: { hasMigrationSource: boolean; id: string; migrationSource: null };
        };
      }>(unregisterSourceMutation, {}, auth.token);

      assertNoGraphQLErrors(unregistered);
      assert.equal(
        unregistered.data?.unregisterProfileMigrationSource.profile.id,
        globalId('Profile', target.id),
      );
      assert.equal(
        unregistered.data?.unregisterProfileMigrationSource.profile.migrationSource,
        null,
      );
      assert.equal(
        unregistered.data?.unregisterProfileMigrationSource.profile.hasMigrationSource,
        false,
      );
      assert.deepEqual(
        await db
          .select({ sourceProfileId: ProfileMigrations.sourceProfileId })
          .from(ProfileMigrations)
          .where(eq(ProfileMigrations.targetProfileId, target.id)),
        [],
      );
      assert.deepEqual(
        await db.select({ id: Profiles.id }).from(Profiles).where(eq(Profiles.id, source.id)),
        [{ id: source.id }],
      );

      const replacement = await createRemoteSource({
        domain: 'replacement.example',
        handle: 'carol',
      });
      t.mock.method(temporalClient.workflow, 'execute', async () => replacement.id as never);
      const registered = await requestGraphQL<{
        registerProfileMigrationSource: {
          profile: { hasMigrationSource: boolean; migrationSource: { id: string } };
        };
      }>(
        registerSourceMutation,
        { input: { sourceHandle: '@carol@replacement.example' } },
        auth.token,
      );

      assertNoGraphQLErrors(registered);
      assert.equal(
        registered.data?.registerProfileMigrationSource.profile.hasMigrationSource,
        true,
      );
      assert.equal(
        registered.data?.registerProfileMigrationSource.profile.migrationSource.id,
        globalId('Profile', replacement.id),
      );
      assert.deepEqual(
        await db
          .select({ sourceProfileId: ProfileMigrations.sourceProfileId })
          .from(ProfileMigrations)
          .where(eq(ProfileMigrations.targetProfileId, target.id)),
        [{ sourceProfileId: replacement.id }],
      );
    });
  }
});

const requestGraphQL = async <TData = Record<string, unknown>>(
  query: string,
  variables: Record<string, unknown>,
  token?: string,
): Promise<GraphQLResult<TData>> => {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (token) {
    headers.set('authorization', `Bearer ${token}`);
  }

  const response = await app.request('/graphql', {
    body: JSON.stringify({ query, variables }),
    headers,
    method: 'POST',
  });

  assert.equal(response.status, 200);
  return (await response.json()) as GraphQLResult<TData>;
};

const assertNoGraphQLErrors = (result: GraphQLResult<unknown>) => {
  assert.equal(result.errors, undefined, JSON.stringify(result.errors));
};

const assertGraphQLErrorCode = (result: GraphQLResult<unknown>, code: string) => {
  assert.equal(result.data, null);
  assert.equal(result.errors?.[0]?.extensions?.code, code, JSON.stringify(result.errors));
};

const createProfile = async ({
  handle,
  displayName = handle,
  followPolicy = ProfileFollowPolicy.OPEN,
  instanceId = localInstanceId,
  state = ProfileState.ACTIVE,
}: {
  displayName?: string;
  followPolicy?: ProfileFollowPolicy;
  handle: string;
  instanceId?: string;
  state?: ProfileState;
}) =>
  db
    .insert(Profiles)
    .values({
      displayName,
      followPolicy,
      handle,
      instanceId,
      normalizedHandle: normalizeHandle(handle),
      state,
    })
    .returning()
    .then(firstOrThrow);

const createAuthenticatedSession = async ({
  accountState = AccountState.ACTIVE,
  featureFlags = [],
  profileId,
  role = AccountProfileRole.OWNER,
}: {
  accountState?: AccountState;
  featureFlags?: string[];
  profileId?: string;
  role?: AccountProfileRole;
} = {}) => {
  const profile = profileId
    ? await db.select().from(Profiles).where(eq(Profiles.id, profileId)).then(firstOrThrow)
    : await createProfile({ handle: `viewer-${crypto.randomUUID().slice(0, 8)}` });
  const suffix = crypto.randomUUID();
  const account = await db
    .insert(Accounts)
    .values({
      displayName: suffix,
      featureFlags,
      oidcSubject: `subject-${suffix}`,
      state: accountState,
    })
    .returning()
    .then(firstOrThrow);
  await db.insert(AccountProfiles).values({ accountId: account.id, profileId: profile.id, role });
  const token = `token-${suffix}`;
  await db.insert(Sessions).values({
    accountId: account.id,
    activeProfileId: profile.id,
    state: SessionState.ACTIVE,
    tokenHash: hashSessionToken(token),
  });

  return { account, profile, token };
};

const createRemoteSource = async ({
  domain = remoteDomain,
  handle = 'alice',
}: {
  domain?: string;
  handle?: string;
} = {}) => {
  const instance = await db
    .insert(Instances)
    .values({
      canonicalOrigin: null,
      domain,
      kind: InstanceKind.ACTIVITYPUB,
    })
    .returning()
    .then(firstOrThrow);
  const profile = await createProfile({
    displayName: 'Alice Remote',
    handle,
    instanceId: instance.id,
  });
  await db.insert(ActivityPubActors).values({
    inboxUri: `https://${domain}/users/${handle}/inbox`,
    profileId: profile.id,
    sharedInboxUri: `https://${domain}/inbox`,
    type: 'PERSON',
    uri: `https://${domain}/users/${handle}`,
  });
  return profile;
};

const countMigrations = () => db.$count(ProfileMigrations);

const countProfiles = () => db.$count(Profiles);

const resetFixtures = async () => {
  await db.delete(ProfileMigrations);
  await db.delete(Sessions);
  await db.delete(AccountProfiles);
  await db.delete(Accounts);
  await db.delete(Profiles);
  await db.delete(Instances).where(eq(Instances.kind, InstanceKind.ACTIVITYPUB));
  await db
    .delete(Instances)
    .where(and(eq(Instances.kind, InstanceKind.LOCAL), ne(Instances.id, localInstanceId)));
};

const truncateDatabase = async () => {
  const testDatabaseUrl = new URL(process.env.DATABASE_URL ?? '');
  assert.ok(new Set(['127.0.0.1', '[::1]', 'localhost']).has(testDatabaseUrl.hostname));
  assert.match(testDatabaseUrl.pathname, /^\/kosmo_test(?:_[a-z0-9_]+)?$/);

  await pg.unsafe(`
    DO $$
    DECLARE
      truncate_statement text;
    BEGIN
      SELECT 'TRUNCATE TABLE ' || string_agg(format('%I.%I', schemaname, tablename), ', ')
      INTO truncate_statement
      FROM pg_tables
      WHERE schemaname = 'public';

      IF truncate_statement IS NOT NULL THEN
        EXECUTE truncate_statement || ' CASCADE';
      END IF;
    END $$;
  `);
};
