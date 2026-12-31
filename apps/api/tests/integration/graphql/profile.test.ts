import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, mock, test } from 'node:test';
import { Create, Delete, Note, PUBLIC_COLLECTION } from '@fedify/vocab';
import {
  AccountProfileRole,
  AccountState,
  ActivityPubActorType,
  InstanceKind,
  InstanceState,
  MediaSource,
  MediaState,
  PostQuoteConsentStatus,
  PostState,
  PostVisibility,
  ProfileFollowPolicy,
  ProfileMediaKind,
  ProfileState,
  SessionState,
} from '@kosmo/core/enums';
import { decodeGlobalId, encodeGlobalId as globalId } from '@kosmo/core/global-id';
import {
  postContentDocumentFromText,
  postContentDocumentFromTextAndMedia,
} from '@kosmo/core/post-content/server';
import { isConfiguredLocalProfile } from '@kosmo/core/profile';
import { temporalClient } from '@kosmo/core/temporal/client';
import { normalizeHandle } from '@kosmo/core/utils';
import { profileHandlePolicyErrorMessage } from '@kosmo/core/validation';
import { profileTagNormalizationParityCases } from '@kosmo/core/validation/profile-tag-parity-fixture';
import * as Sentry from '@sentry/node';
import { ApplicationFailure } from '@temporalio/client';
import { and, asc, count, eq, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { waitForProfileFollowWorkflows } from './temporal-test-helpers';
import type * as CoreDb from '@kosmo/core/db';
import type * as CoreSeed from '@kosmo/core/db/seed';
import type * as CoreServices from '@kosmo/core/services';
import type * as CoreCredential from '@kosmo/core/session/credential';
import type { handleInboundCreate as HandleInboundCreate } from '../../../../../packages/fedify/src/inbound-create';
import type { handleInboundDelete as HandleInboundDelete } from '../../../../../packages/fedify/src/inbound-delete';
import type { deriveContext as DeriveContext, Env } from '../../../src/context';
import type { yoga as YogaRouter } from '../../../src/graphql';

const publicOrigin = 'http://127.0.0.1:4173';
const localDomain = '127.0.0.1:4173';
const remoteDomain = 'remote.example';
const configuredLocalTimelineInstanceId = crypto.randomUUID();
const databaseUrl = process.env.DATABASE_URL ?? 'postgres://kosmo:kosmo@localhost:54329/kosmo_test';
const originalRedisUrl = process.env.REDIS_URL;

let AccountProfiles: typeof CoreDb.AccountProfiles;
let Accounts: typeof CoreDb.Accounts;
let ActivityPubActors: typeof CoreDb.ActivityPubActors;
let ActivityPubPosts: typeof CoreDb.ActivityPubPosts;
let db: typeof CoreDb.db;
let firstOrThrow: typeof CoreDb.firstOrThrow;
let Hashtags: typeof CoreDb.Hashtags;
let Instances: typeof CoreDb.Instances;
let Media: typeof CoreDb.Media;
let pg: typeof CoreDb.pg;
let ProfileFollows: typeof CoreDb.ProfileFollows;
let ProfileFollowRequests: typeof CoreDb.ProfileFollowRequests;
let ProfileHashtags: typeof CoreDb.ProfileHashtags;
let ProfileMedia: typeof CoreDb.ProfileMedia;
let ProfileBlocks: typeof CoreDb.ProfileBlocks;
let ProfileMutes: typeof CoreDb.ProfileMutes;
let ProfilePinnedPosts: typeof CoreDb.ProfilePinnedPosts;
let Profiles: typeof CoreDb.Profiles;
let PostMentions: typeof CoreDb.PostMentions;
let PostContents: typeof CoreDb.PostContents;
let Posts: typeof CoreDb.Posts;
let Sessions: typeof CoreDb.Sessions;
let hashSessionToken: typeof CoreCredential.hashSessionToken;
let seedDatabase: typeof CoreSeed.seedDatabase;
let createPost: typeof CoreServices.createPost;
let generateProfilePinKey: typeof CoreServices.generateProfilePinKey;
let deriveContext: typeof DeriveContext;
let yoga: typeof YogaRouter;
let handleInboundCreate: typeof HandleInboundCreate;
let handleInboundDelete: typeof HandleInboundDelete;
let app: Hono<Env>;
let localInstanceId: string;
let restoreSentryTransport: (() => void) | undefined;

const profilePinOrderKeys = (count: number) => {
  const keys: CoreDb.ProfilePinOrderKey[] = [];
  while (keys.length < count) {
    keys.push(generateProfilePinKey(keys.at(-1) ?? null, null));
  }
  return keys;
};

describe('GraphQL remote profile boundary', () => {
  before(async () => {
    process.env.DATABASE_URL = databaseUrl;

    process.env.REDIS_URL = '';
    process.env.NODE_ENV = 'production';
    process.env.KOSMO_LOCAL_TIMELINE_INSTANCE_IDS = configuredLocalTimelineInstanceId;
    process.env.PUBLIC_ORIGIN = publicOrigin;
    process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://public@example.invalid/1';
    process.env.ENVIRONMENT = 'test';
    process.env.SENTRY_RELEASE = 'kosmo-test';

    ({
      AccountProfiles,
      Accounts,
      ActivityPubActors,
      ActivityPubPosts,
      db,
      firstOrThrow,
      Hashtags,
      Instances,
      Media,
      pg,
      ProfileFollows,
      ProfileFollowRequests,
      ProfileHashtags,
      ProfileMedia,
      ProfileBlocks,
      ProfileMutes,
      ProfilePinnedPosts,
      Profiles,
      PostMentions,
      PostContents,
      Posts,
      Sessions,
    } = await import('@kosmo/core/db'));
    ({ hashSessionToken } = await import('@kosmo/core/session/credential'));
    ({ seedDatabase } = await import('@kosmo/core/db/seed'));
    ({ createPost, generateProfilePinKey } = await import('@kosmo/core/services'));
    ({ handleInboundCreate } = await import('../../../../../packages/fedify/src/inbound-create'));
    ({ handleInboundDelete } = await import('../../../../../packages/fedify/src/inbound-delete'));

    await truncateDatabase();
    const { localInstance } = await seedDatabase({ publicOrigin });
    localInstanceId = localInstance.id;

    ({ deriveContext } = await import('../../../src/context'));
    ({ yoga } = await import('../../../src/graphql'));

    const sentryTransport = Sentry.getClient()?.getTransport();
    assert.ok(sentryTransport);
    const transportMock = mock.method(sentryTransport, 'send', async () => ({ statusCode: 200 }));
    restoreSentryTransport = () => transportMock.mock.restore();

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
    await Sentry.close(0);
    restoreSentryTransport?.();
    if (originalRedisUrl === undefined) {
      delete process.env.REDIS_URL;
    } else {
      process.env.REDIS_URL = originalRedisUrl;
    }
  });

  test('does not treat a malformed profile without an instance as local', () => {
    const malformedProfile = { instanceId: null } as unknown as { instanceId: string };

    assert.equal(isConfiguredLocalProfile(malformedProfile, { id: localInstanceId }), false);
  });

  test('looks up local and stored remote profiles without materializing missing handles', async () => {
    const local = await createProfile({ handle: 'alice', instanceId: localInstanceId });
    const remoteInstance = await createRemoteInstance();
    const remote = await createProfile({ handle: 'bob', instanceId: remoteInstance.id });

    const cases = [
      ['alice', local.id, 'LOCAL', '@alice'],
      [`alice@${localDomain}`, local.id, 'LOCAL', '@alice'],
      [`@alice@${localDomain}`, local.id, 'LOCAL', '@alice'],
      [`bob@${remoteDomain}`, remote.id, 'ACTIVITYPUB', `@bob@${remoteDomain}`],
      [`@bob@${remoteDomain}`, remote.id, 'ACTIVITYPUB', `@bob@${remoteDomain}`],
    ] as const;

    for (const [handle, id, kind, relativeHandle] of cases) {
      const result = await requestGraphQL<{
        profileByHandle: {
          id: string;
          instance: { kind: string };
          relativeHandle: string;
        } | null;
      }>(
        `query ProfileByHandle($handle: String!) {
          profileByHandle(handle: $handle) {
            id
            instance { kind }
            relativeHandle
          }
        }`,
        { handle },
      );

      assertNoGraphQLErrors(result);
      assert.deepEqual(result.data?.profileByHandle, {
        id: globalId('Profile', id),
        instance: { kind },
        relativeHandle,
      });
    }

    const profileCountBefore = await countRows(Profiles);
    const missing = await requestGraphQL<{ profileByHandle: null }>(
      `query MissingRemote($handle: String!) {
        profileByHandle(handle: $handle) { id }
      }`,
      { handle: `missing@${remoteDomain}` },
    );

    assertNoGraphQLErrors(missing);
    assert.equal(missing.data?.profileByHandle, null);
    assert.equal(await countRows(Profiles), profileCountBefore);
  });

  test('requires an authenticated account for partial profile search', async () => {
    await createProfile({ handle: 'alice', instanceId: localInstanceId });

    const query = `query SearchProfiles {
      searchProfiles(query: "alice", first: 20) {
        edges { node { relativeHandle } }
      }
    }`;

    const anonymous = await requestGraphQL(query, {});
    assertGraphQLErrorCode(anonymous, 'PERMISSION_DENIED');

    const invalidCredential = await requestGraphQL(query, {}, 'invalid-token');
    assertGraphQLErrorCode(invalidCredential, 'PERMISSION_DENIED');

    const authenticatedWithoutProfile = await createAuthenticatedSession({
      selectedProfile: false,
    });
    const authenticated = await requestGraphQL<{
      searchProfiles: { edges: Array<{ node: { relativeHandle: string } }> };
    }>(query, {}, authenticatedWithoutProfile.token);

    assertNoGraphQLErrors(authenticated);
    assert.deepEqual(
      authenticated.data?.searchProfiles.edges.map(({ node }) => node.relativeHandle),
      ['@alice'],
    );
  });

  test('searchProfiles uses the optional actor Profile for mutual Block filtering', async () => {
    const auth = await createAuthenticatedSession();
    const composer = await createProfile({
      handle: 'mention-composer',
      instanceId: localInstanceId,
    });
    await db.insert(AccountProfiles).values({
      accountId: auth.account.id,
      profileId: composer.id,
      role: AccountProfileRole.MEMBER,
    });
    const blockedByComposer = await createProfile({
      handle: 'mention-target-a',
      instanceId: localInstanceId,
    });
    const blockerIsTarget = await createProfile({
      handle: 'mention-target-b',
      instanceId: localInstanceId,
    });
    const available = await createProfile({
      handle: 'mention-target-c',
      instanceId: localInstanceId,
    });
    await db.insert(ProfileBlocks).values([
      { ownerProfileId: composer.id, targetProfileId: blockedByComposer.id },
      { ownerProfileId: blockerIsTarget.id, targetProfileId: composer.id },
    ]);

    const query = `query SearchProfiles($actorProfileId: ID) {
      searchProfiles(query: "mention-target", first: 20, actorProfileId: $actorProfileId) {
        edges { node { relativeHandle } }
      }
    }`;
    const defaultActor = await requestGraphQL<{
      searchProfiles: { edges: Array<{ node: { relativeHandle: string } }> };
    }>(query, { actorProfileId: null }, auth.token);
    assertNoGraphQLErrors(defaultActor);
    assert.deepEqual(
      defaultActor.data?.searchProfiles.edges.map(({ node }) => node.relativeHandle),
      ['@mention-target-a', '@mention-target-b', '@mention-target-c'],
    );

    const explicitActor = await requestGraphQL<{
      searchProfiles: { edges: Array<{ node: { relativeHandle: string } }> };
    }>(query, { actorProfileId: globalId('Profile', composer.id) }, auth.token);
    assertNoGraphQLErrors(explicitActor);
    assert.deepEqual(
      explicitActor.data?.searchProfiles.edges.map(({ node }) => node.relativeHandle),
      [`@${available.handle}`],
    );

    const foreign = await createAuthenticatedSession();
    const denied = await requestGraphQL(
      query,
      {
        actorProfileId: globalId('Profile', foreign.profile.id),
      },
      auth.token,
    );
    assert.equal(denied.errors?.[0]?.extensions?.code, 'PERMISSION_DENIED');
  });

  test('does not dispatch a Workflow for unauthenticated explicit remote search', async (t) => {
    const execute = t.mock.method(temporalClient.workflow, 'execute');
    const query = `query SearchRemoteProfile($query: String!) {
      searchProfiles(query: $query, first: 20) {
        edges { node { relativeHandle } }
      }
    }`;

    for (const token of [undefined, 'invalid-token']) {
      const result = await requestGraphQL(query, { query: `@alice@${remoteDomain}` }, token);
      assertGraphQLErrorCode(result, 'PERMISSION_DENIED');
    }

    assert.equal(execute.mock.calls.length, 0);
  });

  test('materializes a missing explicit remote profile into the existing connection', async (t) => {
    const auth = await createAuthenticatedSession();
    const composer = await createProfile({
      handle: 'remote-search-composer',
      instanceId: localInstanceId,
    });
    await db.insert(AccountProfiles).values({
      accountId: auth.account.id,
      profileId: composer.id,
      role: AccountProfileRole.MEMBER,
    });
    const remoteInstance = await createRemoteInstance();
    const handles = ['ab', 'a'.repeat(31), 'test.user'] as const;
    const remotes = await Promise.all(
      handles.map((handle) => createProfile({ handle, instanceId: remoteInstance.id })),
    );
    let executionIndex = 0;
    const execute = t.mock.method(
      temporalClient.workflow,
      'execute',
      async () => remotes[executionIndex++]!.id as never,
    );

    for (const [index, handle] of handles.entries()) {
      const result = await requestGraphQL<{
        searchProfiles: { edges: Array<{ node: { id: string; relativeHandle: string } }> };
      }>(
        `query SearchRemoteProfile($query: String!, $actorProfileId: ID!) {
          searchProfiles(query: $query, first: 20, actorProfileId: $actorProfileId) {
            edges { node { id relativeHandle } }
          }
        }`,
        {
          actorProfileId: globalId('Profile', composer.id),
          query: `@${handle}@${remoteDomain}`,
        },
        auth.token,
      );

      assertNoGraphQLErrors(result);
      assert.deepEqual(
        result.data?.searchProfiles.edges.map(({ node }) => node.relativeHandle),
        [`@${handle}@${remoteDomain}`],
      );
      assert.equal(execute.mock.calls.length, index + 1);
      const options = execute.mock.calls[index]?.arguments[1];
      assert.ok(options);
      assert.deepEqual(options.args, [
        {
          domain: remoteDomain,
          handle,
          profileId: composer.id,
        },
      ]);
    }

    assert.equal(await db.$count(Profiles), handles.length + 2);
    assert.equal(await db.$count(ActivityPubActors), 0);
  });

  test('returns a stored remote profile through the Temporal materialization Workflow', async (t) => {
    const auth = await createAuthenticatedSession();
    const stored = await createStoredActivityPubAuthor({ domain: remoteDomain, handle: 'alice' });
    await db
      .update(ActivityPubActors)
      .set({ lastFetchedAt: Temporal.Now.instant() })
      .where(eq(ActivityPubActors.profileId, stored.profile.id));
    const execute = t.mock.method(temporalClient.workflow, 'execute');

    const result = await requestGraphQL<{
      searchProfiles: { edges: Array<{ node: { id: string; relativeHandle: string } }> };
    }>(
      `query SearchRemoteProfile($query: String!) {
        searchProfiles(query: $query, first: 20) {
          edges { node { id relativeHandle } }
        }
      }`,
      { query: `@alice@${remoteDomain}` },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.searchProfiles.edges, [
      {
        node: {
          id: globalId('Profile', stored.profile.id),
          relativeHandle: `@alice@${remoteDomain}`,
        },
      },
    ]);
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
  });

  test('returns a stored remote profile without resolving it when requested', async (t) => {
    const auth = await createAuthenticatedSession();
    const stored = await createStoredActivityPubAuthor({ domain: remoteDomain, handle: 'alice' });
    const execute = t.mock.method(temporalClient.workflow, 'execute');
    const search = (query: string) =>
      requestGraphQL<{
        searchProfiles: { edges: Array<{ node: { id: string; relativeHandle: string } }> };
      }>(
        `query SearchRemoteProfile($query: String!, $resolveRemote: Boolean!) {
          searchProfiles(query: $query, first: 20, resolveRemote: $resolveRemote) {
            edges { node { id relativeHandle } }
          }
        }`,
        { query, resolveRemote: false },
        auth.token,
      );

    const result = await search(`@alice@${remoteDomain}`);

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.searchProfiles.edges, [
      {
        node: {
          id: globalId('Profile', stored.profile.id),
          relativeHandle: `@alice@${remoteDomain}`,
        },
      },
    ]);
    assert.equal(execute.mock.calls.length, 0);

    const missing = await search(`@missing@${remoteDomain}`);

    assertNoGraphQLErrors(missing);
    assert.deepEqual(missing.data?.searchProfiles.edges, []);
    assert.equal(execute.mock.calls.length, 0);
  });

  for (const state of [InstanceState.SUSPENDED, InstanceState.UNRESPONSIVE]) {
    test(`dispatches a ${state.toLowerCase()} handle domain to the lookup Workflow`, async (t) => {
      const auth = await createAuthenticatedSession();
      const canonical = await createStoredActivityPubAuthor({
        domain: remoteDomain,
        handle: 'alice',
      });
      const domain = `${state.toLowerCase()}.remote.example`;
      await createRemoteInstance({ domain, state });
      const execute = t.mock.method(
        temporalClient.workflow,
        'execute',
        async () => canonical.profile.id as never,
      );

      const result = await requestGraphQL<{
        searchProfiles: { edges: Array<{ node: { id: string; relativeHandle: string } }> };
      }>(
        `query SearchRemoteProfile($query: String!) {
          searchProfiles(query: $query, first: 20) {
            edges { node { id relativeHandle } }
          }
        }`,
        { query: `@alice@${domain}` },
        auth.token,
      );

      assertNoGraphQLErrors(result);
      assert.deepEqual(result.data?.searchProfiles.edges, [
        {
          node: {
            id: globalId('Profile', canonical.profile.id),
            relativeHandle: `@alice@${remoteDomain}`,
          },
        },
      ]);
      assert.equal(execute.mock.calls.length, 1);
      const options = execute.mock.calls[0]?.arguments[1];
      assert.ok(options);
      assert.deepEqual(options.args, [
        {
          domain,
          handle: 'alice',
          profileId: auth.profile.id,
        },
      ]);
    });
  }

  for (const scenario of [
    { label: 'DISABLED profile', profileState: ProfileState.DISABLED },
    { label: 'SUSPENDED profile', profileState: ProfileState.SUSPENDED },
    { label: 'SUSPENDED instance', instanceState: InstanceState.SUSPENDED },
  ] as const) {
    test(`passes a cached ${scenario.label} to the Workflow for rejection`, async (t) => {
      const auth = await createAuthenticatedSession();
      const domain = `${scenario.label.toLowerCase().replaceAll(' ', '-')}.remote.example`;
      const stored = await createStoredActivityPubAuthor({ domain, handle: 'alice' });
      if (scenario.profileState !== undefined) {
        await db
          .update(Profiles)
          .set({ state: scenario.profileState })
          .where(eq(Profiles.id, stored.profile.id));
      } else {
        await db
          .update(Instances)
          .set({ state: scenario.instanceState })
          .where(eq(Instances.id, stored.instance.id));
      }
      const execute = t.mock.method(temporalClient.workflow, 'execute');

      const result = await requestGraphQL<{
        searchProfiles: { edges: unknown[]; pageInfo: { hasNextPage: boolean } };
      }>(
        `query SearchRemoteProfile($query: String!) {
          searchProfiles(query: $query, first: 20) {
            edges { node { id } }
            pageInfo { hasNextPage }
          }
        }`,
        { query: `@alice@${domain}` },
        auth.token,
      );

      assertNoGraphQLErrors(result);
      assert.deepEqual(result.data?.searchProfiles, {
        edges: [],
        pageInfo: { hasNextPage: false },
      });
      assert.equal(execute.mock.calls.length, 1);
      const options = execute.mock.calls[0]?.arguments[1];
      assert.ok(options);
      assert.deepEqual(options.args, [
        {
          domain,
          handle: 'alice',
          profileId: auth.profile.id,
        },
      ]);
      const workflowResult = execute.mock.calls[0]?.result;
      assert.ok(workflowResult);
      await assert.rejects(workflowResult, (error: unknown) => {
        let current: unknown = error;
        let isNotFoundFailure = false;

        while (current && typeof current === 'object') {
          if ('type' in current && current.type === 'NotFoundError') {
            isNotFoundFailure = true;
            break;
          }
          current = 'cause' in current ? current.cause : undefined;
        }

        assert.equal(isNotFoundFailure, true);
        return true;
      });
    });
  }

  for (const state of [ProfileState.DISABLED, ProfileState.SUSPENDED]) {
    test(`hides a remote profile that becomes ${state} after materialization`, async (t) => {
      const auth = await createAuthenticatedSession();
      const domain = `${state.toLowerCase()}.remote.example`;
      const stored = await createStoredActivityPubAuthor({ domain, handle: 'alice' });
      const execute = t.mock.method(temporalClient.workflow, 'execute', async () => {
        if (state === ProfileState.DISABLED) {
          await db.update(Profiles).set({ state }).where(eq(Profiles.id, stored.profile.id));
        } else {
          await db
            .update(Instances)
            .set({ state: InstanceState.SUSPENDED })
            .where(eq(Instances.id, stored.instance.id));
        }

        return stored.profile.id as never;
      });

      const result = await requestGraphQL<{
        searchProfiles: { edges: unknown[]; pageInfo: { hasNextPage: boolean } };
      }>(
        `query SearchRemoteProfile($query: String!) {
          searchProfiles(query: $query, first: 20) {
            edges { node { id } }
            pageInfo { hasNextPage }
          }
        }`,
        { query: `@alice@${domain}` },
        auth.token,
      );

      assertNoGraphQLErrors(result);
      assert.deepEqual(result.data?.searchProfiles, {
        edges: [],
        pageInfo: { hasNextPage: false },
      });
      assert.equal(execute.mock.calls.length, 1);
    });
  }

  test('uses the canonical profile when an explicit remote search resolves an alias domain', async (t) => {
    const auth = await createAuthenticatedSession();
    const canonical = await createStoredActivityPubAuthor({
      domain: remoteDomain,
      handle: 'alice',
    });
    await db
      .update(ActivityPubActors)
      .set({ lastFetchedAt: Temporal.Now.instant() })
      .where(eq(ActivityPubActors.profileId, canonical.profile.id));
    const execute = t.mock.method(
      temporalClient.workflow,
      'execute',
      async () => canonical.profile.id as never,
    );

    const result = await requestGraphQL<{
      searchProfiles: { edges: Array<{ node: { id: string; relativeHandle: string } }> };
    }>(
      `query SearchRemoteProfile($query: String!) {
        searchProfiles(query: $query, first: 20) {
          edges { node { id relativeHandle } }
        }
      }`,
      { query: '@alice@alias.example' },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(
      result.data?.searchProfiles.edges.map(({ node }) => node.relativeHandle),
      [`@alice@${remoteDomain}`],
    );
    assert.equal(execute.mock.calls.length, 1);
    const options = execute.mock.calls[0]?.arguments[1];
    assert.ok(options);
    assert.deepEqual(options.args, [
      {
        domain: 'alias.example',
        handle: 'alice',
        profileId: auth.profile.id,
      },
    ]);
    assert.equal(await db.$count(Profiles), 2);
    assert.equal(await db.$count(ActivityPubActors), 1);
  });

  test('reports expected remote materialization failures before falling back to an empty connection', async (t) => {
    const auth = await createAuthenticatedSession();
    const failures = [
      ApplicationFailure.nonRetryable(
        'Remote lookup did not return an actor.',
        'RemoteActorMaterializationError',
      ),
      ApplicationFailure.nonRetryable(
        'Remote actor handle collides with another actor',
        'ConflictError',
      ),
      ApplicationFailure.nonRetryable('Profile not found', 'NotFoundError'),
    ];
    let failureIndex = 0;
    const execute = t.mock.method(temporalClient.workflow, 'execute', async () => {
      const failure = failures[failureIndex++];
      assert.ok(failure);
      throw new Error('Workflow execution failed', { cause: failure });
    });
    const instanceCountBefore = await db.$count(Instances);
    const capturedErrors: unknown[] = [];

    await Sentry.withScope(async (scope) => {
      scope.addEventProcessor((event, hint) => {
        if (event.type === undefined) {
          capturedErrors.push(hint.originalException);
        }
        return event;
      });

      for (let index = 0; index < failures.length; index += 1) {
        const result = await requestGraphQL<{
          searchProfiles: { edges: unknown[]; pageInfo: { hasNextPage: boolean } };
        }>(
          `query SearchRemoteProfile($query: String!) {
            searchProfiles(query: $query, first: 20) {
              edges { node { id } }
              pageInfo { hasNextPage }
            }
          }`,
          { query: `@missing@${remoteDomain}` },
          auth.token,
        );

        assertNoGraphQLErrors(result);
        assert.deepEqual(result.data?.searchProfiles, {
          edges: [],
          pageInfo: { hasNextPage: false },
        });
      }
    });
    assert.equal(await Sentry.flush(1_000), true);

    assert.equal(execute.mock.calls.length, failures.length);
    for (const call of execute.mock.calls) {
      const options = call.arguments[1];
      assert.ok(options);
      assert.deepEqual(options.args, [
        {
          domain: remoteDomain,
          handle: 'missing',
          profileId: auth.profile.id,
        },
      ]);
    }
    assert.equal(capturedErrors.length, failures.length);
    for (const [index, failure] of failures.entries()) {
      assert.strictEqual(capturedErrors[index], failure);
    }
    assert.equal(await db.$count(Instances), instanceCountBefore);
  });

  test('keeps a null remote lookup result as an empty connection without reporting it', async (t) => {
    const auth = await createAuthenticatedSession();
    const execute = t.mock.method(temporalClient.workflow, 'execute', async () => null as never);
    const capturedErrors: unknown[] = [];

    await Sentry.withScope(async (scope) => {
      scope.addEventProcessor((event, hint) => {
        if (event.type === undefined) {
          capturedErrors.push(hint.originalException);
        }
        return event;
      });

      const result = await requestGraphQL<{
        searchProfiles: { edges: unknown[]; pageInfo: { hasNextPage: boolean } };
      }>(
        `query SearchRemoteProfile($query: String!) {
          searchProfiles(query: $query, first: 20) {
            edges { node { id } }
            pageInfo { hasNextPage }
          }
        }`,
        { query: `@alice@${remoteDomain}` },
        auth.token,
      );

      assertNoGraphQLErrors(result);
      assert.deepEqual(result.data?.searchProfiles, {
        edges: [],
        pageInfo: { hasNextPage: false },
      });
    });
    assert.equal(await Sentry.flush(1_000), true);
    assert.equal(capturedErrors.length, 0);
    assert.equal(execute.mock.calls.length, 1);
  });

  test('reports unexpected remote materialization failures before falling back to an empty connection', async (t) => {
    const auth = await createAuthenticatedSession();
    const lookupError = ApplicationFailure.nonRetryable(
      'remote lookup unavailable',
      'UnexpectedRemoteMaterializationError',
    );
    const execute = t.mock.method(temporalClient.workflow, 'execute', async () => {
      throw new Error('Workflow execution failed', { cause: lookupError });
    });
    const capturedErrors: unknown[] = [];

    await Sentry.withScope(async (scope) => {
      scope.addEventProcessor((event, hint) => {
        if (event.type === undefined) {
          capturedErrors.push(hint.originalException);
        }
        return event;
      });

      const result = await requestGraphQL<{
        searchProfiles: { edges: unknown[] };
      }>(
        `query SearchRemoteProfile($query: String!) {
          searchProfiles(query: $query, first: 20) { edges { node { id } } }
        }`,
        { query: `@alice@${remoteDomain}` },
        auth.token,
      );

      assertNoGraphQLErrors(result);
      assert.deepEqual(result.data?.searchProfiles.edges, []);
    });
    assert.equal(await Sentry.flush(1_000), true);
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
    assert.deepEqual(capturedErrors, [lookupError]);
  });

  test('searches stored profiles by partial handle with literal LIKE metacharacters', async () => {
    const auth = await createAuthenticatedSession();
    await createProfile({ handle: 'alice', instanceId: localInstanceId });
    await createProfile({ handle: 'malice', instanceId: localInstanceId });
    const pageFirst = await createProfile({
      handle: 'page-zulu',
      id: '00000000-0000-8006-8000-000000000001',
      instanceId: localInstanceId,
    });
    const pageSecond = await createProfile({
      handle: 'page-alpha',
      id: '00000000-0000-8006-8000-000000000002',
      instanceId: localInstanceId,
    });
    const pageThird = await createProfile({
      handle: 'page-gamma',
      id: '00000000-0000-8006-8000-000000000003',
      instanceId: localInstanceId,
    });
    await createProfile({
      handle: 'literal_handle',
      instanceId: localInstanceId,
    });
    await createProfile({
      handle: 'literalXhandle',
      instanceId: localInstanceId,
    });
    await createProfile({
      handle: 'literal-disabled',
      instanceId: localInstanceId,
      state: ProfileState.DISABLED,
    });
    await createProfile({
      handle: 'literal-suspended',
      instanceId: localInstanceId,
      state: ProfileState.SUSPENDED,
    });
    const remoteInstance = await createRemoteInstance();
    await createProfile({
      handle: 'alice-remote',
      instanceId: remoteInstance.id,
    });
    const unresponsiveRemoteInstance = await createRemoteInstance({
      domain: 'unresponsive.remote.example',
      state: InstanceState.UNRESPONSIVE,
    });
    await createProfile({
      handle: 'alice-unresponsive',
      instanceId: unresponsiveRemoteInstance.id,
    });
    const suspendedRemoteInstance = await createRemoteInstance({
      domain: 'suspended.remote.example',
      state: InstanceState.SUSPENDED,
    });
    await createProfile({
      handle: 'alice-hidden',
      instanceId: suspendedRemoteInstance.id,
    });

    const search = (handle: string) =>
      requestGraphQL<{
        searchProfiles: { edges: Array<{ node: { relativeHandle: string } }> };
      }>(
        `query SearchProfiles($handle: String!) {
          searchProfiles(query: $handle, first: 20) {
            edges { node { relativeHandle } }
          }
        }`,
        { handle },
        auth.token,
      );
    const relativeHandles = (
      result: GraphQLResult<{
        searchProfiles: { edges: Array<{ node: { relativeHandle: string } }> };
      }>,
    ) => {
      assert.ok(result.data);
      return result.data.searchProfiles.edges.map(({ node }) => node.relativeHandle).sort();
    };
    const searchExactAndPartial = (exactHandle: string, partialHandle: string) =>
      requestGraphQL<{
        exact: { id: string } | null;
        partial: { edges: Array<{ node: { relativeHandle: string } }> };
      }>(
        `query ProfileVisibility($exactHandle: String!, $partialHandle: String!) {
          exact: profileByHandle(handle: $exactHandle) { id }
          partial: searchProfiles(query: $partialHandle, first: 20) {
            edges { node { relativeHandle } }
          }
        }`,
        { exactHandle, partialHandle },
        auth.token,
      );

    for (const [handle, expectedHandles] of [
      ['alice', ['@alice', '@malice']],
      [`alice@${localDomain}`, ['@alice', '@malice']],
      [`alice@${remoteDomain}`, [`@alice-remote@${remoteDomain}`]],
      ['does-not-exist', []],
      ['literal%', []],
      ['literal_', ['@literal_handle']],
      ['literal\\', []],
      ['alice@unresponsive.remote.example', ['@alice-unresponsive@unresponsive.remote.example']],
    ] as const) {
      const matches = await search(handle);
      assertNoGraphQLErrors(matches);
      assert.deepEqual(relativeHandles(matches), [...expectedHandles], handle);
    }

    const suspendedLocalMatches = await searchExactAndPartial('literal-suspended', 'literal-');
    assertNoGraphQLErrors(suspendedLocalMatches);
    assert.equal(suspendedLocalMatches.data?.exact, null);
    assert.deepEqual(suspendedLocalMatches.data?.partial.edges, []);

    const suspendedRemoteMatches = await searchExactAndPartial(
      'alice-hidden@suspended.remote.example',
      'alice@suspended.remote.example',
    );
    assertNoGraphQLErrors(suspendedRemoteMatches);
    assert.equal(suspendedRemoteMatches.data?.exact, null);
    assert.deepEqual(suspendedRemoteMatches.data?.partial.edges, []);

    const firstPage = await requestGraphQL<{
      searchProfiles: {
        edges: Array<{ cursor: string; node: { id: string; relativeHandle: string } }>;
        pageInfo: { endCursor: string | null; hasNextPage: boolean; hasPreviousPage: boolean };
      };
    }>(
      `query SearchProfilePage($after: String) {
        searchProfiles(query: "page-", first: 2, after: $after) {
          edges { cursor node { id relativeHandle } }
          pageInfo { endCursor hasNextPage }
        }
      }`,
      { after: null },
      auth.token,
    );
    assertNoGraphQLErrors(firstPage);
    assert.deepEqual(
      firstPage.data?.searchProfiles.edges.map(({ node }) => node.relativeHandle),
      ['@page-zulu', '@page-alpha'],
    );
    assert.deepEqual(
      firstPage.data?.searchProfiles.edges.map(({ node }) => node.id),
      [globalId('Profile', pageFirst.id), globalId('Profile', pageSecond.id)],
    );
    assert.equal(firstPage.data?.searchProfiles.pageInfo.hasNextPage, true);

    await db
      .update(Profiles)
      .set({
        handle: 'page-aaron',
        normalizedHandle: normalizeHandle('page-aaron'),
      })
      .where(eq(Profiles.id, pageThird.id));

    const secondPage = await requestGraphQL<typeof firstPage.data>(
      `query SearchProfilePage($after: String) {
        searchProfiles(query: "page-", first: 2, after: $after) {
          edges { cursor node { id relativeHandle } }
          pageInfo { endCursor hasNextPage }
        }
      }`,
      { after: firstPage.data?.searchProfiles.pageInfo.endCursor },
      auth.token,
    );
    assertNoGraphQLErrors(secondPage);
    assert.deepEqual(
      secondPage.data?.searchProfiles.edges.map(({ node }) => node.relativeHandle),
      ['@page-aaron'],
    );
    assert.deepEqual(
      secondPage.data?.searchProfiles.edges.map(({ node }) => node.id),
      [globalId('Profile', pageThird.id)],
    );
    assert.equal(secondPage.data?.searchProfiles.pageInfo.hasNextPage, false);
    assert.deepEqual(
      [
        ...(firstPage.data?.searchProfiles.edges ?? []),
        ...(secondPage.data?.searchProfiles.edges ?? []),
      ].map(({ node }) => node.relativeHandle),
      ['@page-zulu', '@page-alpha', '@page-aaron'],
    );

    const profileCountBefore = await countRows(Profiles);
    const fetchMock = mock.method(globalThis, 'fetch', async () => {
      throw new Error('Stored profile search must not use the network');
    });

    try {
      const missingRemote = await search('missing@missing.remote.example');
      assertNoGraphQLErrors(missingRemote);
      assert.deepEqual(missingRemote.data?.searchProfiles.edges, []);
      assert.equal(fetchMock.mock.calls.length, 0);
      assert.equal(await countRows(Profiles), profileCountBefore);
    } finally {
      fetchMock.mock.restore();
    }
  });

  test('loads an active remote profile through the Node interface', async () => {
    const remoteInstance = await createRemoteInstance();
    const remote = await createProfile({
      handle: 'alice',
      id: '00000000-0000-8006-8000-000000000001',
      instanceId: remoteInstance.id,
    });

    const result = await requestGraphQL<{
      node: {
        __typename: string;
        id: string;
        instance: { kind: string };
        relativeHandle: string;
      } | null;
    }>(
      `query RemoteNode($id: ID!) {
        node(id: $id) {
          __typename
          ... on Profile {
            id
            instance { kind }
            relativeHandle
          }
        }
      }`,
      { id: globalId('Profile', remote.id) },
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.node, {
      __typename: 'Profile',
      id: globalId('Profile', remote.id),
      instance: { kind: 'ACTIVITYPUB' },
      relativeHandle: `@alice@${remoteDomain}`,
    });
  });

  test('returns identity-only fields for inactive Profile Nodes without checking Instance state', async () => {
    const owner = await createAuthenticatedSession();
    const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 10);
    const disabled = await createProfile({
      handle: `disabled-${suffix}`,
      instanceId: localInstanceId,
      state: ProfileState.DISABLED,
    });
    const suspended = await createProfile({
      handle: `suspended-${suffix}`,
      instanceId: localInstanceId,
      state: ProfileState.SUSPENDED,
    });
    const suspendedInstance = await createLocalInstance({
      domain: `node-suspended-${suffix}.example`,
      state: InstanceState.SUSPENDED,
    });
    const activeOnSuspendedInstance = await createProfile({
      handle: `active-${suffix}`,
      instanceId: suspendedInstance.id,
    });

    await db.insert(AccountProfiles).values([
      { accountId: owner.account.id, profileId: disabled.id, role: AccountProfileRole.OWNER },
      { accountId: owner.account.id, profileId: suspended.id, role: AccountProfileRole.OWNER },
    ]);

    const result = await requestGraphQL<{
      disabled: Record<string, unknown> | null;
      suspended: Record<string, unknown> | null;
    }>(
      `query InactiveProfileNodes($disabledId: ID!, $suspendedId: ID!) {
        disabled: node(id: $disabledId) { ...InactiveProfileProjection }
        suspended: node(id: $suspendedId) { ...InactiveProfileProjection }
      }

      fragment InactiveProfileProjection on Node {
        __typename
        ... on Profile {
          id
          handle
          relativeHandle
          displayName
          bio
          bookmarks(first: 1) { __typename }
          createdAt
          followPolicy
          followers(first: 1) { __typename }
          followersCount
          following(first: 1) { __typename }
          followingCount
          hashtagMuteRules(first: 1) { __typename }
          avatar { __typename }
          header { __typename }
          incomingProfileFollowRequests(first: 1) { __typename }
          instance { __typename }
          migrationSource { __typename }
          notifications(first: 1) { __typename }
          outgoingProfileFollowRequests(first: 1) { __typename }
          pinnedPosts { __typename }
          posts(first: 1) { __typename }
          postRequests { __typename }
          private { __typename }
          profileBlocks(first: 1) { __typename }
          profileMutes(first: 1) { __typename }
          tags { __typename }
          unreadNotificationCount
          viewerState { __typename }
        }
      }`,
      {
        disabledId: globalId('Profile', disabled.id),
        suspendedId: globalId('Profile', suspended.id),
      },
      owner.token,
    );

    assertNoGraphQLErrors(result);
    const expectedProjection = (profile: typeof disabled) => ({
      __typename: 'Profile',
      id: globalId('Profile', profile.id),
      handle: profile.handle,
      relativeHandle: `@${profile.handle}`,
      displayName: null,
      bio: null,
      bookmarks: null,
      createdAt: null,
      followPolicy: null,
      followers: null,
      followersCount: null,
      following: null,
      followingCount: null,
      hashtagMuteRules: null,
      avatar: null,
      header: null,
      incomingProfileFollowRequests: null,
      instance: null,
      migrationSource: null,
      notifications: null,
      outgoingProfileFollowRequests: null,
      pinnedPosts: null,
      posts: null,
      postRequests: null,
      private: null,
      profileBlocks: null,
      profileMutes: null,
      tags: null,
      unreadNotificationCount: null,
      viewerState: null,
    });

    assert.deepEqual(result.data?.disabled, expectedProjection(disabled));
    assert.deepEqual(result.data?.suspended, expectedProjection(suspended));

    const controls = await requestGraphQL<{
      active: {
        id: string;
        displayName: string;
        private: { __typename: string } | null;
        profileBlocks: { __typename: string } | null;
      } | null;
      activeOnSuspendedInstance: {
        id: string;
        handle: string;
        relativeHandle: string;
        displayName: string;
        instance: { kind: string } | null;
      } | null;
      missing: { id: string } | null;
    }>(
      `query ProfileNodeControls($activeId: ID!, $suspendedInstanceId: ID!, $missingId: ID!) {
        active: node(id: $activeId) {
          ... on Profile {
            id
            displayName
            private { __typename }
            profileBlocks(first: 1) { __typename }
          }
        }
        activeOnSuspendedInstance: node(id: $suspendedInstanceId) {
          ... on Profile {
            id
            handle
            relativeHandle
            displayName
            instance { kind }
          }
        }
        missing: node(id: $missingId) { id }
      }`,
      {
        activeId: globalId('Profile', owner.profile.id),
        suspendedInstanceId: globalId('Profile', activeOnSuspendedInstance.id),
        missingId: globalId('Profile', crypto.randomUUID()),
      },
      owner.token,
    );

    assertNoGraphQLErrors(controls);
    assert.equal(controls.data?.active?.id, globalId('Profile', owner.profile.id));
    assert.ok(controls.data?.active?.displayName);
    assert.deepEqual(controls.data?.active?.private, { __typename: 'ProfilePrivate' });
    assert.deepEqual(controls.data?.active?.profileBlocks, {
      __typename: 'ProfileBlockConnection',
    });
    assert.deepEqual(controls.data?.activeOnSuspendedInstance, {
      id: globalId('Profile', activeOnSuspendedInstance.id),
      handle: activeOnSuspendedInstance.handle,
      relativeHandle: `@${activeOnSuspendedInstance.handle}@${suspendedInstance.domain}`,
      displayName: activeOnSuspendedInstance.displayName,
      instance: { kind: InstanceKind.LOCAL },
    });
    assert.equal(controls.data?.missing, null);

    const deniedMemberField = await requestGraphQL(
      `query ActiveProfilePermission($id: ID!) {
        node(id: $id) { ... on Profile { postRequests { __typename } } }
      }`,
      { id: globalId('Profile', owner.profile.id) },
    );
    assert.equal(deniedMemberField.errors?.[0]?.extensions?.code, 'PERMISSION_DENIED');
    assert.deepEqual(deniedMemberField.data, { node: { postRequests: null } });
  });

  test('keeps mixed Node batch order and does not retry a mismatched typename', async () => {
    const remoteInstance = await createRemoteInstance();
    const firstProfile = await createProfile({
      handle: 'batch-first',
      instanceId: remoteInstance.id,
    });
    const secondProfile = await createProfile({
      handle: 'batch-second',
      instanceId: remoteInstance.id,
    });
    const missingId = crypto.randomUUID();

    const result = await requestGraphQL<{
      nodes: Array<{ __typename: string; id: string } | null>;
    }>(
      `query Nodes($ids: [ID!]!) {
        nodes(ids: $ids) { __typename id }
      }`,
      {
        ids: [
          globalId('Profile', firstProfile.id),
          globalId('Profile', missingId),
          globalId('Post', secondProfile.id),
          globalId('Profile', secondProfile.id),
        ],
      },
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.nodes, [
      { __typename: 'Profile', id: globalId('Profile', firstProfile.id) },
      null,
      null,
      { __typename: 'Profile', id: globalId('Profile', secondProfile.id) },
    ]);
  });

  test('reports the owning instance kind for a profile outside the configured local instance', async () => {
    const otherLocalInstance = await db
      .insert(Instances)
      .values({
        canonicalOrigin: 'https://other-local.example',
        domain: 'other-local.example',
        kind: InstanceKind.LOCAL,
        state: InstanceState.ACTIVE,
      })
      .returning()
      .then(firstOrThrow);
    const profile = await createProfile({
      handle: 'other-local',
      instanceId: otherLocalInstance.id,
    });

    const result = await requestGraphQL<{
      node: { instance: { kind: string } } | null;
    }>(
      `query OtherLocalProfileInstance($id: ID!) {
        node(id: $id) {
          ... on Profile { instance { kind } }
        }
      }`,
      { id: globalId('Profile', profile.id) },
    );

    assertNoGraphQLErrors(result);
    assert.equal(result.data?.node?.instance.kind, 'LOCAL');
  });

  test('reads active posts for profiles on another local instance', async () => {
    const otherLocalInstance = await createLocalInstance({ domain: 'other-local.example' });
    const otherLocal = await createProfile({
      handle: 'other-local',
      instanceId: otherLocalInstance.id,
    });
    const post = await db
      .insert(Posts)
      .values({
        profileId: otherLocal.id,
        state: PostState.ACTIVE,
        visibility: PostVisibility.PUBLIC,
      })
      .returning()
      .then(firstOrThrow);

    const result = await requestGraphQL<{
      post: { id: string } | null;
      node: { posts: { edges: Array<{ node: { id: string } }> } } | null;
    }>(
      `query OtherLocalPosts($postId: ID!, $profileId: ID!) {
        post: node(id: $postId) { ... on Post { id } }
        node(id: $profileId) {
          ... on Profile { posts(first: 10) { edges { node { id } } } }
        }
      }`,
      { postId: globalId('Post', post.id), profileId: globalId('Profile', otherLocal.id) },
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data, {
      post: { id: globalId('Post', post.id) },
      node: { posts: { edges: [{ node: { id: globalId('Post', post.id) } }] } },
    });
  });

  test('reorder uses selected Member authority and returns persisted ordered Profile', async () => {
    const auth = await createAuthenticatedSession();
    const posts = await Promise.all(
      Array.from({ length: 3 }, () => createContentfulPost({ profileId: auth.profile.id })),
    );
    const orderKeys = profilePinOrderKeys(posts.length);
    await db.insert(ProfilePinnedPosts).values(
      posts.map((post, index) => ({
        orderKey: orderKeys[index]!,
        profileId: auth.profile.id,
        postId: post.id,
      })),
    );
    const rows = await db
      .select()
      .from(ProfilePinnedPosts)
      .where(eq(ProfilePinnedPosts.profileId, auth.profile.id))
      .orderBy(asc(ProfilePinnedPosts.orderKey), asc(ProfilePinnedPosts.id));
    const operation = `mutation Reorder($input: ReorderProfilePostInput!) { reorderProfilePost(input: $input) { changed profile { id pinnedPosts { id } } } }`;
    const input = {
      postId: globalId('Post', rows[2].postId),
      beforePostId: globalId('Post', rows[0].postId),
    };
    const owner = await requestGraphQL<{ reorderProfilePost: { changed: boolean } }>(
      operation,
      { input },
      auth.token,
    );
    assertNoGraphQLErrors(owner);
    assert.equal(owner.data?.reorderProfilePost.changed, true);
    const restore = await requestGraphQL(
      operation,
      { input: { postId: input.postId } },
      auth.token,
    );
    assertNoGraphQLErrors(restore);
    await db
      .update(AccountProfiles)
      .set({ role: AccountProfileRole.MEMBER })
      .where(
        and(
          eq(AccountProfiles.accountId, auth.account.id),
          eq(AccountProfiles.profileId, auth.profile.id),
        ),
      );
    const result = await requestGraphQL<{
      reorderProfilePost: {
        changed: boolean;
        profile: { id: string; pinnedPosts: { id: string }[] };
      };
    }>(operation, { input }, auth.token);
    assertNoGraphQLErrors(result);
    assert.equal(result.data?.reorderProfilePost.changed, true);
    assert.deepEqual(
      result.data?.reorderProfilePost.profile.pinnedPosts.map((post) => post.id),
      [rows[2], rows[0], rows[1]].map((row) => globalId('Post', row.postId)),
    );
    const again = await requestGraphQL<{ reorderProfilePost: { changed: boolean } }>(
      operation,
      { input },
      auth.token,
    );
    assertNoGraphQLErrors(again);
    assert.equal(again.data?.reorderProfilePost.changed, false);
    const anonymous = await requestGraphQL(operation, { input });
    assertGraphQLErrorCode(anonymous, 'PERMISSION_DENIED');
    const wrongType = await requestGraphQL(
      operation,
      { input: { ...input, beforePostId: globalId('Profile', auth.profile.id) } },
      auth.token,
    );
    assert.ok(wrongType.errors?.length);
    const foreign = await createAuthenticatedSession();
    const forbidden = await requestGraphQL(operation, { input }, foreign.token);
    assertGraphQLErrorCode(forbidden, 'NOT_FOUND');
  });

  test('profile pin mutations use the selected profile and concrete Post Relay IDs', async () => {
    const auth = await createAuthenticatedSession();
    const post = await createContentfulPost({ profileId: auth.profile.id });

    const anonymous = await requestGraphQL(
      `mutation PinAnonymous($input: PinProfilePostInput!) {
        pinProfilePost(input: $input) { changed }
      }`,
      {
        input: {
          postId: globalId('Post', post.id),
        },
      },
    );
    assertGraphQLErrorCode(anonymous, 'PERMISSION_DENIED');

    const wrongPostType = await requestGraphQL(
      `mutation PinWrongPostType($input: PinProfilePostInput!) {
        pinProfilePost(input: $input) { changed }
      }`,
      {
        input: {
          postId: globalId('Profile', auth.profile.id),
        },
      },
      auth.token,
    );
    assert.equal(wrongPostType.data, null);
    assert.ok(wrongPostType.errors?.[0]);

    const pinned = await requestGraphQL<{
      pinProfilePost: { changed: boolean; profile: { id: string } };
    }>(
      `mutation PinSelectedProfile($input: PinProfilePostInput!) {
        pinProfilePost(input: $input) { changed profile { id } }
      }`,
      {
        input: {
          postId: globalId('Post', post.id),
        },
      },
      auth.token,
    );
    assertNoGraphQLErrors(pinned);
    assert.deepEqual(pinned.data?.pinProfilePost, {
      changed: true,
      profile: { id: globalId('Profile', auth.profile.id) },
    });
  });

  test('profile pin mutations cannot change another profile pin', async () => {
    const auth = await createAuthenticatedSession();
    const otherProfile = await createProfile({
      handle: 'other-pinned-profile',
      instanceId: localInstanceId,
    });
    const otherPost = await createContentfulPost({ profileId: otherProfile.id });
    await db.insert(ProfilePinnedPosts).values({
      orderKey: generateProfilePinKey(null, null),
      profileId: otherProfile.id,
      postId: otherPost.id,
    });

    const pin = await requestGraphQL(
      `mutation PinOtherProfilePost($input: PinProfilePostInput!) {
        pinProfilePost(input: $input) { changed }
      }`,
      { input: { postId: globalId('Post', otherPost.id) } },
      auth.token,
    );
    assertGraphQLErrorCode(pin, 'NOT_FOUND');

    const unpin = await requestGraphQL<{
      unpinProfilePost: { changed: boolean; profile: { id: string } };
    }>(
      `mutation UnpinOtherProfilePost($input: UnpinProfilePostInput!) {
        unpinProfilePost(input: $input) { changed profile { id } }
      }`,
      { input: { postId: globalId('Post', otherPost.id) } },
      auth.token,
    );
    assertNoGraphQLErrors(unpin);
    assert.deepEqual(unpin.data?.unpinProfilePost, {
      changed: false,
      profile: { id: globalId('Profile', auth.profile.id) },
    });

    const preservedPin = await db
      .select({ postId: ProfilePinnedPosts.postId })
      .from(ProfilePinnedPosts)
      .where(
        and(
          eq(ProfilePinnedPosts.profileId, otherProfile.id),
          eq(ProfilePinnedPosts.postId, otherPost.id),
        ),
      )
      .then(firstOrThrow);
    assert.equal(preservedPin.postId, otherPost.id);
  });

  test('profile pinnedPosts returns the complete visible local list beyond twenty posts', async () => {
    const auth = await createAuthenticatedSession();
    const first = await createContentfulPost({ profileId: auth.profile.id });
    const reply = await createContentfulPost({
      profileId: auth.profile.id,
      replyParentId: first.id,
    });
    const quote = await createContentfulPost({
      profileId: auth.profile.id,
      repostSourceId: first.id,
    });
    const additionalVisiblePosts = await Promise.all(
      Array.from({ length: 18 }, () =>
        createContentfulPost({ profileId: auth.profile.id, replyParentId: first.id }),
      ),
    );
    const hidden = await createContentfulPost({ profileId: auth.profile.id });
    const visiblePosts = [first, reply, quote, ...additionalVisiblePosts];
    const orderKeys = profilePinOrderKeys(visiblePosts.length + 1);
    await db.insert(ProfilePinnedPosts).values(
      [...visiblePosts, hidden].map(({ id: postId }, index) => ({
        orderKey: orderKeys[index]!,
        profileId: auth.profile.id,
        postId,
      })),
    );
    await db.update(Posts).set({ state: PostState.DELETED }).where(eq(Posts.id, hidden.id));
    const orderedPinnedPostIds = await db
      .select({ postId: ProfilePinnedPosts.postId })
      .from(ProfilePinnedPosts)
      .where(eq(ProfilePinnedPosts.profileId, auth.profile.id))
      .orderBy(asc(ProfilePinnedPosts.orderKey), asc(ProfilePinnedPosts.id));
    const visiblePinnedPostIds = orderedPinnedPostIds
      .map(({ postId }) => postId)
      .filter((postId) => postId !== hidden.id);
    assert.equal(visiblePinnedPostIds.length, 21);

    const query = `query PinnedPosts($profileId: ID!) {
      node(id: $profileId) {
        ... on Profile {
          pinnedPosts {
            id
            replyParent { id }
            repostSource { id }
          }
        }
      }
    }`;
    const variables = { profileId: globalId('Profile', auth.profile.id) };
    const result = await requestGraphQL<{
      node: {
        pinnedPosts: Array<{
          id: string;
          replyParent: { id: string } | null;
          repostSource: { id: string } | null;
        }>;
      } | null;
    }>(query, variables, auth.token);
    assertNoGraphQLErrors(result);
    const pinnedPosts = result.data?.node?.pinnedPosts ?? [];
    assert.deepEqual(
      pinnedPosts.map(({ id }) => id),
      visiblePinnedPostIds.map((id) => globalId('Post', id)),
    );
    assert.equal(
      pinnedPosts.find(({ id }) => id === globalId('Post', reply.id))?.replyParent?.id,
      globalId('Post', first.id),
    );
    assert.equal(
      pinnedPosts.find(({ id }) => id === globalId('Post', quote.id))?.repostSource?.id,
      globalId('Post', first.id),
    );

    const chronology = await requestGraphQL<{
      node: { posts: { edges: Array<{ node: { id: string } }> } } | null;
    }>(
      `query ProfileChronology($profileId: ID!) {
        node(id: $profileId) {
          ... on Profile { posts(first: 10) { edges { node { id } } } }
        }
      }`,
      variables,
      auth.token,
    );
    assertNoGraphQLErrors(chronology);
    assert.deepEqual(
      chronology.data?.node?.posts.edges.map(({ node }) => node.id),
      [quote, first].map(({ id }) => globalId('Post', id)),
    );
  });

  test('profile pinnedPosts preserves remote position order for same-millisecond posts', async () => {
    const remoteInstance = await createRemoteInstance();
    const remote = await createProfile({ handle: 'remote-pinned', instanceId: remoteInstance.id });
    await db.insert(ActivityPubActors).values({
      profileId: remote.id,
      type: ActivityPubActorType.PERSON,
      uri: `https://${remoteDomain}/users/remote-pinned`,
    });
    const first = await db
      .insert(Posts)
      .values({
        id: '0192e6a0-0000-7000-8000-000000000002',
        profileId: remote.id,
        state: PostState.ACTIVE,
        visibility: PostVisibility.PUBLIC,
      })
      .returning()
      .then(firstOrThrow);
    const second = await db
      .insert(Posts)
      .values({
        id: '0192e6a0-0000-7000-8000-000000000001',
        profileId: remote.id,
        state: PostState.ACTIVE,
        visibility: PostVisibility.PUBLIC,
      })
      .returning()
      .then(firstOrThrow);
    const orderKeys = profilePinOrderKeys(2);
    await db.insert(ProfilePinnedPosts).values([
      {
        orderKey: orderKeys[0]!,
        position: 0,
        postId: first.id,
        profileId: remote.id,
      },
      {
        orderKey: orderKeys[1]!,
        position: 1,
        postId: second.id,
        profileId: remote.id,
      },
    ]);

    const query = `query RemotePinnedPosts($profileId: ID!) {
      node(id: $profileId) {
        ... on Profile {
          pinnedPosts { id }
        }
      }
    }`;
    const result = await requestGraphQL<{
      node: {
        pinnedPosts: Array<{ id: string }>;
      } | null;
    }>(query, { profileId: globalId('Profile', remote.id) });
    assertNoGraphQLErrors(result);
    assert.deepEqual(
      result.data?.node?.pinnedPosts.map(({ id }) => id),
      [first, second].map(({ id }) => globalId('Post', id)),
    );
  });

  test('profile pinnedPosts excludes posts when the visited profile blocks the viewer', async () => {
    const viewer = await createAuthenticatedSession();
    const visited = await createAuthenticatedSession();
    const pinned = await createContentfulPost({ profileId: visited.profile.id });
    await db.insert(ProfileBlocks).values({
      ownerProfileId: visited.profile.id,
      targetProfileId: viewer.profile.id,
    });
    await db.insert(ProfilePinnedPosts).values({
      orderKey: generateProfilePinKey(null, null),
      postId: pinned.id,
      profileId: visited.profile.id,
    });

    const query = `query BlockedPinnedPosts($profileId: ID!) {
      node(id: $profileId) {
        ... on Profile { pinnedPosts { id } }
      }
    }`;
    const variables = { profileId: globalId('Profile', visited.profile.id) };
    const result = await requestGraphQL<{
      node: { pinnedPosts: Array<{ id: string }> } | null;
    }>(query, variables, viewer.token);

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.node?.pinnedPosts, []);

    await db.delete(ProfileBlocks).where(eq(ProfileBlocks.ownerProfileId, visited.profile.id));
    await db.insert(ProfileBlocks).values({
      ownerProfileId: viewer.profile.id,
      targetProfileId: visited.profile.id,
    });
    const ownerView = await requestGraphQL<{
      node: { pinnedPosts: Array<{ id: string }> } | null;
    }>(query, variables, viewer.token);

    assertNoGraphQLErrors(ownerView);
    assert.deepEqual(ownerView.data?.node?.pinnedPosts, [{ id: globalId('Post', pinned.id) }]);
  });

  test('Post.isPinned follows viewer pin-list visibility for batched Posts', async () => {
    const viewer = await createAuthenticatedSession();
    const author = await createProfile({
      handle: 'pin-state-author',
      instanceId: localInstanceId,
    });
    const sourceAuthor = await createStoredActivityPubAuthor({
      domain: 'pin-state-source.example',
      handle: 'pin-state-source',
    });
    const source = await createContentfulPost({ profileId: sourceAuthor.profile.id });
    const hiddenPinnedPost = await createContentfulPost({
      profileId: author.id,
      repostSourceId: source.id,
    });
    const visiblePinnedPost = await createContentfulPost({ profileId: author.id });
    const unpinnedPost = await createContentfulPost({ profileId: author.id });
    const orderKeys = profilePinOrderKeys(2);
    await db.insert(ProfilePinnedPosts).values(
      [hiddenPinnedPost, visiblePinnedPost].map(({ id: postId }, index) => ({
        orderKey: orderKeys[index]!,
        profileId: author.id,
        postId,
      })),
    );
    await db.insert(ProfileMutes).values({
      ownerProfileId: viewer.profile.id,
      targetProfileId: sourceAuthor.profile.id,
    });

    const query = `query PostPinStates($ids: [ID!]!) {
      nodes(ids: $ids) { ... on Post { id isPinned } }
    }`;
    const ids = [hiddenPinnedPost.id, visiblePinnedPost.id, unpinnedPost.id].map((id) =>
      globalId('Post', id),
    );
    const viewerResult = await requestGraphQL<{
      nodes: Array<{ id: string; isPinned: boolean | null } | null>;
    }>(query, { ids }, viewer.token);
    assertNoGraphQLErrors(viewerResult);
    assert.deepEqual(viewerResult.data?.nodes, [
      { id: globalId('Post', hiddenPinnedPost.id), isPinned: false },
      { id: globalId('Post', visiblePinnedPost.id), isPinned: true },
      { id: globalId('Post', unpinnedPost.id), isPinned: false },
    ]);

    const anonymousResult = await requestGraphQL<{
      nodes: Array<{ id: string; isPinned: boolean | null } | null>;
    }>(query, { ids });
    assertNoGraphQLErrors(anonymousResult);
    assert.deepEqual(anonymousResult.data?.nodes, [
      { id: globalId('Post', hiddenPinnedPost.id), isPinned: true },
      { id: globalId('Post', visiblePinnedPost.id), isPinned: true },
      { id: globalId('Post', unpinnedPost.id), isPinned: false },
    ]);
  });

  test('Post.isPinned errors are nullable and preserve the Post', async () => {
    const auth = await createAuthenticatedSession();
    const post = await createContentfulPost({ profileId: auth.profile.id });
    await pg.unsafe('ALTER TABLE profile_pinned_post RENAME TO profile_pinned_post_policy_failure');

    let result: GraphQLResult<{
      node: { id: string; isPinned: boolean | null } | null;
    }>;
    try {
      result = await requestGraphQL<{
        node: { id: string; isPinned: boolean | null } | null;
      }>(
        `query PostPinStateFailure($id: ID!) {
          node(id: $id) { ... on Post { id isPinned } }
        }`,
        { id: globalId('Post', post.id) },
        auth.token,
      );
    } finally {
      await pg.unsafe(
        'ALTER TABLE profile_pinned_post_policy_failure RENAME TO profile_pinned_post',
      );
    }

    assert.deepEqual(result.data?.node, {
      id: globalId('Post', post.id),
      isPinned: null,
    });
    assert.deepEqual(result.errors?.[0]?.path, ['node', 'isPinned']);
  });

  test('unpin preserves its outcome when the target Post is no longer loadable', async () => {
    const auth = await createAuthenticatedSession({ role: AccountProfileRole.MEMBER });
    const post = await createContentfulPost({ profileId: auth.profile.id });
    const postId = globalId('Post', post.id);

    const pin = await requestGraphQL(
      `mutation PinBeforePostUnavailable($input: PinProfilePostInput!) {
        pinProfilePost(input: $input) { changed }
      }`,
      { input: { postId } },
      auth.token,
    );
    assertNoGraphQLErrors(pin);

    await db.update(Posts).set({ state: PostState.DELETED }).where(eq(Posts.id, post.id));

    const unpin = await requestGraphQL<{
      unpinProfilePost: {
        changed: boolean;
        profile: { id: string };
        post: null;
      };
    }>(
      `mutation UnpinUnavailablePost($input: UnpinProfilePostInput!) {
        unpinProfilePost(input: $input) {
          changed
          profile { id }
          post { id isPinned }
        }
      }`,
      { input: { postId } },
      auth.token,
    );

    assertNoGraphQLErrors(unpin);
    assert.deepEqual(unpin.data?.unpinProfilePost, {
      changed: true,
      profile: { id: globalId('Profile', auth.profile.id) },
      post: null,
    });
    assert.equal(
      await db.$count(
        ProfilePinnedPosts,
        and(
          eq(ProfilePinnedPosts.profileId, auth.profile.id),
          eq(ProfilePinnedPosts.postId, post.id),
        ),
      ),
      0,
    );
  });

  test('serial pin mutations refresh the Post pin projection between aliases', async () => {
    const auth = await createAuthenticatedSession({ role: AccountProfileRole.MEMBER });
    const post = await createContentfulPost({ profileId: auth.profile.id });
    const id = globalId('Post', post.id);

    const result = await requestGraphQL<{
      pin: { changed: boolean; post: { id: string; isPinned: boolean | null } | null };
      unpin: { changed: boolean; post: { id: string; isPinned: boolean | null } | null };
    }>(
      `mutation PinThenUnpin(
        $pin: PinProfilePostInput!
        $unpin: UnpinProfilePostInput!
      ) {
        pin: pinProfilePost(input: $pin) { changed post { id isPinned } }
        unpin: unpinProfilePost(input: $unpin) { changed post { id isPinned } }
      }`,
      { pin: { postId: id }, unpin: { postId: id } },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data, {
      pin: { changed: true, post: { id, isPinned: true } },
      unpin: { changed: true, post: { id, isPinned: false } },
    });
  });

  test('profile members can pin and unpin posts with idempotent payloads', async () => {
    const auth = await createAuthenticatedSession({ role: AccountProfileRole.MEMBER });
    const current = await createContentfulPost({ profileId: auth.profile.id });
    const another = await createContentfulPost({ profileId: auth.profile.id });
    const postId = (id: string) => globalId('Post', id);
    const readPinStates = (ids: string[]) =>
      requestGraphQL<{
        nodes: Array<{ id: string; isPinned: boolean | null } | null>;
      }>(
        `query ProfilePinStates($ids: [ID!]!) {
          nodes(ids: $ids) { ... on Post { id isPinned } }
        }`,
        { ids: ids.map(postId) },
        auth.token,
      );

    const initialStates = await readPinStates([current.id, another.id]);
    assertNoGraphQLErrors(initialStates);
    assert.deepEqual(initialStates.data?.nodes, [
      { id: postId(current.id), isPinned: false },
      { id: postId(another.id), isPinned: false },
    ]);

    const pin = (id: string) =>
      requestGraphQL<{
        pinProfilePost: {
          changed: boolean;
          profile: { id: string };
          post: { id: string; isPinned: boolean | null } | null;
        };
      }>(
        `mutation Pin($input: PinProfilePostInput!) {
          pinProfilePost(input: $input) {
            changed
            profile { id }
            post { id isPinned }
          }
        }`,
        { input: { postId: postId(id) } },
        auth.token,
      );
    const firstPin = await pin(current.id);
    const repeatedPin = await pin(current.id);
    assertNoGraphQLErrors(firstPin);
    assertNoGraphQLErrors(repeatedPin);
    assert.deepEqual(firstPin.data?.pinProfilePost, {
      changed: true,
      profile: { id: globalId('Profile', auth.profile.id) },
      post: { id: postId(current.id), isPinned: true },
    });
    assert.deepEqual(repeatedPin.data?.pinProfilePost, {
      changed: false,
      profile: { id: globalId('Profile', auth.profile.id) },
      post: { id: postId(current.id), isPinned: true },
    });

    const secondPin = await pin(another.id);
    assertNoGraphQLErrors(secondPin);
    assert.deepEqual(secondPin.data?.pinProfilePost, {
      changed: true,
      profile: { id: globalId('Profile', auth.profile.id) },
      post: { id: postId(another.id), isPinned: true },
    });

    const unpin = (id: string) =>
      requestGraphQL<{
        unpinProfilePost: {
          changed: boolean;
          profile: { id: string };
          post: { id: string; isPinned: boolean | null } | null;
        };
      }>(
        `mutation Unpin($input: UnpinProfilePostInput!) {
          unpinProfilePost(input: $input) {
            changed
            profile { id }
            post { id isPinned }
          }
        }`,
        { input: { postId: postId(id) } },
        auth.token,
      );
    const firstUnpin = await unpin(current.id);
    const repeatedUnpin = await unpin(current.id);
    assertNoGraphQLErrors(firstUnpin);
    assertNoGraphQLErrors(repeatedUnpin);
    assert.deepEqual(firstUnpin.data?.unpinProfilePost, {
      changed: true,
      profile: { id: globalId('Profile', auth.profile.id) },
      post: { id: postId(current.id), isPinned: false },
    });
    assert.deepEqual(repeatedUnpin.data?.unpinProfilePost, {
      changed: false,
      profile: { id: globalId('Profile', auth.profile.id) },
      post: { id: postId(current.id), isPinned: false },
    });

    const remainingPin = await readPinStates([current.id, another.id]);
    assertNoGraphQLErrors(remainingPin);
    assert.deepEqual(remainingPin.data?.nodes, [
      { id: postId(current.id), isPinned: false },
      { id: postId(another.id), isPinned: true },
    ]);
  });

  test('reads stored active remote posts through the general visibility policy', async () => {
    const remoteInstance = await createRemoteInstance();
    const remote = await createProfile({
      handle: 'remote-post-author',
      instanceId: remoteInstance.id,
    });
    const post = await db
      .insert(Posts)
      .values({
        profileId: remote.id,
        state: PostState.ACTIVE,
        visibility: PostVisibility.PUBLIC,
      })
      .returning()
      .then(firstOrThrow);

    const result = await requestGraphQL<{
      post: { id: string } | null;
      node: { posts: { edges: Array<{ node: { id: string } }> } } | null;
    }>(
      `query StoredRemotePosts($postId: ID!, $profileId: ID!) {
        post: node(id: $postId) { ... on Post { id } }
        node(id: $profileId) {
          ... on Profile { posts(first: 10) { edges { node { id } } } }
        }
      }`,
      { postId: globalId('Post', post.id), profileId: globalId('Profile', remote.id) },
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data, {
      post: { id: globalId('Post', post.id) },
      node: { posts: { edges: [{ node: { id: globalId('Post', post.id) } }] } },
    });
  });

  test('hides suspended-instance posts from Node and home timeline', async () => {
    const auth = await createAuthenticatedSession();
    const suspendedInstance = await createRemoteInstance({
      domain: 'suspended.example',
      state: InstanceState.SUSPENDED,
    });
    const suspended = await createProfile({
      handle: 'suspended',
      instanceId: suspendedInstance.id,
    });
    const suspendedPost = await db
      .insert(Posts)
      .values({
        profileId: suspended.id,
        state: PostState.ACTIVE,
        visibility: PostVisibility.PUBLIC,
      })
      .returning()
      .then(firstOrThrow);
    await db.insert(ProfileFollows).values({
      followerProfileId: auth.profile.id,
      followeeProfileId: suspended.id,
    });

    const result = await requestGraphQL<{
      suspendedPost: { id: string } | null;
      homeTimeline: { edges: unknown[] } | null;
    }>(
      `query HiddenSuspendedPosts($suspendedPostId: ID!) {
        suspendedPost: node(id: $suspendedPostId) {
          ... on Post { id }
        }
        homeTimeline(first: 10) { edges { node { id } } }
      }`,
      { suspendedPostId: globalId('Post', suspendedPost.id) },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data, {
      suspendedPost: null,
      homeTimeline: { edges: [] },
    });
  });

  test('hides suspended-instance post contents from Node', async () => {
    const suspendedInstance = await createRemoteInstance({
      domain: 'suspended.example',
      state: InstanceState.SUSPENDED,
    });
    const suspended = await createProfile({
      handle: 'suspended',
      instanceId: suspendedInstance.id,
    });
    const suspendedPost = await db
      .insert(Posts)
      .values({
        profileId: suspended.id,
        state: PostState.ACTIVE,
        visibility: PostVisibility.PUBLIC,
      })
      .returning()
      .then(firstOrThrow);
    const suspendedContent = await db
      .insert(PostContents)
      .values({
        document: postContentDocumentFromText('suspended content'),
        postId: suspendedPost.id,
      })
      .returning()
      .then(firstOrThrow);

    const result = await requestGraphQL<{
      suspendedContent: { id: string } | null;
    }>(
      `query HiddenSuspendedPostContents($suspendedContentId: ID!) {
        suspendedContent: node(id: $suspendedContentId) {
          ... on PostContent { id }
        }
      }`,
      { suspendedContentId: globalId('PostContent', suspendedContent.id) },
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data, {
      suspendedContent: null,
    });
  });

  test('includes active profiles from another local instance in an account profile list', async () => {
    const auth = await createAuthenticatedSession();
    const otherLocalInstance = await createLocalInstance({ domain: 'other-local.example' });
    const otherLocal = await createProfile({
      handle: 'other-local',
      instanceId: otherLocalInstance.id,
    });
    await db.insert(AccountProfiles).values({
      accountId: auth.account.id,
      profileId: otherLocal.id,
      role: AccountProfileRole.OWNER,
    });

    const result = await requestGraphQL<{
      me: { profiles: Array<{ id: string }> } | null;
    }>(
      `query AccountProfiles {
        me { profiles { id } }
      }`,
      {},
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.me?.profiles, [
      { id: globalId('Profile', auth.profile.id) },
      { id: globalId('Profile', otherLocal.id) },
    ]);
  });

  test('allows an Owner to update a Profile', async () => {
    const auth = await createAuthenticatedSession();

    const result = await requestGraphQL<{
      updateProfile: { profile: { displayName: string; id: string } };
    }>(
      `mutation UpdateOwnedProfile($displayName: String!) {
        updateProfile(input: { displayName: $displayName }) {
          profile { displayName id }
        }
      }`,
      { displayName: 'Updated Owner' },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.updateProfile.profile, {
      displayName: 'Updated Owner',
      id: globalId('Profile', auth.profile.id),
    });
  });

  test('deleteProfile returns the target identity for first success and Owner retry', async () => {
    const auth = await createAuthenticatedSession();
    const deleteProfile = () =>
      requestGraphQL<{
        deleteProfile: {
          account: { id: string };
          profileId: string;
          success: boolean;
        };
      }>(
        `mutation DeleteProfile($id: ID!) {
          deleteProfile(input: { id: $id }) {
            account { id }
            profileId
            success
          }
        }`,
        { id: globalId('Profile', auth.profile.id) },
        auth.token,
      );

    const first = await deleteProfile();
    assertNoGraphQLErrors(first);
    assert.deepEqual(first.data?.deleteProfile, {
      account: { id: globalId('Account', auth.account.id) },
      profileId: globalId('Profile', auth.profile.id),
      success: true,
    });
    assert.equal(
      await db
        .select({ activeProfileId: Sessions.activeProfileId })
        .from(Sessions)
        .where(eq(Sessions.id, auth.session.id))
        .then(firstOrThrow)
        .then(({ activeProfileId }) => activeProfileId),
      null,
    );
    const currentSession = await requestGraphQL<{
      currentSession: { selectedProfile: { id: string } | null } | null;
    }>('query { currentSession { selectedProfile { id } } }', {}, auth.token);
    assertNoGraphQLErrors(currentSession);
    assert.ok(currentSession.data?.currentSession);
    assert.equal(currentSession.data?.currentSession?.selectedProfile, null);

    const retry = await deleteProfile();
    assertNoGraphQLErrors(retry);
    assert.deepEqual(retry.data?.deleteProfile, first.data?.deleteProfile);
    assert.equal(
      await db
        .select({ state: Profiles.state })
        .from(Profiles)
        .where(eq(Profiles.id, auth.profile.id))
        .then(firstOrThrow)
        .then(({ state }) => state),
      ProfileState.DISABLED,
    );
  });

  test('deleteProfile returns available Account profiles without selecting one', async () => {
    const auth = await createAuthenticatedSession();
    const suffix = crypto.randomUUID().slice(0, 8);
    const suspendedInstance = await createLocalInstance({
      domain: `suspended-${suffix}.example`,
      state: InstanceState.SUSPENDED,
    });
    const disabledCandidate = await createProfile({
      handle: `disabled-${suffix}`,
      instanceId: localInstanceId,
      state: ProfileState.DISABLED,
    });
    const suspendedCandidate = await createProfile({
      handle: `suspended-${suffix}`,
      instanceId: localInstanceId,
      state: ProfileState.SUSPENDED,
    });
    await createProfile({
      handle: `nonmember-${suffix}`,
      instanceId: localInstanceId,
    });
    const suspendedInstanceCandidate = await createProfile({
      handle: `suspended-instance-${suffix}`,
      instanceId: suspendedInstance.id,
    });
    const memberCandidate = await createProfile({
      handle: `member-${suffix}`,
      instanceId: localInstanceId,
    });
    const ownerCandidate = await createProfile({
      handle: `owner-${suffix}`,
      instanceId: localInstanceId,
    });
    await db.insert(AccountProfiles).values([
      {
        accountId: auth.account.id,
        profileId: disabledCandidate.id,
        role: AccountProfileRole.OWNER,
      },
      {
        accountId: auth.account.id,
        profileId: suspendedCandidate.id,
        role: AccountProfileRole.OWNER,
      },
      {
        accountId: auth.account.id,
        profileId: suspendedInstanceCandidate.id,
        role: AccountProfileRole.OWNER,
      },
      {
        accountId: auth.account.id,
        profileId: memberCandidate.id,
        role: AccountProfileRole.MEMBER,
      },
      {
        accountId: auth.account.id,
        profileId: ownerCandidate.id,
        role: AccountProfileRole.OWNER,
      },
    ]);
    const otherToken = `token-${crypto.randomUUID()}`;
    const otherSession = await db
      .insert(Sessions)
      .values({
        accountId: auth.account.id,
        activeProfileId: auth.profile.id,
        state: SessionState.ACTIVE,
        tokenHash: hashSessionToken(otherToken),
      })
      .returning()
      .then(firstOrThrow);

    const result = await requestGraphQL<{
      deleteProfile: {
        account: { id: string; profiles: Array<{ id: string }> };
        profileId: string;
        success: boolean;
      };
    }>(
      `mutation DeleteProfile($id: ID!) {
        deleteProfile(input: { id: $id }) {
          account {
            id
            profiles { id }
          }
          profileId
          success
        }
      }`,
      { id: globalId('Profile', auth.profile.id) },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.equal(result.data?.deleteProfile.profileId, globalId('Profile', auth.profile.id));
    assert.equal(result.data?.deleteProfile.success, true);
    assert.equal(result.data?.deleteProfile.account.id, globalId('Account', auth.account.id));
    assert.deepEqual(
      result.data?.deleteProfile.account.profiles.map(({ id }) => id).sort(),
      [memberCandidate.id, ownerCandidate.id].map((id) => globalId('Profile', id)).sort(),
    );
    assert.equal(
      await db
        .select({ activeProfileId: Sessions.activeProfileId })
        .from(Sessions)
        .where(eq(Sessions.id, auth.session.id))
        .then(firstOrThrow)
        .then(({ activeProfileId }) => activeProfileId),
      null,
    );
    assert.equal(
      await db
        .select({ activeProfileId: Sessions.activeProfileId })
        .from(Sessions)
        .where(eq(Sessions.id, otherSession.id))
        .then(firstOrThrow)
        .then(({ activeProfileId }) => activeProfileId),
      null,
    );
  });

  test('deleteProfile keeps an unrelated Session Profile when disabling another Profile', async () => {
    const auth = await createAuthenticatedSession();
    const remainingProfile = await createProfile({
      handle: `selected-${crypto.randomUUID().slice(0, 8)}`,
      instanceId: localInstanceId,
    });
    await db.insert(AccountProfiles).values({
      accountId: auth.account.id,
      profileId: remainingProfile.id,
      role: AccountProfileRole.MEMBER,
    });
    await db
      .update(Sessions)
      .set({ activeProfileId: remainingProfile.id })
      .where(eq(Sessions.id, auth.session.id));

    const result = await requestGraphQL<{
      deleteProfile: {
        account: { id: string; profiles: Array<{ id: string }> };
        profileId: string;
        success: boolean;
      };
    }>(
      `mutation DeleteNonselectedProfile($id: ID!) {
        deleteProfile(input: { id: $id }) {
          account { id profiles { id } }
          profileId
          success
        }
      }`,
      { id: globalId('Profile', auth.profile.id) },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.equal(result.data?.deleteProfile.profileId, globalId('Profile', auth.profile.id));
    assert.equal(result.data?.deleteProfile.success, true);
    assert.deepEqual(
      result.data?.deleteProfile.account.profiles.map(({ id }) => id),
      [globalId('Profile', remainingProfile.id)],
    );
    assert.equal(
      await db
        .select({ activeProfileId: Sessions.activeProfileId })
        .from(Sessions)
        .where(eq(Sessions.id, auth.session.id))
        .then(firstOrThrow)
        .then(({ activeProfileId }) => activeProfileId),
      remainingProfile.id,
    );
  });

  test('deleteProfile preserves Owner, Profile state, and Instance availability checks', async () => {
    const owner = await createAuthenticatedSession();
    const other = await createAuthenticatedSession();
    const member = await createAuthenticatedSession({ role: AccountProfileRole.MEMBER });
    const deleteProfile = (profileId: string, token: string) =>
      requestGraphQL(
        `mutation DeleteProfile($id: ID!) {
          deleteProfile(input: { id: $id }) { profileId success }
        }`,
        { id: globalId('Profile', profileId) },
        token,
      );

    assertGraphQLErrorCode(await deleteProfile(owner.profile.id, other.token), 'NOT_FOUND');
    assertGraphQLErrorCode(
      await deleteProfile(member.profile.id, member.token),
      'PERMISSION_DENIED',
    );
    assertGraphQLErrorCode(await deleteProfile(crypto.randomUUID(), owner.token), 'NOT_FOUND');

    const ineligible = await createProfile({
      handle: `ineligible-${crypto.randomUUID().slice(0, 8)}`,
      instanceId: localInstanceId,
      state: ProfileState.SUSPENDED,
    });
    await db.insert(AccountProfiles).values({
      accountId: owner.account.id,
      profileId: ineligible.id,
      role: AccountProfileRole.OWNER,
    });
    assertGraphQLErrorCode(await deleteProfile(ineligible.id, owner.token), 'NOT_FOUND');

    const suspendedInstance = await createLocalInstance({
      domain: `suspended-${crypto.randomUUID().slice(0, 8)}.example`,
    });
    const disabledProfile = await createProfile({
      handle: `disabled-${crypto.randomUUID().slice(0, 8)}`,
      instanceId: suspendedInstance.id,
      state: ProfileState.DISABLED,
    });
    await db.insert(AccountProfiles).values([
      {
        accountId: owner.account.id,
        profileId: disabledProfile.id,
        role: AccountProfileRole.OWNER,
      },
      {
        accountId: member.account.id,
        profileId: disabledProfile.id,
        role: AccountProfileRole.MEMBER,
      },
    ]);
    assertGraphQLErrorCode(await deleteProfile(disabledProfile.id, other.token), 'NOT_FOUND');
    assertGraphQLErrorCode(
      await deleteProfile(disabledProfile.id, member.token),
      'PERMISSION_DENIED',
    );
    await db
      .update(Instances)
      .set({ state: InstanceState.SUSPENDED })
      .where(eq(Instances.id, suspendedInstance.id));
    assertGraphQLErrorCode(await deleteProfile(disabledProfile.id, owner.token), 'NOT_FOUND');
  });

  test('Profile Update Workflow start 실패 뒤에도 committed GraphQL payload를 반환한다', async () => {
    const auth = await createAuthenticatedSession();
    const start = mock.method(temporalClient.workflow, 'start', async () => {
      throw new Error('Temporal unavailable');
    });
    const errorLog = mock.method(console, 'error', () => undefined);

    try {
      const result = await requestGraphQL<{
        updateProfile: { profile: { bio: string | null; id: string } };
      }>(
        `mutation UpdateProfileAfterWorkflowStartFailure {
          updateProfile(input: { bio: "Committed bio" }) {
            profile { bio id }
          }
        }`,
        {},
        auth.token,
      );

      assertNoGraphQLErrors(result);
      assert.deepEqual(result.data?.updateProfile.profile, {
        bio: 'Committed bio',
        id: globalId('Profile', auth.profile.id),
      });
      assert.equal(start.mock.callCount(), 1);
      assert.equal(errorLog.mock.callCount(), 1);
      assert.equal(
        errorLog.mock.calls[0]?.arguments[0],
        'Profile Update effects Workflow start failed',
      );
      assert.equal(errorLog.mock.calls[0]?.arguments[1]?.profileId, auth.profile.id);
      assert.equal(typeof errorLog.mock.calls[0]?.arguments[1]?.updateId, 'string');
      assert.equal(
        await db
          .select({ bio: Profiles.bio })
          .from(Profiles)
          .where(eq(Profiles.id, auth.profile.id))
          .then(firstOrThrow)
          .then(({ bio }) => bio),
        'Committed bio',
      );
    } finally {
      start.mock.restore();
      errorLog.mock.restore();
    }
  });

  test('completes the Profile edit route payload for text-only and Ready media saves', async () => {
    const auth = await createAuthenticatedSession();
    const originalAvatar = await createReadyMedia(auth.account.id, auth.profile.id, 'avatar-old');
    const replacementAvatar = await createReadyMedia(
      auth.account.id,
      auth.profile.id,
      'avatar-new',
    );
    const header = await createReadyMedia(auth.account.id, auth.profile.id, 'header');
    await db.insert(ProfileMedia).values({
      kind: ProfileMediaKind.AVATAR,
      mediaId: originalAvatar.id,
      profileId: auth.profile.id,
    });

    const textOnly = await requestGraphQL<{
      updateProfile: {
        profile: {
          avatar: { id: string; url: string | null } | null;
          bio: string | null;
          displayName: string;
          followPolicy: string;
          header: { id: string; url: string | null } | null;
          id: string;
          relativeHandle: string;
        };
      };
    }>(
      `mutation ProfileEditTextOnly($input: UpdateProfileInput!) {
        updateProfile(input: $input) {
          profile {
            id
            relativeHandle
            displayName
            bio
            followPolicy
            avatar { id url }
            header { id url }
          }
        }
      }`,
      {
        input: {
          bio: 'text-only boundary',
          displayName: 'Text Boundary',
          followPolicy: ProfileFollowPolicy.APPROVAL_REQUIRED,
        },
      },
      auth.token,
    );
    assertNoGraphQLErrors(textOnly);
    assert.deepEqual(textOnly.data?.updateProfile.profile, {
      avatar: { id: globalId('Media', originalAvatar.id), url: originalAvatar.url },
      bio: 'text-only boundary',
      displayName: 'Text Boundary',
      followPolicy: 'APPROVAL_REQUIRED',
      header: null,
      id: globalId('Profile', auth.profile.id),
      relativeHandle: `@${auth.profile.handle}`,
    });

    const replaced = await requestGraphQL<{
      updateProfile: {
        profile: {
          avatar: { id: string; url: string | null } | null;
          bio: string | null;
          displayName: string;
          followPolicy: string;
          header: { id: string; url: string | null } | null;
          id: string;
          relativeHandle: string;
        };
      };
    }>(
      `mutation ProfileEditReadyMedia($input: UpdateProfileInput!) {
        updateProfile(input: $input) {
          profile {
            id
            relativeHandle
            displayName
            bio
            followPolicy
            avatar { id url }
            header { id url }
          }
        }
      }`,
      {
        input: {
          avatarId: globalId('Media', replacementAvatar.id),
          bio: 'Ready media boundary',
          displayName: 'Ready Media Boundary',
          followPolicy: ProfileFollowPolicy.OPEN,
          headerId: globalId('Media', header.id),
        },
      },
      auth.token,
    );
    assertNoGraphQLErrors(replaced);
    assert.deepEqual(replaced.data?.updateProfile.profile, {
      avatar: {
        id: globalId('Media', replacementAvatar.id),
        url: replacementAvatar.url,
      },
      bio: 'Ready media boundary',
      displayName: 'Ready Media Boundary',
      followPolicy: 'OPEN',
      header: { id: globalId('Media', header.id), url: header.url },
      id: globalId('Profile', auth.profile.id),
      relativeHandle: `@${auth.profile.handle}`,
    });

    const omitted = await requestGraphQL<{
      updateProfile: {
        profile: { avatar: { id: string } | null; header: { id: string } | null };
      };
    }>(
      `mutation PreserveProfileMedia {
        updateProfile(input: { bio: "media preserved" }) {
          profile { avatar { id } header { id } }
        }
      }`,
      {},
      auth.token,
    );
    assertNoGraphQLErrors(omitted);
    assert.deepEqual(omitted.data?.updateProfile.profile, {
      avatar: { id: globalId('Media', replacementAvatar.id) },
      header: { id: globalId('Media', header.id) },
    });

    const removed = await requestGraphQL<{
      updateProfile: { profile: { avatar: null; header: null } };
    }>(
      `mutation RemoveProfileMedia {
        updateProfile(input: { avatarId: null, headerId: null }) {
          profile { avatar { id } header { id } }
        }
      }`,
      {},
      auth.token,
    );
    assertNoGraphQLErrors(removed);
    assert.deepEqual(removed.data?.updateProfile.profile, { avatar: null, header: null });

    assert.equal(
      await db
        .select()
        .from(Media)
        .then((rows) => rows.length),
      3,
    );
  });

  test('Profile 기본 Post Visibility는 Member 조회·Owner 변경과 Local 경계를 지킨다', async () => {
    const owner = await createAuthenticatedSession();
    const member = await createAuthenticatedSession();
    const outsider = await createAuthenticatedSession();
    const remoteInstance = await createRemoteInstance({
      domain: 'default-visibility.remote.example',
    });
    const remote = await createProfile({
      handle: 'default-visibility-remote',
      instanceId: remoteInstance.id,
    });
    await db.insert(AccountProfiles).values({
      accountId: member.account.id,
      profileId: owner.profile.id,
      role: AccountProfileRole.MEMBER,
    });
    await db.insert(AccountProfiles).values({
      accountId: owner.account.id,
      profileId: remote.id,
      role: AccountProfileRole.OWNER,
    });
    await db
      .update(Sessions)
      .set({ activeProfileId: owner.profile.id })
      .where(eq(Sessions.id, member.session.id));

    const ownerRead = await requestGraphQL<{
      node: { private: { defaultPostVisibility: string } | null } | null;
    }>(
      `query DefaultVisibility($id: ID!) {
        node(id: $id) { ... on Profile { private { defaultPostVisibility } } }
      }`,
      { id: globalId('Profile', owner.profile.id) },
      owner.token,
    );
    assertNoGraphQLErrors(ownerRead);
    assert.deepEqual(ownerRead.data?.node, { private: { defaultPostVisibility: 'UNLISTED' } });

    const memberRead = await requestGraphQL<{
      node: { private: { defaultPostVisibility: string } | null } | null;
    }>(
      `query MemberDefaultVisibility($id: ID!) {
        node(id: $id) { ... on Profile { private { defaultPostVisibility } } }
      }`,
      { id: globalId('Profile', owner.profile.id) },
      member.token,
    );
    assertNoGraphQLErrors(memberRead);
    assert.deepEqual(memberRead.data?.node, { private: { defaultPostVisibility: 'UNLISTED' } });

    const nonMemberRead = await requestGraphQL<{
      node: { private: { defaultPostVisibility: string } | null } | null;
    }>(
      `query NonMemberDefaultVisibility($id: ID!) {
        node(id: $id) { ... on Profile { private { defaultPostVisibility } } }
      }`,
      { id: globalId('Profile', owner.profile.id) },
      outsider.token,
    );
    assertNoGraphQLErrors(nonMemberRead);
    assert.deepEqual(nonMemberRead.data?.node, { private: null });

    const updated = await requestGraphQL<{
      updateProfile: { profile: { private: { defaultPostVisibility: string } | null } };
    }>(
      `mutation SetDefaultVisibility($input: UpdateProfileInput!) {
        updateProfile(input: $input) { profile { private { defaultPostVisibility } } }
      }`,
      { input: { defaultPostVisibility: 'PUBLIC' } },
      owner.token,
    );
    assertNoGraphQLErrors(updated);
    assert.deepEqual(updated.data?.updateProfile.profile, {
      private: { defaultPostVisibility: 'PUBLIC' },
    });

    const memberWrite = await requestGraphQL(
      `mutation MemberSetDefaultVisibility {
        updateProfile(input: { defaultPostVisibility: FOLLOWERS }) { profile { id } }
      }`,
      {},
      member.token,
    );
    assertGraphQLErrorCode(memberWrite, 'PERMISSION_DENIED');

    const direct = await requestGraphQL(
      `mutation RejectDirectDefaultVisibility {
        updateProfile(input: { defaultPostVisibility: DIRECT }) { profile { id } }
      }`,
      {},
      owner.token,
    );
    assertGraphQLErrorCode(direct, 'VALIDATION');

    const explicitNull = await requestGraphQL(
      `mutation RejectNullDefaultVisibility {
        updateProfile(input: { defaultPostVisibility: null }) { profile { id } }
      }`,
      {},
      owner.token,
    );
    assertGraphQLErrorCode(explicitNull, 'VALIDATION');

    const remoteRead = await requestGraphQL<{
      node: { private: { defaultPostVisibility: string } | null } | null;
    }>(
      `query RemoteDefaultVisibility($id: ID!) {
        node(id: $id) { ... on Profile { private { defaultPostVisibility } } }
      }`,
      { id: globalId('Profile', remote.id) },
      owner.token,
    );
    assertNoGraphQLErrors(remoteRead);
    assert.deepEqual(remoteRead.data?.node, { private: null });
  });

  test('rejects a non-Media global ID before updating Profile media', async () => {
    const auth = await createAuthenticatedSession();

    const result = await requestGraphQL(
      `mutation RejectNonMediaId($avatarId: ID) {
        updateProfile(input: { avatarId: $avatarId }) { profile { id } }
      }`,
      { avatarId: globalId('Profile', auth.profile.id) },
      auth.token,
    );

    assert.equal(result.data, null);
    assert.ok(result.errors?.[0]);
    assert.deepEqual(await db.select().from(ProfileMedia), []);
  });

  test('maps invalid Profile media errors to the public GraphQL input field', async () => {
    const auth = await createAuthenticatedSession();
    const other = await createAuthenticatedSession();
    const otherHeader = await createReadyMedia(other.account.id, other.profile.id, 'other-header');

    const result = await requestGraphQL(
      `mutation RejectOtherProfileMedia($headerId: ID) {
        updateProfile(input: { headerId: $headerId }) { profile { id } }
      }`,
      { headerId: globalId('Media', otherHeader.id) },
      auth.token,
    );

    assert.equal(result.data, null);
    assert.equal(result.errors?.[0]?.extensions?.field, 'headerId');
  });

  test('exposes linked Profile media publicly while keeping standalone Media Nodes owner-only', async () => {
    const owner = await createAuthenticatedSession();
    const other = await createAuthenticatedSession();
    const avatar = await createReadyMedia(owner.account.id, owner.profile.id, 'public-avatar');
    const header = await createReadyMedia(owner.account.id, owner.profile.id, 'public-header');
    await db.insert(ProfileMedia).values([
      {
        kind: ProfileMediaKind.AVATAR,
        mediaId: avatar.id,
        profileId: owner.profile.id,
      },
      {
        kind: ProfileMediaKind.HEADER,
        mediaId: header.id,
        profileId: owner.profile.id,
      },
    ]);

    const publicProfile = await requestGraphQL<{
      profileByHandle: {
        avatar: { id: string; url: string | null } | null;
        header: { id: string; url: string | null } | null;
      } | null;
    }>(
      `query PublicProfileMedia($handle: String!) {
        profileByHandle(handle: $handle) {
          avatar { id url }
          header { id url }
        }
      }`,
      { handle: owner.profile.handle },
    );
    assertNoGraphQLErrors(publicProfile);
    assert.deepEqual(publicProfile.data?.profileByHandle, {
      avatar: { id: globalId('Media', avatar.id), url: avatar.url },
      header: { id: globalId('Media', header.id), url: header.url },
    });

    const mediaNodeQuery = `query StandaloneMediaNode($id: ID!) {
      node(id: $id) { ... on Media { id url } }
    }`;
    const guestNode = await requestGraphQL<{ node: { id: string } | null }>(mediaNodeQuery, {
      id: globalId('Media', avatar.id),
    });
    const otherNode = await requestGraphQL<{ node: { id: string } | null }>(
      mediaNodeQuery,
      { id: globalId('Media', avatar.id) },
      other.token,
    );
    const ownerNode = await requestGraphQL<{
      node: { id: string; url: string | null } | null;
    }>(mediaNodeQuery, { id: globalId('Media', avatar.id) }, owner.token);

    assertNoGraphQLErrors(guestNode);
    assertNoGraphQLErrors(otherNode);
    assertNoGraphQLErrors(ownerNode);
    assert.equal(guestNode.data?.node, null);
    assert.equal(otherNode.data?.node, null);
    assert.deepEqual(ownerNode.data?.node, {
      id: globalId('Media', avatar.id),
      url: avatar.url,
    });
  });

  test('exposes materialized remote Profile avatar and header through the existing fields', async () => {
    const instance = await createRemoteInstance({ domain: 'profile-media.remote.example' });
    const profile = await createProfile({
      handle: 'alice',
      instanceId: instance.id,
    });
    const [avatar, header] = await db
      .insert(Media)
      .values([
        {
          mediaType: 'image/png',
          profileId: profile.id,
          source: MediaSource.REMOTE,
          state: MediaState.READY,
          url: 'https://profile-media.remote.example/alice/avatar.png',
        },
        {
          mediaType: 'image/jpeg',
          profileId: profile.id,
          source: MediaSource.REMOTE,
          state: MediaState.READY,
          url: 'https://profile-media.remote.example/alice/header.jpg',
        },
      ])
      .returning();
    assert.ok(avatar);
    assert.ok(header);
    await db.insert(ProfileMedia).values([
      {
        kind: ProfileMediaKind.AVATAR,
        mediaId: avatar.id,
        profileId: profile.id,
      },
      {
        kind: ProfileMediaKind.HEADER,
        mediaId: header.id,
        profileId: profile.id,
      },
    ]);

    const result = await requestGraphQL<{
      profileByHandle: {
        avatar: { id: string; mediaType: string | null; url: string | null } | null;
        header: { id: string; mediaType: string | null; url: string | null } | null;
      } | null;
    }>(
      `query RemoteProfileMedia($handle: String!) {
        profileByHandle(handle: $handle) {
          avatar { id mediaType url }
          header { id mediaType url }
        }
      }`,
      { handle: `${profile.handle}@${instance.domain}` },
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.profileByHandle, {
      avatar: {
        id: globalId('Media', avatar.id),
        mediaType: avatar.mediaType,
        url: avatar.url,
      },
      header: {
        id: globalId('Media', header.id),
        mediaType: header.mediaType,
        url: header.url,
      },
    });
  });

  test('updates Profile tags without ordering guarantees and preserves omitted/null semantics', async () => {
    const auth = await createAuthenticatedSession();
    type Tag = { id: string; name: string };
    const inputs = profileTagNormalizationParityCases.map(({ input }) => input);
    const expectedDisplayNames = profileTagNormalizationParityCases
      .map(({ displayName }) => displayName)
      .toSorted();
    const update = await requestGraphQL<{
      updateProfile: { profile: { displayName: string; tags: Tag[] } };
    }>(
      `mutation UpdateProfileTags($tags: [String!]) {
        updateProfile(input: { displayName: "Tagged Owner", tags: $tags }) {
          profile { displayName tags { id name } }
        }
      }`,
      { tags: inputs },
      auth.token,
    );

    assertNoGraphQLErrors(update);
    assert.equal(update.data?.updateProfile.profile.displayName, 'Tagged Owner');
    assert.deepEqual(
      update.data?.updateProfile.profile.tags.map(({ name }) => name).toSorted(),
      expectedDisplayNames,
    );
    assert.ok(
      update.data?.updateProfile.profile.tags.every(
        ({ id }) => decodeGlobalId(id).typename === 'Hashtag',
      ),
    );

    const recased = await requestGraphQL<{
      updateProfile: { profile: { tags: Tag[] } };
    }>(
      `mutation PreserveFirstTagDisplayNames($tags: [String!]) {
        updateProfile(input: { tags: $tags }) { profile { tags { id name } } }
      }`,
      { tags: ['FOO', 'STRAẞE', 'ος', '𐐨'.repeat(20)] },
      auth.token,
    );
    assertNoGraphQLErrors(recased);
    assert.deepEqual(
      recased.data?.updateProfile.profile.tags.map(({ name }) => name).toSorted(),
      expectedDisplayNames,
    );

    const omitted = await requestGraphQL<{
      updateProfile: { profile: { bio: string | null; tags: Tag[] } };
    }>(
      `mutation PreserveOmittedTags {
        updateProfile(input: { bio: "updated bio" }) {
          profile { bio tags { id name } }
        }
      }`,
      {},
      auth.token,
    );
    assertNoGraphQLErrors(omitted);
    assert.equal(omitted.data?.updateProfile.profile.bio, 'updated bio');
    assert.deepEqual(
      omitted.data?.updateProfile.profile.tags.map(({ name }) => name).toSorted(),
      expectedDisplayNames,
    );

    const nullInput = await requestGraphQL<{
      updateProfile: { profile: { tags: Tag[] } };
    }>(
      `mutation PreserveNullTags {
        updateProfile(input: { tags: null }) { profile { tags { id name } } }
      }`,
      {},
      auth.token,
    );
    assertNoGraphQLErrors(nullInput);
    assert.deepEqual(
      nullInput.data?.updateProfile.profile.tags.map(({ name }) => name).toSorted(),
      expectedDisplayNames,
    );

    const cleared = await requestGraphQL<{
      updateProfile: { profile: { tags: Tag[] } };
    }>(
      `mutation ClearTags {
        updateProfile(input: { tags: [] }) { profile { tags { id name } } }
      }`,
      {},
      auth.token,
    );
    assertNoGraphQLErrors(cleared);
    assert.deepEqual(cleared.data?.updateProfile.profile.tags, []);
  });

  test('canonical duplicate tags validation preserves existing scalar and tags', async () => {
    const auth = await createAuthenticatedSession();
    const existingTag = `existing_${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`;
    const seeded = await requestGraphQL(
      `mutation SeedProfile($tag: String!) {
        updateProfile(input: { displayName: "Before", tags: [$tag] }) {
          profile { displayName tags { id name } }
        }
      }`,
      { tag: existingTag },
      auth.token,
    );
    assertNoGraphQLErrors(seeded);

    const invalid = await requestGraphQL(
      `mutation RejectCanonicalDuplicateTags($tags: [String!]!) {
        updateProfile(input: { displayName: "Should not commit", tags: $tags }) {
          profile { displayName tags { id name } }
        }
      }`,
      { tags: ['Foo', 'foo'] },
      auth.token,
    );

    assert.equal(invalid.data, null);
    assert.equal(invalid.errors?.[0]?.extensions?.code, 'VALIDATION');
    assert.equal(invalid.errors?.[0]?.extensions?.field, 'tags.1');

    const persisted = await db
      .select({ displayName: Profiles.displayName })
      .from(Profiles)
      .where(eq(Profiles.id, auth.profile.id))
      .then(firstOrThrow);
    assert.equal(persisted.displayName, 'Before');
    assert.deepEqual(await readProfileTags(auth.profile.id), [existingTag]);
  });

  test('returns empty tags for a Remote Profile without fetching remote metadata', async () => {
    const remoteInstance = await createRemoteInstance({ domain: 'tagged.remote.example' });
    const remote = await createProfile({ handle: 'tagged-remote', instanceId: remoteInstance.id });
    const hashtag = await db
      .insert(Hashtags)
      .values({ name: `remote_${crypto.randomUUID().replaceAll('-', '_')}`, displayName: 'Remote' })
      .returning()
      .then(firstOrThrow);
    await db.insert(ProfileHashtags).values({
      hashtagId: hashtag.id,
      profileId: remote.id,
    });

    const result = await requestGraphQL<{
      profileByHandle: { tags: Array<{ id: string; name: string }> } | null;
    }>(
      `query RemoteProfileTags($handle: String!) {
        profileByHandle(handle: $handle) { tags { id name } }
      }`,
      { handle: `tagged-remote@${remoteInstance.domain}` },
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.profileByHandle?.tags, []);
  });

  test('returns unordered Profile tags for multiple Profiles', async () => {
    const first = await createProfile({ handle: 'tag-batch-first', instanceId: localInstanceId });
    const second = await createProfile({ handle: 'tag-batch-second', instanceId: localInstanceId });
    const hashtags = await db
      .insert(Hashtags)
      .values([
        {
          name: `batch_first_one_${crypto.randomUUID().replaceAll('-', '_')}`,
          displayName: 'FirstOne',
        },
        {
          name: `batch_first_two_${crypto.randomUUID().replaceAll('-', '_')}`,
          displayName: 'FirstTwo',
        },
        {
          name: `batch_second_one_${crypto.randomUUID().replaceAll('-', '_')}`,
          displayName: 'SecondOne',
        },
      ])
      .returning();
    await db.insert(ProfileHashtags).values([
      { hashtagId: hashtags[1]!.id, profileId: first.id },
      { hashtagId: hashtags[0]!.id, profileId: first.id },
      { hashtagId: hashtags[2]!.id, profileId: second.id },
    ]);

    const result = await requestGraphQL<{
      nodes: Array<{ id: string; tags: Array<{ id: string; name: string }> } | null>;
    }>(
      `query ProfileTags($ids: [ID!]!) {
          nodes(ids: $ids) {
            ... on Profile { id tags { id name } }
          }
        }`,
      {
        ids: [globalId('Profile', first.id), globalId('Profile', second.id)],
      },
    );

    assertNoGraphQLErrors(result);
    assert.equal(result.data?.nodes[0]?.id, globalId('Profile', first.id));
    assert.deepEqual(result.data?.nodes[0]?.tags.map(({ name }) => name).toSorted(), [
      'FirstOne',
      'FirstTwo',
    ]);
    assert.deepEqual(result.data?.nodes[1], {
      id: globalId('Profile', second.id),
      tags: [{ id: globalId('Hashtag', hashtags[2]!.id), name: 'SecondOne' }],
    });
  });

  test('rejects a Member updating a Profile', async () => {
    const auth = await createAuthenticatedSession();
    await db
      .update(AccountProfiles)
      .set({ role: AccountProfileRole.MEMBER })
      .where(
        and(
          eq(AccountProfiles.accountId, auth.account.id),
          eq(AccountProfiles.profileId, auth.profile.id),
        ),
      );

    const result = await requestGraphQL(
      `mutation UpdateMemberProfile {
        updateProfile(input: { displayName: "Member Update" }) {
          profile { id }
        }
      }`,
      {},
      auth.token,
    );

    assertGraphQLErrorCode(result, 'PERMISSION_DENIED');
    assert.equal(result.errors?.[0]?.message, 'Profile owner permission is required');
  });

  test('rejects Profile update without a selected Profile or with a Deactivated selection', async () => {
    const auth = await createAuthenticatedSession();
    const update = () =>
      requestGraphQL(
        `mutation UpdateUnavailableSelectedProfile {
          updateProfile(input: { displayName: "Blocked Update", tags: ["blocked"] }) {
            profile { id }
          }
        }`,
        {},
        auth.token,
      );

    await db
      .update(Sessions)
      .set({ activeProfileId: null })
      .where(eq(Sessions.id, auth.session.id));
    const withoutSelection = await update();
    assertGraphQLErrorCode(withoutSelection, 'PERMISSION_DENIED');

    await db
      .update(Profiles)
      .set({ state: ProfileState.DISABLED })
      .where(eq(Profiles.id, auth.profile.id));
    await db
      .update(Sessions)
      .set({ activeProfileId: auth.profile.id })
      .where(eq(Sessions.id, auth.session.id));
    const deactivated = await update();
    assertGraphQLErrorCode(deactivated, 'PERMISSION_DENIED');

    const persisted = await db
      .select({ displayName: Profiles.displayName })
      .from(Profiles)
      .where(eq(Profiles.id, auth.profile.id))
      .then(firstOrThrow);
    assert.equal(persisted.displayName, auth.profile.displayName);
    assert.deepEqual(await readProfileTags(auth.profile.id), []);
  });

  test('restores an active profile from another local instance in the session context', async () => {
    const auth = await createAuthenticatedSession();
    const otherLocalInstance = await createLocalInstance({ domain: 'other-local.example' });
    const otherLocal = await createProfile({
      handle: 'other-local',
      instanceId: otherLocalInstance.id,
    });
    await db.insert(AccountProfiles).values({
      accountId: auth.account.id,
      profileId: otherLocal.id,
      role: AccountProfileRole.OWNER,
    });
    await db
      .update(Sessions)
      .set({ activeProfileId: otherLocal.id })
      .where(eq(Sessions.id, auth.session.id));

    const result = await requestGraphQL<{
      createPost: {
        post: {
          content: {
            document: unknown;
            bodyText: string;
          } | null;
        };
      };
    }>(
      `mutation CreatePostWithOtherLocalSession($bodyText: String!) {
        createPost(input: { bodyText: $bodyText, visibility: UNLISTED }) {
          post {
            content { document bodyText }
          }
        }
      }`,
      { bodyText: 'first\r\nsecond' },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.createPost.post.content, {
      document: {
        version: 1,
        summary: null,
        body: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'first' },
                { type: 'hard_break' },
                { type: 'text', text: 'second' },
              ],
            },
          ],
        },
      },
      bodyText: 'first\nsecond',
    });
  });

  test('follows an unresponsive remote profile without outbound delivery', async () => {
    const auth = await createAuthenticatedSession();
    const remoteInstance = await createRemoteInstance({ state: InstanceState.UNRESPONSIVE });
    const remote = await createProfile({ handle: 'remote', instanceId: remoteInstance.id });
    await createRemoteActor(remote.id, remoteInstance.domain);

    const result = await requestGraphQL<{
      followProfile: {
        followeeProfile: { followersCount: number; id: string };
        followerProfile: { followingCount: number; id: string };
        result: { __typename: string; id: string };
      };
    }>(
      `mutation FollowRemote($id: ID!) {
        followProfile(input: { id: $id }) {
          followeeProfile { followersCount id }
          followerProfile { followingCount id }
          result { __typename ... on ProfileFollow { id } }
        }
      }`,
      { id: globalId('Profile', remote.id) },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.equal(result.data?.followProfile.followeeProfile.followersCount, 1);
    assert.equal(result.data?.followProfile.followerProfile.followingCount, 1);
    assert.equal(result.data?.followProfile.result.__typename, 'ProfileFollow');
    assert.equal(await countRows(ProfileFollows), 1);
  });

  test('preserves committed GraphQL payloads and DB state for Follow commands', async () => {
    const auth = await createAuthenticatedSession();
    const openInstance = await createRemoteInstance({ domain: 'delivery-open.remote.example' });
    const openRemote = await createProfile({
      handle: 'delivery-open',
      instanceId: openInstance.id,
    });
    await createRemoteActor(openRemote.id, openInstance.domain);
    const requests: Request[] = [];
    const fetchMock = mock.method(
      globalThis,
      'fetch',
      async (input: string | URL | Request, init?: RequestInit) => {
        const request = input instanceof Request ? input : new Request(input, init);
        requests.push(request.clone());
        return new Response(null, { status: 202 });
      },
    );

    try {
      const followed = await requestGraphQL<{
        followProfile: {
          followeeProfile: { followersCount: number; id: string };
          followerProfile: { followingCount: number; id: string };
          result: { __typename: string; id: string };
        };
      }>(
        `mutation FollowRemoteAfterDeliveryFailure($id: ID!) {
          followProfile(input: { id: $id }) {
            followeeProfile { followersCount id }
            followerProfile { followingCount id }
            result { __typename ... on ProfileFollow { id } }
          }
        }`,
        { id: globalId('Profile', openRemote.id) },
        auth.token,
      );
      assertNoGraphQLErrors(followed);
      assert.equal(followed.data?.followProfile.result.__typename, 'ProfileFollow');
      assert.equal(followed.data?.followProfile.followerProfile.followingCount, 1);
      assert.equal(followed.data?.followProfile.followeeProfile.followersCount, 1);
      assert.equal(await countRows(ProfileFollows), 1);
      const unfollowed = await requestGraphQL<{
        unfollowProfile: {
          followeeProfile: { followersCount: number };
          followerProfile: { followingCount: number };
          profileFollowId: string;
        };
      }>(
        `mutation UnfollowRemoteAfterDeliveryFailure($id: ID!) {
          unfollowProfile(input: { id: $id }) {
            followeeProfile { followersCount }
            followerProfile { followingCount }
            profileFollowId
          }
        }`,
        { id: globalId('Profile', openRemote.id) },
        auth.token,
      );
      assertNoGraphQLErrors(unfollowed);
      assert.ok(unfollowed.data?.unfollowProfile.profileFollowId);
      assert.equal(unfollowed.data?.unfollowProfile.followerProfile.followingCount, 0);
      assert.equal(unfollowed.data?.unfollowProfile.followeeProfile.followersCount, 0);
      assert.equal(await countRows(ProfileFollows), 0);
      const approvalInstance = await createRemoteInstance({
        domain: 'delivery-approval.remote.example',
      });
      const approvalRemote = await createProfile({
        followPolicy: ProfileFollowPolicy.APPROVAL_REQUIRED,
        handle: 'delivery-approval',
        instanceId: approvalInstance.id,
      });
      await createRemoteActor(approvalRemote.id, approvalInstance.domain);

      const requested = await requestGraphQL<{
        followProfile: {
          followeeProfile: { followersCount: number };
          followerProfile: { followingCount: number };
          result: { __typename: string; id: string };
        };
      }>(
        `mutation RequestRemoteFollowAfterDeliveryFailure($id: ID!) {
          followProfile(input: { id: $id }) {
            followeeProfile { followersCount }
            followerProfile { followingCount }
            result { __typename ... on ProfileFollowRequest { id } }
          }
        }`,
        { id: globalId('Profile', approvalRemote.id) },
        auth.token,
      );
      assertNoGraphQLErrors(requested);
      assert.equal(requested.data?.followProfile.result.__typename, 'ProfileFollowRequest');
      assert.equal(requested.data?.followProfile.followerProfile.followingCount, 0);
      assert.equal(requested.data?.followProfile.followeeProfile.followersCount, 0);
      assert.equal(await countRows(ProfileFollowRequests), 1);

      const requestId = requested.data!.followProfile.result.id;
      const canceled = await requestGraphQL<{
        cancelProfileFollowRequest: {
          followerProfile: { followingCount: number; id: string };
          profileFollowRequestId: string;
        };
      }>(
        `mutation CancelRemoteFollowAfterDeliveryFailure($id: ID!) {
          cancelProfileFollowRequest(input: { id: $id }) {
            followerProfile { followingCount id }
            profileFollowRequestId
          }
        }`,
        { id: requestId },
        auth.token,
      );
      assertNoGraphQLErrors(canceled);
      assert.deepEqual(canceled.data?.cancelProfileFollowRequest, {
        followerProfile: {
          followingCount: 0,
          id: globalId('Profile', auth.profile.id),
        },
        profileFollowRequestId: requestId,
      });
      assert.equal(await countRows(ProfileFollowRequests), 0);
      assert.equal(requests.length, 0);
    } finally {
      fetchMock.mock.restore();
    }
  });

  test('commits Follow and Undo mutations without direct Fedify delivery', async () => {
    const auth = await createAuthenticatedSession();
    const remoteInstance = await createRemoteInstance();
    const remote = await createProfile({ handle: 'remote', instanceId: remoteInstance.id });
    await createRemoteActor(remote.id, remoteInstance.domain);
    const requests: Request[] = [];
    const fetchMock = mock.method(
      globalThis,
      'fetch',
      async (input: string | URL | Request, init?: RequestInit) => {
        const request = input instanceof Request ? input : new Request(input, init);
        requests.push(request.clone());
        return new Response(null, { status: 202 });
      },
    );

    try {
      const followed = await requestGraphQL(
        `mutation FollowActiveRemote($id: ID!) {
          followProfile(input: { id: $id }) {
            result { __typename ... on ProfileFollow { id } }
          }
        }`,
        { id: globalId('Profile', remote.id) },
        auth.token,
      );
      assertNoGraphQLErrors(followed);

      assert.equal(await countRows(ProfileFollows), 1);

      const unfollowed = await requestGraphQL(
        `mutation UnfollowActiveRemote($id: ID!) {
          unfollowProfile(input: { id: $id }) { profileFollowId }
        }`,
        { id: globalId('Profile', remote.id) },
        auth.token,
      );
      assertNoGraphQLErrors(unfollowed);
      assert.equal(await countRows(ProfileFollows), 0);
    } finally {
      fetchMock.mock.restore();
    }

    assert.equal(requests.length, 0);
  });

  test('commits Follow Request mutations without direct Fedify delivery', async () => {
    const auth = await createAuthenticatedSession();
    const remoteInstance = await createRemoteInstance();
    const remote = await createProfile({
      followPolicy: ProfileFollowPolicy.APPROVAL_REQUIRED,
      handle: 'approval-required',
      instanceId: remoteInstance.id,
    });
    await createRemoteActor(remote.id, remoteInstance.domain);
    const requests: Request[] = [];
    const fetchMock = mock.method(
      globalThis,
      'fetch',
      async (input: string | URL | Request, init?: RequestInit) => {
        const request = input instanceof Request ? input : new Request(input, init);
        requests.push(request.clone());
        return new Response(null, { status: 202 });
      },
    );

    let profileFollowRequest: typeof ProfileFollowRequests.$inferSelect;
    try {
      const follow = () =>
        requestGraphQL<{
          followProfile: {
            followeeProfile: { followersCount: number };
            followerProfile: { followingCount: number };
            result: { __typename: string; id: string };
          };
        }>(
          `mutation FollowApprovalRequiredRemote($id: ID!) {
            followProfile(input: { id: $id }) {
              followeeProfile { followersCount }
              followerProfile { followingCount }
              result { __typename ... on ProfileFollowRequest { id } }
            }
          }`,
          { id: globalId('Profile', remote.id) },
          auth.token,
        );
      const first = await follow();
      const duplicate = await follow();
      assertNoGraphQLErrors(first);
      assertNoGraphQLErrors(duplicate);
      assert.deepEqual(duplicate.data?.followProfile.result, first.data?.followProfile.result);
      assert.equal(first.data?.followProfile.result.__typename, 'ProfileFollowRequest');
      assert.equal(first.data?.followProfile.followeeProfile.followersCount, 0);
      assert.equal(first.data?.followProfile.followerProfile.followingCount, 0);

      profileFollowRequest = await db
        .select()
        .from(ProfileFollowRequests)
        .where(
          and(
            eq(ProfileFollowRequests.followerProfileId, auth.profile.id),
            eq(ProfileFollowRequests.followeeProfileId, remote.id),
          ),
        )
        .limit(1)
        .then(firstOrThrow);

      const canceled = await requestGraphQL(
        `mutation CancelApprovalRequiredRemote($id: ID!) {
          cancelProfileFollowRequest(input: { id: $id }) { profileFollowRequestId }
        }`,
        { id: globalId('ProfileFollowRequest', profileFollowRequest.id) },
        auth.token,
      );
      assertNoGraphQLErrors(canceled);
    } finally {
      fetchMock.mock.restore();
    }

    assert.equal(await countRows(ProfileFollows), 0);
    assert.equal(await countRows(ProfileFollowRequests), 0);
    assert.equal(requests.length, 0);
  });

  test('rejects following a suspended remote profile without creating a relation', async () => {
    const auth = await createAuthenticatedSession();
    const remoteInstance = await createRemoteInstance({ state: InstanceState.SUSPENDED });
    const remote = await createProfile({
      handle: 'suspended-follow',
      instanceId: remoteInstance.id,
    });
    await createRemoteActor(remote.id, remoteInstance.domain);

    const result = await requestGraphQL(
      `mutation FollowSuspendedRemote($id: ID!) {
        followProfile(input: { id: $id }) { result { __typename } }
      }`,
      { id: globalId('Profile', remote.id) },
      auth.token,
    );

    assertGraphQLErrorCode(result, 'NOT_FOUND');
    assert.equal(await countRows(ProfileFollows), 0);
  });

  test('returns a pending union result and approves it into a relationship', async () => {
    const followerAuth = await createAuthenticatedSession();
    const openFolloweeAuth = await createAuthenticatedSession();
    const established = await requestGraphQL<{
      followProfile: { result: { __typename: string; id: string } };
    }>(
      `mutation FollowOpenProfile($id: ID!) {
        followProfile(input: { id: $id }) {
          result {
            __typename
            ... on ProfileFollow { id }
            ... on ProfileFollowRequest { id }
          }
        }
      }`,
      { id: globalId('Profile', openFolloweeAuth.profile.id) },
      followerAuth.token,
    );
    assertNoGraphQLErrors(established);
    assert.equal(established.data?.followProfile.result.__typename, 'ProfileFollow');
    const initialOpenFollowId = established.data!.followProfile.result.id;
    const openPairWorkflowId = `profile-follow-pair:${followerAuth.profile.id}:${openFolloweeAuth.profile.id}`;
    await temporalClient.workflow.getHandle(openPairWorkflowId).result();

    const establishedAgain = await requestGraphQL<{
      followProfile: { result: { __typename: string; id: string } };
    }>(
      `mutation FollowOpenProfileAgain($id: ID!) {
        followProfile(input: { id: $id }) {
          result { __typename ... on ProfileFollow { id } }
        }
      }`,
      { id: globalId('Profile', openFolloweeAuth.profile.id) },
      followerAuth.token,
    );
    assertNoGraphQLErrors(establishedAgain);
    assert.deepEqual(
      establishedAgain.data?.followProfile.result,
      established.data?.followProfile.result,
    );
    await temporalClient.workflow.getHandle(openPairWorkflowId).result();

    const unfollowed = await requestGraphQL<{
      unfollowProfile: { profileFollowId: string };
    }>(
      `mutation UnfollowOpenProfile($id: ID!) {
        unfollowProfile(input: { id: $id }) { profileFollowId }
      }`,
      { id: globalId('Profile', openFolloweeAuth.profile.id) },
      followerAuth.token,
    );
    assertNoGraphQLErrors(unfollowed);
    assert.equal(unfollowed.data?.unfollowProfile.profileFollowId, initialOpenFollowId);
    assert.equal(await countRows(ProfileFollows), 0);
    await temporalClient.workflow
      .getHandle(
        `profile-follow-unfollow:${followerAuth.profile.id}:${openFolloweeAuth.profile.id}:${decodeGlobalId(initialOpenFollowId).id}`,
      )
      .result();

    const refollowed = await requestGraphQL<{
      followProfile: { result: { __typename: string; id: string } };
    }>(
      `mutation RefollowOpenProfile($id: ID!) {
        followProfile(input: { id: $id }) {
          result { __typename ... on ProfileFollow { id } }
        }
      }`,
      { id: globalId('Profile', openFolloweeAuth.profile.id) },
      followerAuth.token,
    );
    assertNoGraphQLErrors(refollowed);
    assert.equal(refollowed.data?.followProfile.result.__typename, 'ProfileFollow');
    assert.notEqual(refollowed.data?.followProfile.result.id, initialOpenFollowId);
    assert.equal(await countRows(ProfileFollows), 1);

    const followeeAuth = await createAuthenticatedSession();
    await db
      .update(Profiles)
      .set({ followPolicy: ProfileFollowPolicy.APPROVAL_REQUIRED })
      .where(eq(Profiles.id, followeeAuth.profile.id));

    const followed = await requestGraphQL<{
      followProfile: {
        followeeProfile: { id: string };
        followerProfile: { id: string };
        result: { __typename: string; id: string };
      };
    }>(
      `mutation RequestFollow($id: ID!) {
        followProfile(input: { id: $id }) {
          followeeProfile { id }
          followerProfile { id }
          result {
            __typename
            ... on ProfileFollow { id }
            ... on ProfileFollowRequest { id }
          }
        }
      }`,
      { id: globalId('Profile', followeeAuth.profile.id) },
      followerAuth.token,
    );
    assertNoGraphQLErrors(followed);
    assert.deepEqual(followed.data?.followProfile, {
      followeeProfile: { id: globalId('Profile', followeeAuth.profile.id) },
      followerProfile: { id: globalId('Profile', followerAuth.profile.id) },
      result: {
        __typename: 'ProfileFollowRequest',
        id: followed.data?.followProfile.result.id,
      },
    });
    assert.equal(await countRows(ProfileFollowRequests), 1);
    assert.equal(await countRows(ProfileFollows), 1);

    const firstRequestId = followed.data!.followProfile.result.id;
    const requestedAgain = await requestGraphQL<{
      followProfile: { result: { __typename: string; id: string } };
    }>(
      `mutation RequestFollowAgain($id: ID!) {
        followProfile(input: { id: $id }) {
          result { __typename ... on ProfileFollowRequest { id } }
        }
      }`,
      { id: globalId('Profile', followeeAuth.profile.id) },
      followerAuth.token,
    );
    assertNoGraphQLErrors(requestedAgain);
    assert.deepEqual(requestedAgain.data?.followProfile.result, {
      __typename: 'ProfileFollowRequest',
      id: firstRequestId,
    });

    const cancelledFirstRequest = await requestGraphQL<{
      cancelProfileFollowRequest: { profileFollowRequestId: string };
    }>(
      `mutation CancelFirstFollowRequest($id: ID!) {
        cancelProfileFollowRequest(input: { id: $id }) { profileFollowRequestId }
      }`,
      { id: firstRequestId },
      followerAuth.token,
    );
    assertNoGraphQLErrors(cancelledFirstRequest);
    assert.deepEqual(cancelledFirstRequest.data?.cancelProfileFollowRequest, {
      profileFollowRequestId: firstRequestId,
    });
    assert.equal(await countRows(ProfileFollowRequests), 0);

    const requestPairWorkflowId = `profile-follow-pair:${followerAuth.profile.id}:${followeeAuth.profile.id}`;
    await temporalClient.workflow.getHandle(requestPairWorkflowId).result();
    const reRequested = await requestGraphQL<{
      followProfile: { result: { __typename: string; id: string } };
    }>(
      `mutation RequestFollowAfterCancel($id: ID!) {
        followProfile(input: { id: $id }) {
          result { __typename ... on ProfileFollowRequest { id } }
        }
      }`,
      { id: globalId('Profile', followeeAuth.profile.id) },
      followerAuth.token,
    );
    assertNoGraphQLErrors(reRequested);
    assert.equal(reRequested.data?.followProfile.result.__typename, 'ProfileFollowRequest');
    const requestId = reRequested.data!.followProfile.result.id;
    assert.notEqual(requestId, firstRequestId);
    assert.equal(await countRows(ProfileFollowRequests), 1);

    const unauthorizedApproval = await requestGraphQL(
      `mutation UnauthorizedApproveFollowRequest($id: ID!) {
        approveProfileFollowRequest(input: { id: $id }) { profileFollowRequestId }
      }`,
      { id: requestId },
      followerAuth.token,
    );
    assertGraphQLErrorCode(unauthorizedApproval, 'NOT_FOUND');

    const approved = await requestGraphQL<{
      approveProfileFollowRequest: {
        followeeProfile: { followersCount: number; id: string };
        followerProfile: { followingCount: number; id: string };
        profileFollow: { id: string };
        profileFollowRequestId: string;
      };
    }>(
      `mutation ApproveFollowRequest($id: ID!) {
        approveProfileFollowRequest(input: { id: $id }) {
          followeeProfile { followersCount id }
          followerProfile { followingCount id }
          profileFollow { id }
          profileFollowRequestId
        }
      }`,
      { id: requestId },
      followeeAuth.token,
    );
    assertNoGraphQLErrors(approved);
    assert.deepEqual(approved.data?.approveProfileFollowRequest, {
      followeeProfile: { followersCount: 1, id: globalId('Profile', followeeAuth.profile.id) },
      followerProfile: { followingCount: 2, id: globalId('Profile', followerAuth.profile.id) },
      profileFollow: { id: approved.data?.approveProfileFollowRequest.profileFollow.id },
      profileFollowRequestId: requestId,
    });
    assert.equal(await countRows(ProfileFollowRequests), 0);
    assert.equal(await countRows(ProfileFollows), 2);
  });

  test('rejects and cancels requests with actor-only payloads', async () => {
    const followerAuth = await createAuthenticatedSession();
    const followeeAuth = await createAuthenticatedSession();
    const rejectedRequest = await db
      .insert(ProfileFollowRequests)
      .values({
        followerProfileId: followerAuth.profile.id,
        followeeProfileId: followeeAuth.profile.id,
      })
      .returning()
      .then(firstOrThrow);
    const rejectedRequestId = globalId('ProfileFollowRequest', rejectedRequest.id);

    const unauthorizedRejection = await requestGraphQL(
      `mutation UnauthorizedRejectFollowRequest($id: ID!) {
        rejectProfileFollowRequest(input: { id: $id }) { profileFollowRequestId }
      }`,
      { id: rejectedRequestId },
      followerAuth.token,
    );
    assertGraphQLErrorCode(unauthorizedRejection, 'NOT_FOUND');
    await db
      .update(Profiles)
      .set({ state: ProfileState.DISABLED })
      .where(eq(Profiles.id, followerAuth.profile.id));

    const rejected = await requestGraphQL<{
      rejectProfileFollowRequest: {
        followeeProfile: { id: string };
        profileFollowRequestId: string;
      };
    }>(
      `mutation RejectFollowRequest($id: ID!) {
        rejectProfileFollowRequest(input: { id: $id }) {
          followeeProfile { id }
          profileFollowRequestId
        }
      }`,
      { id: rejectedRequestId },
      followeeAuth.token,
    );
    assertNoGraphQLErrors(rejected);
    assert.deepEqual(rejected.data?.rejectProfileFollowRequest, {
      followeeProfile: { id: globalId('Profile', followeeAuth.profile.id) },
      profileFollowRequestId: rejectedRequestId,
    });
    const rejectedAgain = await requestGraphQL(
      `mutation RejectFollowRequestAgain($id: ID!) {
        rejectProfileFollowRequest(input: { id: $id }) { profileFollowRequestId }
      }`,
      { id: rejectedRequestId },
      followeeAuth.token,
    );
    assertGraphQLErrorCode(rejectedAgain, 'NOT_FOUND');

    await temporalClient.workflow
      .getHandle(`profile-follow-pair:${followerAuth.profile.id}:${followeeAuth.profile.id}`)
      .result();

    await db
      .update(Profiles)
      .set({ state: ProfileState.ACTIVE })
      .where(eq(Profiles.id, followerAuth.profile.id));

    const cancelledRequest = await db
      .insert(ProfileFollowRequests)
      .values({
        followerProfileId: followerAuth.profile.id,
        followeeProfileId: followeeAuth.profile.id,
      })
      .returning()
      .then(firstOrThrow);
    const cancelledRequestId = globalId('ProfileFollowRequest', cancelledRequest.id);
    const unauthorizedCancellation = await requestGraphQL(
      `mutation UnauthorizedCancelFollowRequest($id: ID!) {
        cancelProfileFollowRequest(input: { id: $id }) { profileFollowRequestId }
      }`,
      { id: cancelledRequestId },
      followeeAuth.token,
    );
    assertGraphQLErrorCode(unauthorizedCancellation, 'NOT_FOUND');
    assert.equal(await countRows(ProfileFollowRequests), 1);

    await db
      .update(Profiles)
      .set({ state: ProfileState.DISABLED })
      .where(eq(Profiles.id, followeeAuth.profile.id));
    const cancelled = await requestGraphQL<{
      cancelProfileFollowRequest: {
        followerProfile: { id: string };
        profileFollowRequestId: string;
      };
    }>(
      `mutation CancelFollowRequest($id: ID!) {
        cancelProfileFollowRequest(input: { id: $id }) {
          followerProfile { id }
          profileFollowRequestId
        }
      }`,
      { id: cancelledRequestId },
      followerAuth.token,
    );
    assertNoGraphQLErrors(cancelled);
    assert.deepEqual(cancelled.data?.cancelProfileFollowRequest, {
      followerProfile: { id: globalId('Profile', followerAuth.profile.id) },
      profileFollowRequestId: cancelledRequestId,
    });
    assert.equal(await countRows(ProfileFollowRequests), 0);
  });

  test('allows unfollowing a visible remote profile without an instance-kind rejection', async () => {
    const auth = await createAuthenticatedSession();
    const remoteInstance = await createRemoteInstance({ state: InstanceState.UNRESPONSIVE });
    const remote = await createProfile({ handle: 'remote', instanceId: remoteInstance.id });
    await createRemoteActor(remote.id, remoteInstance.domain);
    const follow = await db
      .insert(ProfileFollows)
      .values({ followerProfileId: auth.profile.id, followeeProfileId: remote.id })
      .returning()
      .then(firstOrThrow);

    const result = await requestGraphQL<{
      unfollowProfile: {
        followeeProfile: { followersCount: number; id: string; instance: { kind: string } };
        followerProfile: { followingCount: number; id: string };
        profileFollowId: string;
      };
    }>(
      `mutation UnfollowRemote($id: ID!) {
        unfollowProfile(input: { id: $id }) {
          followeeProfile { followersCount id instance { kind } }
          followerProfile { followingCount id }
          profileFollowId
        }
      }`,
      { id: globalId('Profile', remote.id) },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.unfollowProfile, {
      followeeProfile: {
        followersCount: 0,
        id: globalId('Profile', remote.id),
        instance: { kind: 'ACTIVITYPUB' },
      },
      followerProfile: { followingCount: 0, id: globalId('Profile', auth.profile.id) },
      profileFollowId: globalId('ProfileFollow', follow.id),
    });
    assert.equal(await countRows(ProfileFollows), 0);
  });

  test('rejects unfollowing a suspended remote profile without deleting the relationship', async () => {
    const auth = await createAuthenticatedSession();
    const remoteInstance = await createRemoteInstance({ state: InstanceState.SUSPENDED });
    const remote = await createProfile({
      handle: 'suspended-remote',
      instanceId: remoteInstance.id,
    });
    const follow = await db
      .insert(ProfileFollows)
      .values({ followerProfileId: auth.profile.id, followeeProfileId: remote.id })
      .returning()
      .then(firstOrThrow);
    await db.update(Profiles).set({ followingCount: 1 }).where(eq(Profiles.id, auth.profile.id));
    await db.update(Profiles).set({ followersCount: 1 }).where(eq(Profiles.id, remote.id));

    const result = await requestGraphQL(
      `mutation UnfollowSuspendedRemote($id: ID!) {
        unfollowProfile(input: { id: $id }) { profileFollowId }
      }`,
      { id: globalId('Profile', remote.id) },
      auth.token,
    );

    assertGraphQLErrorCode(result, 'NOT_FOUND');
    const preserved = await db
      .select()
      .from(ProfileFollows)
      .where(eq(ProfileFollows.id, follow.id))
      .limit(1)
      .then(firstOrThrow);
    assert.equal(preserved.id, follow.id);
    assert.equal(await countRows(ProfileFollows), 1);

    const [follower, followee] = await Promise.all([
      db
        .select({ followingCount: Profiles.followingCount })
        .from(Profiles)
        .where(eq(Profiles.id, auth.profile.id))
        .limit(1)
        .then(firstOrThrow),
      db
        .select({ followersCount: Profiles.followersCount })
        .from(Profiles)
        .where(eq(Profiles.id, remote.id))
        .limit(1)
        .then(firstOrThrow),
    ]);
    assert.equal(follower.followingCount, 1);
    assert.equal(followee.followersCount, 1);
  });

  test('rejects unfollowing a suspended remote profile without a relationship', async () => {
    const auth = await createAuthenticatedSession();
    const remoteInstance = await createRemoteInstance({ state: InstanceState.SUSPENDED });
    const remote = await createProfile({
      handle: 'suspended-remote',
      instanceId: remoteInstance.id,
    });
    await db.update(Profiles).set({ followingCount: 2 }).where(eq(Profiles.id, auth.profile.id));
    await db.update(Profiles).set({ followersCount: 3 }).where(eq(Profiles.id, remote.id));

    const result = await requestGraphQL(
      `mutation UnfollowSuspendedRemoteWithoutRelationship($id: ID!) {
        unfollowProfile(input: { id: $id }) { profileFollowId }
      }`,
      { id: globalId('Profile', remote.id) },
      auth.token,
    );

    assertGraphQLErrorCode(result, 'NOT_FOUND');
    assert.equal(await countRows(ProfileFollows), 0);

    const [follower, followee] = await Promise.all([
      db
        .select({ followingCount: Profiles.followingCount })
        .from(Profiles)
        .where(eq(Profiles.id, auth.profile.id))
        .limit(1)
        .then(firstOrThrow),
      db
        .select({ followersCount: Profiles.followersCount })
        .from(Profiles)
        .where(eq(Profiles.id, remote.id))
        .limit(1)
        .then(firstOrThrow),
    ]);
    assert.equal(follower.followingCount, 2);
    assert.equal(followee.followersCount, 3);
  });

  test('starts first and additional profiles as Public while preserving saved defaults', async () => {
    const auth = await createAuthenticatedSession({ selectedProfile: false });
    await db.delete(AccountProfiles).where(eq(AccountProfiles.accountId, auth.account.id));
    assert.equal(await countAccountProfileMemberships(auth.account.id), 0);
    let firstProfileId: string | undefined;

    for (const handle of ['first_public', 'additional_public']) {
      const result = await requestGraphQL<{
        createProfile: {
          profile: { id: string; private: { defaultPostVisibility: string } | null };
        } | null;
      }>(
        `mutation CreatePublicDefaultProfile($handle: String!) {
          createProfile(input: { handle: $handle }) {
            profile { id private { defaultPostVisibility } }
          }
        }`,
        { handle },
        auth.token,
      );
      assertNoGraphQLErrors(result);
      assert.equal(result.data?.createProfile?.profile.private?.defaultPostVisibility, 'PUBLIC');
      const created = await db
        .select()
        .from(Profiles)
        .where(and(eq(Profiles.instanceId, localInstanceId), eq(Profiles.handle, handle)))
        .then(firstOrThrow);
      assert.equal(created.defaultPostVisibility, PostVisibility.PUBLIC);
      assert.equal(created.followPolicy, ProfileFollowPolicy.OPEN);
      if (!firstProfileId) {
        firstProfileId = created.id;
        await db
          .update(Profiles)
          .set({ defaultPostVisibility: PostVisibility.FOLLOWERS })
          .where(eq(Profiles.id, firstProfileId));
      }
    }
    assert.equal(await countAccountProfileMemberships(auth.account.id), 2);
    const preserved = await db
      .select({ defaultPostVisibility: Profiles.defaultPostVisibility })
      .from(Profiles)
      .where(eq(Profiles.id, firstProfileId!))
      .then(firstOrThrow);
    assert.equal(preserved.defaultPostVisibility, PostVisibility.FOLLOWERS);
  });

  test('allows creating a local profile when only a remote profile has the same handle', async () => {
    const auth = await createAuthenticatedSession();
    const remoteInstance = await createRemoteInstance();
    await createProfile({ handle: 'alice', instanceId: remoteInstance.id });

    const result = await requestGraphQL<{
      createProfile: {
        profile: {
          id: string;
          instance: { kind: string };
          private: { defaultPostVisibility: string } | null;
        };
      } | null;
    }>(
      `mutation CreateLocalDuplicate($handle: String!) {
        createProfile(input: { handle: $handle }) {
          profile { id instance { kind } private { defaultPostVisibility } }
        }
      }`,
      { handle: 'alice' },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.equal(result.data?.createProfile?.profile.instance.kind, 'LOCAL');
    assert.equal(result.data?.createProfile?.profile.private?.defaultPostVisibility, 'PUBLIC');

    const created = await db
      .select({
        defaultPostVisibility: Profiles.defaultPostVisibility,
        id: Profiles.id,
        instanceId: Profiles.instanceId,
      })
      .from(Profiles)
      .where(and(eq(Profiles.instanceId, localInstanceId), eq(Profiles.normalizedHandle, 'alice')))
      .limit(1)
      .then(firstOrThrow);
    assert.equal(created.instanceId, localInstanceId);
    assert.equal(created.defaultPostVisibility, PostVisibility.PUBLIC);

    const ownership = await db
      .select()
      .from(AccountProfiles)
      .where(eq(AccountProfiles.profileId, created.id))
      .limit(1)
      .then(firstOrThrow);
    assert.equal(ownership.accountId, auth.account.id);
  });

  test('allows former expression handles with local profile ownership', async () => {
    const auth = await createAuthenticatedSession();

    for (const handle of ['porn', 'p_o_r_n', 'p0rn']) {
      const result = await requestGraphQL<{
        createProfile: {
          profile: {
            id: string;
            instance: { kind: string };
            private: { defaultPostVisibility: string } | null;
          };
        } | null;
      }>(
        `mutation CreateFormerExpressionProfile($handle: String!) {
          createProfile(input: { handle: $handle }) {
            profile { id instance { kind } private { defaultPostVisibility } }
          }
        }`,
        { handle },
        auth.token,
      );

      assertNoGraphQLErrors(result);
      const profile = result.data?.createProfile?.profile;
      assert.equal(profile?.instance.kind, 'LOCAL', handle);
      assert.equal(profile?.private?.defaultPostVisibility, 'PUBLIC', handle);

      const created = await db
        .select({
          id: Profiles.id,
          instanceId: Profiles.instanceId,
          normalizedHandle: Profiles.normalizedHandle,
        })
        .from(Profiles)
        .where(
          and(
            eq(Profiles.instanceId, localInstanceId),
            eq(Profiles.normalizedHandle, normalizeHandle(handle)),
          ),
        )
        .limit(1)
        .then(firstOrThrow);
      assert.equal(created.instanceId, localInstanceId, handle);
      assert.equal(created.normalizedHandle, normalizeHandle(handle), handle);

      const ownership = await db
        .select()
        .from(AccountProfiles)
        .where(eq(AccountProfiles.profileId, created.id))
        .limit(1)
        .then(firstOrThrow);
      assert.equal(ownership.accountId, auth.account.id, handle);
    }
  });

  test('rejects reserved handles at the API validation boundary before writing', async () => {
    const auth = await createAuthenticatedSession();
    const profileCountBefore = await countRows(Profiles);
    const handles = ['ap', ' Admin ', 'kosmo_admin'];

    for (const handle of handles) {
      const result = await requestGraphQL(
        `mutation CreateRejectedProfile($handle: String!) {
          createProfile(input: { handle: $handle }) { profile { id } }
        }`,
        { handle },
        auth.token,
      );

      assert.equal(result.data, null, JSON.stringify(result));
      assert.equal(
        result.errors?.[0]?.extensions?.code,
        'VALIDATION',
        JSON.stringify(result.errors),
      );
      assert.equal(result.errors?.[0]?.extensions?.field, 'handle', JSON.stringify(result.errors));
      assert.deepEqual(result.errors?.[0]?.extensions, {
        code: 'VALIDATION',
        field: 'handle',
      });
      assert.equal(result.errors?.[0]?.message, profileHandlePolicyErrorMessage, handle);
      assert.equal(result.errors?.[0]?.message.includes(handle.trim()), false, handle);
    }

    assert.equal(await countRows(Profiles), profileCountBefore);
  });

  test('allows valid handles that only contain reserved substrings', async () => {
    const auth = await createAuthenticatedSession();

    for (const handle of ['supporter', 'administrator_dev', 'class', 'analysis']) {
      const result = await requestGraphQL<{
        createProfile: { profile: { id: string } };
      }>(
        `mutation CreateAllowedProfile($handle: String!) {
          createProfile(input: { handle: $handle }) { profile { id } }
        }`,
        { handle },
        auth.token,
      );

      assertNoGraphQLErrors(result);
      assert.ok(result.data?.createProfile.profile.id);
    }
  });

  test('preserves the existing local duplicate conflict after policy validation', async () => {
    const auth = await createAuthenticatedSession();
    await createProfile({ handle: 'alice', instanceId: localInstanceId });
    const profileCountBefore = await countRows(Profiles);

    const result = await requestGraphQL(
      `mutation CreateDuplicateProfile($handle: String!) {
        createProfile(input: { handle: $handle }) { profile { id } }
      }`,
      { handle: 'alice' },
      auth.token,
    );

    assert.equal(result.data, null, JSON.stringify(result));
    assert.equal(result.errors?.[0]?.extensions?.code, 'CONFLICT', JSON.stringify(result.errors));
    assert.equal(result.errors?.[0]?.extensions?.field, 'handle', JSON.stringify(result.errors));
    assert.equal(await countRows(Profiles), profileCountBefore);
  });

  test('limits Profile creation to 10 current Owner memberships per Account', async () => {
    const auth = await createAuthenticatedSession();
    for (let index = 0; index < 7; index += 1) {
      await createOwnerMembershipProfile(auth.account.id);
    }
    await createOwnerMembershipProfile(auth.account.id, ProfileState.SUSPENDED);

    const memberProfile = await createProfile({
      handle: `member${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`,
      instanceId: localInstanceId,
    });
    await db.insert(AccountProfiles).values({
      accountId: auth.account.id,
      profileId: memberProfile.id,
      role: AccountProfileRole.MEMBER,
    });

    const otherAccount = await createAuthenticatedSession();
    for (let index = 0; index < 9; index += 1) {
      await createOwnerMembershipProfile(otherAccount.account.id);
    }

    const createProfileMutation = `mutation CreateProfileAtLimit($handle: String!) {
      createProfile(input: { handle: $handle }) { profile { id } }
    }`;
    const first = await requestGraphQL<{ createProfile: { profile: { id: string } } }>(
      createProfileMutation,
      { handle: `quota${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}` },
      auth.token,
    );

    assertNoGraphQLErrors(first);
    assert.ok(first.data?.createProfile.profile.id);

    const profileCountBeforeRejectedCreate = await countRows(Profiles);
    const membershipCountBeforeRejectedCreate = await countAccountProfileMemberships(
      auth.account.id,
    );
    const second = await requestGraphQL(
      createProfileMutation,
      { handle: `quota${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}` },
      auth.token,
    );

    assertGraphQLErrorCode(second, 'PROFILE_LIMIT_EXCEEDED');
    assert.equal(await countRows(Profiles), profileCountBeforeRejectedCreate);
    assert.equal(
      await countAccountProfileMemberships(auth.account.id),
      membershipCountBeforeRejectedCreate,
    );
  });

  test('deleting an Owner Profile frees a Profile creation slot', async () => {
    const auth = await createAuthenticatedSession();
    for (let index = 0; index < 9; index += 1) {
      await createOwnerMembershipProfile(auth.account.id);
    }

    const deleted = await requestGraphQL<{ deleteProfile: { success: boolean } }>(
      `mutation DeleteProfileForQuota($id: ID!) {
        deleteProfile(input: { id: $id }) { success }
      }`,
      { id: globalId('Profile', auth.profile.id) },
      auth.token,
    );

    assertNoGraphQLErrors(deleted);
    assert.equal(deleted.data?.deleteProfile.success, true);
    const disabledProfile = await db
      .select({ state: Profiles.state })
      .from(Profiles)
      .where(eq(Profiles.id, auth.profile.id))
      .then(firstOrThrow);
    assert.equal(disabledProfile.state, ProfileState.DISABLED);

    const created = await requestGraphQL<{ createProfile: { profile: { id: string } } }>(
      `mutation CreateProfileAfterDelete($handle: String!) {
        createProfile(input: { handle: $handle }) { profile { id } }
      }`,
      { handle: `quota${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}` },
      auth.token,
    );

    assertNoGraphQLErrors(created);
    assert.ok(created.data?.createProfile.profile.id);
  });

  test('rejects new Profile creation for an Account already over the limit without side effects', async () => {
    const auth = await createAuthenticatedSession();
    for (let index = 0; index < 10; index += 1) {
      await createOwnerMembershipProfile(auth.account.id);
    }

    const profileCountBefore = await countRows(Profiles);
    const membershipCountBefore = await countAccountProfileMemberships(auth.account.id);
    const result = await requestGraphQL(
      `mutation CreateProfileOverLimit($handle: String!) {
        createProfile(input: { handle: $handle }) { profile { id } }
      }`,
      { handle: `quota${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}` },
      auth.token,
    );

    assertGraphQLErrorCode(result, 'PROFILE_LIMIT_EXCEEDED');
    assert.equal(await countRows(Profiles), profileCountBefore);
    assert.equal(await countAccountProfileMemberships(auth.account.id), membershipCountBefore);
  });

  test('keeps concurrent Profile creation requests within the Account limit', async () => {
    const auth = await createAuthenticatedSession();
    for (let index = 0; index < 8; index += 1) {
      await createOwnerMembershipProfile(auth.account.id);
    }

    const profileCountBefore = await countRows(Profiles);
    const membershipCountBefore = await countAccountProfileMemberships(auth.account.id);
    const createProfileMutation = `mutation CreateProfileConcurrently($handle: String!) {
      createProfile(input: { handle: $handle }) { profile { id } }
    }`;
    const results = await Promise.all(
      ['first', 'second'].map((suffix) =>
        requestGraphQL(
          createProfileMutation,
          { handle: `quota${suffix}${crypto.randomUUID().replaceAll('-', '').slice(0, 6)}` },
          auth.token,
        ),
      ),
    );

    assert.equal(
      results.filter((result) => !result.errors?.length).length,
      1,
      JSON.stringify(results),
    );
    assert.deepEqual(
      results.flatMap((result) => result.errors?.map((error) => error.extensions?.code) ?? []),
      ['PROFILE_LIMIT_EXCEEDED'],
      JSON.stringify(results),
    );
    assert.equal(await countRows(Profiles), profileCountBefore + 1);
    assert.equal(await countAccountProfileMemberships(auth.account.id), membershipCountBefore + 1);
  });

  test('reads a materialized remote Post and its history without the ActivityPub mapping or network', async () => {
    const auth = await createAuthenticatedSession();
    const author = await createStoredActivityPubAuthor({
      domain: 'materialized.example',
      handle: 'materialized',
    });
    const publishedAt = Temporal.Instant.from('2026-07-15T12:00:00Z');
    const receivedAt = Temporal.Instant.from('2026-07-16T00:00:00Z');
    const publishedAtGraphQL = publishedAt.toString({ smallestUnit: 'millisecond' });
    const receivedAtGraphQL = receivedAt.toString({ smallestUnit: 'millisecond' });
    const materialized = await materializeRemotePost({
      actorUri: author.actorUri,
      content: '<p>Hello from ActivityPub</p>',
      objectUri: 'https://materialized.example/notes/1',
      publishedAt,
      receivedAt,
      summary: '<p>Content warning</p>',
      visibility: PostVisibility.PUBLIC,
    });
    const historicalCreatedAt = receivedAt.subtract({ hours: 1 });
    const historical = await db
      .insert(PostContents)
      .values({
        createdAt: historicalCreatedAt,
        document: postContentDocumentFromText('Historical content'),
        postId: materialized.post.id,
      })
      .returning()
      .then(firstOrThrow);
    await db.insert(ProfileFollows).values({
      followerProfileId: auth.profile.id,
      followeeProfileId: author.profile.id,
    });

    const variables = {
      nodeIds: [
        globalId('Post', materialized.post.id),
        globalId('PostContent', materialized.content.id),
        globalId('PostContent', historical.id),
      ],
      profileId: globalId('Profile', author.profile.id),
    };
    const beforeMappingRemoval = await requestRemotePostRead({
      ...variables,
      first: 10,
      token: auth.token,
    });

    assertNoGraphQLErrors(beforeMappingRemoval);
    assert.deepEqual(beforeMappingRemoval.data?.nodes, [
      {
        __typename: 'Post',
        content: {
          bodyText: 'Hello from ActivityPub',
          contentWarning: 'Content warning',
          createdAt: receivedAtGraphQL,
          document: materialized.content.document,
          id: globalId('PostContent', materialized.content.id),
        },
        createdAt: publishedAtGraphQL,
        id: globalId('Post', materialized.post.id),
        visibility: 'PUBLIC',
      },
      {
        __typename: 'PostContent',
        bodyText: 'Hello from ActivityPub',
        contentWarning: 'Content warning',
        createdAt: receivedAtGraphQL,
        document: materialized.content.document,
        id: globalId('PostContent', materialized.content.id),
      },
      {
        __typename: 'PostContent',
        bodyText: 'Historical content',
        contentWarning: null,
        createdAt: historicalCreatedAt.toString({ smallestUnit: 'millisecond' }),
        document: historical.document,
        id: globalId('PostContent', historical.id),
      },
    ]);
    assert.deepEqual(connectionIds(beforeMappingRemoval.data?.profile?.posts), [
      globalId('Post', materialized.post.id),
    ]);
    assert.deepEqual(connectionIds(beforeMappingRemoval.data?.homeTimeline), [
      globalId('Post', materialized.post.id),
    ]);

    await db.delete(ActivityPubPosts).where(eq(ActivityPubPosts.id, materialized.mapping.id));
    const fetchMock = mock.method(globalThis, 'fetch', async () => {
      throw new Error('GraphQL remote Post reads must not use the network');
    });
    try {
      const afterMappingRemoval = await requestRemotePostRead({
        ...variables,
        first: 10,
        token: auth.token,
      });

      assertNoGraphQLErrors(afterMappingRemoval);
      assert.deepEqual(afterMappingRemoval.data, beforeMappingRemoval.data);
      assert.equal(fetchMock.mock.calls.length, 0);
    } finally {
      fetchMock.mock.restore();
    }
  });

  test('hides an inbound-deleted remote Post and its content through DB-only GraphQL reads', async () => {
    const auth = await createAuthenticatedSession();
    const author = await createStoredActivityPubAuthor({
      domain: 'deleted.example',
      handle: 'deleted-author',
    });
    const objectUri = 'https://deleted.example/notes/1';
    const materialized = await materializeRemotePost({
      actorUri: author.actorUri,
      content: '<p>Delete me</p>',
      objectUri,
      visibility: PostVisibility.PUBLIC,
    });
    const historical = await db
      .insert(PostContents)
      .values({
        document: postContentDocumentFromText('Historical deleted content'),
        postId: materialized.post.id,
      })
      .returning()
      .then(firstOrThrow);
    await db.insert(ProfileFollows).values({
      followerProfileId: auth.profile.id,
      followeeProfileId: author.profile.id,
    });

    const fetchMock = mock.method(globalThis, 'fetch', async () => {
      throw new Error('Inbound Delete and GraphQL reads must not use the network');
    });
    try {
      await handleInboundDelete(
        { documentLoader: fetchMock } as unknown as Parameters<typeof handleInboundDelete>[0],
        new Delete({ actor: new URL(author.actorUri), object: new URL(objectUri) }),
      );

      const result = await requestRemotePostRead({
        first: 10,
        nodeIds: [
          globalId('Post', materialized.post.id),
          globalId('PostContent', materialized.content.id),
          globalId('PostContent', historical.id),
        ],
        profileId: globalId('Profile', author.profile.id),
        token: auth.token,
      });

      assertNoGraphQLErrors(result);
      assert.deepEqual(result.data?.nodes, [null, null, null]);
      assert.deepEqual(connectionIds(result.data?.profile?.posts), []);
      assert.deepEqual(connectionIds(result.data?.homeTimeline), []);
      assert.equal(fetchMock.mock.calls.length, 0);
    } finally {
      fetchMock.mock.restore();
    }

    const storedPost = await db
      .select()
      .from(Posts)
      .where(eq(Posts.id, materialized.post.id))
      .then(firstOrThrow);
    assert.equal(storedPost.state, PostState.DELETED);
    assert.equal(storedPost.currentContentId, materialized.content.id);
    assert.equal(
      await db
        .select()
        .from(ActivityPubPosts)
        .where(eq(ActivityPubPosts.id, materialized.mapping.id))
        .then((rows) => rows.length),
      1,
    );
    assert.equal(
      await db
        .select()
        .from(PostContents)
        .where(eq(PostContents.postId, materialized.post.id))
        .then((rows) => rows.length),
      2,
    );
  });

  test('reads an inbound materialized remote Reply through the existing Post relation', async () => {
    const auth = await createAuthenticatedSession();
    const author = await createStoredActivityPubAuthor({
      domain: 'reply-materialized.example',
      handle: 'reply-author',
    });
    const parentUri = 'https://reply-materialized.example/notes/parent';
    const replyUri = 'https://reply-materialized.example/notes/reply';
    const parent = await materializeRemotePost({
      actorUri: author.actorUri,
      objectUri: parentUri,
      visibility: PostVisibility.PUBLIC,
    });
    const reply = await materializeRemotePost({
      actorUri: author.actorUri,
      content: '<p>Remote reply</p>',
      objectUri: replyUri,
      replyTarget: parentUri,
      visibility: PostVisibility.PUBLIC,
    });

    const result = await requestGraphQL<{
      node: {
        __typename: 'Post';
        content: { bodyText: string };
        id: string;
        replyParent: { id: string } | null;
      } | null;
    }>(
      `query RemoteReply($id: ID!) {
        node(id: $id) {
          __typename
          ... on Post {
            id
            content { bodyText }
            replyParent { id }
          }
        }
      }`,
      { id: globalId('Post', reply.post.id) },
      auth.token,
    );

    assertNoGraphQLErrors(result);
    assert.deepEqual(result.data?.node, {
      __typename: 'Post',
      content: { bodyText: 'Remote reply' },
      id: globalId('Post', reply.post.id),
      replyParent: { id: globalId('Post', parent.post.id) },
    });
  });

  test('applies the existing parent authorization matrix to materialized remote Posts', async () => {
    const auth = await createAuthenticatedSession();
    const author = await createStoredActivityPubAuthor({
      domain: 'authorization.example',
      handle: 'authorization',
    });
    const publicPost = await materializeRemotePost({
      actorUri: author.actorUri,
      objectUri: 'https://authorization.example/notes/public',
      visibility: PostVisibility.PUBLIC,
    });
    const unlistedPost = await materializeRemotePost({
      actorUri: author.actorUri,
      objectUri: 'https://authorization.example/notes/unlisted',
      visibility: PostVisibility.UNLISTED,
    });
    const historical = await db
      .insert(PostContents)
      .values({
        document: postContentDocumentFromText('Historical authorization content'),
        postId: publicPost.post.id,
      })
      .returning()
      .then(firstOrThrow);
    await db.insert(ProfileFollows).values({
      followerProfileId: auth.profile.id,
      followeeProfileId: author.profile.id,
    });

    const nodeIds = [
      globalId('Post', publicPost.post.id),
      globalId('PostContent', publicPost.content.id),
      globalId('PostContent', historical.id),
      globalId('Post', unlistedPost.post.id),
      globalId('PostContent', unlistedPost.content.id),
    ];
    const read = () =>
      requestRemotePostRead({
        first: 10,
        nodeIds,
        profileId: globalId('Profile', author.profile.id),
        token: auth.token,
      });

    for (const instanceState of [InstanceState.ACTIVE, InstanceState.UNRESPONSIVE]) {
      await db
        .update(Instances)
        .set({ state: instanceState })
        .where(eq(Instances.id, author.instance.id));
      const allowed = await read();
      assertNoGraphQLErrors(allowed);
      assert.deepEqual(
        allowed.data?.nodes.map((node) => node?.__typename),
        ['Post', 'PostContent', 'PostContent', 'Post', 'PostContent'],
      );
      assert.deepEqual(
        new Set(connectionIds(allowed.data?.profile?.posts)),
        new Set([globalId('Post', publicPost.post.id), globalId('Post', unlistedPost.post.id)]),
      );
      assert.deepEqual(
        new Set(connectionIds(allowed.data?.homeTimeline)),
        new Set([globalId('Post', publicPost.post.id), globalId('Post', unlistedPost.post.id)]),
      );
    }

    await db
      .update(Instances)
      .set({ state: InstanceState.SUSPENDED })
      .where(eq(Instances.id, author.instance.id));
    assertRemotePostReadDenied(await read(), nodeIds.length, 'empty');

    await db
      .update(Instances)
      .set({ state: InstanceState.ACTIVE })
      .where(eq(Instances.id, author.instance.id));
    await db
      .update(Profiles)
      .set({ state: ProfileState.DISABLED })
      .where(eq(Profiles.id, author.profile.id));
    assertRemotePostReadDenied(await read(), nodeIds.length, 'null');

    await db
      .update(Profiles)
      .set({ state: ProfileState.ACTIVE })
      .where(eq(Profiles.id, author.profile.id));
    await db
      .update(Posts)
      .set({ state: PostState.DELETED })
      .where(eq(Posts.profileId, author.profile.id));
    assertRemotePostReadDenied(await read(), nodeIds.length, 'empty');
  });

  test('enforces Followers Only access for Node, Profile posts, and Home timeline', async () => {
    const author = await createAuthenticatedSession();
    const acceptedViewer = await createAuthenticatedSession();
    const nonFollower = await createAuthenticatedSession();
    const pendingViewer = await createAuthenticatedSession();
    const rejectedViewer = await createAuthenticatedSession();
    const reverseViewer = await createAuthenticatedSession();
    const post = await createContentfulPost({
      profileId: author.profile.id,
      visibility: PostVisibility.FOLLOWERS,
    });
    const postId = globalId('Post', post.id);
    assert.ok(post.currentContentId);
    const contentId = globalId('PostContent', post.currentContentId);
    const profileId = globalId('Profile', author.profile.id);

    await db.insert(ProfileFollows).values({
      followerProfileId: acceptedViewer.profile.id,
      followeeProfileId: author.profile.id,
    });
    await db.insert(ProfileFollowRequests).values({
      followerProfileId: pendingViewer.profile.id,
      followeeProfileId: author.profile.id,
    });
    const rejectedRequest = await db
      .insert(ProfileFollowRequests)
      .values({
        followerProfileId: rejectedViewer.profile.id,
        followeeProfileId: author.profile.id,
      })
      .returning()
      .then(firstOrThrow);
    await db.delete(ProfileFollowRequests).where(eq(ProfileFollowRequests.id, rejectedRequest.id));
    await db.insert(ProfileFollows).values({
      followerProfileId: author.profile.id,
      followeeProfileId: reverseViewer.profile.id,
    });

    const read = (token: string) =>
      requestRemotePostRead({
        first: 10,
        nodeIds: [postId, contentId],
        profileId,
        token,
      });

    const accepted = await read(acceptedViewer.token);
    assertNoGraphQLErrors(accepted);
    assert.deepEqual(
      accepted.data?.nodes.map((node) => node?.id ?? null),
      [postId, contentId],
    );
    assert.deepEqual(connectionIds(accepted.data?.profile?.posts), [postId]);
    assert.deepEqual(connectionIds(accepted.data?.homeTimeline), [postId]);

    const authorRead = await read(author.token);
    assertNoGraphQLErrors(authorRead);
    assert.deepEqual(
      authorRead.data?.nodes.map((node) => node?.id ?? null),
      [postId, contentId],
    );
    assert.deepEqual(connectionIds(authorRead.data?.profile?.posts), [postId]);
    assert.deepEqual(connectionIds(authorRead.data?.homeTimeline), [postId]);

    for (const token of [
      nonFollower.token,
      pendingViewer.token,
      rejectedViewer.token,
      reverseViewer.token,
    ]) {
      const denied = await read(token);
      assertNoGraphQLErrors(denied);
      assert.deepEqual(
        denied.data?.nodes.map((node) => node?.id ?? null),
        [null, null],
      );
      assert.deepEqual(connectionIds(denied.data?.profile?.posts), []);
      assert.deepEqual(connectionIds(denied.data?.homeTimeline), []);
    }

    await db
      .delete(ProfileFollows)
      .where(
        and(
          eq(ProfileFollows.followerProfileId, acceptedViewer.profile.id),
          eq(ProfileFollows.followeeProfileId, author.profile.id),
        ),
      );
    const unfollowed = await read(acceptedViewer.token);
    assertNoGraphQLErrors(unfollowed);
    assert.deepEqual(
      unfollowed.data?.nodes.map((node) => node?.id ?? null),
      [null, null],
    );
    assert.deepEqual(connectionIds(unfollowed.data?.profile?.posts), []);
    assert.deepEqual(connectionIds(unfollowed.data?.homeTimeline), []);

    await db.insert(ProfileFollows).values({
      followerProfileId: acceptedViewer.profile.id,
      followeeProfileId: author.profile.id,
    });
    await db
      .update(Profiles)
      .set({ state: ProfileState.SUSPENDED })
      .where(eq(Profiles.id, author.profile.id));
    const suspended = await read(acceptedViewer.token);
    assertNoGraphQLErrors(suspended);
    assert.deepEqual(
      suspended.data?.nodes.map((node) => node?.id ?? null),
      [null, null],
    );
    assert.deepEqual(suspended.data?.profile, { posts: null });
    assert.deepEqual(connectionIds(suspended.data?.homeTimeline), []);
  });

  test('orders and paginates materialized followee Posts while excluding a non-followee', async () => {
    const auth = await createAuthenticatedSession();
    const followee = await createStoredActivityPubAuthor({
      domain: 'followee.example',
      handle: 'followee',
    });
    const nonFollowee = await createStoredActivityPubAuthor({
      domain: 'non-followee.example',
      handle: 'non-followee',
    });
    const followeePosts = await Promise.all(
      ['one', 'two', 'three'].map((suffix) =>
        materializeRemotePost({
          actorUri: followee.actorUri,
          objectUri: `https://followee.example/notes/${suffix}`,
          visibility: PostVisibility.PUBLIC,
        }),
      ),
    );
    const excluded = await materializeRemotePost({
      actorUri: nonFollowee.actorUri,
      objectUri: 'https://non-followee.example/notes/excluded',
      visibility: PostVisibility.PUBLIC,
    });
    await db.insert(ProfileFollows).values({
      followerProfileId: auth.profile.id,
      followeeProfileId: followee.profile.id,
    });

    const expectedIds = followeePosts
      .map(({ post }) => post.id)
      .toSorted((left, right) => (left < right ? 1 : left > right ? -1 : 0))
      .map((id) => globalId('Post', id));
    const firstPage = await requestRemotePostRead({
      first: 2,
      nodeIds: [],
      profileId: globalId('Profile', followee.profile.id),
      token: auth.token,
    });

    assertNoGraphQLErrors(firstPage);
    assert.deepEqual(connectionIds(firstPage.data?.profile?.posts), expectedIds.slice(0, 2));
    assert.deepEqual(connectionIds(firstPage.data?.homeTimeline), expectedIds.slice(0, 2));
    assert.equal(firstPage.data?.profile?.posts!.pageInfo.hasNextPage, true);
    assert.equal(firstPage.data?.homeTimeline?.pageInfo.hasNextPage, true);
    assert.ok(firstPage.data?.profile?.posts!.pageInfo.endCursor);

    const secondPage = await requestRemotePostRead({
      after: firstPage.data?.profile?.posts!.pageInfo.endCursor,
      first: 2,
      nodeIds: [],
      profileId: globalId('Profile', followee.profile.id),
      token: auth.token,
    });
    assertNoGraphQLErrors(secondPage);
    assert.deepEqual(connectionIds(secondPage.data?.profile?.posts), expectedIds.slice(2));
    assert.deepEqual(connectionIds(secondPage.data?.homeTimeline), expectedIds.slice(2));
    assert.equal(secondPage.data?.profile?.posts!.pageInfo.hasNextPage, false);
    assert.equal(secondPage.data?.homeTimeline?.pageInfo.hasNextPage, false);
    assert.equal(
      [
        ...connectionIds(firstPage.data?.homeTimeline),
        ...connectionIds(secondPage.data?.homeTimeline),
      ].includes(globalId('Post', excluded.post.id)),
      false,
    );
  });

  test('returns empty public Local pages while Home and Post creation remain protected', async () => {
    const withoutProfile = await createAuthenticatedSession({ selectedProfile: false });

    for (const token of [undefined, withoutProfile.token]) {
      const result = await requestGraphQL<{
        homeTimeline: null;
        localTimeline: RemotePostConnection;
      }>(
        `query EmptyPublicLocalTimeline {
          homeTimeline(first: 1) { edges { node { id } } }
          localTimeline(first: 1) {
            edges { cursor node { id } }
            pageInfo { endCursor hasNextPage hasPreviousPage }
          }
        }`,
        {},
        token,
      );

      assertNoGraphQLErrors(result);
      assert.equal(result.data?.homeTimeline, null);
      assert.deepEqual(result.data?.localTimeline, {
        edges: [],
        pageInfo: { endCursor: '', hasNextPage: false, hasPreviousPage: false },
      });

      const denied = await requestGraphQL(
        `mutation PublicLocalCannotCreatePost {
          createPost(input: { bodyText: "unauthorized post", visibility: PUBLIC }) {
            post { id }
          }
        }`,
        {},
        token,
      );

      assertGraphQLErrorCode(denied, 'PERMISSION_DENIED');
      assert.equal(await db.$count(Posts), 0);
      assert.equal(await db.$count(PostContents), 0);
    }
  });

  test('excludes pinned public Local candidates before pagination for every viewer', async () => {
    const auth = await createAuthenticatedSession();
    const withoutProfile = await createAuthenticatedSession({ selectedProfile: false });
    const localAuthor = await createProfile({
      handle: 'local-author',
      instanceId: localInstanceId,
    });
    const suspendedLocalAuthor = await createProfile({
      handle: 'suspended-local-author',
      instanceId: localInstanceId,
      state: ProfileState.SUSPENDED,
    });
    const disabledLocalAuthor = await createProfile({
      handle: 'disabled-local-author',
      instanceId: localInstanceId,
      state: ProfileState.DISABLED,
    });
    const otherLocalInstance = await createLocalInstance({ domain: 'other-local.example' });
    const otherLocalAuthor = await createProfile({
      handle: 'other-local-author',
      instanceId: otherLocalInstance.id,
    });
    const remoteAuthor = await createStoredActivityPubAuthor({
      domain: 'local-timeline-remote.example',
      handle: 'remote-author',
    });
    const configuredRemotePinAuthor = await createStoredActivityPubAuthor({
      domain: 'local-timeline-pinned-remote.example',
      handle: 'pinned-remote-author',
      instanceId: configuredLocalTimelineInstanceId,
    });
    const source = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000800',
      profileId: remoteAuthor.profile.id,
    });
    const repostSource = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000805',
      profileId: remoteAuthor.profile.id,
    });
    const parent = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000810',
      profileId: remoteAuthor.profile.id,
    });

    const remotePinned = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000990',
      profileId: configuredRemotePinAuthor.profile.id,
    });
    await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000980',
      profileId: otherLocalAuthor.id,
    });
    await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000970',
      profileId: localAuthor.id,
      visibility: PostVisibility.UNLISTED,
    });
    await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000975',
      profileId: auth.profile.id,
      visibility: PostVisibility.FOLLOWERS,
    });
    await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000965',
      profileId: auth.profile.id,
      visibility: PostVisibility.DIRECT,
    });
    await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000945',
      profileId: disabledLocalAuthor.id,
    });
    await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000960',
      profileId: localAuthor.id,
      replyParentId: parent.id,
    });
    await createRepost({
      id: '019f8ed1-0000-7000-8000-000000000950',
      profileId: localAuthor.id,
      repostSourceId: repostSource.id,
    });
    await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000940',
      profileId: suspendedLocalAuthor.id,
    });
    const deleted = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000930',
      profileId: localAuthor.id,
    });
    await db.update(Posts).set({ state: PostState.DELETED }).where(eq(Posts.id, deleted.id));

    const ordinary = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000920',
      profileId: auth.profile.id,
    });
    const quote = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000910',
      profileId: localAuthor.id,
      repostSourceId: source.id,
    });
    const older = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000900',
      profileId: auth.profile.id,
    });

    const pinned = await requestGraphQL<{ pinProfilePost: { changed: boolean } }>(
      `mutation PinLocalTimelinePost($input: PinProfilePostInput!) {
        pinProfilePost(input: $input) { changed }
      }`,
      { input: { postId: globalId('Post', ordinary.id) } },
      auth.token,
    );
    assertNoGraphQLErrors(pinned);
    assert.equal(pinned.data?.pinProfilePost.changed, true);

    const remoteWasEligible = await requestGraphQL<{ localTimeline: RemotePostConnection }>(
      `query UnpinnedRemoteFeaturedPost {
        localTimeline(first: 1) { edges { node { id } } }
      }`,
      {},
    );
    assertNoGraphQLErrors(remoteWasEligible);
    assert.deepEqual(connectionIds(remoteWasEligible.data?.localTimeline), [
      globalId('Post', remotePinned.id),
    ]);

    await db.insert(ProfilePinnedPosts).values({
      orderKey: generateProfilePinKey(null, null),
      profileId: configuredRemotePinAuthor.profile.id,
      postId: remotePinned.id,
    });

    for (const token of [undefined, withoutProfile.token, auth.token]) {
      const read = (variables: {
        first?: number;
        after?: string | null;
        last?: number;
        before?: string | null;
      }) =>
        requestGraphQL<{ localTimeline: RemotePostConnection }>(
          `query PublicLocalTimeline($first: Int, $after: String, $last: Int, $before: String) {
            localTimeline(first: $first, after: $after, last: $last, before: $before) {
              edges { cursor node { id } }
              pageInfo { endCursor hasNextPage hasPreviousPage }
            }
          }`,
          variables,
          token,
        );

      const firstPage = await read({ first: 1 });
      assertNoGraphQLErrors(firstPage);
      assert.deepEqual(connectionIds(firstPage.data?.localTimeline), [globalId('Post', quote.id)]);
      assert.equal(firstPage.data?.localTimeline.pageInfo.hasNextPage, true);

      const secondPage = await read({
        first: 1,
        after: firstPage.data?.localTimeline.pageInfo.endCursor,
      });
      assertNoGraphQLErrors(secondPage);
      assert.deepEqual(connectionIds(secondPage.data?.localTimeline), [globalId('Post', older.id)]);
      assert.equal(secondPage.data?.localTimeline.pageInfo.hasNextPage, false);

      const exhausted = await read({
        first: 1,
        after: secondPage.data?.localTimeline.pageInfo.endCursor,
      });
      assertNoGraphQLErrors(exhausted);
      assert.deepEqual(connectionIds(exhausted.data?.localTimeline), []);
      assert.equal(exhausted.data?.localTimeline.pageInfo.hasNextPage, false);

      const backward = await read({
        last: 1,
        before: secondPage.data?.localTimeline.pageInfo.endCursor,
      });
      assertNoGraphQLErrors(backward);
      assert.deepEqual(connectionIds(backward.data?.localTimeline), [globalId('Post', quote.id)]);
      assert.equal(backward.data?.localTimeline.pageInfo.hasPreviousPage, false);
    }

    const unpinned = await requestGraphQL<{ unpinProfilePost: { changed: boolean } }>(
      `mutation UnpinLocalTimelinePost($input: UnpinProfilePostInput!) {
        unpinProfilePost(input: $input) { changed }
      }`,
      { input: { postId: globalId('Post', ordinary.id) } },
      auth.token,
    );
    assertNoGraphQLErrors(unpinned);
    assert.equal(unpinned.data?.unpinProfilePost.changed, true);

    const restored = await requestGraphQL<{ localTimeline: RemotePostConnection }>(
      `query LocalTimelineAfterUnpin {
        localTimeline(first: 1) { edges { node { id } } }
      }`,
      {},
      auth.token,
    );
    assertNoGraphQLErrors(restored);
    assert.deepEqual(connectionIds(restored.data?.localTimeline), [globalId('Post', ordinary.id)]);
  });

  test('uses configured Local sources from the initialized environment after raw environment changes', async () => {
    const localAuthor = await createProfile({
      handle: 'configured-local-author',
      instanceId: localInstanceId,
    });
    const localPost = await createContentfulPost({ profileId: localAuthor.id });
    const configuredAuthor = await createStoredActivityPubAuthor({
      domain: 'configured-remote.example',
      handle: 'configured-remote-author',
      instanceId: configuredLocalTimelineInstanceId,
    });
    const configuredPost = await createContentfulPost({ profileId: configuredAuthor.profile.id });
    const unconfiguredAuthor = await createStoredActivityPubAuthor({
      domain: 'unconfigured-remote.example',
      handle: 'unconfigured-author',
    });
    await createContentfulPost({ profileId: unconfiguredAuthor.profile.id });

    try {
      process.env.KOSMO_LOCAL_TIMELINE_INSTANCE_IDS = 'not-a-uuid';
      const result = await requestGraphQL<{ localTimeline: RemotePostConnection }>(
        `query ConfiguredLocalTimeline {
          localTimeline(first: 10) { edges { node { id } } }
        }`,
        {},
      );

      assertNoGraphQLErrors(result);
      assert.deepEqual(
        new Set(connectionIds(result.data?.localTimeline)),
        new Set([localPost, configuredPost].map(({ id }) => globalId('Post', id))),
      );
    } finally {
      process.env.KOSMO_LOCAL_TIMELINE_INSTANCE_IDS = configuredLocalTimelineInstanceId;
    }
  });

  test('excludes remote Replies with an unknown Parent from Local and Federated only', async () => {
    const auth = await createAuthenticatedSession();
    const author = await createStoredActivityPubAuthor({
      domain: 'unlinked-reply.example',
      handle: 'unlinked-reply-author',
      instanceId: configuredLocalTimelineInstanceId,
    });
    await db.insert(ProfileFollows).values({
      followeeProfileId: author.profile.id,
      followerProfileId: auth.profile.id,
    });
    const ordinary = await materializeRemotePost({
      actorUri: author.actorUri,
      objectUri: 'https://unlinked-reply.example/notes/ordinary',
      visibility: PostVisibility.PUBLIC,
    });
    const reply = await materializeRemotePost({
      actorUri: author.actorUri,
      objectUri: 'https://unlinked-reply.example/notes/reply',
      replyTarget: 'https://unknown.example/notes/parent',
      visibility: PostVisibility.PUBLIC,
    });
    const storedBeforeMarker = await materializeRemotePost({
      actorUri: author.actorUri,
      objectUri: 'https://unlinked-reply.example/notes/stored-before-marker',
      replyTarget: 'https://unknown.example/notes/parent',
      visibility: PostVisibility.PUBLIC,
    });
    await db
      .update(ActivityPubPosts)
      .set({ isReply: null })
      .where(eq(ActivityPubPosts.id, storedBeforeMarker.mapping.id));
    const local = await createContentfulPost({ profileId: auth.profile.id });
    assert.equal(reply.post.replyParentId, null);

    const result = await requestGraphQL<{
      federatedTimeline: RemotePostConnection;
      homeTimeline: RemotePostConnection;
      localTimeline: RemotePostConnection;
    }>(
      `query UnlinkedReplyTimelines {
        federatedTimeline(first: 10) { edges { node { id } } }
        homeTimeline(first: 10) { edges { node { id } } }
        localTimeline(first: 10) { edges { node { id } } }
      }`,
      {},
      auth.token,
    );

    assertNoGraphQLErrors(result);
    const listed = new Set(
      [ordinary.post, storedBeforeMarker.post, local].map(({ id }) => globalId('Post', id)),
    );
    assert.deepEqual(new Set(connectionIds(result.data?.localTimeline)), listed);
    assert.deepEqual(new Set(connectionIds(result.data?.federatedTimeline)), listed);
    assert.deepEqual(
      new Set(connectionIds(result.data?.homeTimeline)),
      new Set([...listed, globalId('Post', reply.post.id)]),
    );
  });

  test('keeps public Local Quote bodies while applying Source visibility and consent', async () => {
    const withoutProfile = await createAuthenticatedSession({ selectedProfile: false });
    const author = await createProfile({
      handle: 'public-local-quotes',
      instanceId: localInstanceId,
    });
    const sourceAuthor = await createStoredActivityPubAuthor({
      domain: 'public-local-quote-source.example',
      handle: 'source',
    });
    const hiddenSourceAuthor = await createStoredActivityPubAuthor({
      domain: 'hidden-local-quote-source.example',
      handle: 'hidden-source',
    });
    await db
      .update(Profiles)
      .set({ state: ProfileState.SUSPENDED })
      .where(eq(Profiles.id, hiddenSourceAuthor.profile.id));

    const cases = [
      { visibility: PostVisibility.PUBLIC, visible: true },
      { visibility: PostVisibility.UNLISTED, visible: true },
      { visibility: PostVisibility.FOLLOWERS, visible: false },
      { visibility: PostVisibility.DIRECT, visible: false },
      { visibility: PostVisibility.PUBLIC, state: PostState.DELETED, visible: false },
      { visibility: PostVisibility.PUBLIC, hiddenAuthor: true, visible: false },
      {
        visibility: PostVisibility.PUBLIC,
        consent: PostQuoteConsentStatus.APPROVED,
        visible: true,
      },
      {
        visibility: PostVisibility.PUBLIC,
        consent: PostQuoteConsentStatus.PENDING,
        visible: false,
      },
      {
        visibility: PostVisibility.PUBLIC,
        consent: PostQuoteConsentStatus.REJECTED,
        visible: false,
      },
      {
        visibility: PostVisibility.PUBLIC,
        consent: PostQuoteConsentStatus.REVOKED,
        visible: false,
      },
    ];
    const expected = [];
    for (const [index, scenario] of cases.entries()) {
      const source = await createContentfulPost({
        profileId: scenario.hiddenAuthor ? hiddenSourceAuthor.profile.id : sourceAuthor.profile.id,
        visibility: scenario.visibility,
      });
      if (scenario.state) {
        await db.update(Posts).set({ state: scenario.state }).where(eq(Posts.id, source.id));
      }
      const quote = await createContentfulPost({
        id: `019f8ed3-0000-7000-8000-${String(index + 1).padStart(12, '0')}`,
        profileId: author.id,
        repostSourceId: source.id,
      });
      if (scenario.consent) {
        await db
          .update(Posts)
          .set({ quoteConsentStatus: scenario.consent })
          .where(eq(Posts.id, quote.id));
      }
      expected.unshift({
        id: globalId('Post', quote.id),
        content: { id: globalId('PostContent', quote.currentContentId!) },
        repostSource: scenario.visible ? { id: globalId('Post', source.id) } : null,
      });
    }

    for (const token of [undefined, withoutProfile.token]) {
      const result = await requestGraphQL<{
        localTimeline: {
          edges: Array<{
            node: {
              id: string;
              content: { id: string } | null;
              repostSource: { id: string } | null;
            };
          }>;
        };
      }>(
        `query PublicLocalQuoteSources {
          localTimeline(first: 20) {
            edges { node { id content { id } repostSource { id } } }
          }
        }`,
        {},
        token,
      );

      assertNoGraphQLErrors(result);
      assert.deepEqual(
        result.data?.localTimeline.edges.map(({ node }) => node),
        expected,
      );
    }
  });

  test('caps each public Local timeline page at 20 Posts for every viewer', async () => {
    const auth = await createAuthenticatedSession();
    const withoutProfile = await createAuthenticatedSession({ selectedProfile: false });
    const author = await createProfile({
      handle: 'local-page-author',
      instanceId: localInstanceId,
    });

    for (let index = 0; index < 21; index += 1) {
      await createContentfulPost({ profileId: author.id });
    }

    for (const token of [undefined, withoutProfile.token, auth.token]) {
      const result = await requestGraphQL<{ localTimeline: RemotePostConnection }>(
        `query OversizedPublicLocalTimeline {
          localTimeline(first: 100) {
            edges { node { id } }
            pageInfo { hasNextPage }
          }
        }`,
        {},
        token,
      );

      assertNoGraphQLErrors(result);
      assert.equal(result.data?.localTimeline.edges.length, 20);
      assert.equal(result.data?.localTimeline.pageInfo.hasNextPage, true);
    }
  });

  test('paginates Federated public top-level Posts across stored Instances with viewer controls', async () => {
    const auth = await createAuthenticatedSession();
    const withoutProfile = await createAuthenticatedSession({ selectedProfile: false });
    const localAuthor = await createProfile({
      handle: 'federated-local-author',
      instanceId: localInstanceId,
    });
    const remoteAuthor = await createStoredActivityPubAuthor({
      domain: 'federated-remote.example',
      handle: 'remote-author',
    });
    const blockedAuthor = await createProfile({
      handle: 'federated-blocked-author',
      instanceId: localInstanceId,
    });
    const mutedAuthor = await createStoredActivityPubAuthor({
      domain: 'federated-muted.example',
      handle: 'muted-author',
    });
    const inactiveAuthor = await createStoredActivityPubAuthor({
      domain: 'federated-inactive.example',
      handle: 'inactive-author',
    });
    const suspendedInstance = await createRemoteInstance({
      domain: 'federated-suspended-instance.example',
      state: InstanceState.SUSPENDED,
    });
    const suspendedInstanceAuthor = await createProfile({
      handle: 'federated-suspended-instance-author',
      instanceId: suspendedInstance.id,
    });
    await db
      .update(Profiles)
      .set({ state: ProfileState.SUSPENDED })
      .where(eq(Profiles.id, inactiveAuthor.profile.id));

    const parent = await createContentfulPost({
      id: '019f8ed6-0000-7000-8000-000000000700',
      profileId: remoteAuthor.profile.id,
      visibility: PostVisibility.UNLISTED,
    });
    const remote = await createContentfulPost({
      id: '019f8ed6-0000-7000-8000-000000000990',
      profileId: remoteAuthor.profile.id,
    });
    const local = await createContentfulPost({
      id: '019f8ed6-0000-7000-8000-000000000980',
      profileId: localAuthor.id,
    });
    const quote = await createContentfulPost({
      id: '019f8ed6-0000-7000-8000-000000000970',
      profileId: localAuthor.id,
      repostSourceId: parent.id,
    });
    const own = await createContentfulPost({
      id: '019f8ed6-0000-7000-8000-000000000960',
      profileId: auth.profile.id,
    });
    const blocked = await createContentfulPost({
      id: '019f8ed6-0000-7000-8000-000000000950',
      profileId: blockedAuthor.id,
    });
    const muted = await createContentfulPost({
      id: '019f8ed6-0000-7000-8000-000000000940',
      profileId: mutedAuthor.profile.id,
    });
    await createContentfulPost({
      id: '019f8ed6-0000-7000-8000-000000000930',
      profileId: localAuthor.id,
      visibility: PostVisibility.UNLISTED,
    });
    await createContentfulPost({
      id: '019f8ed6-0000-7000-8000-000000000920',
      profileId: remoteAuthor.profile.id,
      replyParentId: parent.id,
    });
    await createRepost({
      id: '019f8ed6-0000-7000-8000-000000000910',
      profileId: localAuthor.id,
      repostSourceId: parent.id,
    });
    await createContentfulPost({
      id: '019f8ed6-0000-7000-8000-000000000900',
      profileId: inactiveAuthor.profile.id,
    });
    await createContentfulPost({
      id: '019f8ed6-0000-7000-8000-000000000880',
      profileId: suspendedInstanceAuthor.id,
    });
    const deleted = await createContentfulPost({
      id: '019f8ed6-0000-7000-8000-000000000890',
      profileId: localAuthor.id,
    });
    await db.update(Posts).set({ state: PostState.DELETED }).where(eq(Posts.id, deleted.id));

    await db.insert(ProfileBlocks).values({
      ownerProfileId: auth.profile.id,
      targetProfileId: blockedAuthor.id,
    });
    await db.insert(ProfileMutes).values({
      ownerProfileId: auth.profile.id,
      targetProfileId: mutedAuthor.profile.id,
    });

    const readPage = (
      token: string | undefined,
      variables: {
        first?: number;
        after?: string | null;
        last?: number;
        before?: string | null;
      },
    ) =>
      requestGraphQL<{ federatedTimeline: RemotePostConnection }>(
        `query FederatedTimeline($first: Int, $after: String, $last: Int, $before: String) {
          federatedTimeline(first: $first, after: $after, last: $last, before: $before) {
            edges { cursor node { id } }
            pageInfo { endCursor hasNextPage hasPreviousPage }
          }
        }`,
        variables,
        token,
      );

    const guest = await readPage(undefined, { first: 10 });
    assertNoGraphQLErrors(guest);
    assert.deepEqual(connectionIds(guest.data?.federatedTimeline), [
      globalId('Post', remote.id),
      globalId('Post', local.id),
      globalId('Post', quote.id),
      globalId('Post', own.id),
      globalId('Post', blocked.id),
      globalId('Post', muted.id),
    ]);

    const noProfile = await readPage(withoutProfile.token, { first: 10 });
    assertNoGraphQLErrors(noProfile);
    assert.deepEqual(
      connectionIds(noProfile.data?.federatedTimeline),
      connectionIds(guest.data?.federatedTimeline),
    );

    const firstPage = await readPage(auth.token, { first: 2 });
    assertNoGraphQLErrors(firstPage);
    assert.deepEqual(connectionIds(firstPage.data?.federatedTimeline), [
      globalId('Post', remote.id),
      globalId('Post', local.id),
    ]);
    assert.equal(firstPage.data?.federatedTimeline.pageInfo.hasNextPage, true);

    const secondPage = await readPage(auth.token, {
      first: 2,
      after: firstPage.data?.federatedTimeline.pageInfo.endCursor,
    });
    assertNoGraphQLErrors(secondPage);
    assert.deepEqual(connectionIds(secondPage.data?.federatedTimeline), [
      globalId('Post', quote.id),
      globalId('Post', own.id),
    ]);
    assert.equal(secondPage.data?.federatedTimeline.pageInfo.hasNextPage, false);

    const backwardPage = await readPage(auth.token, {
      last: 2,
      before: secondPage.data?.federatedTimeline.edges[0]?.cursor,
    });
    assertNoGraphQLErrors(backwardPage);
    assert.deepEqual(connectionIds(backwardPage.data?.federatedTimeline), [
      globalId('Post', remote.id),
      globalId('Post', local.id),
    ]);
  });

  test('applies Reply candidate policy before paginating Home and excludes Replies from Profile', async () => {
    const auth = await createAuthenticatedSession();
    const replyAuthor = await createStoredActivityPubAuthor({
      domain: 'reply-author.example',
      handle: 'reply-author',
    });
    const parentAuthor = await createStoredActivityPubAuthor({
      domain: 'parent-author.example',
      handle: 'parent-author',
    });
    const unrelatedAuthor = await createStoredActivityPubAuthor({
      domain: 'unrelated-author.example',
      handle: 'unrelated-author',
    });
    await db.insert(ProfileFollows).values([
      {
        followerProfileId: auth.profile.id,
        followeeProfileId: replyAuthor.profile.id,
      },
      {
        followerProfileId: auth.profile.id,
        followeeProfileId: parentAuthor.profile.id,
      },
    ]);

    const createContentPost = ({
      profileId,
      replyParentId,
      visibility = PostVisibility.PUBLIC,
    }: {
      profileId: string;
      replyParentId?: string;
      visibility?: typeof PostVisibility.PUBLIC | typeof PostVisibility.FOLLOWERS;
    }) =>
      createPost({
        bodyText: 'Reply policy fixture',
        origin: 'LOCAL',
        profileId,
        replyParentId,
        visibility,
      });

    const viewerParent = await createContentPost({
      profileId: auth.profile.id,
    });
    const followedParent = await createContentPost({
      profileId: parentAuthor.profile.id,
    });
    const unrelatedParent = await createContentPost({
      profileId: unrelatedAuthor.profile.id,
    });
    const replyAuthorTopLevel = await createContentPost({
      profileId: replyAuthor.profile.id,
    });
    const topLevelQuote = await createContentPost({
      profileId: replyAuthor.profile.id,
    });
    await db
      .update(Posts)
      .set({ repostSourceId: followedParent.post.id })
      .where(eq(Posts.id, topLevelQuote.post.id));
    const contentlessRepost = await db
      .insert(Posts)
      .values({
        profileId: replyAuthor.profile.id,
        repostSourceId: viewerParent.post.id,
        state: PostState.ACTIVE,
        visibility: PostVisibility.UNLISTED,
      })
      .returning()
      .then(firstOrThrow);
    const viewerReply = await createContentPost({
      profileId: auth.profile.id,
      replyParentId: unrelatedParent.post.id,
    });
    const followeeReply = await createContentPost({
      profileId: replyAuthor.profile.id,
      replyParentId: followedParent.post.id,
    });
    const replyQuote = await createContentPost({
      profileId: replyAuthor.profile.id,
      replyParentId: followedParent.post.id,
    });
    await db
      .update(Posts)
      .set({ repostSourceId: unrelatedParent.post.id })
      .where(eq(Posts.id, replyQuote.post.id));
    const pageBoundaryExcludedId = 'ffffffff-ffff-7fff-bfff-ffffffffffff';
    await db.insert(Posts).values({
      id: pageBoundaryExcludedId,
      profileId: unrelatedAuthor.profile.id,
      state: PostState.ACTIVE,
      visibility: PostVisibility.PUBLIC,
    });
    const pageBoundaryExcludedContent = await db
      .insert(PostContents)
      .values({
        document: postContentDocumentFromText('Reply policy fixture'),
        postId: pageBoundaryExcludedId,
      })
      .returning()
      .then(firstOrThrow);
    await db
      .update(Posts)
      .set({
        currentContentId: pageBoundaryExcludedContent.id,
        replyParentId: unrelatedParent.post.id,
      })
      .where(eq(Posts.id, pageBoundaryExcludedId));
    const replyToUnrelated = await createContentPost({
      profileId: replyAuthor.profile.id,
      replyParentId: unrelatedParent.post.id,
    });
    const tombstonedParent = await createContentPost({
      profileId: parentAuthor.profile.id,
    });
    const replyToTombstonedParent = await createContentPost({
      profileId: replyAuthor.profile.id,
      replyParentId: tombstonedParent.post.id,
    });
    await db
      .update(Posts)
      .set({ state: PostState.DELETED })
      .where(eq(Posts.id, tombstonedParent.post.id));
    const tombstonedReply = await createContentPost({
      profileId: replyAuthor.profile.id,
      replyParentId: viewerParent.post.id,
    });
    await db
      .update(Posts)
      .set({ state: PostState.DELETED })
      .where(eq(Posts.id, tombstonedReply.post.id));

    const includedHomePostIds = [
      viewerParent.post.id,
      followedParent.post.id,
      replyAuthorTopLevel.post.id,
      topLevelQuote.post.id,
      contentlessRepost.id,
      viewerReply.post.id,
      followeeReply.post.id,
      replyQuote.post.id,
      replyToUnrelated.post.id,
      replyToTombstonedParent.post.id,
    ];
    assert.ok(includedHomePostIds.every((id) => pageBoundaryExcludedId > id));
    const includedHomeIds = includedHomePostIds
      .toSorted((left, right) => (left < right ? 1 : left > right ? -1 : 0))
      .map((id) => globalId('Post', id));
    const includedProfileIds = [
      replyAuthorTopLevel.post.id,
      topLevelQuote.post.id,
      contentlessRepost.id,
    ]
      .toSorted((left, right) => (left < right ? 1 : left > right ? -1 : 0))
      .map((id) => globalId('Post', id));
    const firstPage = await requestRemotePostRead({
      first: 2,
      nodeIds: [],
      profileId: globalId('Profile', replyAuthor.profile.id),
      token: auth.token,
    });

    assertNoGraphQLErrors(firstPage);
    assert.deepEqual(connectionIds(firstPage.data?.homeTimeline), includedHomeIds.slice(0, 2));
    assert.equal(firstPage.data?.homeTimeline?.pageInfo.hasNextPage, true);

    const allPosts = await requestRemotePostRead({
      first: 100,
      nodeIds: [],
      profileId: globalId('Profile', replyAuthor.profile.id),
      token: auth.token,
    });
    assertNoGraphQLErrors(allPosts);
    assert.deepEqual(connectionIds(allPosts.data?.homeTimeline), includedHomeIds);
    assert.deepEqual(connectionIds(allPosts.data?.profile?.posts), includedProfileIds);
  });

  test('filters Reply Home candidates by current-content mentions before pagination', async () => {
    const auth = await createAuthenticatedSession();
    const author = await createProfile({
      handle: 'home-mention-author',
      instanceId: localInstanceId,
    });
    const followedMention = await createProfile({
      handle: 'home-followed-mention',
      instanceId: localInstanceId,
    });
    const unrelatedMention = await createProfile({
      handle: 'home-unrelated-mention',
      instanceId: localInstanceId,
    });
    await db.insert(ProfileFollows).values([
      { followerProfileId: auth.profile.id, followeeProfileId: author.id },
      { followerProfileId: auth.profile.id, followeeProfileId: followedMention.id },
    ]);

    const addMentionRevision = async (
      postId: string,
      targets: readonly { handle: string; id: string }[],
      prefix = '',
    ) => {
      let start = prefix.length;
      const mentions = targets.map(({ handle, id }) => {
        const relativeHandle = `@${handle}`;
        const reference = {
          end: start + relativeHandle.length,
          handle,
          profileId: id,
          relativeHandle,
          start,
        };
        start = reference.end + 1;
        return reference;
      });
      const bodyText = prefix + targets.map(({ handle }) => `@${handle}`).join(' ');
      const content = await db
        .insert(PostContents)
        .values({
          document: postContentDocumentFromTextAndMedia(bodyText, [], false, null, mentions),
          postId,
        })
        .returning()
        .then(firstOrThrow);
      await db
        .insert(PostMentions)
        .values(mentions.map(({ profileId }) => ({ postContentId: content.id, profileId })));
      await db.update(Posts).set({ currentContentId: content.id }).where(eq(Posts.id, postId));
    };
    const createMentionedPost = async (
      profileId: string,
      targets: readonly { handle: string; id: string }[],
      { id, replyParentId }: { id?: string; replyParentId?: string } = {},
    ) => {
      const post = await createContentfulPost({ id, profileId, replyParentId });
      await addMentionRevision(post.id, targets);
      return post;
    };

    const noMention = await createContentfulPost({ profileId: author.id });
    const viewerParent = await createContentfulPost({ profileId: auth.profile.id });
    await createMentionedPost(author.id, [unrelatedMention]);
    const midBodyUnrelatedMention = await createContentfulPost({ profileId: author.id });
    await addMentionRevision(midBodyUnrelatedMention.id, [unrelatedMention], 'Hello ');
    const viewerMention = await createMentionedPost(author.id, [auth.profile], {
      replyParentId: viewerParent.id,
    });
    const followedMentionPost = await createMentionedPost(author.id, [followedMention], {
      replyParentId: viewerParent.id,
    });
    const mixedMention = await createMentionedPost(author.id, [unrelatedMention, followedMention], {
      replyParentId: viewerParent.id,
    });
    const historicalMention = await createContentfulPost({
      profileId: author.id,
      replyParentId: viewerParent.id,
    });
    await addMentionRevision(historicalMention.id, [auth.profile]);
    await addMentionRevision(historicalMention.id, [unrelatedMention]);
    const noMentionReply = await createContentfulPost({
      profileId: author.id,
      replyParentId: viewerParent.id,
    });
    const ownUnrelatedReply = await createMentionedPost(auth.profile.id, [unrelatedMention], {
      replyParentId: viewerParent.id,
    });
    const pageBoundaryExcluded = await createMentionedPost(author.id, [unrelatedMention], {
      id: 'ffffffff-ffff-7fff-bfff-ffffffffffff',
      replyParentId: viewerParent.id,
    });
    const quote = await createContentfulPost({
      profileId: author.id,
      repostSourceId: pageBoundaryExcluded.id,
    });
    await addMentionRevision(quote.id, [unrelatedMention], 'Hello ');
    const contentlessRepost = await db
      .insert(Posts)
      .values({
        profileId: author.id,
        repostSourceId: pageBoundaryExcluded.id,
        state: PostState.ACTIVE,
        visibility: PostVisibility.PUBLIC,
      })
      .returning()
      .then(firstOrThrow);
    const firstEligible = await createContentfulPost({
      id: 'eeeeeeee-eeee-7eee-beee-eeeeeeeeeeee',
      profileId: author.id,
    });

    const expectedHomeIds = (posts: readonly { id: string }[]) =>
      posts
        .map(({ id }) => id)
        .toSorted((left, right) => (left < right ? 1 : left > right ? -1 : 0))
        .map((id) => globalId('Post', id));
    const firstPage = await requestRemotePostRead({
      first: 1,
      nodeIds: [],
      profileId: globalId('Profile', author.id),
      token: auth.token,
    });
    assertNoGraphQLErrors(firstPage);
    assert.deepEqual(connectionIds(firstPage.data?.homeTimeline), [
      globalId('Post', firstEligible.id),
    ]);
    assert.equal(firstPage.data?.homeTimeline?.pageInfo.hasNextPage, true);

    const allPosts = await requestRemotePostRead({
      first: 100,
      nodeIds: [],
      profileId: globalId('Profile', author.id),
      token: auth.token,
    });
    assertNoGraphQLErrors(allPosts);
    assert.deepEqual(
      connectionIds(allPosts.data?.homeTimeline),
      expectedHomeIds([
        noMention,
        viewerParent,
        midBodyUnrelatedMention,
        viewerMention,
        followedMentionPost,
        mixedMention,
        noMentionReply,
        ownUnrelatedReply,
        quote,
        contentlessRepost,
        firstEligible,
      ]),
    );

    await db
      .delete(ProfileFollows)
      .where(
        and(
          eq(ProfileFollows.followerProfileId, auth.profile.id),
          eq(ProfileFollows.followeeProfileId, followedMention.id),
        ),
      );
    const afterUnfollow = await requestRemotePostRead({
      first: 100,
      nodeIds: [],
      profileId: globalId('Profile', author.id),
      token: auth.token,
    });
    assertNoGraphQLErrors(afterUnfollow);
    assert.deepEqual(
      connectionIds(afterUnfollow.data?.homeTimeline),
      expectedHomeIds([
        noMention,
        viewerParent,
        midBodyUnrelatedMention,
        viewerMention,
        noMentionReply,
        ownUnrelatedReply,
        quote,
        contentlessRepost,
        firstEligible,
      ]),
    );
  });

  test('applies Repost candidate eligibility before Profile and Home pagination', async () => {
    const auth = await createAuthenticatedSession();
    const profileAuthor = await createStoredActivityPubAuthor({
      domain: 'repost-list.example',
      handle: 'repost-list',
    });
    const homeAuthor = await createStoredActivityPubAuthor({
      domain: 'home-repost-list.example',
      handle: 'home-repost-list',
    });
    const sourceAuthor = await createStoredActivityPubAuthor({
      domain: 'repost-source.example',
      handle: 'repost-source',
    });
    await db.insert(ProfileFollows).values({
      followerProfileId: auth.profile.id,
      followeeProfileId: homeAuthor.profile.id,
    });

    const ordinarySource = await createContentfulPost({ profileId: sourceAuthor.profile.id });
    const replyParent = await createContentfulPost({ profileId: sourceAuthor.profile.id });
    const replySource = await createContentfulPost({
      profileId: sourceAuthor.profile.id,
      replyParentId: replyParent.id,
    });
    const quoteSource = await createContentfulPost({
      profileId: sourceAuthor.profile.id,
      repostSourceId: ordinarySource.id,
    });
    const replyQuoteSource = await createContentfulPost({ profileId: sourceAuthor.profile.id });
    const unavailableSource = await createContentfulPost({ profileId: sourceAuthor.profile.id });
    await db
      .update(Posts)
      .set({ state: PostState.DELETED })
      .where(eq(Posts.id, unavailableSource.id));

    const ordinaryRepost = await createRepost({
      id: '019f8ed0-0000-7000-8000-000000000110',
      profileId: profileAuthor.profile.id,
      repostSourceId: ordinarySource.id,
    });
    const replyRepost = await createRepost({
      id: '019f8ed0-0000-7000-8000-000000000111',
      profileId: profileAuthor.profile.id,
      repostSourceId: replySource.id,
    });
    const quoteRepost = await createRepost({
      id: '019f8ed0-0000-7000-8000-000000000112',
      profileId: profileAuthor.profile.id,
      repostSourceId: quoteSource.id,
    });
    const unavailableRepost = await createRepost({
      id: '019f8ed0-0000-7000-8000-000000000130',
      profileId: profileAuthor.profile.id,
      repostSourceId: unavailableSource.id,
    });
    const retainedQuote = await createContentfulPost({
      id: '019f8ed0-0000-7000-8000-000000000120',
      profileId: profileAuthor.profile.id,
      repostSourceId: unavailableSource.id,
    });
    const excludedReplyQuote = await createContentfulPost({
      id: '019f8ed0-0000-7000-8000-000000000140',
      profileId: profileAuthor.profile.id,
      replyParentId: ordinarySource.id,
      repostSourceId: replyQuoteSource.id,
    });

    const homeRetainedQuote = await createContentfulPost({
      id: '019f8ed0-0000-7000-8000-000000000210',
      profileId: homeAuthor.profile.id,
      repostSourceId: unavailableSource.id,
    });
    const homeEligibleRepost = await createRepost({
      id: '019f8ed0-0000-7000-8000-000000000220',
      profileId: homeAuthor.profile.id,
      repostSourceId: ordinarySource.id,
    });
    const homeUnavailableRepost = await createRepost({
      id: '019f8ed0-0000-7000-8000-000000000215',
      profileId: homeAuthor.profile.id,
      repostSourceId: unavailableSource.id,
    });

    const profileExpectedIds = [retainedQuote, quoteRepost, replyRepost, ordinaryRepost].map(
      ({ id }) => globalId('Post', id),
    );
    const profileFirstPage = await requestRemotePostRead({
      first: 2,
      nodeIds: [],
      profileId: globalId('Profile', profileAuthor.profile.id),
      token: auth.token,
    });

    assertNoGraphQLErrors(profileFirstPage);
    assert.deepEqual(
      connectionIds(profileFirstPage.data?.profile?.posts),
      profileExpectedIds.slice(0, 2),
    );
    assert.equal(profileFirstPage.data?.profile?.posts!.pageInfo.hasNextPage, true);

    const profileSecondPage = await requestRemotePostRead({
      after: profileFirstPage.data?.profile?.posts!.pageInfo.endCursor,
      first: 2,
      nodeIds: [],
      profileId: globalId('Profile', profileAuthor.profile.id),
      token: auth.token,
    });

    assertNoGraphQLErrors(profileSecondPage);
    assert.deepEqual(
      connectionIds(profileSecondPage.data?.profile?.posts),
      profileExpectedIds.slice(2),
    );
    assert.equal(profileSecondPage.data?.profile?.posts!.pageInfo.hasNextPage, false);
    assert.equal(
      connectionIds(profileSecondPage.data?.profile?.posts).includes(
        globalId('Post', unavailableRepost.id),
      ),
      false,
    );
    assert.equal(
      connectionIds(profileSecondPage.data?.profile?.posts).includes(
        globalId('Post', excludedReplyQuote.id),
      ),
      false,
    );

    const homeFirstPage = await requestRemotePostRead({
      first: 1,
      nodeIds: [],
      profileId: globalId('Profile', homeAuthor.profile.id),
      token: auth.token,
    });

    assertNoGraphQLErrors(homeFirstPage);
    assert.deepEqual(connectionIds(homeFirstPage.data?.homeTimeline), [
      globalId('Post', homeEligibleRepost.id),
    ]);
    assert.equal(homeFirstPage.data?.homeTimeline?.pageInfo.hasNextPage, true);
    assert.ok(homeFirstPage.data?.homeTimeline?.pageInfo.endCursor);

    const homeSecondPage = await requestRemotePostRead({
      homeAfter: homeFirstPage.data?.homeTimeline?.pageInfo.endCursor,
      first: 1,
      nodeIds: [],
      profileId: globalId('Profile', homeAuthor.profile.id),
      token: auth.token,
    });

    assertNoGraphQLErrors(homeSecondPage);
    assert.deepEqual(connectionIds(homeSecondPage.data?.homeTimeline), [
      globalId('Post', homeRetainedQuote.id),
    ]);
    assert.equal(homeSecondPage.data?.homeTimeline?.pageInfo.hasNextPage, false);
    assert.equal(
      [
        ...connectionIds(homeFirstPage.data?.homeTimeline),
        ...connectionIds(homeSecondPage.data?.homeTimeline),
      ].includes(globalId('Post', homeUnavailableRepost.id)),
      false,
    );

    await db
      .update(Profiles)
      .set({ state: ProfileState.DISABLED })
      .where(eq(Profiles.id, sourceAuthor.profile.id));

    const disabledSourceHome = await requestRemotePostRead({
      first: 10,
      nodeIds: [globalId('Post', homeEligibleRepost.id), globalId('Post', homeRetainedQuote.id)],
      profileId: globalId('Profile', homeAuthor.profile.id),
      token: auth.token,
    });

    assertNoGraphQLErrors(disabledSourceHome);
    assert.deepEqual(connectionIds(disabledSourceHome.data?.homeTimeline), []);
    assert.deepEqual(
      disabledSourceHome.data?.nodes.map((node) => node?.id ?? null),
      [null, globalId('Post', homeRetainedQuote.id)],
    );

    const disabledSourceProfile = await requestRemotePostRead({
      first: 10,
      nodeIds: [globalId('Post', ordinaryRepost.id), globalId('Post', retainedQuote.id)],
      profileId: globalId('Profile', profileAuthor.profile.id),
    });

    assertNoGraphQLErrors(disabledSourceProfile);
    assert.deepEqual(connectionIds(disabledSourceProfile.data?.profile?.posts), [
      globalId('Post', retainedQuote.id),
    ]);
    assert.deepEqual(
      disabledSourceProfile.data?.nodes.map((node) => node?.id ?? null),
      [null, globalId('Post', retainedQuote.id)],
    );
    assert.equal(disabledSourceProfile.data?.homeTimeline, null);
  });

  test('applies selected Profile Mute before pagination with only the visited Profile exempt', async () => {
    const auth = await createAuthenticatedSession();
    const mutedOuterAuthor = await createStoredActivityPubAuthor({
      domain: 'muted-outer-author.example',
      handle: 'muted-outer-author',
    });
    const sourceAuthor = await createStoredActivityPubAuthor({
      domain: 'muted-source-author.example',
      handle: 'muted-source-author',
    });
    const outerSourceAuthor = await createStoredActivityPubAuthor({
      domain: 'outer-source-author.example',
      handle: 'outer-source-author',
    });
    const homeAuthor = await createStoredActivityPubAuthor({
      domain: 'mute-home-author.example',
      handle: 'mute-home-author',
    });
    const source = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000100',
      profileId: sourceAuthor.profile.id,
    });
    const quoteSource = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000101',
      profileId: sourceAuthor.profile.id,
    });
    const outerSource = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000102',
      profileId: outerSourceAuthor.profile.id,
    });
    const outerQuoteSource = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000103',
      profileId: outerSourceAuthor.profile.id,
    });
    const mutedOuterPost = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000500',
      profileId: mutedOuterAuthor.profile.id,
    });
    const mutedOuterReply = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000600',
      profileId: mutedOuterAuthor.profile.id,
      replyParentId: mutedOuterPost.id,
    });
    const mutedOuterRepost = await createRepost({
      id: '019f8ed1-0000-7000-8000-000000000650',
      profileId: mutedOuterAuthor.profile.id,
      repostSourceId: outerSource.id,
    });
    const mutedOuterQuote = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000700',
      profileId: mutedOuterAuthor.profile.id,
      repostSourceId: outerQuoteSource.id,
    });
    const bothMutedRepost = await createRepost({
      id: '019f8ed1-0000-7000-8000-000000000750',
      profileId: mutedOuterAuthor.profile.id,
      repostSourceId: source.id,
    });
    const bothMutedQuote = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000800',
      profileId: mutedOuterAuthor.profile.id,
      repostSourceId: quoteSource.id,
    });
    const selfQuote = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000680',
      profileId: mutedOuterAuthor.profile.id,
      repostSourceId: mutedOuterPost.id,
    });
    const sourceMutedQuote = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000400',
      profileId: homeAuthor.profile.id,
      repostSourceId: quoteSource.id,
    });
    const sourceMutedRepost = await createRepost({
      id: '019f8ed1-0000-7000-8000-000000000300',
      profileId: homeAuthor.profile.id,
      repostSourceId: source.id,
    });
    const visiblePost = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000200',
      profileId: homeAuthor.profile.id,
    });
    const olderPost = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000150',
      profileId: homeAuthor.profile.id,
    });
    const inactiveMute = await createStoredActivityPubAuthor({
      domain: 'inactive-mute-author.example',
      handle: 'inactive-mute-author',
    });
    const inactivePost = await createContentfulPost({
      id: '019f8ed1-0000-7000-8000-000000000180',
      profileId: inactiveMute.profile.id,
    });

    await db.insert(ProfileFollows).values([
      {
        followerProfileId: auth.profile.id,
        followeeProfileId: mutedOuterAuthor.profile.id,
      },
      {
        followerProfileId: auth.profile.id,
        followeeProfileId: homeAuthor.profile.id,
      },
      {
        followerProfileId: auth.profile.id,
        followeeProfileId: inactiveMute.profile.id,
      },
    ]);
    await db.insert(ProfileMutes).values([
      {
        ownerProfileId: auth.profile.id,
        targetProfileId: mutedOuterAuthor.profile.id,
      },
      {
        ownerProfileId: auth.profile.id,
        targetProfileId: sourceAuthor.profile.id,
      },
      {
        ownerProfileId: auth.profile.id,
        targetProfileId: inactiveMute.profile.id,
        expiresAt: Temporal.Instant.from('2099-01-01T00:00:00Z'),
      },
    ]);

    const firstPage = await requestRemotePostRead({
      first: 1,
      nodeIds: [],
      profileId: globalId('Profile', mutedOuterAuthor.profile.id),
      token: auth.token,
    });

    assertNoGraphQLErrors(firstPage);
    assert.deepEqual(connectionIds(firstPage.data?.homeTimeline), [
      globalId('Post', visiblePost.id),
    ]);
    assert.equal(firstPage.data?.homeTimeline?.pageInfo.hasNextPage, true);
    assert.ok(firstPage.data?.homeTimeline?.pageInfo.endCursor);
    assert.deepEqual(connectionIds(firstPage.data?.profile?.posts), [
      globalId('Post', mutedOuterQuote.id),
    ]);

    const sourceMutedProfile = await requestRemotePostRead({
      first: 1,
      nodeIds: [globalId('Post', sourceMutedQuote.id), globalId('Post', sourceMutedRepost.id)],
      profileId: globalId('Profile', homeAuthor.profile.id),
      token: auth.token,
    });

    assertNoGraphQLErrors(sourceMutedProfile);
    assert.deepEqual(connectionIds(sourceMutedProfile.data?.profile?.posts), [
      globalId('Post', visiblePost.id),
    ]);

    assert.equal(sourceMutedProfile.data?.profile?.posts!.pageInfo.hasNextPage, true);
    assert.deepEqual(
      sourceMutedProfile.data?.nodes.map((node) => node?.id),
      [globalId('Post', sourceMutedQuote.id), globalId('Post', sourceMutedRepost.id)],
    );
    const profileTail = await requestRemotePostRead({
      after: sourceMutedProfile.data?.profile?.posts!.pageInfo.endCursor,
      first: 1,
      nodeIds: [],
      profileId: globalId('Profile', homeAuthor.profile.id),
      token: auth.token,
    });
    assertNoGraphQLErrors(profileTail);
    assert.deepEqual(connectionIds(profileTail.data?.profile?.posts), [
      globalId('Post', olderPost.id),
    ]);
    assert.equal(profileTail.data?.profile?.posts!.pageInfo.hasNextPage, false);
    const profileBackward = await requestRemotePostRead({
      before: profileTail.data?.profile?.posts!.pageInfo.endCursor,
      last: 1,
      nodeIds: [],
      profileId: globalId('Profile', homeAuthor.profile.id),
      token: auth.token,
    });
    assertNoGraphQLErrors(profileBackward);
    assert.deepEqual(connectionIds(profileBackward.data?.profile?.posts), [
      globalId('Post', visiblePost.id),
    ]);
    assert.equal(profileBackward.data?.profile?.posts!.pageInfo.hasPreviousPage, false);
    const visitedMutedProfile = await requestRemotePostRead({
      first: 10,
      nodeIds: [],
      profileId: globalId('Profile', mutedOuterAuthor.profile.id),
      token: auth.token,
    });
    assertNoGraphQLErrors(visitedMutedProfile);
    assert.deepEqual(connectionIds(visitedMutedProfile.data?.profile?.posts), [
      globalId('Post', mutedOuterQuote.id),
      globalId('Post', selfQuote.id),
      globalId('Post', mutedOuterRepost.id),
      globalId('Post', mutedOuterPost.id),
    ]);
    const guestProfile = await requestRemotePostRead({
      first: 10,
      nodeIds: [],
      profileId: globalId('Profile', mutedOuterAuthor.profile.id),
    });
    assertNoGraphQLErrors(guestProfile);
    assert.deepEqual(connectionIds(guestProfile.data?.profile?.posts), [
      globalId('Post', bothMutedQuote.id),
      globalId('Post', bothMutedRepost.id),
      globalId('Post', mutedOuterQuote.id),
      globalId('Post', selfQuote.id),
      globalId('Post', mutedOuterRepost.id),
      globalId('Post', mutedOuterPost.id),
    ]);

    const secondPage = await requestRemotePostRead({
      homeAfter: firstPage.data?.homeTimeline?.pageInfo.endCursor,
      first: 1,
      nodeIds: [],
      profileId: globalId('Profile', mutedOuterAuthor.profile.id),
      token: auth.token,
    });

    assertNoGraphQLErrors(secondPage);
    assert.deepEqual(connectionIds(secondPage.data?.homeTimeline), [
      globalId('Post', inactivePost.id),
    ]);
    assert.equal(secondPage.data?.homeTimeline?.pageInfo.hasNextPage, true);

    const thirdPage = await requestRemotePostRead({
      homeAfter: secondPage.data?.homeTimeline?.pageInfo.endCursor,
      first: 1,
      nodeIds: [],
      profileId: globalId('Profile', mutedOuterAuthor.profile.id),
      token: auth.token,
    });

    assertNoGraphQLErrors(thirdPage);
    assert.deepEqual(connectionIds(thirdPage.data?.homeTimeline), [globalId('Post', olderPost.id)]);
    assert.equal(thirdPage.data?.homeTimeline?.pageInfo.hasNextPage, false);

    const homeBackward = await requestRemotePostRead({
      homeBefore: thirdPage.data?.homeTimeline?.pageInfo.endCursor,
      last: 2,
      nodeIds: [],
      profileId: globalId('Profile', mutedOuterAuthor.profile.id),
      token: auth.token,
    });
    assertNoGraphQLErrors(homeBackward);
    assert.deepEqual(connectionIds(homeBackward.data?.homeTimeline), [
      globalId('Post', visiblePost.id),
      globalId('Post', inactivePost.id),
    ]);
    assert.equal(homeBackward.data?.homeTimeline?.pageInfo.hasPreviousPage, false);

    const secondProfile = await createProfile({
      handle: 'mute-selected-profile-isolation',
      instanceId: localInstanceId,
    });
    await db.insert(AccountProfiles).values({
      accountId: auth.account.id,
      profileId: secondProfile.id,
      role: AccountProfileRole.OWNER,
    });
    await db.insert(ProfileFollows).values({
      followerProfileId: secondProfile.id,
      followeeProfileId: homeAuthor.profile.id,
    });
    await db.insert(ProfileFollows).values({
      followerProfileId: secondProfile.id,
      followeeProfileId: inactiveMute.profile.id,
    });
    await db
      .update(Sessions)
      .set({ activeProfileId: secondProfile.id })
      .where(eq(Sessions.id, auth.session.id));

    const switchedProfile = await requestRemotePostRead({
      first: 10,
      nodeIds: [],
      profileId: globalId('Profile', mutedOuterAuthor.profile.id),
      token: auth.token,
    });

    assertNoGraphQLErrors(switchedProfile);
    assert.deepEqual(connectionIds(switchedProfile.data?.homeTimeline), [
      globalId('Post', sourceMutedQuote.id),
      globalId('Post', sourceMutedRepost.id),
      globalId('Post', visiblePost.id),
      globalId('Post', inactivePost.id),
      globalId('Post', olderPost.id),
    ]);
    assert.deepEqual(connectionIds(switchedProfile.data?.profile?.posts), [
      globalId('Post', bothMutedQuote.id),
      globalId('Post', bothMutedRepost.id),
      globalId('Post', mutedOuterQuote.id),
      globalId('Post', selfQuote.id),
      globalId('Post', mutedOuterRepost.id),
      globalId('Post', mutedOuterPost.id),
    ]);

    await db
      .update(Sessions)
      .set({ activeProfileId: auth.profile.id })
      .where(eq(Sessions.id, auth.session.id));
    const outerMute = await db
      .select({ id: ProfileMutes.id })
      .from(ProfileMutes)
      .where(
        and(
          eq(ProfileMutes.ownerProfileId, auth.profile.id),
          eq(ProfileMutes.targetProfileId, mutedOuterAuthor.profile.id),
        ),
      )
      .then(firstOrThrow);
    await db.delete(ProfileMutes).where(eq(ProfileMutes.id, outerMute.id));

    const afterUnmute = await requestRemotePostRead({
      first: 10,
      nodeIds: [],
      profileId: globalId('Profile', mutedOuterAuthor.profile.id),
      token: auth.token,
    });

    assertNoGraphQLErrors(afterUnmute);
    assert.deepEqual(connectionIds(afterUnmute.data?.homeTimeline), [
      globalId('Post', mutedOuterQuote.id),
      globalId('Post', selfQuote.id),
      globalId('Post', mutedOuterRepost.id),
      globalId('Post', mutedOuterReply.id),
      globalId('Post', mutedOuterPost.id),
      globalId('Post', visiblePost.id),
      globalId('Post', inactivePost.id),
      globalId('Post', olderPost.id),
    ]);
  });
  test('applies Profile Mute to Local before forward and backward pagination', async () => {
    const auth = await createAuthenticatedSession();
    const author = await createProfile({
      handle: 'mute-local-author',
      instanceId: localInstanceId,
    });
    const mutedAuthor = await createProfile({
      handle: 'mute-local-hidden',
      instanceId: localInstanceId,
    });
    const sourceAuthor = await createStoredActivityPubAuthor({
      domain: 'local-muted-source.example',
      handle: 'source',
    });
    const source = await createContentfulPost({ profileId: sourceAuthor.profile.id });
    const older = await createContentfulPost({
      id: '019f8ed2-0000-7000-8000-000000000100',
      profileId: author.id,
    });
    const visible = await createContentfulPost({
      id: '019f8ed2-0000-7000-8000-000000000200',
      profileId: author.id,
    });
    const quote = await createContentfulPost({
      id: '019f8ed2-0000-7000-8000-000000000300',
      profileId: author.id,
      repostSourceId: source.id,
    });
    const hidden = await createContentfulPost({
      id: '019f8ed2-0000-7000-8000-000000000400',
      profileId: mutedAuthor.id,
    });
    await createRepost({
      id: '019f8ed2-0000-7000-8000-000000000500',
      profileId: author.id,
      repostSourceId: visible.id,
    });
    await createContentfulPost({
      id: '019f8ed2-0000-7000-8000-000000000600',
      profileId: author.id,
      replyParentId: older.id,
    });
    await createContentfulPost({
      id: '019f8ed2-0000-7000-8000-000000000700',
      profileId: author.id,
      visibility: PostVisibility.FOLLOWERS,
    });
    await db.insert(ProfileMutes).values([
      { ownerProfileId: auth.profile.id, targetProfileId: mutedAuthor.id },
      { ownerProfileId: auth.profile.id, targetProfileId: sourceAuthor.profile.id },
    ]);
    const read = (variables: {
      first?: number;
      after?: string | null;
      last?: number;
      before?: string | null;
    }) =>
      requestGraphQL<{ localTimeline: RemotePostConnection }>(
        `query MutedLocal($first: Int, $after: String, $last: Int, $before: String) {
          localTimeline(first: $first, after: $after, last: $last, before: $before) {
            edges { cursor node { id } }
            pageInfo { endCursor hasNextPage hasPreviousPage }
          }
        }`,
        variables,
        auth.token,
      );
    const first = await read({ first: 1 });
    assertNoGraphQLErrors(first);
    assert.deepEqual(connectionIds(first.data?.localTimeline), [globalId('Post', visible.id)]);
    assert.equal(first.data?.localTimeline.pageInfo.hasNextPage, true);
    const second = await read({ first: 1, after: first.data?.localTimeline.pageInfo.endCursor });
    assertNoGraphQLErrors(second);
    assert.deepEqual(connectionIds(second.data?.localTimeline), [globalId('Post', older.id)]);
    assert.equal(second.data?.localTimeline.pageInfo.hasNextPage, false);
    const backward = await read({ last: 1, before: second.data?.localTimeline.pageInfo.endCursor });
    assertNoGraphQLErrors(backward);
    assert.deepEqual(connectionIds(backward.data?.localTimeline), [globalId('Post', visible.id)]);
    assert.equal(backward.data?.localTimeline.pageInfo.hasPreviousPage, false);

    const otherViewer = await createProfile({
      handle: 'mute-local-other-viewer',
      instanceId: localInstanceId,
    });
    await db.insert(AccountProfiles).values({
      accountId: auth.account.id,
      profileId: otherViewer.id,
      role: AccountProfileRole.OWNER,
    });
    await db
      .update(Sessions)
      .set({ activeProfileId: otherViewer.id })
      .where(eq(Sessions.id, auth.session.id));
    const switched = await read({ first: 10 });
    assertNoGraphQLErrors(switched);
    assert.deepEqual(
      connectionIds(switched.data?.localTimeline),
      [hidden, quote, visible, older].map(({ id }) => globalId('Post', id)),
    );
    await db
      .update(Sessions)
      .set({ activeProfileId: auth.profile.id })
      .where(eq(Sessions.id, auth.session.id));
    await db
      .delete(ProfileMutes)
      .where(
        and(
          eq(ProfileMutes.ownerProfileId, auth.profile.id),
          eq(ProfileMutes.targetProfileId, sourceAuthor.profile.id),
        ),
      );
    const unmuted = await read({ first: 10 });
    assertNoGraphQLErrors(unmuted);
    assert.deepEqual(
      connectionIds(unmuted.data?.localTimeline),
      [quote, visible, older].map(({ id }) => globalId('Post', id)),
    );
  });

  test('keeps muted Authors and Sources accessible to Bookmark creation and listing', async () => {
    const auth = await createAuthenticatedSession();
    const author = await createProfile({
      handle: 'bookmark-muted-author',
      instanceId: localInstanceId,
    });
    const sourceAuthor = await createStoredActivityPubAuthor({
      domain: 'bookmark-muted-source.example',
      handle: 'source',
    });
    const source = await createContentfulPost({ profileId: sourceAuthor.profile.id });
    const quoteSource = await createContentfulPost({ profileId: sourceAuthor.profile.id });
    const repost = await createRepost({ profileId: author.id, repostSourceId: source.id });
    const quote = await createContentfulPost({
      profileId: author.id,
      repostSourceId: quoteSource.id,
    });
    await db.insert(ProfileMutes).values([
      { ownerProfileId: auth.profile.id, targetProfileId: author.id },
      { ownerProfileId: auth.profile.id, targetProfileId: sourceAuthor.profile.id },
    ]);
    for (const post of [source, repost, quote]) {
      const result = await requestGraphQL<{
        createBookmark: { bookmark: { post: { id: string } } };
      }>(
        `mutation BookmarkMutedPost($input: CreateBookmarkInput!) {
          createBookmark(input: $input) { bookmark { post { id } } }
        }`,
        { input: { postId: globalId('Post', post.id) } },
        auth.token,
      );
      assertNoGraphQLErrors(result);
      assert.equal(result.data?.createBookmark.bookmark.post.id, globalId('Post', post.id));
    }
    const read = () =>
      requestGraphQL<{ node: { bookmarks: { edges: Array<{ node: { post: { id: string } } }> } } }>(
        `query MutedBookmarks($id: ID!) {
        node(id: $id) { ... on Profile { bookmarks(first: 10) { edges { node { post { id } } } } } }
      }`,
        { id: globalId('Profile', auth.profile.id) },
        auth.token,
      );
    const bookmarks = await read();
    assertNoGraphQLErrors(bookmarks);
    assert.deepEqual(
      bookmarks.data?.node.bookmarks.edges.map(({ node }) => node.post.id),
      [quote, repost, source].map(({ id }) => globalId('Post', id)),
    );

    await db
      .update(Profiles)
      .set({ state: ProfileState.DISABLED })
      .where(eq(Profiles.id, sourceAuthor.profile.id));
    const hiddenSource = await read();
    assertNoGraphQLErrors(hiddenSource);
    assert.deepEqual(
      hiddenSource.data?.node.bookmarks.edges.map(({ node }) => node.post.id),
      [globalId('Post', quote.id)],
    );
  });
});

