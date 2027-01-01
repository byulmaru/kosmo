import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import postgres from 'postgres';

const databaseUrl = process.env.DATABASE_URL;

test(
  '요청이 몰려도 큐 DB 연결은 3개를 넘지 않고 놀면 닫힌다',
  { skip: !databaseUrl, timeout: 90_000 },
  async () => {
    process.env.FEDIFY_QUEUE_DATABASE_URL = databaseUrl!;
    const observer = postgres(databaseUrl!, {
      max: 1,
      connection: { application_name: 'queue-connections-observer' },
    });

    try {
      const countClients = async (): Promise<number> => {
        const [row] = await observer<{ count: number }[]>`
          SELECT count(*)::int AS count FROM pg_stat_activity
          WHERE datname = current_database() AND backend_type = 'client backend'
            AND application_name <> 'queue-connections-observer'`;
        return row.count;
      };
      const baseline = await countClients();

      const { fedifyQueue, fedifyKv, closeFedifyQueue } = await import('./queue');
      assert.ok(fedifyQueue);
      assert.ok(fedifyQueue.getDepth);
      assert.ok(fedifyKv);

      try {
        const openConnections = async (): Promise<number> => (await countClients()) - baseline;

        await fedifyQueue.getDepth();

        let peak = 0;
        let sampling = true;
        const sampler = (async () => {
          while (sampling) {
            peak = Math.max(peak, await openConnections());
            await delay(20);
          }
        })();

        const calls = Array.from({ length: 200 }, (_, i) =>
          i % 2 === 0 ? fedifyKv.get(['연결', String(i)]) : fedifyQueue.enqueue({ id: i }),
        );
        const enqueued = 100;
        try {
          await Promise.all(calls);
        } finally {
          sampling = false;
          await sampler;
        }

        assert.ok(peak >= 1 && peak <= 3, `peak open connections was ${peak}`);
        assert.equal((await fedifyQueue.getDepth()).queued, enqueued);

        const deadline = Date.now() + 45_000;
        while ((await openConnections()) !== 0) {
          if (Date.now() > deadline) {
            assert.fail('Queue DB connections did not close after 45 seconds of idle time.');
          }
          await delay(500);
        }

        await fedifyKv.get(['연결', '0']);
      } finally {
        await closeFedifyQueue();
      }
    } finally {
      await observer.end({ timeout: 5 });
    }
  },
);
