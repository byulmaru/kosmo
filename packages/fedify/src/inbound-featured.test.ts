import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { Add, Remove } from '@fedify/vocab';
import {
  ActivityPubActorType,
  InstanceKind,
  InstanceState,
  ProfileFollowPolicy,
  ProfileState,
} from '@kosmo/core/enums';
import { temporalClient } from '@kosmo/core/temporal/client';
import { remoteProfileFeaturedWorkflow } from '@kosmo/core/temporal/workflows';
import { ne } from 'drizzle-orm';
import type { TestContext } from 'node:test';
import type { InboxContext } from '@fedify/fedify';
import type * as CoreDb from '@kosmo/core/db';
import type * as CoreSeed from '@kosmo/core/db/seed';
import type { handleInboundFeaturedChange as HandleInboundFeaturedChange } from './inbound-featured';

const publicOrigin = 'http://127.0.0.1:4173';
const databaseUrl = process.env.DATABASE_URL ?? 'postgres://kosmo:kosmo@localhost:54329/kosmo_test';
const actorUri = new URL('https://remote.example/users/alice');
const featuredUri = new URL('https://remote.example/users/alice/featured');
const otherOriginFeaturedUri = new URL('https://other.example/users/alice/featured');
const noteUri = new URL('https://remote.example/notes/1');

let ActivityPubActors: typeof CoreDb.ActivityPubActors;
let db: typeof CoreDb.db;
let firstOrThrow: typeof CoreDb.firstOrThrow;
let Instances: typeof CoreDb.Instances;
let pg: typeof CoreDb.pg;
let Profiles: typeof CoreDb.Profiles;
let handleInboundFeaturedChange: typeof HandleInboundFeaturedChange;
let localInstanceId: string;

describe('inbound featured Add/Remove', () => {
  before(async () => {
    process.env.DATABASE_URL = databaseUrl;
    process.env.PUBLIC_ORIGIN = publicOrigin;
    ({ ActivityPubActors, db, firstOrThrow, Instances, pg, Profiles } =
      await import('@kosmo/core/db'));
    const { seedDatabase } = (await import('@kosmo/core/db/seed')) as typeof CoreSeed;
    ({ handleInboundFeaturedChange } = await import('./inbound-featured'));
    const { localInstance } = await seedDatabase({ publicOrigin });
    localInstanceId = localInstance.id;
  });

  beforeEach(async () => {
    await db.delete(Profiles);
    await db.delete(Instances).where(ne(Instances.id, localInstanceId));
  });

  after(async () => {
    await db.delete(Profiles);
    await db.delete(Instances).where(ne(Instances.id, localInstanceId));
    await pg.end();
  });

  test('starts the featured sync of a stored actor on Add', async (t) => {
    const profile = await createRemoteActor(actorUri);
    const starts = recordWorkflowStarts(t);

    await handleInboundFeaturedChange(context(), addActivity(featuredUri));

    assert.deepEqual(starts, [
      {
        args: [{ actorUri: actorUri.href, featuredUri: featuredUri.href, profileId: profile.id }],
        workflow: remoteProfileFeaturedWorkflow.workflow,
      },
    ]);
  });

  test('starts the featured sync of a stored actor on Remove', async (t) => {
    const profile = await createRemoteActor(actorUri);
    const starts = recordWorkflowStarts(t);

    await handleInboundFeaturedChange(context(), removeActivity(featuredUri));

    assert.deepEqual(starts, [
      {
        args: [{ actorUri: actorUri.href, featuredUri: featuredUri.href, profileId: profile.id }],
        workflow: remoteProfileFeaturedWorkflow.workflow,
      },
    ]);
  });

  test('does not start a sync for an actor that is not stored', async (t) => {
    const starts = recordWorkflowStarts(t);

    await handleInboundFeaturedChange(context(), addActivity(featuredUri));

    assert.deepEqual(starts, []);
  });

  test('does not start a sync when the target has another origin than the actor', async (t) => {
    await createRemoteActor(actorUri);
    const starts = recordWorkflowStarts(t);

    await handleInboundFeaturedChange(context(), addActivity(otherOriginFeaturedUri));

    assert.deepEqual(starts, []);
  });

  // 실제 Temporal에 닿지 않도록 start를 실패시키고, 호출된 Workflow와 인자만 기록한다.
  // startRemoteFeaturedSync는 실패를 로그로만 남기므로 테스트 결과에 영향을 주지 않는다.
  const recordWorkflowStarts = (t: TestContext) => {
    const starts: Array<{ args: unknown; workflow: unknown }> = [];
    t.mock.method(console, 'error', () => undefined);
    t.mock.method(
      temporalClient.workflow,
      'start',
      async (workflow: unknown, options: { args?: unknown }) => {
        starts.push({ args: options.args, workflow });
        throw new Error('Temporal unavailable');
      },
    );
    return starts;
  };

  const createRemoteActor = async (uri: URL) => {
    const instance = await db
      .insert(Instances)
      .values({
        canonicalOrigin: uri.origin,
        domain: uri.hostname,
        kind: InstanceKind.ACTIVITYPUB,
        state: InstanceState.ACTIVE,
      })
      .returning()
      .then(firstOrThrow);
    const profile = await db
      .insert(Profiles)
      .values({
        displayName: 'alice',
        followPolicy: ProfileFollowPolicy.OPEN,
        handle: 'alice',
        instanceId: instance.id,
        normalizedHandle: 'alice',
        state: ProfileState.ACTIVE,
      })
      .returning()
      .then(firstOrThrow);
    await db.insert(ActivityPubActors).values({
      lastFetchedAt: Temporal.Now.instant(),
      profileId: profile.id,
      type: ActivityPubActorType.PERSON,
      uri: uri.href,
    });
    return profile;
  };
});

const context = () => ({}) as InboxContext<void>;

const addActivity = (target: URL) =>
  new Add({
    actor: actorUri,
    id: new URL(`/activities/add-${crypto.randomUUID()}`, actorUri),
    object: noteUri,
    target,
  });

const removeActivity = (target: URL) =>
  new Remove({
    actor: actorUri,
    id: new URL(`/activities/remove-${crypto.randomUUID()}`, actorUri),
    object: noteUri,
    target,
  });