type GraphQLErrorResult = {
  extensions?: { code?: string; field?: string };
  message: string;
  path?: Array<string | number>;
};

type GraphQLResult<TData = Record<string, unknown>> = {
  data?: TData;
  errors?: GraphQLErrorResult[];
};

type RemotePostNode =
  | {
      __typename: 'Post';
      content: {
        bodyText: string;
        contentWarning: string | null;
        createdAt: string;
        document: unknown;
        id: string;
      } | null;
      createdAt: string;
      id: string;
      visibility: string;
    }
  | {
      __typename: 'PostContent';
      bodyText: string;
      contentWarning: string | null;
      createdAt: string;
      document: unknown;
      id: string;
    }
  | null;

type RemotePostConnection = {
  edges: Array<{ cursor: string; node: { id: string } }>;
  pageInfo: { endCursor: string | null; hasNextPage: boolean; hasPreviousPage: boolean };
};

type RemotePostReadData = {
  nodes: RemotePostNode[];
  profile: { posts: RemotePostConnection | null } | null;
  homeTimeline: RemotePostConnection | null;
};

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

const requestRemotePostRead = ({
  after,
  before,
  first,
  homeAfter,
  homeBefore,
  last,
  nodeIds,
  profileId,
  token,
}: {
  after?: string | null;
  before?: string | null;
  first?: number;
  homeAfter?: string | null;
  homeBefore?: string | null;
  last?: number;
  nodeIds: string[];
  profileId: string;
  token?: string;
}) =>
  requestGraphQL<RemotePostReadData>(
    `query MaterializedRemotePostRead(
      $after: String
      $before: String
      $first: Int
      $last: Int
      $homeAfter: String
      $homeBefore: String
      $nodeIds: [ID!]!
      $profileId: ID!
    ) {
      nodes(ids: $nodeIds) {
        __typename
        ... on Post {
          id
          createdAt
          visibility
          content {
            id
            document
            bodyText
            contentWarning
            createdAt
          }
        }
        ... on PostContent {
          id
          document
          bodyText
          contentWarning
          createdAt
        }
      }
      profile: node(id: $profileId) {
        ... on Profile {
          posts(first: $first, after: $after, last: $last, before: $before) {
            edges { cursor node { id } }
            pageInfo { endCursor hasNextPage hasPreviousPage }
          }
        }
      }
      homeTimeline(first: $first, after: $homeAfter, last: $last, before: $homeBefore) {
        edges { cursor node { id } }
        pageInfo { endCursor hasNextPage hasPreviousPage }
      }
    }`,
    {
      after: after ?? null,
      before: before ?? null,
      first,
      homeAfter: homeAfter === undefined ? (after ?? null) : homeAfter,
      homeBefore: homeBefore === undefined ? (before ?? null) : homeBefore,
      last,
      nodeIds,
      profileId,
    },
    token,
  );

