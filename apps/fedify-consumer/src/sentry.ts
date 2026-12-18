import { trackDatabaseSpan } from '@kosmo/core/db/span-diagnostics';
import { scrubTransaction } from '@kosmo/core/sentry-trace';
import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
const environment = process.env.ENVIRONMENT;
const release = process.env.SENTRY_RELEASE;
const sampleRate = environment === 'prod' ? 0.1 : 1;

if (dsn && environment && release) {
  Sentry.init({
    beforeBreadcrumb: () => null,
    beforeSendTransaction: scrubTransaction,
    dsn,
    enableLogs: true,
    environment,
    initialScope: { tags: { runtime: 'fedify-consumer' } },
    integrations: [
      Sentry.httpIntegration({ disableIncomingRequestSpans: true }),
      Sentry.postgresJsIntegration({ requestHook: trackDatabaseSpan }),
      nodeProfilingIntegration(),
    ],
    profilesSampleRate: sampleRate,
    release,
    sendDefaultPii: false,

    tracePropagationTargets: [],
    tracesSampleRate: sampleRate,
  });
}

export { Sentry };
