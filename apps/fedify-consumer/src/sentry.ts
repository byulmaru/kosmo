import { trackDatabaseSpan } from '@kosmo/core/db/span-diagnostics';
import { restrictedDataCollection, scrubTransaction, SERVICE_TAG } from '@kosmo/core/sentry-trace';
import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
const environment = process.env.ENVIRONMENT;
const release = process.env.SENTRY_RELEASE;
const sampleRate = environment === 'prod' ? 0.1 : 1;

if (dsn && environment && release) {
  Sentry.init({
    attachStacktrace: false,
    beforeBreadcrumb: () => null,
    beforeSendTransaction: scrubTransaction,
    dataCollection: restrictedDataCollection,
    dsn,
    enableOpenTelemetrySetup: true,
    environment,
    initialScope: { tags: { [SERVICE_TAG]: 'fedify-consumer' } },
    integrations: [
      Sentry.httpIntegration({ disableIncomingRequestSpans: true }),
      Sentry.postgresJsIntegration({ requestHook: trackDatabaseSpan }),
      nodeProfilingIntegration(),
    ],
    profileLifecycle: 'trace',
    profileSessionSampleRate: 1,
    release,
    traceLifecycle: 'static',
    tracePropagationTargets: [],
    tracesSampleRate: sampleRate,
  });
}

export { Sentry };
