import { PostgresKvStore, PostgresMessageQueue } from '@fedify/postgres';
import { postgresTls } from '@kosmo/core/db/tls';
import postgres from 'postgres';
import type { Sql } from 'postgres';

const queueDatabaseUrl = process.env.FEDIFY_QUEUE_DATABASE_URL?.trim();
const queueSql: Sql | undefined = queueDatabaseUrl
  ? postgres(queueDatabaseUrl, {
      password: process.env.FEDIFY_QUEUE_DATABASE_PASSWORD,
      ...postgresTls(process.env.FEDIFY_QUEUE_DATABASE_TLS_DIR),
    })
  : undefined;

export const fedifyQueue = queueSql ? new PostgresMessageQueue(queueSql) : undefined;
export const fedifyKv = queueSql ? new PostgresKvStore(queueSql) : undefined;

export const closeFedifyQueue = async (): Promise<void> => {
  await queueSql?.end({ timeout: 5 });
};
