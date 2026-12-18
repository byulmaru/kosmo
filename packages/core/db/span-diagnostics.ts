import * as dc from 'node:diagnostics_channel';
import { performance } from 'node:perf_hooks';
import * as Sentry from '@sentry/node';
import { watchEventLoopDelay } from '../event-loop-delay';
import type { Socket } from 'node:net';
import type { Span } from '@sentry/node';

type PoolContext = { ATTR_SERVER_ADDRESS?: string; ATTR_SERVER_PORT?: string | number };
type ConnectionWatch = { port: string; opened: number; maxConnectMs: number };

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

// postgres.js has no public hook for connection setup, and its onparameter callback did not fire per connection when tested. A socket is created when a connection starts, so the connect handler counts only for ports a sampled span is watching. Matching by port alone can also count connections to another server on the same port, or connections another overlapping query opened.
const onClientSocket = (message: unknown): void => {
  const { socket } = message as { socket: Socket };
  const createdAt = performance.now();
  socket.once('connect', () => {
    const port = String(socket.remotePort);
    const connectMs = performance.now() - createdAt;
    for (const watch of connectionWatches) {
      if (watch.port !== port) {
        continue;
      }
      watch.opened += 1;
      watch.maxConnectMs = Math.max(watch.maxConnectMs, connectMs);
    }
  });
};

const addConnectionWatch = (port: string): ConnectionWatch => {
  const watch: ConnectionWatch = { port, opened: 0, maxConnectMs: 0 };
  connectionWatches.add(watch);
  if (!subscribed) {
    subscribed = true;
    dc.subscribe('net.client.socket', onClientSocket);
  }
  return watch;
};

// Passed as the Sentry postgresJs requestHook. The SDK opens the db span before postgres.js picks a connection and closes it on the result, so pool wait, connecting, server time and event loop stalls all land in one duration.
// In-flight queries are counted for every query, sampled or not, so a sampled query behind unsampled ones still sees the true pool load.
export const trackDatabaseSpan = (span: Span, query?: string, context?: PoolContext): void => {
  const startedAt = performance.now();
  const key = poolKey(context);
  const inFlightAtStart = inFlightByPool.get(key) ?? 0;
  inFlightByPool.set(key, inFlightAtStart + 1);

  const recording = span.isRecording();
  const stopWatching = recording ? watchEventLoopDelay() : undefined;
  const watch =
    recording && context?.ATTR_SERVER_PORT !== undefined
      ? addConnectionWatch(String(context.ATTR_SERVER_PORT))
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
        'db.system.name': 'postgres',
        'kosmo.db.duration_ms': roundMs(durationMs),
        'kosmo.db.in_flight_at_start': inFlightAtStart,
        'kosmo.db.pool': key,
      });
    }
  };
};
