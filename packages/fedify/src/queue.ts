import { PostgresKvStore, PostgresMessageQueue } from '@fedify/postgres';
import { createDatabaseDispatchDebug } from '@kosmo/core/db/span-diagnostics';
import postgres from 'postgres';
import type { Sql } from 'postgres';

const queueDatabaseUrl = process.env.FEDIFY_QUEUE_DATABASE_URL?.trim();
const queueSql: Sql | undefined = queueDatabaseUrl
  ? postgres(queueDatabaseUrl, {
      password: process.env.FEDIFY_QUEUE_DATABASE_PASSWORD,
      debug: createDatabaseDispatchDebug(),
    })
  : undefined;

export const fedifyQueue = queueSql ? new PostgresMessageQueue(queueSql) : undefined;
export const fedifyKv = queueSql ? new PostgresKvStore(queueSql) : undefined;

export const closeFedifyQueue = async (): Promise<void> => {
  await queueSql?.end({ timeout: 5 });
};
