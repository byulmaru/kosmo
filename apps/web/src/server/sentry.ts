import { trackDatabaseSpan } from '@kosmo/core/db/span-diagnostics';
import { scrubTransaction } from '@kosmo/core/sentry-trace';
import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';
import type { InboundCaptureContext } from '@kosmo/fedify';

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
const environment = process.env.ENVIRONMENT;
const release = process.env.SENTRY_RELEASE;
const enabled = Boolean(dsn && environment && release);
const sampleRate = environment === 'prod' ? 0.1 : 1;
const internalApiOrigin = URL.parse(process.env.INTERNAL_API_ORIGIN ?? '')?.origin;

if (enabled) {
  Sentry.init({
    beforeBreadcrumb: () => null,
    beforeSendTransaction: scrubTransaction,
    dsn,
    enableLogs: true,
    environment,
    integrations: (integrations) => [
      ...integrations.filter(
        ({ name }) => name !== 'Graphql' && name !== 'Http' && name !== 'PostgresJs',
      ),
      Sentry.httpIntegration({
        ignoreIncomingRequests: (urlPath) => urlPath === '/health' || urlPath === '/metrics',
      }),

      Sentry.postgresJsIntegration({ requestHook: trackDatabaseSpan }),
      nodeProfilingIntegration(),
    ],
    initialScope: { tags: { runtime: 'web-bff' } },
    profilesSampleRate: sampleRate,
    release,
    sendDefaultPii: false,

    tracePropagationTargets: internalApiOrigin
      ? [new RegExp(`^${RegExp.escape(internalApiOrigin)}/`, 'u')]
      : [],
    tracesSampleRate: sampleRate,
  });
}

export const captureUnexpectedError = (cause: unknown, context?: InboundCaptureContext): void => {
  if (!enabled) {
    return;
  }

  if (!context) {
    Sentry.captureException(cause);
    return;
  }

  Sentry.withScope((scope) => {
    scope.setTags(context.tags);
    scope.setFingerprint(context.fingerprint);
    if (context.extra) {
      scope.setExtras(context.extra);
    }
    Sentry.captureException(cause);
  });
};

export const countMetric = (name: string, attributes: Record<string, string>): void => {
  if (!enabled) {
    return;
  }

  Sentry.metrics.count(name, 1, { attributes });
};
