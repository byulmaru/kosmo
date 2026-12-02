import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const metadataKeys = ['ENVIRONMENT', 'EXPO_PUBLIC_SENTRY_DSN', 'SENTRY_RELEASE'] as const;

test('does not initialize Sentry without complete Worker metadata', () => {
  for (const omittedKey of metadataKeys) {
    const env = {
      ...process.env,
      ENVIRONMENT: 'dev',
      EXPO_PUBLIC_SENTRY_DSN: 'https://public@example.invalid/1',
      SENTRY_RELEASE: 'worker-test-release',
    };
    delete env[omittedKey];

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
          console.log(Boolean(Sentry.getClient()));
        `,
      ],
      {
        cwd,
        env,
        encoding: 'utf8',
      },
    );

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), 'false', `Sentry initialized without ${omittedKey}`);
  }
});

test('exports manual spans and errors with Worker runtime metadata', () => {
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
        const client = Sentry.getClient();
        const transport = client?.getTransport();
        if (!transport) throw new Error('Worker Sentry client was not initialized');

        const events = [];
        const spans = [];
        transport.send = async (envelope) => {
          for (const [headers, payload] of envelope[1]) {
            if (headers.type === 'event') {
              events.push(payload);
            } else if (headers.type === 'transaction') {
              spans.push({
                name: payload.transaction,
                environment: payload.environment,
                release: payload.release,
              });
            } else if (headers.type === 'span') {
              spans.push(
                ...payload.items.map(({ name, attributes }) => ({
                  name,
                  environment: attributes?.['sentry.environment']?.value,
                  release: attributes?.['sentry.release']?.value,
                })),
              );
            }
          }
          return { statusCode: 200 };
        };

        Sentry.startInactiveSpan({
          name: 'smart-filter.decision',
          op: 'decision.provider',
          forceTransaction: true,
        }).end();
        Sentry.captureException(new Error('worker Sentry runtime test'));
        if (!(await Sentry.flush(1_000))) throw new Error('Worker Sentry did not flush');

        const event = events[0];
        const span = spans.find(({ name }) => name === 'smart-filter.decision');
        await Sentry.close(0);
        console.log(JSON.stringify({ event, span }));
      `,
    ],
    {
      cwd,
      env: {
        ...process.env,
        ENVIRONMENT: 'dev',
        EXPO_PUBLIC_SENTRY_DSN: 'https://public@example.invalid/1',
        SENTRY_RELEASE: 'worker-test-release',
      },
      encoding: 'utf8',
    },
  );

  assert.equal(result.status, 0, result.stderr);
  const { event, span } = JSON.parse(result.stdout.trim()) as {
    event?: { environment?: string; release?: string; tags?: Record<string, string> };
    span?: { name?: string; environment?: string; release?: string };
  };
  assert.equal(event?.environment, 'dev');
  assert.equal(event?.release, 'worker-test-release');
  assert.equal(event?.tags?.runtime, 'worker');
  assert.equal(span?.name, 'smart-filter.decision');
  assert.equal(span?.environment, 'dev');
  assert.equal(span?.release, 'worker-test-release');
});

test('traces each Activity as its own root without reporting its failure', () => {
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
        import { MockActivityEnvironment } from '@temporalio/testing';
        import { activityTracingInterceptor } from './src/sentry.ts';

        const transport = Sentry.getClient()?.getTransport();
        if (!transport) throw new Error('Worker Sentry client was not initialized');
        const items = [];
        transport.send = async (envelope) => {
          for (const [headers, payload] of envelope[1]) {
            items.push({ type: headers.type, payload });
          }
          return { statusCode: 200 };
        };

        const server = createServer((_request, response) => response.end('ok'));
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        await (await fetch('http://127.0.0.1:' + server.address().port + '/health')).text();
        await new Promise((resolve) => server.close(resolve));

        const environment = new MockActivityEnvironment(
          { activityType: 'refreshHomeTimeline', workflowType: 'homeTimelineWorkflow' },
          { interceptors: [activityTracingInterceptor] },
        );
        const decide = async () => {
          Sentry.startInactiveSpan({ name: 'smart-filter.decision', op: 'ai.decision' }).end();
        };
        await environment.run(decide);
        await environment.run(decide);
        await environment
          .run(async () => {
            throw new Error('worker activity failure');
          })
          .catch(() => undefined);
        if (!(await Sentry.flush(1_000))) throw new Error('Worker Sentry did not flush');
        await Sentry.close(0);

        console.log(
          JSON.stringify({
            types: [...new Set(items.map(({ type }) => type))],
            transactions: items
              .filter(({ type }) => type === 'transaction')
              .map(({ payload }) => ({
                name: payload.transaction,
                runtime: payload.tags?.runtime,
                spans: payload.spans.map(({ description }) => description),
                status: payload.contexts.trace.status,
                traceId: payload.contexts.trace.trace_id,
                workflowType: payload.contexts.trace.data['temporal.workflow.type'],
              })),
          }),
        );
      `,
    ],
    {
      cwd,
      env: {
        ...process.env,
        ENVIRONMENT: 'dev',
        EXPO_PUBLIC_SENTRY_DSN: 'https://public@example.invalid/1',
        SENTRY_RELEASE: 'worker-test-release',
      },
      encoding: 'utf8',
    },
  );

  assert.equal(result.status, 0, result.stderr);
  const { types, transactions } = JSON.parse(result.stdout.trim()) as {
    types: string[];
    transactions: Array<{
      name: string;
      runtime: string;
      spans: string[];
      status: string;
      traceId: string;
      workflowType: string;
    }>;
  };
  assert.equal(
    types.includes('event'),
    false,
    'an Activity failure must not create an error event',
  );
  assert.equal(
    types.some((type) => type.startsWith('session')),
    false,
    'health requests must not be tracked as sessions',
  );
  assert.deepEqual(
    transactions.map(({ name, runtime, spans, status, workflowType }) => ({
      name,
      runtime,
      spans,
      status,
      workflowType,
    })),
    [
      ...Array.from({ length: 2 }, () => ({
        name: 'refreshHomeTimeline',
        runtime: 'worker',
        spans: ['smart-filter.decision'],
        status: 'ok',
        workflowType: 'homeTimelineWorkflow',
      })),
      {
        name: 'refreshHomeTimeline',
        runtime: 'worker',
        spans: [],
        status: 'internal_error',
        workflowType: 'homeTimelineWorkflow',
      },
    ],
    'only Activity roots are traced; the health request and its unparented fetch are not',
  );
  assert.equal(new Set(transactions.map(({ traceId }) => traceId)).size, 3);
});
