import { trackDatabaseSpan } from '@kosmo/core/db/span-diagnostics';
import { restrictedDataCollection, scrubTransaction, SERVICE_TAG } from '@kosmo/core/sentry-trace';
import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';
import type { CaptureContext } from '@sentry/node';

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
const environment = process.env.ENVIRONMENT;
const release = process.env.SENTRY_RELEASE;
const enabled = Boolean(dsn && environment && release);
const sampleRate = environment === 'prod' ? 0.1 : 1;

if (enabled) {
  Sentry.init({
    beforeBreadcrumb: () => null,
    beforeSendTransaction: scrubTransaction,
    dataCollection: restrictedDataCollection,
    dsn,
    enableOpenTelemetrySetup: true,
    environment,
    integrations: (integrations) => [
      ...integrations.filter(
        ({ name }) => name !== 'Graphql' && name !== 'Http' && name !== 'PostgresJs',
      ),
      // Liveness probes would otherwise outnumber real requests among sampled traces.
      Sentry.httpIntegration({ ignoreIncomingRequests: (urlPath) => urlPath === '/health' }),
      // Replaces the default PostgresJs integration to attach connection-wait and event-loop timings to db spans.
      Sentry.postgresJsIntegration({ requestHook: trackDatabaseSpan }),
      nodeProfilingIntegration(),
    ],
    initialScope: { tags: { [SERVICE_TAG]: 'api' } },
    profileLifecycle: 'trace',
    profileSessionSampleRate: 1,
    release,
    traceLifecycle: 'static',
    // Trace headers go only to Kosmo origins, and the API calls none of them over HTTP.
    tracePropagationTargets: [],
    tracesSampleRate: sampleRate,
  });
}

export const reportError = (cause: unknown, captureContext?: CaptureContext): null => {
  if (enabled) {
    Sentry.captureException(cause, captureContext);
  }

  return null;
};
