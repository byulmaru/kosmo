import assert from 'node:assert/strict';
import { after, before, it } from 'node:test';
import * as Sentry from '@sentry/node';
import { trackDatabaseSpan } from './span-diagnostics';
import type { Sql } from 'postgres';

let sql: Sql;
const spanAttributes: Record<string, unknown>[] = [];

before(async () => {
  Sentry.init({
    defaultIntegrations: false,
    dsn: 'https://public@example.invalid/1',
    integrations: [
      Sentry.postgresJsIntegration({
        requestHook: (span, query, context) => {
          const setAttributes = span.setAttributes.bind(span);
          span.setAttributes = (attributes) => {
            if ('kosmo.db.connections_opened' in attributes) {
              spanAttributes.push(attributes);
            }
            return setAttributes(attributes);
          };
          trackDatabaseSpan(span, query, context);
        },
      }),
    ],
    tracesSampleRate: 1,
  });
  const { default: postgres } = await import('postgres');
  sql = postgres({ max: 1, prepare: false });
});

after(async () => {
  await sql.end();
  await Sentry.close(0);
});

it('counts the connection a sampled query opens, then none once the pool is warm', async () => {
  await Sentry.startSpan({ name: 'request' }, async () => {
    await sql`select 1`;
    await sql`select 2`;
  });

  assert.equal(spanAttributes[0]?.['kosmo.db.connections_opened'], 1);
  assert.equal(typeof spanAttributes[0]?.['kosmo.db.connect_ms_max'], 'number');
  assert.equal(spanAttributes[1]?.['kosmo.db.connections_opened'], 0);
});
