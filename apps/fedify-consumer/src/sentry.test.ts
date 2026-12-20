import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const dsn = 'http://public@127.0.0.1:1/1';

test('initializes Sentry with consumer metadata when enabled', () => {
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
          enableOpenTelemetrySetup: options?.enableOpenTelemetrySetup,
          environment: options?.environment,
          initialScope: options?.initialScope,
          release: options?.release,
          traceLifecycle: options?.traceLifecycle,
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
    enableOpenTelemetrySetup: true,
    environment: 'test',
    initialScope: { tags: { 'kosmo.service': 'fedify-consumer' } },
    release: 'fedify-consumer-test',
    traceLifecycle: 'static',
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

test('exports queue traces without Fedify signatures or recipients', () => {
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
        import * as Sentry from '@sentry/node';

        const transport = Sentry.getClient()?.getTransport();
        if (!transport) throw new Error('Fedify consumer Sentry client was not initialized');
        const items = [];
        transport.send = async (envelope) => {
          items.push(...envelope[1]);
          return { statusCode: 200 };
        };

        Sentry.startSpan(
          {
            attributes: {
              'activitypub.activity.to': ['https://remote.example/users/to-recipient-marker'],
              'activitypub.activity.cc': ['https://remote.example/users/cc-recipient-marker'],
              'activitypub.activity.bto': ['https://remote.example/users/bto-recipient-marker'],
              'activitypub.activity.bcc': ['https://remote.example/users/bcc-recipient-marker'],
            },
            name: 'activitypub.outbox',
          },
          () => {
            Sentry.startSpan({ name: 'http_signatures.sign' }, (span) => {
              span.setAttribute('http_signatures.signature', 'signature-marker');
            });
          },
        );
        if (!(await Sentry.flush(2_000))) throw new Error('Fedify consumer Sentry did not flush');
        await Sentry.close(0);
        console.log(JSON.stringify(items));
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
  const items = JSON.parse(result.stdout) as Array<[{ type: string }, { transaction?: string }]>;
  assert.deepEqual(
    items.filter(([{ type }]) => type === 'transaction').map(([, { transaction }]) => transaction),
    ['activitypub.outbox'],
  );
  assert.equal(result.stdout.includes('recipient-marker'), false);
  assert.equal(result.stdout.includes('signature-marker'), false);
});

test('sends Fedify inbox LogTape records to Sentry Logs', () => {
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
        import { getLogger } from '@logtape/logtape';
        import { configureFedifyInboxLogging } from '@kosmo/fedify';
        import * as Sentry from '@sentry/node';

        const transport = Sentry.getClient()?.getTransport();
        if (!transport) throw new Error('Fedify consumer Sentry client was not initialized');
        const items = [];
        transport.send = async (envelope) => {
          items.push(...envelope[1]);
          return { statusCode: 200 };
        };

        configureFedifyInboxLogging(Sentry);
        getLogger(['fedify', 'federation', 'inbox']).warn('inbox-warning-marker');
        if (!(await Sentry.flush(2_000))) throw new Error('Fedify consumer Sentry did not flush');
        await Sentry.close(0);
        console.log(JSON.stringify(items));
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
  const items = JSON.parse(result.stdout) as Array<[{ type: string }, { items?: unknown[] }]>;
  const logs = items.filter(([{ type }]) => type === 'log').flatMap(([, { items }]) => items ?? []);
  assert.match(JSON.stringify(logs), /inbox-warning-marker/);
});
