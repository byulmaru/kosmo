import { trackDatabaseSpan } from '@kosmo/core/db/span-diagnostics';
import { scrubTransaction } from '@kosmo/core/sentry-trace';
import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';
import type { ActivityInterceptorsFactory } from '@temporalio/worker';

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
const environment = process.env.ENVIRONMENT;
const release = process.env.SENTRY_RELEASE;

const sampleRate = environment === 'prod' ? 0.1 : 1;

if (dsn && environment && release) {
  Sentry.init({
    beforeBreadcrumb: () => null,
    beforeSendTransaction: scrubTransaction,

    defaultIntegrations: false,
    dsn,
    enableLogs: true,
    environment,
    initialScope: { tags: { runtime: 'worker' } },
    integrations: [
      Sentry.httpIntegration({
        disableIncomingRequestSpans: true,
        trackIncomingRequestsAsSessions: false,
      }),
      Sentry.nativeNodeFetchIntegration(),
      Sentry.postgresJsIntegration({ requestHook: trackDatabaseSpan }),
      Sentry.redisIntegration(),
      nodeProfilingIntegration(),
    ],
    profilesSampleRate: sampleRate,
    release,
    sendDefaultPii: false,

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
