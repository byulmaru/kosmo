import { trackDatabaseSpan } from '@kosmo/core/db/span-diagnostics';
import { restrictedDataCollection, scrubTransaction, SERVICE_TAG } from '@kosmo/core/sentry-trace';
import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';
import type { ActivityInterceptorsFactory } from '@temporalio/worker';

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
const environment = process.env.ENVIRONMENT;
const release = process.env.SENTRY_RELEASE;
// Smart filter Decision spans inherit the Activity sampling decision, so this rate is also theirs.
const sampleRate = environment === 'prod' ? 0.1 : 1;

if (dsn && environment && release) {
  Sentry.init({
    beforeBreadcrumb: () => null,
    beforeSendTransaction: scrubTransaction,
    dataCollection: restrictedDataCollection,
    // Worker failures stay in Temporal history, so only tracing instrumentation is enabled.
    defaultIntegrations: false,
    dsn,
    enableOpenTelemetrySetup: true,
    environment,
    initialScope: { tags: { [SERVICE_TAG]: 'worker' } },
    integrations: [
      // The Worker only serves health checks and metrics scrapes over HTTP.
      Sentry.httpIntegration({
        disableIncomingRequestSpans: true,
        sessions: false,
      }),
      Sentry.nativeNodeFetchIntegration(),
      Sentry.postgresJsIntegration({ requestHook: trackDatabaseSpan }),
      Sentry.redisIntegration(),
      nodeProfilingIntegration(),
    ],
    profileLifecycle: 'trace',
    profileSessionSampleRate: 1,
    release,
    traceLifecycle: 'static',
    // Trace headers go only to Kosmo origins, and the Worker calls none of them over HTTP.
    tracePropagationTargets: [],
    tracesSampleRate: sampleRate,
  });
}

export const activityTracingInterceptor: ActivityInterceptorsFactory = ({ info }) => ({
  inbound: {
    execute: (input, next) =>
      Sentry.startNewTrace(() =>
        Sentry.startSpan(
          {
            attributes: { 'temporal.workflow.type': info.workflowType },
            name: info.activityType,
            op: 'temporal.activity',
          },
          () => next(input),
        ),
      ),
  },
});
