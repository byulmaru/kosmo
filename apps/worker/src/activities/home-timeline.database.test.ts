import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { db, firstOrThrow, Instances, pg, Posts, ProfileFollows, Profiles } from '@kosmo/core/db';
import {
  InstanceKind,
  InstanceState,
  PostState,
  PostVisibility,
  ProfileFollowPolicy,
  ProfileState,
} from '@kosmo/core/enums';
import { invalidateHomeTimelines, readHomeTimelineCache } from '@kosmo/core/home-timeline/cache';
import { disposeRedisPubSub } from '@kosmo/core/redis/pubsub';
import { MockActivityEnvironment } from '@temporalio/testing';
import { eq } from 'drizzle-orm';
import { insertHomeTimelinePostActivity } from './home-timeline';

const redisUrl = process.env.KOSMO_TEST_REDIS_URL;
if (redisUrl) {
  process.env.REDIS_URL = redisUrl;
}
const profileIds: string[] = [];

after(async () => {
  try {
    await invalidateHomeTimelines({ profileIds });
  } finally {
    disposeRedisPubSub();
    await pg.end();
  }
});

const waitForRedis = async () => {
  const deadline = performance.now() + 5_000;
  while (performance.now() < deadline) {
    try {
      await invalidateHomeTimelines({ profileIds: [crypto.randomUUID()] });
      return;
    } catch {
      await delay(25);
    }
  }
  assert.fail('Redis test service did not become ready');
};

const createProfile = async () => {
  const handle = crypto.randomUUID();
  const instance = await db
    .insert(Instances)
    .values({ domain: `${handle}.example`, kind: InstanceKind.LOCAL, state: InstanceState.ACTIVE })
    .returning()
    .then(firstOrThrow);
  const profile = await db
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
  profileIds.push(profile.id);
  return profile.id;
};

test(
  'Home insertion trusts the shared eligibility check only on its first attempt',
  { skip: !redisUrl },
  async () => {
    await waitForRedis();
    const author = await createProfile();
    const follower = await createProfile();
    const unfollower = await createProfile();
    await db.insert(ProfileFollows).values(
      [follower, unfollower].map((followerProfileId) => ({
        followerProfileId,
        followeeProfileId: author,
      })),
    );
    const post = await db
      .insert(Posts)
      .values({ profileId: author, state: PostState.ACTIVE, visibility: PostVisibility.PUBLIC })
      .returning()
      .then(firstOrThrow);
    await db.delete(ProfileFollows).where(eq(ProfileFollows.followerProfileId, unfollower));

    const insert = (profileId: string, attempt: number, eligibilityChecked?: boolean) =>
      new MockActivityEnvironment({ attempt }).run(insertHomeTimelinePostActivity, {
        postId: post.id,
        profileId,
        eligibilityChecked,
      });
    const timeline = async (profileId: string) =>
      (await readHomeTimelineCache({ profileId, limit: 1 }))?.entries.map(({ postId }) => postId);

    await insert(follower, 2, true);
    await insert(unfollower, 2, true);
    await insert(unfollower, 1);
    assert.deepEqual(await timeline(follower), [post.id]);
    assert.equal(await timeline(unfollower), undefined);

    await insert(unfollower, 1, true);
    assert.deepEqual(await timeline(unfollower), [post.id]);
  },
);
