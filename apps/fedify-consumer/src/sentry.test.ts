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

test('sends Fedify inbox and queue LogTape records to Sentry without query parameters', () => {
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
        import assert from 'node:assert/strict';
        import { getLogger } from '@logtape/logtape';
        import { db, pg, Profiles } from '@kosmo/core/db';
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
        const queueLogger = getLogger(['fedify', 'postgres', 'mq']);
        for (let index = 0; index < 5; index += 1) {
          queueLogger.error('Error while polling for messages ({trigger}); will retry on next trigger: {error}', {
            trigger: 'interval',
            error: Object.assign(new Error('polling-marker'), {
              stack: 'Error: polling-marker\\n    at poll' + index + ' (/app/mq.ts:1:1)',
              detail: 'private-marker',
            }),
          });
        }
        const queryError = await db
          .insert(Profiles)
          .values({
            instanceId: '00000000-0000-0000-0000-000000000000',
            handle: 'private-handle',
            normalizedHandle: 'private-handle',
            displayName: 'private-marker',
            followPolicy: 'OPEN',
          })
          .then(() => undefined, (error) => error);
        assert.match(queryError.message, /private-marker/);
        queueLogger.error('PostgreSQL queue handler or lease check failed for {tableName}: {error}', {
          tableName: 'fedify_message_v2',
          error: queryError,
        });
        queueLogger.warn('PostgreSQL queue job {jobId} reached {failedAttempts} handler failures.', {
          jobId: 'job-marker',
          failedAttempts: 10,
        });
        queueLogger.debug('Enqueuing a message...', { message: { content: 'private-marker' } });
        if (!(await Sentry.flush(2_000))) throw new Error('Fedify consumer Sentry did not flush');
        await Sentry.close(0);
        await pg.end({ timeout: 5 });
        console.log(JSON.stringify(items));
      `,
    ],
    {
      cwd,
      env: {
        ...process.env,
        ENVIRONMENT: 'test',
        EXPO_PUBLIC_SENTRY_DSN: dsn,
        PGHOST: '127.0.0.1',
        PGPORT: '1',
        SENTRY_RELEASE: 'fedify-consumer-test',
      },
      encoding: 'utf8',
    },
  );

  assert.equal(result.status, 0, result.stderr);
  const items = JSON.parse(result.stdout) as Array<
    [{ type: string }, { exception?: { values?: Array<{ value?: string }> }; items?: unknown[] }]
  >;
  const exceptionValues = items
    .filter(([{ type }]) => type === 'event')
    .map(([, event]) => event.exception?.values?.[0]?.value ?? '');
  assert.equal(exceptionValues.filter((value) => value === 'polling-marker').length, 1);
  assert.equal(exceptionValues.filter((value) => value.startsWith('Failed query')).length, 1);
  const logs = items.filter(([{ type }]) => type === 'log').flatMap(([, { items }]) => items ?? []);
  assert.match(JSON.stringify(logs), /inbox-warning-marker/);
  assert.match(JSON.stringify(logs), /job-marker/);
  assert.equal(`${result.stdout}${result.stderr}`.includes('private-marker'), false);
  assert.match(result.stderr, /job-marker/);
});
