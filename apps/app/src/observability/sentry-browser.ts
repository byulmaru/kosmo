import { SERVICE_TAG } from '@kosmo/core/sentry-trace';
import * as Sentry from '@sentry/react';
import { getPublicConfig } from '@/config/public';
import { RelayTransportError } from '@/relay/transportError';
import { getOwnOriginPatterns } from './ownOrigins';
import type { FeedbackKind } from '@kosmo/core/enums';
import type { ErrorInfo } from 'react';

type FeedbackAttachment = {
  readonly data: string | Uint8Array;
  readonly filename: string;
  readonly contentType?: string;
};

const release = process.env.EXPO_PUBLIC_SENTRY_RELEASE;
const enabled = Boolean(release);

type HandledErrorContext = Readonly<Record<string, string | number | boolean>>;
type HandledErrorGrouping = {
  readonly fingerprint?: readonly string[];
  readonly tags?: Readonly<Record<string, string>>;
};

if (enabled) {
  const channel = getPublicConfig('channel');
  const dsn = getPublicConfig('sentryDsn');
  const ownOrigins = getOwnOriginPatterns();

  Sentry.init({
    beforeBreadcrumb: () => null,
    dsn,
    environment: channel,
    initialScope: { tags: { [SERVICE_TAG]: 'web' } },
    integrations: (integrations) => [
      ...integrations.filter((integration) => integration.name !== 'BrowserSession'),
      // Spans record full URLs, so third-party requests such as signed uploads get none.
      Sentry.browserTracingIntegration({
        shouldCreateSpanForRequest: (url) => ownOrigins.some((origin) => origin.test(url)),
      }),
    ],
    release,
    sendDefaultPii: false,
    tracePropagationTargets: ownOrigins,
    tracesSampleRate: channel === 'prod' ? 0.1 : 1,
  });
}

// Browser tracing follows the History API, so Web has no navigation container to register.
export const registerNavigationContainer: (navigationContainerRef: unknown) => void = () => {};

export const captureReactError = (cause: unknown, info: ErrorInfo): void => {
  if (enabled && !(cause instanceof RelayTransportError)) {
    Sentry.captureReactException(cause, info, {
      mechanism: { handled: true, type: 'auto.function.react.error_boundary' },
    });
  }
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
): Promise<string> => {
  if (!enabled || !Sentry.getClient()) {
    throw new Error('Sentry feedback is not initialized.');
  }

  return Sentry.withScope(() =>
    Sentry.sendFeedback(
      { message, tags: { feedback_kind: kind } },
      { attachments: [...attachments], includeReplay: false },
    ),
  );
};
