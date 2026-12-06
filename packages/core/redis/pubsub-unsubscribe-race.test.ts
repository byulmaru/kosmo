import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@redis/client';
import { disposeRedisPubSub, redisEventTarget } from './pubsub.ts';
import type { RedisClientType } from '@redis/client';

const testRedisUrl = process.env.KOSMO_TEST_REDIS_URL;

async function waitForSubscriberCount(
  redis: RedisClientType,
  channel: string,
  count: number,
): Promise<void> {
  const deadline = performance.now() + 5_000;
  while (performance.now() < deadline) {
    const subscriberCounts = await redis.pubSubNumSub(channel);
    if ((subscriberCounts[channel] ?? 0) === count) {
      return;
    }
    await delay(25);
  }
  assert.equal((await redis.pubSubNumSub(channel))[channel] ?? 0, count);
}

test(
  'unsubscribes a listener removed while the previous last listener is still unsubscribing',
  { skip: !testRedisUrl },
  async (t) => {
    const previousRedisUrl = process.env.REDIS_URL;
    process.env.REDIS_URL = testRedisUrl;
    const redis = createClient({ url: testRedisUrl! });
    redis.on('error', () => undefined);
    t.after(async () => {
      disposeRedisPubSub();
      await redis.close();
      if (previousRedisUrl === undefined) {
        delete process.env.REDIS_URL;
      } else {
        process.env.REDIS_URL = previousRedisUrl;
      }
    });
    await redis.connect();

    const channel = `test:redis:unsubscribe-race:${randomUUID()}`;
    const first = () => undefined;
    const second = () => undefined;
    const late = () => undefined;
    redisEventTarget.addEventListener(channel, first);
    redisEventTarget.addEventListener(channel, second);
    await waitForSubscriberCount(redis, channel, 1);

    // A Session revocation ends the existing subscriptions while a new one opens and closes at once.
    redisEventTarget.removeEventListener(channel, first);
    redisEventTarget.removeEventListener(channel, second);
    redisEventTarget.addEventListener(channel, late);
    redisEventTarget.removeEventListener(channel, late);

    await waitForSubscriberCount(redis, channel, 0);
  },
);
