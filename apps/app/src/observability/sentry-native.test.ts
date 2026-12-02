import assert from 'node:assert/strict';
import { after, beforeEach, describe, it, mock } from 'node:test';
import { GraphQLHttpError } from '@/relay/network';
import { RelayTransportError } from '@/relay/transportError';
import type { ErrorInfo } from 'react';

type InitOptions = Record<string, unknown>;
type CaptureCall = {
  cause?: unknown;
  context: unknown;
  extras: unknown;
  hint?: unknown;
  level?: unknown;
  message?: string;
};
const initCalls: InitOptions[] = [];
const captureCalls: CaptureCall[] = [];
const feedbackCalls: Array<{ params: unknown; hint: unknown }> = [];
const navigationRegistrations: Array<{ integration: unknown; navigationContainerRef: unknown }> =
  [];
let clientInitialized = false;
let captureExceptionThrows = false;
let captureMessageThrows = false;

mock.module('@sentry/react-native', {
  exports: {
    captureException: (cause: unknown, hint: unknown) => {
      if (captureExceptionThrows) {
        throw new Error('capture failed');
      }

      captureCalls.push({ cause, hint, context: undefined, extras: undefined });
    },
    captureMessage: (message: string, level: unknown) => {
      if (captureMessageThrows) {
        throw new Error('capture message failed');
      }

      captureCalls.push({ context: undefined, extras: undefined, level, message });
    },
    captureFeedback: (params: unknown, hint: unknown) => {
      feedbackCalls.push({ params, hint });
      return 'feedback-event';
    },
    getClient: () => (clientInitialized ? {} : undefined),
    init: (options: InitOptions) => {
      initCalls.push(options);
      clientInitialized = true;
    },
    reactNativeTracingIntegration: (options: unknown) => ({ name: 'ReactNativeTracing', options }),
    reactNavigationIntegration: () => {
      const integration = {
        name: 'ReactNavigation',
        registerNavigationContainer: (navigationContainerRef: unknown) => {
          navigationRegistrations.push({ integration, navigationContainerRef });
        },
      };
      return integration;
    },
    withScope: (
      callback: (scope: {
        setContext: (key: string, context: unknown) => void;
        setExtras: (extras: unknown) => void;
      }) => void,
    ) => {
      let context: unknown;
      let extras: unknown;
      callback({
        setContext: (_key, value) => (context = value),
        setExtras: (value) => (extras = value),
      });
      const capture = captureCalls.at(-1);
      if (capture) {
        capture.context = context;
        capture.extras = extras;
      }
    },
  },
} as unknown as Parameters<typeof mock.module>[1]);

const originalRelease = process.env.EXPO_PUBLIC_SENTRY_RELEASE;
const globals = globalThis as typeof globalThis & { __DEV__?: unknown };
const originalDev = globals.__DEV__;
const sentryModule = new URL('./sentry-native.ts', import.meta.url).href;

globals.__DEV__ = false;

after(() => {
  if (originalRelease === undefined) {
    delete process.env.EXPO_PUBLIC_SENTRY_RELEASE;
  } else {
    process.env.EXPO_PUBLIC_SENTRY_RELEASE = originalRelease;
  }
  if (originalDev === undefined) {
    delete globals.__DEV__;
  } else {
    globals.__DEV__ = originalDev;
  }
});