const assertNoGraphQLErrors = (result: GraphQLResult<unknown>) => {
  assert.equal(result.errors, undefined, JSON.stringify(result.errors));
};

const assertGraphQLErrorCode = (result: GraphQLResult<unknown>, code: string) => {
  assert.equal(result.data, null);
  assert.equal(result.errors?.[0]?.extensions?.code, code, JSON.stringify(result.errors));
};

const connectionIds = (connection: RemotePostConnection | null | undefined) =>
  connection?.edges.map(({ node }) => node.id) ?? [];

const assertRemotePostReadDenied = (
  result: GraphQLResult<RemotePostReadData>,
  nodeCount: number,
  profilePosts: 'empty' | 'null',
) => {
  assertNoGraphQLErrors(result);
  assert.deepEqual(
    result.data?.nodes,
    Array.from({ length: nodeCount }, () => null),
  );
  if (profilePosts === 'empty') {
    assert.ok(result.data?.profile);
    assert.deepEqual(connectionIds(result.data.profile.posts), []);
  } else {
    assert.deepEqual(result.data?.profile, { posts: null });
  }
  assert.deepEqual(connectionIds(result.data?.homeTimeline), []);
};

const createRemoteInstance = async ({
  domain = remoteDomain,
  id,
  state = InstanceState.ACTIVE,
}: {
  domain?: string;
  id?: string;
  state?: InstanceState;
} = {}) =>
  db
    .insert(Instances)
    .values({
      canonicalOrigin: `https://${domain}`,
      domain,
      kind: InstanceKind.ACTIVITYPUB,
      state,
      ...(id === undefined ? {} : { id }),
    })
    .returning()
    .then(firstOrThrow);

