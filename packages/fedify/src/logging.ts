import { configureSync, getConfig, getConsoleSink, getJsonLinesFormatter } from '@logtape/logtape';
import { getSentrySink } from '@logtape/sentry';
import { DrizzleQueryError } from 'drizzle-orm';
import type { Sink } from '@logtape/logtape';
import type { SentryNamespace } from '@logtape/sentry';

const inboxCategory = ['fedify', 'federation', 'inbox'];
const queueCategory = ['fedify', 'postgres', 'mq'];

const withoutQueryParams = (error: Error): Error => {
  const safeError = new Error(error.message);
  safeError.name = error.name;
  safeError.stack = error.stack;
  if (error instanceof DrizzleQueryError) {
    const code = error.cause && 'code' in error.cause ? String(error.cause.code) : 'unknown';
    safeError.message = `Failed query: ${error.query} (${code})`;
    safeError.stack = error.stack?.replace(error.message, () => safeError.message);
  }
  return safeError;
};

const withSafeError =
  (sink: Sink): Sink =>
  (record) => {
    const { error } = record.properties;
    if (!(error instanceof Error)) {
      sink(record);
      return;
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
      queueSentry: withSafeError(sentrySink),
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
        category: queueCategory,
        sinks: ['queueJson', 'queueSentry'],
        lowestLevel: 'warning',
      },
    ],
  });
};
