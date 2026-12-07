import { performance } from 'node:perf_hooks';
import * as Sentry from '@sentry/node';
import { maxEventLoopDelaySince, startEventLoopDelayMonitor } from '../event-loop-delay';
import type { Span } from '@sentry/node';

type DatabaseSpanState = { startedAt: number; dispatchedAt?: number };
type PoolContext = { ATTR_SERVER_ADDRESS?: string; ATTR_SERVER_PORT?: string | number };

const states = new WeakMap<Span, DatabaseSpanState>();
const inFlightByPool = new Map<string, number>();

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

// Passed as the Sentry postgresJs requestHook. The SDK opens the db span before postgres.js picks a connection and closes it on the result, so pool wait, connecting, server time and event loop stalls all land in one duration.
// In-flight queries are counted for every query, sampled or not. postgres.js writes a query behind a busy connection only after every connection is busy, so pool saturation shows up here as concurrency, not as dispatch delay.
export const trackDatabaseSpan = (span: Span, _query?: string, context?: PoolContext): void => {
  const key = poolKey(context);
  const inFlightAtStart = inFlightByPool.get(key) ?? 0;
  inFlightByPool.set(key, inFlightAtStart + 1);

  const state: DatabaseSpanState | undefined = span.isRecording()
    ? { startedAt: performance.now() }
    : undefined;
  if (state) {
    startEventLoopDelayMonitor();
    states.set(span, state);
  }

  const end = span.end.bind(span);
  let ended = false;
  span.end = (endTimestamp) => {
    if (!ended) {
      ended = true;
      releaseInFlight(key);
      if (state && states.delete(span)) {
        span.setAttributes({
          'kosmo.event_loop.max_delay_ms': roundMs(maxEventLoopDelaySince(state.startedAt)),
          'kosmo.db.in_flight_at_start': inFlightAtStart,
          ...(state.dispatchedAt === undefined
            ? { 'kosmo.db.queued': true }
            : { 'kosmo.db.dispatch_delay_ms': roundMs(state.dispatchedAt - state.startedAt) }),
        });
      }
    }
    end(endTimestamp);
  };
};

// A query that finds an idle connection, or opens its own, is written to the socket inside its own span context. A query that has to wait for a busy connection is written later from another query's socket callback, so the active span there is someone else's and this query stays unstamped.
export const recordDatabaseDispatch = (span: Span | undefined, now = performance.now()): void => {
  const state = span ? states.get(span) : undefined;
  if (state && state.dispatchedAt === undefined) {
    state.dispatchedAt = now;
  }
};

// postgres.js turns on per-query origin Error capture and exposes query text and parameters on errors whenever a debug function is set, so install it only where Sentry is active. The db module is imported after Sentry.init, so the client is checked at call time, not at module load.
export const createDatabaseDispatchDebug = (): (() => void) | undefined =>
  Sentry.getClient() ? () => recordDatabaseDispatch(Sentry.getActiveSpan()) : undefined;
