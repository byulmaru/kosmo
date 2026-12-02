import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const dsn = 'http://public@127.0.0.1:1/1';

test('initializes Sentry Logs with consumer metadata when enabled', () => {
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      `
        import * as Sentry from '@sentry/node';
        await import('./src/sentry.ts');
        const options = Sentry.getClient()?.getOptions();
        if (!options) process.exitCode = 1;
        console.log(JSON.stringify({
          beforeBreadcrumb: options?.beforeBreadcrumb?.({ category: 'test' }),
          enableLogs: options?.enableLogs,
          environment: options?.environment,
          initialScope: options?.initialScope,
          release: options?.release,
          sendDefaultPii: options?.sendDefaultPii,
        }));
      `,
    ],
    {
      cwd,
      env: {
        ...process.env,
        ENVIRONMENT: 'test',
        EXPO_PUBLIC_SENTRY_DSN: dsn,
        SENTRY_RELEASE: 'fedify-consumer-test',
      },
      encoding: 'utf8',
    },
  );

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    beforeBreadcrumb: null,
    enableLogs: true,
    environment: 'test',
    initialScope: { tags: { runtime: 'fedify-consumer' } },
    release: 'fedify-consumer-test',
    sendDefaultPii: false,
  });
});

test('does not initialize Sentry without complete deployment metadata', () => {
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      `
        import * as Sentry from '@sentry/node';
        await import('./src/sentry.ts');
        console.log(Boolean(Sentry.getClient()));
      `,
    ],
    {
      cwd,
      env: {
        ...process.env,
        ENVIRONMENT: 'test',
        EXPO_PUBLIC_SENTRY_DSN: undefined,
        SENTRY_RELEASE: 'fedify-consumer-test',
      },
      encoding: 'utf8',
    },
  );

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'false');
});

test('exports profiled queue traces without Fedify secrets, health requests, or remote trace headers', () => {
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--import',
      './src/sentry.ts',
      '--input-type=module',
      '-e',
      `
        import { createServer } from 'node:http';
        import * as Sentry from '@sentry/node';

        const transport = Sentry.getClient()?.getTransport();
        if (!transport) throw new Error('Fedify consumer Sentry client was not initialized');
        const items = [];
        transport.send = async (envelope) => {
          for (const [headers, payload] of envelope[1]) {
            items.push({ type: headers.type, payload });
          }
          return { statusCode: 200 };
        };

        const requests = [];
        const server = createServer((request, response) => {
          requests.push({ path: request.url, sentryTrace: request.headers['sentry-trace'] ?? null });
          response.end('ok');
        });
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        const origin = 'http://127.0.0.1:' + server.address().port;
        await (await fetch(origin + '/health')).text();

        await Sentry.startSpan(
          {
            attributes: {
              'activitypub.activity.bcc': ['https://remote.example/users/bcc-marker'],
              'activitypub.activity.type': 'https://www.w3.org/ns/activitystreams#Create',
            },
            name: 'activitypub.outbox',
          },
          async () => {
            Sentry.startSpan({ name: 'http_signatures.sign' }, (span) => {
              span.setAttribute('http_signatures.signature', 'signature-marker');
              span.setAttribute('http_signatures.key_id', 'https://kosmo.example/ap/actor/1#main-key');
            });
            await (await fetch(origin + '/inbox', { method: 'POST' })).text();
            // Keeps the profiler running long enough to record more than one sample.
            const busyUntil = Date.now() + 250;
            while (Date.now() < busyUntil);
          },
        );
        await new Promise((resolve) => server.close(resolve));
        if (!(await Sentry.flush(2_000))) throw new Error('Fedify consumer Sentry did not flush');
        await Sentry.close(0);

        console.log(
          JSON.stringify({
            profiles: items
              .filter(({ type }) => type === 'profile')
              .map(({ payload }) => payload.transaction.name),
            requests,
            transactions: items
              .filter(({ type }) => type === 'transaction')
              .map(({ payload }) => payload),
          }),
        );
      `,
    ],
    {
      cwd,
      env: {
        ...process.env,
        ENVIRONMENT: 'test',
        EXPO_PUBLIC_SENTRY_DSN: dsn,
        SENTRY_RELEASE: 'fedify-consumer-test',
      },
      encoding: 'utf8',
    },
  );

  assert.equal(result.status, 0, result.stderr);
  const { profiles, requests, transactions } = JSON.parse(result.stdout) as {
    profiles: string[];
    requests: Array<{ path: string; sentryTrace: string | null }>;
    transactions: Array<{
      contexts: { trace: { data: Record<string, unknown> } };
      spans: Array<{ data: Record<string, unknown>; description: string }>;
      tags: Record<string, string>;
      transaction: string;
    }>;
  };
  assert.deepEqual(
    transactions.map(({ transaction }) => transaction),
    ['activitypub.outbox'],
    'health requests must not create transactions',
  );
  const [outbox] = transactions;
  assert.equal(outbox?.tags.runtime, 'fedify-consumer');
  assert.equal(
    outbox?.contexts.trace.data['activitypub.activity.type'],
    'https://www.w3.org/ns/activitystreams#Create',
  );
  assert.equal(
    outbox?.spans.find(({ description }) => description === 'http_signatures.sign')?.data[
      'http_signatures.key_id'
    ],
    'https://kosmo.example/ap/actor/1#main-key',
  );
  const serialized = JSON.stringify(transactions);
  assert.equal(serialized.includes('bcc-marker'), false, 'recipients must not leave the process');
  assert.equal(
    serialized.includes('signature-marker'),
    false,
    'signatures must not leave the process',
  );
  assert.deepEqual(profiles, ['activitypub.outbox']);
  assert.deepEqual(
    requests,
    [
      { path: '/health', sentryTrace: null },
      { path: '/inbox', sentryTrace: null },
    ],
    'trace headers must not reach remote ActivityPub servers',
  );
});
