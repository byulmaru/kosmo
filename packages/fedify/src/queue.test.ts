import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { PostgresMessageQueue } from '@fedify/postgres';
import postgres from 'postgres';

const databaseUrl = process.env.DATABASE_URL;

function uniqueQueueNames() {
  const suffix = randomUUID().replace(/-/g, '_');
  return { tableName: `fedify_test_${suffix}`, channelName: `fedify_test_${suffix}` };
}

function listenTimeout() {
  return delay(10_000, undefined, { ref: false }).then(() => {
    throw new Error('Fedify queue listener timed out.');
  });
}

async function cleanupQueue(
  controller: AbortController,
  queue: PostgresMessageQueue,
  sql: postgres.Sql,
) {
  controller.abort();
  await queue.drop();
  await sql.end({ timeout: 5 });
}

describe('Fedify PostgreSQL message queue', { skip: !databaseUrl }, () => {
  test('consumes an accepted message after reconnecting', async () => {
    const message = { messageId: randomUUID() };
    const producerSql = postgres(databaseUrl!);
    await new PostgresMessageQueue(producerSql).enqueue(message);
    await producerSql.end({ timeout: 5 });

    const consumerSql = postgres(databaseUrl!);
    const consumerQueue = new PostgresMessageQueue(consumerSql);
    const controller = new AbortController();
    let consumed: unknown;

    try {
      await Promise.race([
        consumerQueue.listen(
          (value) => {
            consumed = value;
            controller.abort();
          },
          { signal: controller.signal },
        ),
        delay(10_000, undefined, { ref: false }).then(() => {
          throw new Error('Fedify queue listener timed out.');
        }),
      ]);
      assert.deepEqual(consumed, message);
    } finally {
      controller.abort();
      await consumerSql.end({ timeout: 5 });
    }
  });

  test('upgrades a 2.4.0 queue table without losing queued messages', async () => {
    const { tableName, channelName } = uniqueQueueNames();
    const sql = postgres(databaseUrl!);
    const queue = new PostgresMessageQueue(sql, { tableName, channelName });
    const controller = new AbortController();
    const immediateIds = [randomUUID(), randomUUID(), randomUUID()];
    const delayedId = randomUUID();
    const received = new Set<string>();
    let handled = 0;

    const insertV240Message = (
      messageId: string,
      orderingKey: string | null,
      messageDelay: string,
    ) =>
      sql`
        INSERT INTO ${sql(tableName)} (message, delay, ordering_key)
        VALUES (${sql.json({ messageId })}, ${messageDelay}, ${orderingKey})
      `;

    try {
      await sql`
        CREATE TABLE ${sql(tableName)} (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          message jsonb NOT NULL,
          delay interval DEFAULT '0 seconds',
          created timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
          ordering_key text
        )
      `;
      await insertV240Message(immediateIds[0], null, '0 seconds');
      await insertV240Message(immediateIds[1], 'ordering-key', '0 seconds');
      await insertV240Message(delayedId, null, '1 hour');

      await queue.initialize();
      await insertV240Message(immediateIds[2], null, '0 seconds');

      await Promise.race([
        queue.listen(
          (value) => {
            received.add((value as { messageId: string }).messageId);
            handled++;
            if (handled === immediateIds.length) {
              controller.abort();
            }
          },
          { signal: controller.signal },
        ),
        listenTimeout(),
      ]);

      assert.deepEqual(received, new Set(immediateIds));
      const remaining = await sql<{ messageId: string }[]>`
        SELECT message->>'messageId' AS "messageId" FROM ${sql(tableName)}
      `;
      assert.deepEqual(
        remaining.map((row) => row.messageId),
        [delayedId],
      );
    } finally {
      await cleanupQueue(controller, queue, sql);
    }
  });

  test('keeps a message stored until its handler finishes', async () => {
    const { tableName, channelName } = uniqueQueueNames();
    const sql = postgres(databaseUrl!);
    const queue = new PostgresMessageQueue(sql, { tableName, channelName });
    const controller = new AbortController();
    let rowsDuringHandler: number | undefined;

    try {
      await queue.enqueue({ messageId: randomUUID() });

      await Promise.race([
        queue.listen(
          async () => {
            try {
              const [row] = await sql<{ count: number }[]>`
                SELECT count(*)::int AS count FROM ${sql(tableName)}
              `;
              rowsDuringHandler = row.count;
            } finally {
              controller.abort();
            }
          },
          { signal: controller.signal },
        ),
        listenTimeout(),
      ]);

      const [after] = await sql<{ count: number }[]>`
        SELECT count(*)::int AS count FROM ${sql(tableName)}
      `;
      assert.equal(rowsDuringHandler, 1);
      assert.equal(after.count, 0);
    } finally {
      await cleanupQueue(controller, queue, sql);
    }
  });
});
