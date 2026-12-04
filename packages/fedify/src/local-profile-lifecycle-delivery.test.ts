import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { after, afterEach, mock, test } from 'node:test';
import { Delete, Person, PUBLIC_COLLECTION, Update } from '@fedify/vocab';
import {
  ActivityPubActors,
  db,
  firstOrThrow,
  Instances,
  pg,
  ProfileFollows,
  Profiles,
} from '@kosmo/core/db';
import {
  ActivityPubActorType,
  InstanceKind,
  InstanceState,
  ProfileFollowPolicy,
  ProfileState,
} from '@kosmo/core/enums';
import { eq } from 'drizzle-orm';
import { localOutboundFederation } from './local-outbound-federation';
import {
  sendLocalProfileDelete,
  sendLocalProfileSuspensionUpdate,
} from './local-profile-lifecycle-delivery';
import type { Context } from '@fedify/fedify';
import type { Activity, Recipient } from '@fedify/vocab';
import type { LocalOutboundContextData } from './local-outbound-federation';

afterEach(() => {
  mock.restoreAll();
});

after(async () => pg.end());

test('삭제된 Profile은 원격 팔로워와 원격 팔로이 서버에 Delete(Actor)를 보낸다', async () => {
  const local = await createLocalProfile();
  const follower = await createRemoteActor({ sharedInbox: true });
  const followee = await createRemoteActor({});
  const suspended = await createRemoteActor({ instanceState: InstanceState.SUSPENDED });
  await db.insert(ProfileFollows).values([
    { followeeProfileId: local.profile.id, followerProfileId: follower.profileId },
    { followeeProfileId: local.profile.id, followerProfileId: suspended.profileId },
    { followeeProfileId: followee.profileId, followerProfileId: local.profile.id },
  ]);
  const fixture = await createContextFixture(local);
  await disable(local.profile.id);
  mock.method(localOutboundFederation, 'createContext', () => fixture.context);

  await sendLocalProfileDelete({
    deleteId: '00000000-0000-8000-8000-000000000011',
    profileId: local.profile.id,
  });

  assert.equal(fixture.calls.length, 1);
  const [call] = fixture.calls;
  assert.ok(call?.activity instanceof Delete);
  assert.equal(
    call.activity.id?.href,
    `${fixture.actorUri.href}/deletes/00000000-0000-8000-8000-000000000011`,
  );
  assert.equal(call.activity.actorId?.href, fixture.actorUri.href);
  assert.equal(call.activity.objectId?.href, fixture.actorUri.href);
  assert.deepEqual(
    call.activity.toIds.map((uri) => uri.href),
    [PUBLIC_COLLECTION.href],
  );
  assert.deepEqual(call.sender, { identifier: local.profile.id });
  assert.deepEqual(call.options, {
    orderingKey: `profile-actor:${local.profile.id}`,
    preferSharedInbox: true,
  });
  assert.deepEqual(
    call.recipients.map((recipient) => recipient.id?.href).toSorted(),
    [follower.actorUri, followee.actorUri].toSorted(),
  );
});

test('Disabled Profile의 서명 키는 Active 조회가 실패해도 저장된 키로 읽힌다', async () => {
  const local = await createLocalProfile();
  const context = localOutboundFederation.createContext(new URL(local.canonicalOrigin), {
    localInstanceId: local.instanceId,
  });
  const activeKeys = await context.getActorKeyPairs(local.profile.id);
  await disable(local.profile.id);

  const disabledKeys = await context.getActorKeyPairs(local.profile.id);

  assert.ok(activeKeys.length > 0);
  assert.deepEqual(
    disabledKeys.map((keyPair) => keyPair.keyId.href),
    activeKeys.map((keyPair) => keyPair.keyId.href),
  );
});

test('아직 Active인 Profile에는 Delete(Actor)를 보내지 않는다', async () => {
  const local = await createLocalProfile();
  const follower = await createRemoteActor({});
  await db.insert(ProfileFollows).values({
    followeeProfileId: local.profile.id,
    followerProfileId: follower.profileId,
  });
  const fixture = await createContextFixture(local);
  mock.method(localOutboundFederation, 'createContext', () => fixture.context);

  await sendLocalProfileDelete({
    deleteId: '00000000-0000-8000-8000-000000000012',
    profileId: local.profile.id,
  });

  assert.equal(fixture.calls.length, 0);
});

test('한 번도 연합 키를 만들지 않은 Profile은 전송하지 않는다', async () => {
  const local = await createLocalProfile();
  await disable(local.profile.id);
  const sendActivity = mock.fn();
  const actual = localOutboundFederation.createContext(new URL(local.canonicalOrigin), {
    localInstanceId: local.instanceId,
  });
  mock.method(
    localOutboundFederation,
    'createContext',
    () =>
      ({
        getActorKeyPairs: actual.getActorKeyPairs.bind(actual),
        getActorUri: actual.getActorUri.bind(actual),
        sendActivity,
      }) as unknown as Context<LocalOutboundContextData>,
  );

  await sendLocalProfileDelete({
    deleteId: '00000000-0000-8000-8000-000000000013',
    profileId: local.profile.id,
  });

  assert.equal(sendActivity.mock.callCount(), 0);
});

