import { createClient } from '@redis/client';
import type { PubSubEventTarget } from '@graphql-yoga/subscription';
import type { RedisClientType } from '@redis/client';

type PubSubTopicMap = {
  [topic: string]: [] | [unknown] | [string | number, unknown];
};

type RedisListener = (message: string, channel: string) => void;

type RedisSubscription = {
  readonly listener: RedisListener;
  subscribed: Promise<boolean>;
};

function logRedisPubSubError(error: unknown): void {
  console.error('Redis PubSub error', {
    name: error instanceof Error ? error.name : 'UnknownError',
  });
}

let attemptedConnection = false;
let disposed = false;
let publisher: RedisClientType | undefined;
let subscriber: RedisClientType | undefined;
const redisListeners = new WeakMap<object, Map<string, RedisSubscription>>();
const pendingUnsubscribes = new Map<string, Promise<unknown>>();

function initializeRedisClients(): void {
  if (attemptedConnection || disposed) {
    return;
  }
  attemptedConnection = true;

  const url = process.env.REDIS_URL?.trim();
  if (!url) {
    return;
  }

  try {
    const nextPublisher = createClient({ url, disableOfflineQueue: true });
    const nextSubscriber = createClient({ url });

    function monitorRedisClient(client: RedisClientType): void {
      let hasLoggedError = false;
      client.on('error', (error) => {
        if (hasLoggedError) {
          return;
        }
        hasLoggedError = true;
        logRedisPubSubError(error);
      });
      client.on('ready', () => {
        hasLoggedError = false;
      });
    }

    monitorRedisClient(nextPublisher);
    monitorRedisClient(nextSubscriber);
    publisher = nextPublisher;
    subscriber = nextSubscriber;

    void nextPublisher.connect().catch(() => undefined);
    void nextSubscriber.connect().catch(() => undefined);
  } catch (error) {
    logRedisPubSubError(error);
  }
}

function unsubscribeRedisListener(topic: string, listener: RedisListener): Promise<unknown> {
  return (subscriber?.unsubscribe(topic, listener) ?? Promise.resolve()).catch(() =>
    !disposed && subscriber?.isOpen && !subscriber.isReady
      ? unsubscribeRedisListener(topic, listener)
      : undefined,
  );
}

function removeRedisListener(topic: string, listener: RedisListener, subscribed: boolean): void {
  if (!subscribed) {
    void subscriber?.unsubscribe(topic, listener).catch(() => undefined);
    return;
  }
  const pending: Promise<unknown> = Promise.all([
    pendingUnsubscribes.get(topic),
    unsubscribeRedisListener(topic, listener),
  ]).finally(() => {
    if (pendingUnsubscribes.get(topic) === pending) {
      pendingUnsubscribes.delete(topic);
    }
  });
  pendingUnsubscribes.set(topic, pending);
  void pending.catch(() => undefined);
}

export const redisEventTarget: PubSubEventTarget<PubSubTopicMap> = {
  addEventListener(topic: string, callback: EventListenerOrEventListenerObject | null) {
    initializeRedisClients();
    if (callback === null) {
      return;
    }

    let listenersByTopic = redisListeners.get(callback);
    if (listenersByTopic === undefined) {
      listenersByTopic = new Map();
      redisListeners.set(callback, listenersByTopic);
    }

    let subscription = listenersByTopic.get(topic);
    if (subscription === undefined) {
      const redisListener: RedisListener = (message, channel) => {
        let detail: unknown;
        try {
          detail = (JSON.parse(message) as { detail?: unknown }).detail;
        } catch (error) {
          logRedisPubSubError(error);
          return;
        }

        const event = new CustomEvent(channel, { detail });
        if (typeof callback === 'function') {
          callback(event);
        } else {
          callback.handleEvent(event);
        }
      };
      subscription = { listener: redisListener, subscribed: Promise.resolve(false) };
      listenersByTopic.set(topic, subscription);
    }

    const { listener } = subscription;
    const subscribe = () =>
      (subscriber?.subscribe(topic, listener) ?? Promise.resolve()).then(
        () => true,
        () => false,
      );
    const pending = pendingUnsubscribes.get(topic);
    subscription.subscribed = pending ? pending.then(subscribe, subscribe) : subscribe();
  },
  dispatchEvent(event: Event) {
    initializeRedisClients();

    let message: string | undefined;
    try {
      message = JSON.stringify({ detail: (event as CustomEvent<unknown>).detail });
    } catch (error) {
      logRedisPubSubError(error);
    }
    if (message !== undefined && publisher !== undefined) {
      void publisher.publish(event.type, message).catch(() => undefined);
    }
    return true;
  },
  removeEventListener(topic: string, callback: EventListenerOrEventListenerObject | null) {
    if (callback === null) {
      return;
    }

    const listenersByTopic = redisListeners.get(callback);
    const subscription = listenersByTopic?.get(topic);
    if (subscription === undefined || listenersByTopic === undefined) {
      return;
    }

    listenersByTopic.delete(topic);
    if (listenersByTopic.size === 0) {
      redisListeners.delete(callback);
    }

    void subscription.subscribed
      .then((subscribed) => removeRedisListener(topic, subscription.listener, subscribed))
      .catch(() => undefined);
  },
};

export function disposeRedisPubSub(): void {
  if (disposed) {
    return;
  }
  disposed = true;

  try {
    publisher?.destroy();
  } catch (error) {
    logRedisPubSubError(error);
  }
  try {
    subscriber?.destroy();
  } catch (error) {
    logRedisPubSubError(error);
  }
}