const createLocalInstance = async ({
  domain,
  state = InstanceState.ACTIVE,
}: {
  domain: string;
  state?: InstanceState;
}) =>
  db
    .insert(Instances)
    .values({
      canonicalOrigin: `https://${domain}`,
      domain,
      kind: InstanceKind.LOCAL,
      state,
    })
    .returning()
    .then(firstOrThrow);

const createProfile = async ({
  followPolicy = ProfileFollowPolicy.OPEN,
  followersCount,
  followingCount,
  handle,
  id,
  instanceId,
  state = ProfileState.ACTIVE,
}: {
  followPolicy?: ProfileFollowPolicy;
  followersCount?: number;
  followingCount?: number;
  handle: string;
  id?: string;
  instanceId: string;
  state?: ProfileState;
}) =>
  db
    .insert(Profiles)
    .values({
      displayName: handle,
      followPolicy,
      ...(followersCount === undefined ? {} : { followersCount }),
      ...(followingCount === undefined ? {} : { followingCount }),
      handle,
      ...(id === undefined ? {} : { id }),
      instanceId,
      normalizedHandle: normalizeHandle(handle),
      state,
    })
    .returning()
    .then(firstOrThrow);

const createStoredActivityPubAuthor = async ({
  domain,
  handle,
  instanceId,
}: {
  domain: string;
  handle: string;
  instanceId?: string;
}) => {
  const instance = await createRemoteInstance({
    domain,
    ...(instanceId === undefined ? {} : { id: instanceId }),
  });
  const profile = await createProfile({ handle, instanceId: instance.id });
  const actorUri = `https://${domain}/users/${handle}`;
  await db.insert(ActivityPubActors).values({
    profileId: profile.id,
    type: ActivityPubActorType.PERSON,
    uri: actorUri,
  });

  return { actorUri, instance, profile };
};

