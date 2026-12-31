import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import postgres from 'postgres';
import type { AddressInfo } from 'node:net';

const databaseUrl = process.env.DATABASE_URL;

const waitFor = async (check: () => Promise<boolean>): Promise<void> => {
  const deadline = Date.now() + 20_000;
  while (!(await check())) {
    if (Date.now() > deadline) {
      throw new Error('Timed out waiting for the parked Fedify queue state.');
    }
    await delay(100);
  }
};

test(
  '반복 실패로 멈춘 작업은 지표에 나타나고 복구 SQL 뒤 다시 처리되면 사라진다',
  { skip: !databaseUrl },
  async () => {
    const reserved = createServer().listen(0, '127.0.0.1');
    await once(reserved, 'listening');
    const { port } = reserved.address() as AddressInfo;
    reserved.close();
    await once(reserved, 'close');

    process.env.FEDIFY_QUEUE_DATABASE_URL = databaseUrl!;
    process.env.METRICS_PORT = String(port);
    const { fedifyQueue, closeFedifyQueue } = await import('./queue');
    const { startFedifyMetrics, closeFedifyMetrics } = await import('./metrics');
    assert.ok(fedifyQueue);

    const parked = async (): Promise<number | undefined> => {
      const text = await fetch(`http://127.0.0.1:${port}/metrics`).then((response) =>
        response.text(),
      );
      const value = text.match(/^kosmo_fedify_queue_parked(?:\{[^}]*\})? (\d+)$/m)?.[1];
      return value === undefined ? undefined : Number(value);
    };

    const sql = postgres(databaseUrl!);
    const controller = new AbortController();
    let failing = true;
    let handled = 0;
    let listening: Promise<void> | undefined;

    try {
      await startFedifyMetrics();
      await fedifyQueue.enqueue({ messageId: randomUUID() });
      assert.equal(await parked(), 0);

      await sql`UPDATE fedify_message_v2 SET failed_attempts = 9`;

      listening = fedifyQueue.listen(
        async () => {
          if (failing) {
            throw new Error('handler failure');
          }
          handled += 1;
        },
        { signal: controller.signal },
      );

      await waitFor(async () => (await parked()) === 1);
      assert.equal((await fedifyQueue.getDepth()).queued, 0);

      failing = false;
      await sql`UPDATE fedify_message_v2 SET lease_until = statement_timestamp()`;
      const recovered = await sql`
      UPDATE fedify_message_v2
      SET failed_attempts = NULL, lease_until = NULL
      WHERE failed_attempts >= 10
        AND lease_token IS NULL
        AND lease_until <= statement_timestamp()
    `;
      assert.equal(recovered.count, 1);

      await waitFor(async () => handled === 1);
      await waitFor(async () => (await parked()) === 0);
    } finally {
      controller.abort();
      await listening?.catch(() => undefined);
      await sql.end({ timeout: 5 });
      await closeFedifyMetrics();
      await closeFedifyQueue();
    }
  },
);
