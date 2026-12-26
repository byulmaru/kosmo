import { createHash } from 'node:crypto';
import * as dc from 'node:diagnostics_channel';
import { performance } from 'node:perf_hooks';
import * as Sentry from '@sentry/node';
import { watchEventLoopDelay } from '../event-loop-delay';
import type { Span } from '@sentry/node';

type PoolContext = {
  ATTR_DB_NAMESPACE?: string;
  ATTR_SERVER_ADDRESS?: string;
  ATTR_SERVER_PORT?: string | number;
};
type ConnectContext = { database?: string };
type ConnectionWatch = { database: string; opened: number; maxConnectMs: number };

const inFlightByPool = new Map<string, number>();
const connectionWatches = new Set<ConnectionWatch>();
let subscribed = false;
const slowQueryThresholdMs = 1000;

const roundMs = (value: number): number => Math.round(value * 10) / 10;

const poolKey = (context: PoolContext | undefined): string =>
  `${context?.ATTR_SERVER_ADDRESS ?? ''}:${context?.ATTR_SERVER_PORT ?? ''}`;

const releaseInFlight = (key: string): void => {
  const count = (inFlightByPool.get(key) ?? 1) - 1;
  if (count <= 0) {
    inFlightByPool.delete(key);
    return;
  }
  inFlightByPool.set(key, count);
};

const connectStartedAt = new WeakMap<object, number>();

const onConnectStart = (message: unknown): void => {
  connectStartedAt.set(message as object, performance.now());
};

const onConnectEnd = (message: unknown): void => {
  const context = message as ConnectContext;
  const startedAt = connectStartedAt.get(context);
  if (startedAt === undefined || 'error' in context) {
    return;
  }
  const connectMs = performance.now() - startedAt;
  for (const watch of connectionWatches) {
    if (watch.database !== context.database) {
      continue;
    }
    watch.opened += 1;
    watch.maxConnectMs = Math.max(watch.maxConnectMs, connectMs);
  }
};

const addConnectionWatch = (database: string): ConnectionWatch => {
  const watch: ConnectionWatch = { database, opened: 0, maxConnectMs: 0 };
  connectionWatches.add(watch);
  if (!subscribed) {
    subscribed = true;
    dc.subscribe('tracing:postgres:connect:start', onConnectStart);
    dc.subscribe('tracing:postgres:connect:asyncEnd', onConnectEnd);
  }
  return watch;
};

const queryIdentity = (query: string | undefined) => {
  if (!query) {
    return {};
  }
  const tables = new Set(
    [...query.matchAll(/\b(?:from|join|into|update)\s+"(\w+)"/gi)].map((match) => match[1]),
  );
  return {
    'db.query.summary': [query.trimStart().split(/\s+/, 1)[0]?.toUpperCase(), ...tables].join(' '),
    'kosmo.db.query_hash': createHash('sha256').update(query).digest('hex').slice(0, 16),
  };
};

export const trackDatabaseSpan = (span: Span, query?: string, context?: PoolContext): void => {
  const startedAt = performance.now();
  const key = poolKey(context);
  const inFlightAtStart = inFlightByPool.get(key) ?? 0;
  inFlightByPool.set(key, inFlightAtStart + 1);

  const recording = span.isRecording();
  const stopWatching = recording ? watchEventLoopDelay() : undefined;
  const watch =
    recording && context?.ATTR_DB_NAMESPACE !== undefined
      ? addConnectionWatch(context.ATTR_DB_NAMESPACE)
      : undefined;

  const end = span.end.bind(span);
  let ended = false;
  span.end = (endTimestamp) => {
    const firstEnd = !ended;
    const durationMs = performance.now() - startedAt;
    if (firstEnd) {
      ended = true;
      releaseInFlight(key);
      if (stopWatching) {
        const attributes: Parameters<Span['setAttributes']>[0] = {
          'kosmo.event_loop.max_delay_ms': roundMs(stopWatching()),
          'kosmo.db.in_flight_at_start': inFlightAtStart,
        };
        if (watch) {
          connectionWatches.delete(watch);
          attributes['kosmo.db.connections_opened'] = watch.opened;
          if (watch.opened > 0) {
            attributes['kosmo.db.connect_ms_max'] = roundMs(watch.maxConnectMs);
          }
        }
        span.setAttributes(attributes);
      }
    }
    end(endTimestamp);
    if (firstEnd && durationMs >= slowQueryThresholdMs) {
      Sentry.logger.warn('Slow database query', {
        'db.query.text': query,
        ...queryIdentity(query),
        'db.system.name': 'postgres',
        'kosmo.db.duration_ms': roundMs(durationMs),
        'kosmo.db.in_flight_at_start': inFlightAtStart,
        'kosmo.db.pool': key,
      });
    }
  };
};