describe('Native app Sentry configuration', () => {
  beforeEach(() => {
    initCalls.length = 0;
    captureCalls.length = 0;
    feedbackCalls.length = 0;
    navigationRegistrations.length = 0;
    clientInitialized = false;
    captureExceptionThrows = false;
    captureMessageThrows = false;
  });

  it('does not initialize or capture without a release', async () => {
    delete process.env.EXPO_PUBLIC_SENTRY_RELEASE;
    const { captureHandledError, captureReactError, registerNavigationContainer } = await import(
      `${sentryModule}?disabled`
    );

    captureHandledError(new Error('not sent'), { operation: 'upload' });
    captureReactError(new Error('not sent'), { componentStack: '\n    at Screen' } as ErrorInfo);
    registerNavigationContainer({ current: null });
    assert.equal(initCalls.length, 0);
    assert.equal(captureCalls.length, 0);
    assert.equal(navigationRegistrations.length, 0);
  });

  it('registers the navigation container with the initialized navigation integration', async () => {
    process.env.EXPO_PUBLIC_SENTRY_RELEASE = 'kosmo@abc123';
    const { registerNavigationContainer } = await import(`${sentryModule}?navigation`);
    const navigationContainerRef = { current: null };

    registerNavigationContainer(navigationContainerRef);

    const navigation = (initCalls[0]?.integrations as Array<{ name: string }>).find(
      ({ name }) => name === 'ReactNavigation',
    );
    assert.ok(navigation, 'navigation tracing must be part of the initialized integrations');
    assert.equal(navigationRegistrations.length, 1);
    assert.strictEqual(navigationRegistrations[0]?.integration, navigation);
    assert.strictEqual(navigationRegistrations[0]?.navigationContainerRef, navigationContainerRef);
  });

  it('initializes with release metadata and privacy settings', async () => {
    process.env.EXPO_PUBLIC_SENTRY_RELEASE = 'kosmo@abc123';
    await import(`${sentryModule}?enabled`);

    assert.equal(initCalls.length, 1);
    assert.equal(initCalls[0]?.environment, 'prod');
    assert.equal(initCalls[0]?.release, 'kosmo@abc123');
    assert.deepEqual(initCalls[0]?.initialScope, { tags: { runtime: 'native' } });
    assert.equal(initCalls[0]?.sendDefaultPii, false);
    assert.equal(initCalls[0]?.enableAutoSessionTracking, false);
    assert.equal((initCalls[0]?.beforeBreadcrumb as () => null)(), null);
  });

  it('limits trace propagation and request spans to Kosmo origins', async () => {
    process.env.EXPO_PUBLIC_SENTRY_RELEASE = 'kosmo@abc123';
    await import(`${sentryModule}?tracing`);

    const targets = initCalls[0]?.tracePropagationTargets as RegExp[];
    const [tracing] = initCalls[0]?.integrations as Array<{
      options: { shouldCreateSpanForRequest: (url: string) => boolean };
    }>;
    for (const [url, ownOrigin] of [
      ['https://api.kos.moe/graphql', true],
      ['https://kos.moe/logout', true],
      ['https://api.kos.moe.attacker.example/graphql', false],
      ['https://api.kos.moe@attacker.example/graphql', false],
      ['https://attacker.example/?next=https://api.kos.moe/', false],
      ['https://uploads.example/media?X-Amz-Signature=upload-signature', false],
    ] as const) {
      assert.equal(
        targets.some((target) => target.test(url)),
        ownOrigin,
        `trace propagation for ${url}`,
      );
      assert.equal(tracing?.options.shouldCreateSpanForRequest(url), ownOrigin, `span for ${url}`);
    }
  });

  it('captures feedback only after initialization with the kind tag and attachments', async () => {
    process.env.EXPO_PUBLIC_SENTRY_RELEASE = 'kosmo@abc123';
    const { captureFeedback } = await import(`${sentryModule}?feedback`);
    const attachment = {
      contentType: 'image/png',
      data: new Uint8Array([1]),
      filename: 'feedback-1.png',
    };

    assert.equal(captureFeedback('피드백 본문', 'BUG_REPORT', [attachment]), 'feedback-event');
    assert.deepEqual(feedbackCalls, [
      {
        params: { message: '피드백 본문', tags: { feedback_kind: 'BUG_REPORT' } },
        hint: { attachments: [attachment] },
      },
    ]);
  });

  it('fails closed when feedback capture is not initialized', async () => {
    delete process.env.EXPO_PUBLIC_SENTRY_RELEASE;
    const { captureFeedback } = await import(`${sentryModule}?feedback-disabled`);
    assert.throws(
      () => captureFeedback('피드백 본문', 'POSITIVE'),
      /Sentry feedback is not initialized/u,
    );
  });

  it('captures React errors with their component context', async () => {
    process.env.EXPO_PUBLIC_SENTRY_RELEASE = 'kosmo@abc123';
    const { captureReactError } = await import(`${sentryModule}?capture`);
    const cause = new Error('render failed');

    captureReactError(cause, { componentStack: '\n    at Screen' } as ErrorInfo);
    assert.equal(captureCalls.length, 1);
    assert.equal(captureCalls[0]?.cause, cause);
    assert.deepEqual(captureCalls[0]?.hint, {
      mechanism: { handled: true, type: 'auto.function.react.error_boundary' },
    });
    assert.deepEqual(captureCalls[0]?.context, { componentStack: '\n    at Screen' });
  });

  it('adds GraphQL HTTP metadata to captured React errors', async () => {
    process.env.EXPO_PUBLIC_SENTRY_RELEASE = 'kosmo@abc123';
    const { captureReactError } = await import(`${sentryModule}?graphql-http`);
    const cause = new GraphQLHttpError('server unavailable', {
      operationName: 'ViewerQuery',
      status: 503,
      elapsedMs: 42,
    });

    captureReactError(cause, { componentStack: '\n    at Screen' } as ErrorInfo);

    assert.equal(captureCalls.length, 1);
    assert.equal(captureCalls[0]?.cause, cause);
    assert.deepEqual(captureCalls[0]?.context, { componentStack: '\n    at Screen' });
    assert.deepEqual(captureCalls[0]?.extras, {
      operationName: 'ViewerQuery',
      status: 503,
      elapsedMs: 42,
    });
  });

  it('skips Relay transport errors from React error boundaries', async () => {
    process.env.EXPO_PUBLIC_SENTRY_RELEASE = 'kosmo@abc123';
    const { captureReactError } = await import(`${sentryModule}?relay-transport`);
    const cause = new TypeError('fetch failed');

    captureReactError(new RelayTransportError(cause), {
      componentStack: '\n    at Screen',
    } as ErrorInfo);

    assert.equal(captureCalls.length, 0);
  });

  it('keeps unrelated React errors captured', async () => {
    process.env.EXPO_PUBLIC_SENTRY_RELEASE = 'kosmo@abc123';
    const { captureReactError } = await import(`${sentryModule}?relay-transport-guard`);
    const componentStack = { componentStack: '\n    at Screen' } as ErrorInfo;

    const errors = [new TypeError('fetch failed'), new Error('GraphQL field failed')];

    for (const error of errors) {
      captureReactError(error, componentStack);
    }

    assert.equal(captureCalls.length, errors.length);
  });

  it('captures handled errors with the original error and primitive context', async () => {
    process.env.EXPO_PUBLIC_SENTRY_RELEASE = 'kosmo@abc123';
    const { captureHandledError } = await import(`${sentryModule}?handled`);
    const cause = new Error('upload failed');
    const context = { operation: 'put', status: 503, retryable: true } as const;

    captureHandledError(cause, context);

    assert.equal(captureCalls.length, 1);
    assert.equal(captureCalls[0]?.cause, cause);
    assert.deepEqual(captureCalls[0]?.hint, {
      mechanism: { handled: true, type: 'auto.function.handled_error' },
    });
    assert.equal(captureCalls[0]?.context, undefined);
    assert.deepEqual(captureCalls[0]?.extras, context);
  });

  it('captures non-Error values as a generic error without exposing their data', async () => {
    process.env.EXPO_PUBLIC_SENTRY_RELEASE = 'kosmo@abc123';
    const { captureHandledError } = await import(`${sentryModule}?handled-non-error`);
    const untrustedValue = { cause: new Error('private cause'), payload: 'private payload' };

    assert.doesNotThrow(() => captureHandledError(untrustedValue));

    assert.equal(captureCalls.length, 1);
    const capturedError = captureCalls[0]?.cause;
    assert.ok(capturedError instanceof Error);
    assert.equal(capturedError.message, 'Unexpected error');
    assert.equal('cause' in capturedError, false);
    assert.equal('payload' in capturedError, false);
  });

  it('captures handled warning messages with primitive context', async () => {
    process.env.EXPO_PUBLIC_SENTRY_RELEASE = 'kosmo@abc123';
    const { captureHandledMessage } = await import(`${sentryModule}?handled-message`);
    const context = { owner: 'ProfileSwitcher_query', ageBucket: 'under_5m' } as const;

    captureHandledMessage('Relay missing expected data', context);

    assert.equal(captureCalls.length, 1);
    assert.deepEqual(captureCalls[0], {
      context: undefined,
      extras: context,
      level: 'warning',
      message: 'Relay missing expected data',
    });
  });

  it('isolates a Sentry capture failure from the caller', async () => {
    process.env.EXPO_PUBLIC_SENTRY_RELEASE = 'kosmo@abc123';
    const { captureHandledError } = await import(`${sentryModule}?capture-fails`);
    captureExceptionThrows = true;

    assert.doesNotThrow(() => captureHandledError(new Error('upload failed')));
    assert.equal(captureCalls.length, 0);
  });

  it('isolates a Sentry warning capture failure from the caller', async () => {
    process.env.EXPO_PUBLIC_SENTRY_RELEASE = 'kosmo@abc123';
    const { captureHandledMessage } = await import(`${sentryModule}?capture-message-fails`);
    captureMessageThrows = true;

    assert.doesNotThrow(() => captureHandledMessage('Relay missing expected data'));
    assert.equal(captureCalls.length, 0);
  });
});
