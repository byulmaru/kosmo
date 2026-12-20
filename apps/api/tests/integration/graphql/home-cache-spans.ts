import * as Sentry from '@sentry/node';

const records: [unknown, unknown][] = [];

export const captureHomeCacheSpans = () => {
  if (!Sentry.getClient()) {
    Sentry.init({ tracesSampleRate: 1 });
  }
  Sentry.getClient()!.on('spanEnd', (span) => {
    const data = Sentry.spanToJSON(span).attributes;
    if ('home.cache.result' in data) {
      records.push([data['home.cache.result'], data['home.cache.entries']]);
    }
  });
};

export const homeCacheSpans = () => records;