const materializeRemotePost = async ({
  actorUri,
  content = '<p>Materialized content</p>',
  objectUri,
  publishedAt = null,
  receivedAt = Temporal.Instant.from('2026-07-16T00:00:00Z'),
  replyTarget,
  summary = null,
  visibility,
}: {
  actorUri: string;
  content?: string;
  objectUri: string;
  publishedAt?: Temporal.Instant | null;
  receivedAt?: Temporal.Instant;
  replyTarget?: string;
  summary?: string | null;
  visibility: typeof PostVisibility.PUBLIC | typeof PostVisibility.UNLISTED;
}) => {
  const note = new Note({
    attribution: new URL(actorUri),
    ...(visibility === PostVisibility.PUBLIC
      ? { to: PUBLIC_COLLECTION }
      : { cc: PUBLIC_COLLECTION }),
    content,
    id: new URL(objectUri),
    mediaType: 'text/html',
    published: publishedAt,
    ...(replyTarget ? { replyTarget: new URL(replyTarget) } : {}),
    summary,
  });
  const documentLoader = mock.fn(async () => {
    throw new Error('Embedded Note materialization must not fetch');
  });

  await handleInboundCreate(
    {
      canonicalOrigin: publicOrigin,
      documentLoader,
      parseUri: () => null,
    } as unknown as Parameters<typeof handleInboundCreate>[0],
    new Create({ actor: new URL(actorUri), object: note }),
    receivedAt,
  );
  assert.equal(documentLoader.mock.calls.length, 0);

  const mapping = await db
    .select()
    .from(ActivityPubPosts)
    .where(eq(ActivityPubPosts.uri, objectUri))
    .then(firstOrThrow);
  const post = await db.select().from(Posts).where(eq(Posts.id, mapping.postId)).then(firstOrThrow);
  assert.ok(post.currentContentId);
  const materializedContent = await db
    .select()
    .from(PostContents)
    .where(eq(PostContents.id, post.currentContentId))
    .then(firstOrThrow);

  return { content: materializedContent, mapping, post };
};