test('recipient delivery 실패는 Activity retry가 받을 수 있도록 reject한다', async () => {
  const local = await createLocalProfile();
  const follower = await createRemoteActor({});
  await db.insert(ProfileFollows).values({
    followeeProfileId: local.profile.id,
    followerProfileId: follower.profileId,
  });
  const fixture = await createContextFixture(local, true);
  await disable(local.profile.id);
  mock.method(localOutboundFederation, 'createContext', () => fixture.context);

  await assert.rejects(
    sendLocalProfileDelete({
      deleteId: '00000000-0000-8000-8000-000000000014',
      profileId: local.profile.id,
    }),
    /delivery failed/,
  );
});

test('정지된 Profile은 표시 정보를 뺀 suspended actor Update를 팔로워와 팔로이 서버에 보낸다', async () => {
  const local = await createLocalProfile();
  const follower = await createRemoteActor({ sharedInbox: true });
  const followee = await createRemoteActor({});
  await db.insert(ProfileFollows).values([
    { followeeProfileId: local.profile.id, followerProfileId: follower.profileId },
    { followeeProfileId: followee.profileId, followerProfileId: local.profile.id },
  ]);
  const fixture = await createContextFixture(local);
  await setState(local.profile.id, ProfileState.SUSPENDED);
  mock.method(localOutboundFederation, 'createContext', () => fixture.context);

  await sendLocalProfileSuspensionUpdate({
    profileId: local.profile.id,
    suspended: true,
    updateId: '00000000-0000-8000-8000-000000000021',
  });

  assert.equal(fixture.calls.length, 1);
  const [call] = fixture.calls;
  assert.ok(call?.activity instanceof Update);
  assert.deepEqual(call.options, {
    orderingKey: `profile-actor:${local.profile.id}`,
    preferSharedInbox: true,
  });
  assert.equal(
    call.activity.id?.href,
    `${fixture.actorUri.href}/updates/00000000-0000-8000-8000-000000000021`,
  );
  assert.deepEqual(
    call.activity.toIds.map((uri) => uri.href),
    [fixture.followersUri.href],
  );
  const object = await call.activity.getObject();
  assert.ok(object instanceof Person);
  assert.equal(object.id?.href, fixture.actorUri.href);
  assert.equal(object.suspended, true);
  assert.equal(object.preferredUsername?.toString(), local.profile.handle);
  assert.equal(object.name, null);
  assert.equal(object.summary, null);
  assert.equal(object.featuredId, null);
  assert.ok(object.publicKeyId);
  assert.ok(object.inboxId);
  assert.deepEqual(
    call.recipients.map((recipient) => recipient.id?.href).toSorted(),
    [follower.actorUri, followee.actorUri].toSorted(),
  );
});

test('정지 해제는 suspended 표시가 없는 전체 actor Update를 보낸다', async () => {
  const local = await createLocalProfile();
  const follower = await createRemoteActor({});
  await db.insert(ProfileFollows).values({
    followeeProfileId: local.profile.id,
    followerProfileId: follower.profileId,
  });
  const fixture = await createContextFixture(local);
  mock.method(localOutboundFederation, 'createContext', () => fixture.context);

  await sendLocalProfileSuspensionUpdate({
    profileId: local.profile.id,
    suspended: false,
    updateId: '00000000-0000-8000-8000-000000000022',
  });

  const call = fixture.calls[0];
  assert.deepEqual(call?.options, {
    orderingKey: `profile-actor:${local.profile.id}`,
    preferSharedInbox: true,
  });
  const activity = call?.activity;
  assert.ok(activity instanceof Update);
  const object = await activity.getObject();
  assert.ok(object instanceof Person);
  assert.equal(object.suspended, null);
  assert.equal(object.name?.toString(), local.profile.displayName);
});

test('해제 뒤 늦게 실행된 정지 전송과 정지 중 해제 전송은 보내지 않는다', async () => {
  const local = await createLocalProfile();
  const follower = await createRemoteActor({});
  await db.insert(ProfileFollows).values({
    followeeProfileId: local.profile.id,
    followerProfileId: follower.profileId,
  });
  const fixture = await createContextFixture(local);
  mock.method(localOutboundFederation, 'createContext', () => fixture.context);

  await sendLocalProfileSuspensionUpdate({
    profileId: local.profile.id,
    suspended: true,
    updateId: '00000000-0000-8000-8000-000000000023',
  });
  await setState(local.profile.id, ProfileState.SUSPENDED);
  await sendLocalProfileSuspensionUpdate({
    profileId: local.profile.id,
    suspended: false,
    updateId: '00000000-0000-8000-8000-000000000024',
  });

  assert.equal(fixture.calls.length, 0);
});

