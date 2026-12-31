import {
  configureSync,
  getConfig,
  getConsoleSink,
  getJsonLinesFormatter,
  getThrottlingFilter,
  withFilter,
} from '@logtape/logtape';
import { getSentrySink } from '@logtape/sentry';
import { DrizzleQueryError } from 'drizzle-orm';
import type { Sink } from '@logtape/logtape';
import type { SentryNamespace } from '@logtape/sentry';

const inboxCategory = ['fedify', 'federation', 'inbox'];

const withoutQueryParams = (error: Error): Error => {
  let { message } = error;
  if (error instanceof DrizzleQueryError) {
    message = `Failed query: ${error.query} (${(error.cause as { code?: string } | undefined)?.code})`;
  }
  const stack = error.stack?.replace(error.message, () => message);
  return Object.assign(new Error(message), { name: error.name, stack });
};

const withSafeError =
  (sink: Sink): Sink =>
  (record) => {
    const { error } = record.properties;
    if (!(error instanceof Error)) {
      return sink(record);
    }
    const safeError = withoutQueryParams(error);
    sink({
      ...record,
      message: record.message.map((part) => (part === error ? safeError : part)),
      properties: { ...record.properties, error: safeError },
    });
  };

export const configureFedifyInboxLogging = (sentry: SentryNamespace): void => {
  if (getConfig()) {
    return;
  }

  const json = getConsoleSink({ formatter: getJsonLinesFormatter() });
  const sentrySink = getSentrySink({ sentry });

  configureSync({
    sinks: {
      json,
      sentry: sentrySink,
      queueJson: withSafeError(json),
      queueSentry: withSafeError(
        withFilter(
          sentrySink,
          getThrottlingFilter({
            limit: 1,
            windowMs: 600_000,
            key: ({ message }) => message.join(''),
          }),
        ),
      ),
    },
    filters: {
      sampleInfo: (record) => record.level !== 'info' || Math.random() < 0.01,
    },
    loggers: [
      { category: 'logtape', sinks: ['json'], lowestLevel: 'warning' },
      {
        category: inboxCategory,
        sinks: ['json', 'sentry'],
        filters: ['sampleInfo'],
        lowestLevel: 'info',
      },
      {
        category: ['fedify', 'postgres', 'mq'],
        sinks: ['queueJson', 'queueSentry'],
        lowestLevel: 'warning',
      },
    ],
  });
};