const createRepost = async ({
  id,
  profileId,
  repostSourceId,
}: {
  id?: string;
  profileId: string;
  repostSourceId: string;
}) =>
  db
    .insert(Posts)
    .values({
      ...(id === undefined ? {} : { id }),
      profileId,
      repostSourceId,
      state: PostState.ACTIVE,
      visibility: PostVisibility.PUBLIC,
    })
    .returning()
    .then(firstOrThrow);

const createContentfulPost = async ({
  id,
  profileId,
  replyParentId,
  repostSourceId,
  visibility = PostVisibility.PUBLIC,
}: {
  id?: string;
  profileId: string;
  replyParentId?: string;
  repostSourceId?: string;
  visibility?: PostVisibility;
}) => {
  const post = await db
    .insert(Posts)
    .values({
      ...(id === undefined ? {} : { id }),
      profileId,
      state: PostState.ACTIVE,
      visibility,
    })
    .returning()
    .then(firstOrThrow);
  const content = await db
    .insert(PostContents)
    .values({ document: postContentDocumentFromText('content'), postId: post.id })
    .returning()
    .then(firstOrThrow);

  return db
    .update(Posts)
    .set({
      currentContentId: content.id,
      ...(replyParentId === undefined ? {} : { replyParentId }),
      ...(repostSourceId === undefined ? {} : { repostSourceId }),
    })
    .where(eq(Posts.id, post.id))
    .returning()
    .then(firstOrThrow);
};