test('정지와 해제 전송은 같은 Profile 순서 키를 쓴다', async () => {
  const local = await createLocalProfile();
  const follower = await createRemoteActor({});
  await db.insert(ProfileFollows).values({
    followeeProfileId: local.profile.id,
    followerProfileId: follower.profileId,
  });
  const fixture = await createContextFixture(local);
  await setState(local.profile.id, ProfileState.SUSPENDED);
  mock.method(localOutboundFederation, 'createContext', () => fixture.context);

  await sendLocalProfileSuspensionUpdate({
    profileId: local.profile.id,
    suspended: true,
    updateId: '00000000-0000-8000-8000-000000000025',
  });
  await setState(local.profile.id, ProfileState.ACTIVE);
  await sendLocalProfileSuspensionUpdate({
    profileId: local.profile.id,
    suspended: false,
    updateId: '00000000-0000-8000-8000-000000000026',
  });

  assert.equal(fixture.calls.length, 2);
  const [suspendedCall, restoredCall] = fixture.calls;
  const orderingKey = `profile-actor:${local.profile.id}`;
  assert.equal(suspendedCall?.options.orderingKey, orderingKey);
  assert.equal(restoredCall?.options.orderingKey, orderingKey);
  const suspendedActivity = suspendedCall?.activity;
  const restoredActivity = restoredCall?.activity;
  assert.ok(suspendedActivity instanceof Update);
  assert.ok(restoredActivity instanceof Update);
  const suspendedObject = await suspendedActivity.getObject();
  const restoredObject = await restoredActivity.getObject();
  assert.ok(suspendedObject instanceof Person);
  assert.ok(restoredObject instanceof Person);
  assert.equal(suspendedObject.suspended, true);
  assert.equal(restoredObject.suspended, null);
});

type LocalFixture = Awaited<ReturnType<typeof createLocalProfile>>;

interface SendActivityCall {
  readonly activity: Activity;
  readonly options: { readonly preferSharedInbox: boolean; readonly orderingKey?: string };
  readonly recipients: Recipient[];
  readonly sender: { readonly identifier: string };
}

const disable = (profileId: string) => setState(profileId, ProfileState.DISABLED);

const setState = (profileId: string, state: ProfileState) =>
  db.update(Profiles).set({ state }).where(eq(Profiles.id, profileId));

/** Publishes the actor keys while the Profile is still Active, as a real federated Profile would. */
const createContextFixture = async (local: LocalFixture, fail = false) => {
  const actual = localOutboundFederation.createContext(new URL(local.canonicalOrigin), {
    localInstanceId: local.instanceId,
  });
  await actual.getActorKeyPairs(local.profile.id);
  const calls: SendActivityCall[] = [];
  const context = {
    canonicalOrigin: actual.canonicalOrigin,
    getActorKeyPairs: actual.getActorKeyPairs.bind(actual),
    getActorUri: actual.getActorUri.bind(actual),
    getFeaturedUri: actual.getFeaturedUri.bind(actual),
    getFollowersUri: actual.getFollowersUri.bind(actual),
    getFollowingUri: actual.getFollowingUri.bind(actual),
    sendActivity: async (
      sender: { identifier: string },
      recipients: Recipient | Recipient[],
      activity: Activity,
      options: { preferSharedInbox: boolean; orderingKey?: string },
    ) => {
      if (fail) {
        throw new Error('delivery failed');
      }
      calls.push({
        activity,
        options,
        recipients: Array.isArray(recipients) ? recipients : [recipients],
        sender,
      });
    },
  } as unknown as Context<LocalOutboundContextData>;

  return {
    actorUri: actual.getActorUri(local.profile.id),
    calls,
    context,
    followersUri: actual.getFollowersUri(local.profile.id),
  };
};

const createLocalProfile = async () => {
  const suffix = crypto.randomUUID();
  const canonicalOrigin = `https://${suffix}.local.example`;
  const instance = await db
    .insert(Instances)
    .values({
      canonicalOrigin,
      domain: `${suffix}.local.example`,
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
      state: ProfileState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  return { canonicalOrigin, instanceId: instance.id, profile };
};

const createRemoteActor = async ({
  instanceState = InstanceState.ACTIVE,
  sharedInbox = false,
}: {
  instanceState?: InstanceState;
  sharedInbox?: boolean;
}) => {
  const suffix = crypto.randomUUID();
  const instance = await db
    .insert(Instances)
    .values({
      domain: `${suffix}.remote.example`,
      kind: InstanceKind.ACTIVITYPUB,
      state: instanceState,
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
      state: ProfileState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  const actorUri = `https://${instance.domain}/users/${suffix}`;
  await db.insert(ActivityPubActors).values({
    inboxUri: `${actorUri}/inbox`,
    profileId: profile.id,
    sharedInboxUri: sharedInbox ? `https://${instance.domain}/inbox` : null,
    type: ActivityPubActorType.PERSON,
    uri: actorUri,
  });
  return { actorUri, profileId: profile.id };
};
