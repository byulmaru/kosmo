import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it, mock } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as Sentry from '@sentry/node';
import type { Event } from '@sentry/node';

const metadataKeys = ['ENVIRONMENT', 'EXPO_PUBLIC_SENTRY_DSN', 'SENTRY_RELEASE'] as const;
const originalMetadata = Object.fromEntries(metadataKeys.map((key) => [key, process.env[key]]));
const sentryModule = new URL('./sentry.ts', import.meta.url).href;
const createRequestFixture = (url: string) => ({
  url,
  method: 'POST',
  headers: {
    aUtHoRiZaTiOn: 'Bearer authorization-value',
    'PrOxY-aUtHoRiZaTiOn': 'Basic proxy-authorization-value',
    cOoKiE: 'kosmo_session=cookie-header-value',
    Accept: 'application/json',
    'X-Request-Id': 'request-id',
  },
  cookies: { kosmo_session: 'parsed-cookie-value', locale: 'ko' },
  data: { retainedBodyMarker: 'request-data-value' },
});

const setMetadata = (metadata: Partial<Record<(typeof metadataKeys)[number], string>>) => {
  for (const key of metadataKeys) {
    const value = metadata[key];
    if (value) {
      process.env[key] = value;
    } else {
      delete process.env[key];
    }
  }
};

describe('API Sentry configuration', () => {
  it('initializes only with complete deployment metadata', async (context) => {
    context.after(() => setMetadata(originalMetadata));
    setMetadata({});
    const { reportError } = await import(`${sentryModule}?disabled`);
    assert.equal(Sentry.getClient(), undefined);
    assert.equal(reportError(new Error('disabled reporting')), null);

    setMetadata({
      ENVIRONMENT: 'production',
      EXPO_PUBLIC_SENTRY_DSN: 'https://public@example.invalid/1',
      SENTRY_RELEASE: 'kosmo@abc123',
    });
    await import(`${sentryModule}?enabled`);

    const options = Sentry.getClient()?.getOptions();
    assert.equal(options?.beforeBreadcrumb?.({ category: 'test' }, {}), null);

    const beforeSendTransaction = options?.beforeSendTransaction;
    assert.ok(beforeSendTransaction);
    const transactionEvent: Parameters<typeof beforeSendTransaction>[0] = {
      type: 'transaction',
      event_id: 'transaction-event',
      transaction: 'POST /graphql',
      request: createRequestFixture('https://kosmo.invalid/graphql?request-id=url-query-value'),
    };
    const originalRequest = transactionEvent.request;
    const originalHeaders = transactionEvent.request?.headers;
    const originalEvent = structuredClone(transactionEvent);
    const filteredEvent = await beforeSendTransaction(transactionEvent, {});

    assert.ok(filteredEvent);
    assert.notStrictEqual(filteredEvent, transactionEvent);
    assert.notStrictEqual(filteredEvent.request, transactionEvent.request);
    assert.notStrictEqual(filteredEvent.request?.headers, transactionEvent.request?.headers);
    assert.deepEqual(filteredEvent.request?.headers, {
      Accept: 'application/json',
      'X-Request-Id': 'request-id',
    });
    assert.equal(filteredEvent.request?.cookies, undefined);
    assert.equal(filteredEvent.request?.url, transactionEvent.request?.url);
    assert.deepEqual(filteredEvent.request?.data, transactionEvent.request?.data);
    assert.equal(filteredEvent.transaction, transactionEvent.transaction);
    assert.strictEqual(transactionEvent.request, originalRequest);
    assert.strictEqual(transactionEvent.request?.headers, originalHeaders);
    assert.deepEqual(transactionEvent, originalEvent);

    await Sentry.close(0);
  });

  it('reports the original error and returns null', async (context) => {
    context.after(() => setMetadata(originalMetadata));
    setMetadata({
      ENVIRONMENT: 'test',
      EXPO_PUBLIC_SENTRY_DSN: 'https://public@example.invalid/1',
      SENTRY_RELEASE: 'kosmo@test',
    });
    const { reportError } = await import(`${sentryModule}?report-error`);
    const transport = Sentry.getClient()?.getTransport();
    assert.ok(transport);
    const send = mock.method(transport, 'send', async () => ({ statusCode: 200 }));
    const originalError = new Error('remote profile lookup failed');
    const syntheticRequest = createRequestFixture(
      'https://kosmo.invalid/error?request-id=url-query-value',
    );
    let observedError: unknown;

    try {
      Sentry.withScope((scope) => {
        scope.addEventProcessor((event, hint) => {
          observedError = hint.originalException;
          return { ...event, request: syntheticRequest };
        });
        assert.equal(reportError(originalError), null);
      });

      assert.equal(await Sentry.flush(1_000), true);
      assert.strictEqual(observedError, originalError);
      const errorEvent = send.mock.calls
        .flatMap((call) => {
          const [envelope] = call.arguments as [Parameters<typeof transport.send>[0]];
          return envelope[1]
            .filter(([headers]) => headers.type === 'event')
            .map(([, payload]) => payload as Event);
        })
        .at(-1);
      assert.ok(errorEvent, 'the SDK transport must receive an ERROR event');
      assert.deepEqual(errorEvent.request, syntheticRequest);
      assert.ok(
        errorEvent.exception?.values?.some(({ value }) => value === originalError.message),
        'the ERROR event must preserve the original exception value',
      );
    } finally {
      await Sentry.close(0);
      send.mock.restore();
    }
  });
});

