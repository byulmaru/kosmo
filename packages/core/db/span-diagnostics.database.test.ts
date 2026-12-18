import assert from 'node:assert/strict';
import { after, before, it } from 'node:test';
import * as Sentry from '@sentry/node';
import { trackDatabaseSpan } from './span-diagnostics';
import type { NodeOptions } from '@sentry/node';
import type { Sql } from 'postgres';

type SentryLog = Parameters<NonNullable<NodeOptions['beforeSendLog']>>[0];

const logs: SentryLog[] = [];
let sql: Sql;

before(async () => {
  Sentry.init({
    beforeSendLog: (log) => {
      logs.push(log);
      return null;
    },
    defaultIntegrations: false,
    dsn: 'https://public@example.invalid/1',
    integrations: [Sentry.postgresJsIntegration({ requestHook: trackDatabaseSpan })],
    tracesSampleRate: 0,
  });
  const { default: postgres } = await import('postgres');
  sql = postgres({ prepare: false });
});

after(async () => {
  await sql.end();
  await Sentry.close(0);
});

it('logs slow queries with or without a parent span, without bind values', async () => {
  const [recording, orphan] = await Promise.all([
    Sentry.startSpan({ name: 'unsampled request' }, async (span) => {
      const [tagged, unsafe, fast] = await Promise.all([
        sql`select pg_sleep(1.05), ${'tagged-email@example.invalid'}::text as email`,
        sql.unsafe('select pg_sleep(1.05), $1::text as token', ['unsafe-token']),
        sql`select ${'fast-email@example.invalid'}::text as email`,
      ]);
      assert.equal(tagged[0]?.email, 'tagged-email@example.invalid');
      assert.equal(unsafe[0]?.token, 'unsafe-token');
      assert.equal(fast[0]?.email, 'fast-email@example.invalid');
      return span.isRecording();
    }),
    sql`select pg_sleep(1.05), ${'orphan-email@example.invalid'}::text as email`,
  ]);

  assert.equal(recording, false);
  assert.equal(orphan[0]?.email, 'orphan-email@example.invalid');
  assert.deepEqual(logs.map(({ attributes }) => attributes?.['db.query.text']).sort(), [
    'select pg_sleep(?), $1::text as email',
    'select pg_sleep(?), $1::text as email',
    'select pg_sleep(?), $1::text as token',
  ]);
  const serialized = JSON.stringify(logs);
  for (const value of [
    'tagged-email@example.invalid',
    'unsafe-token',
    'fast-email@example.invalid',
    'orphan-email@example.invalid',
  ]) {
    assert.equal(serialized.includes(value), false, value);
  }
});