const createRemoteActor = (
  profileId: string,
  domain: string,
  { withInbox = true }: { withInbox?: boolean } = {},
) =>
  db.insert(ActivityPubActors).values({
    inboxUri: withInbox ? `https://${domain}/users/remote/inbox` : null,
    profileId,
    sharedInboxUri: `https://${domain}/inbox`,
    type: 'PERSON',
    uri: `https://${domain}/users/remote`,
  });

const createAuthenticatedSession = async ({
  role = AccountProfileRole.OWNER,
  selectedProfile = true,
}: { role?: AccountProfileRole; selectedProfile?: boolean } = {}) => {
  const account = await db
    .insert(Accounts)
    .values({
      displayName: 'Test Account',
      oidcSubject: `subject-${crypto.randomUUID()}`,
      state: AccountState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  const profile = await createProfile({
    handle: `viewer-${crypto.randomUUID().slice(0, 8)}`,
    instanceId: localInstanceId,
  });
  await db.insert(AccountProfiles).values({
    accountId: account.id,
    profileId: profile.id,
    role,
  });
  const token = `token-${crypto.randomUUID()}`;
  const session = await db
    .insert(Sessions)
    .values({
      accountId: account.id,
      activeProfileId: selectedProfile ? profile.id : null,
      state: SessionState.ACTIVE,
      tokenHash: hashSessionToken(token),
    })
    .returning()
    .then(firstOrThrow);

  return { account, profile, session, token };
};

const createOwnerMembershipProfile = async (
  accountId: string,
  state: ProfileState = ProfileState.ACTIVE,
) => {
  const profile = await createProfile({
    handle: `quota${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`,
    instanceId: localInstanceId,
    state,
  });
  await db.insert(AccountProfiles).values({
    accountId,
    profileId: profile.id,
    role: AccountProfileRole.OWNER,
  });
  return profile;
};

const countAccountProfileMemberships = async (accountId: string) =>
  db
    .select({ value: count() })
    .from(AccountProfiles)
    .where(eq(AccountProfiles.accountId, accountId))
    .then(firstOrThrow)
    .then(({ value }) => value);

const createReadyMedia = async (accountId: string, profileId: string, label: string) =>
  db
    .insert(Media)
    .values({
      accountId,
      mediaType: 'image/webp',
      profileId,
      readyAt: Temporal.Instant.from('2026-07-30T00:00:00Z'),
      source: MediaSource.LOCAL,
      state: MediaState.READY,
      storageReference: `${label}-${crypto.randomUUID()}`,
      uploadExpiresAt: Temporal.Instant.from('2026-07-30T00:05:00Z'),
      url: `https://media.example/${label}.webp`,
    })
    .returning()
    .then(firstOrThrow);

const countRows = async (
  table: typeof Instances | typeof Profiles | typeof ProfileFollows | typeof ProfileFollowRequests,
): Promise<number> =>
  db
    .select({ value: count() })
    .from(table)
    .then(firstOrThrow)
    .then((row) => row.value);

const readProfileTags = async (profileId: string) =>
  db
    .select({ name: Hashtags.name })
    .from(ProfileHashtags)
    .innerJoin(Hashtags, eq(Hashtags.id, ProfileHashtags.hashtagId))
    .where(eq(ProfileHashtags.profileId, profileId))
    .then((rows) => rows.map(({ name }) => name).sort());

const resetFixtures = async () => {
  await waitForProfileFollowWorkflows();
  await db.update(Posts).set({ currentContentId: null, repostSourceId: null });
  await db.delete(Sessions);
  await db.delete(PostContents);
  await db.delete(Posts);
  await db.delete(ProfileFollowRequests);
  await db.delete(ProfileFollows);
  await db.delete(Media);
  await db.delete(AccountProfiles);
  await db.delete(Accounts);
  await db.delete(Profiles);
  await db.delete(Instances).where(eq(Instances.kind, InstanceKind.ACTIVITYPUB));
  await db
    .delete(Instances)
    .where(and(eq(Instances.kind, InstanceKind.LOCAL), ne(Instances.id, localInstanceId)));
};

const truncateDatabase = async () => {
  assertTestDatabaseUrl();

  await pg.unsafe(`
    DO $$
    DECLARE
      truncate_statement text;
    BEGIN
      SELECT 'TRUNCATE TABLE ' || string_agg(format('%I.%I', schemaname, tablename), ', ') || ' CASCADE'
      INTO truncate_statement
      FROM pg_tables
      WHERE schemaname = 'public';

      IF truncate_statement IS NOT NULL THEN
        EXECUTE truncate_statement;
      END IF;
    END $$;
  `);
};

const assertTestDatabaseUrl = () => {
  const testDatabaseUrl = new URL(process.env.DATABASE_URL ?? '');
  const loopbackHosts = new Set(['127.0.0.1', '[::1]', 'localhost']);

  assert.ok(loopbackHosts.has(testDatabaseUrl.hostname));
  assert.match(testDatabaseUrl.pathname, /^\/kosmo_test(?:_[a-z0-9_]+)?$/);
};