describe('HTTP server tracing', () => {
  const runtimes = [
    { runtime: 'api', cwd: new URL('..', import.meta.url), preload: './src/sentry.ts' },
    {
      runtime: 'web-bff',
      cwd: new URL('../../web/', import.meta.url),
      preload: './src/server/sentry.ts',
    },
  ];

  for (const { runtime, cwd, preload } of runtimes) {
    it(`profiles ${runtime} requests without tracing health checks or propagating headers`, () => {
      const result = spawnSync(
        process.execPath,
        [
          '--import',
          'tsx',
          '--import',
          preload,
          '--input-type=module',
          '-e',
          `
            import { createServer } from 'node:http';
            import * as Sentry from '@sentry/node';

            const transport = Sentry.getClient()?.getTransport();
            if (!transport) throw new Error('Sentry client was not initialized');
            const items = [];
            transport.send = async (envelope) => {
              for (const [headers, payload] of envelope[1]) {
                items.push({ type: headers.type, payload });
              }
              return { statusCode: 200 };
            };

            const healthChecks = [];
            const server = createServer(async (request, response) => {
              if (request.url === '/health') {
                healthChecks.push(request.headers['sentry-trace'] ?? null);
              } else {
                // An outgoing request inside a traced request must not carry trace headers.
                await (await fetch(origin + '/health')).text();
                // Keeps the profiler running long enough to record more than one sample.
                const busyUntil = Date.now() + 250;
                while (Date.now() < busyUntil);
              }
              response.end('ok');
            });
            await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
            const origin = 'http://127.0.0.1:' + server.address().port;
            for (const path of ['/health', '/graphql']) {
              await (await fetch(origin + path)).text();
            }
            await new Promise((resolve) => server.close(resolve));
            if (!(await Sentry.flush(2_000))) throw new Error('Sentry did not flush');
            await Sentry.close(0);

            console.log(
              JSON.stringify({
                healthChecks,
                profiles: items
                  .filter(({ type }) => type === 'profile')
                  .map(({ payload }) => payload.transaction.name),
                transactions: items
                  .filter(({ type }) => type === 'transaction')
                  .map(({ payload }) => ({
                    name: payload.transaction,
                    runtime: payload.tags?.runtime,
                  })),
              }),
            );
          `,
        ],
        {
          cwd: fileURLToPath(cwd),
          env: {
            ...process.env,
            ENVIRONMENT: 'test',
            EXPO_PUBLIC_SENTRY_DSN: 'https://public@example.invalid/1',
            INTERNAL_API_ORIGIN: 'http://api.internal.invalid',
            SENTRY_RELEASE: `${runtime}-test`,
          },
          encoding: 'utf8',
        },
      );

      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), {
        healthChecks: [null, null],
        profiles: ['GET /graphql'],
        transactions: [{ name: 'GET /graphql', runtime }],
      });
    });
  }
});
