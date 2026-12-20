import { SERVICE_TAG } from '@kosmo/core/sentry-trace';
import * as Sentry from '@sentry/react-native';
import { getPublicConfig } from '@/config/public';
import { GraphQLHttpError } from '@/relay/network';
import { RelayTransportError } from '@/relay/transportError';
import { getOwnOriginPatterns } from './ownOrigins';
import type { FeedbackKind } from '@kosmo/core/enums';
import type { ErrorInfo } from 'react';

type FeedbackAttachment = {
  readonly data: string | Uint8Array;
  readonly filename: string;
  readonly contentType?: string;
};

const channel = getPublicConfig('channel');
const dsn = getPublicConfig('sentryDsn');
const release = process.env.EXPO_PUBLIC_SENTRY_RELEASE;
// E2E builds carry a release only to prove bundle provenance; they must not report to Sentry.
const isNativeE2E = process.env.EXPO_PUBLIC_KOSMO_NATIVE_E2E === '1';
const enabled = Boolean(dsn && channel && release && !isNativeE2E);
// Expo Router owns the navigation container, so the root layout registers it after mount.
const navigationIntegration = Sentry.reactNavigationIntegration();

type HandledErrorContext = Readonly<Record<string, string | number | boolean>>;
type HandledErrorGrouping = {
  readonly fingerprint?: readonly string[];
  readonly tags?: Readonly<Record<string, string>>;
};

if (enabled) {
  const ownOrigins = getOwnOriginPatterns();
  const sampleRate = channel === 'prod' ? 0.1 : 1;

  Sentry.init({
    beforeBreadcrumb: () => null,
    dsn,
    enableAutoSessionTracking: false,
    enableTombstone: true,
    environment: channel,
    initialScope: { tags: { [SERVICE_TAG]: 'native' } },
    integrations: [
      // Spans record full URLs, so third-party requests such as signed uploads get none.
      Sentry.reactNativeTracingIntegration({
        shouldCreateSpanForRequest: (url) => ownOrigins.some((origin) => origin.test(url)),
      }),
      navigationIntegration,
    ],
    profilesSampleRate: sampleRate,
    release,
    sendDefaultPii: false,
    tracePropagationTargets: ownOrigins,
    tracesSampleRate: sampleRate,
  });
}

export const registerNavigationContainer = (navigationContainerRef: unknown): void => {
  if (enabled) {
    navigationIntegration.registerNavigationContainer(navigationContainerRef);
  }
};

export const captureReactError = (cause: unknown, info: ErrorInfo): void => {
  if (!enabled || cause instanceof RelayTransportError) {
    return;
  }

  Sentry.withScope((scope) => {
    if (info.componentStack) {
      scope.setContext('react', { componentStack: info.componentStack });
    }
    if (cause instanceof GraphQLHttpError) {
      scope.setExtras({
        operationName: cause.operationName,
        status: cause.status,
        elapsedMs: cause.elapsedMs,
      });
    }

    Sentry.captureException(cause, {
      mechanism: { handled: true, type: 'auto.function.react.error_boundary' },
    });
  });
};

export const captureHandledError = (
  error: unknown,
  context?: HandledErrorContext,
  grouping?: HandledErrorGrouping,
): void => {
  if (!enabled) {
    return;
  }

  try {
    const capturedError = error instanceof Error ? error : new Error('Unexpected error');

    Sentry.withScope((scope) => {
      if (context) {
        scope.setExtras(context);
      }
      if (grouping?.tags) {
        scope.setTags(grouping.tags);
      }
      if (grouping?.fingerprint) {
        scope.setFingerprint([...grouping.fingerprint]);
      }

      Sentry.captureException(capturedError, {
        mechanism: { handled: true, type: 'auto.function.handled_error' },
      });
    });
  } catch {
    // Sentry reporting is best-effort and must not affect the product flow.
  }
};

export const captureHandledMessage = (message: string, context?: HandledErrorContext): void => {
  if (!enabled) {
    return;
  }

  try {
    Sentry.withScope((scope) => {
      if (context) {
        scope.setExtras(context);
      }

      Sentry.captureMessage(message, 'warning');
    });
  } catch {
    // Sentry reporting is best-effort and must not affect the product flow.
  }
};

export const captureFeedback = (
  message: string,
  kind: FeedbackKind,
  attachments: readonly FeedbackAttachment[] = [],
): string => {
  if (!enabled || !Sentry.getClient()) {
    throw new Error('Sentry feedback is not initialized.');
  }

  const eventId = Sentry.captureFeedback(
    { message, tags: { feedback_kind: kind } },
    { attachments: [...attachments] },
  );
  if (!eventId) {
    throw new Error('Sentry feedback was not captured.');
  }
  return eventId;
};
