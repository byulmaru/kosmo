import { ParallelMessageQueue } from '@fedify/fedify';
import { PostgresKvStore, PostgresMessageQueue } from '@fedify/postgres';
import { postgresTls } from '@kosmo/core/db/tls';
import postgres from 'postgres';
import { fedifyMeterProvider } from './metrics';
import type { Sql } from 'postgres';

const queueDatabaseUrl = process.env.FEDIFY_QUEUE_DATABASE_URL?.trim();
const queueSql: Sql | undefined = queueDatabaseUrl
  ? postgres(queueDatabaseUrl, {
      max: 3,
      idle_timeout: 30,
      password: process.env.FEDIFY_QUEUE_DATABASE_PASSWORD,
      ...postgresTls(process.env.FEDIFY_QUEUE_DATABASE_TLS_DIR),
    })
  : undefined;

const postgresQueue = queueSql ? new PostgresMessageQueue(queueSql) : undefined;
export const fedifyQueue = postgresQueue ? new ParallelMessageQueue(postgresQueue, 5) : undefined;
export const fedifyKv = queueSql ? new PostgresKvStore(queueSql) : undefined;

export const closeFedifyQueue = async (): Promise<void> => {
  await queueSql?.end({ timeout: 5 });
};

if (queueSql && postgresQueue) {
  fedifyMeterProvider
    ?.getMeter('@kosmo/fedify')
    .createObservableGauge('kosmo_fedify_queue_parked', {
      description: 'Queue jobs that stopped retrying after repeated handler failures.',
    })
    .addCallback(async (result) => {
      await postgresQueue.initialize();
      const [row] = await queueSql<{ parked: number }[]>`
        SELECT count(*)::int AS parked FROM fedify_message_v2 WHERE failed_attempts >= 10
      `;
      result.observe(row.parked);
    });
}
