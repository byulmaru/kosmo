import assert from 'node:assert/strict';
import { once } from 'node:events';
import net from 'node:net';
import { performance } from 'node:perf_hooks';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import * as Sentry from '@sentry/node';
import { trackDatabaseSpan } from './span-diagnostics';
import type { AddressInfo } from 'node:net';
import type { NodeOptions, Span } from '@sentry/node';

type FakeSpan = {
  isRecording: () => boolean;
  setAttributes: (attributes: Record<string, unknown>) => void;
  end: (endTimestamp?: unknown) => void;
};

type SentryLog = Parameters<NonNullable<NodeOptions['beforeSendLog']>>[0];

const makeSpan = (recording = true) => {
  const attributeCalls: Record<string, unknown>[] = [];
  const endCalls: unknown[] = [];
  const fake: FakeSpan = {
    isRecording: () => recording,
    setAttributes: (attributes) => {
      attributeCalls.push(attributes);
    },
    end: (endTimestamp) => {
      endCalls.push(endTimestamp);
    },
  };
  return {
    fake,
    span: fake as unknown as Span,
    attributeCalls,
    endCalls,
  };
};

const poolContext = (address: string) => ({ ATTR_SERVER_ADDRESS: address, ATTR_SERVER_PORT: 5432 });

const listen = async (): Promise<{ server: net.Server; port: number }> => {
  const server = net.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, port: (server.address() as AddressInfo).port };
};

const closeServer = (server: net.Server): Promise<void> =>
  new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

// Keeps every socket a test opens so it can be destroyed before its server closes.
const connectTo = async (port: number, sockets: net.Socket[]): Promise<void> => {
  const socket = net.connect(port, '127.0.0.1');
  sockets.push(socket);
  await once(socket, 'connect');
};

describe('trackDatabaseSpan', () => {
  it('records in-flight count at start for a sampled query behind another one', () => {
    const pool = poolContext('pool-behind');
    const first = makeSpan();
    const second = makeSpan();

    trackDatabaseSpan(first.span, 'SELECT 1', pool);
    trackDatabaseSpan(second.span, 'SELECT 2', pool);
    second.fake.end();
    first.fake.end();

    assert.equal(second.attributeCalls[0]?.['kosmo.db.in_flight_at_start'], 1);
    assert.equal(first.attributeCalls[0]?.['kosmo.db.in_flight_at_start'], 0);
  });

  it('starts from zero once earlier queries in the pool have ended', () => {
    const pool = poolContext('pool-after');
    const first = makeSpan();
    const second = makeSpan();

    trackDatabaseSpan(first.span, 'SELECT 1', pool);
    first.fake.end();
    trackDatabaseSpan(second.span, 'SELECT 2', pool);
    second.fake.end();

    assert.equal(second.attributeCalls[0]?.['kosmo.db.in_flight_at_start'], 0);
  });

  it('counts non-recording queries toward the in-flight total', () => {
    const pool = poolContext('pool-mixed');
    const unsampled = makeSpan(false);
    const sampled = makeSpan();

    trackDatabaseSpan(unsampled.span, 'SELECT 1', pool);
    trackDatabaseSpan(sampled.span, 'SELECT 2', pool);
    sampled.fake.end();
    unsampled.fake.end();

    assert.equal(sampled.attributeCalls[0]?.['kosmo.db.in_flight_at_start'], 1);
  });

  it('does not count queries from a different pool', () => {
    const first = makeSpan();
    const second = makeSpan();

    trackDatabaseSpan(first.span, 'SELECT 1', poolContext('pool-x'));
    trackDatabaseSpan(second.span, 'SELECT 2', poolContext('pool-y'));
    second.fake.end();
    first.fake.end();

    assert.equal(second.attributeCalls[0]?.['kosmo.db.in_flight_at_start'], 0);
  });

  it('releases the in-flight count only once when a span is ended twice', () => {
    const pool = poolContext('pool-double-end');
    const kept = makeSpan();
    const ended = makeSpan();
    const later = makeSpan();

    trackDatabaseSpan(kept.span, 'SELECT 1', pool);
    trackDatabaseSpan(ended.span, 'SELECT 2', pool);
    ended.fake.end();
    ended.fake.end();
    trackDatabaseSpan(later.span, 'SELECT 3', pool);
    later.fake.end();
    kept.fake.end();

    assert.equal(later.attributeCalls[0]?.['kosmo.db.in_flight_at_start'], 1);
  });

  it('counts a connection opened to the span port during the span', async () => {
    const { server, port } = await listen();
    const sockets: net.Socket[] = [];
    try {
      const { fake, span, attributeCalls } = makeSpan();
      trackDatabaseSpan(span, 'SELECT 1', {
        ATTR_SERVER_ADDRESS: '127.0.0.1',
        ATTR_SERVER_PORT: port,
      });

      await connectTo(port, sockets);
      fake.end();

      const [attributes] = attributeCalls;
      assert.equal(attributes?.['kosmo.db.connections_opened'], 1);
      assert.equal(typeof attributes?.['kosmo.db.connect_ms_max'], 'number');
    } finally {
      sockets.forEach((socket) => socket.destroy());
      await closeServer(server);
    }
  });

  it('does not count a connection opened before the span started', async () => {
    const { server, port } = await listen();
    const sockets: net.Socket[] = [];
    try {
      await connectTo(port, sockets);

      const { fake, span, attributeCalls } = makeSpan();
      trackDatabaseSpan(span, 'SELECT 1', {
        ATTR_SERVER_ADDRESS: '127.0.0.1',
        ATTR_SERVER_PORT: port,
      });
      fake.end();

      assert.equal(attributeCalls[0]?.['kosmo.db.connections_opened'], 0);
    } finally {
      sockets.forEach((socket) => socket.destroy());
      await closeServer(server);
    }
  });

  it('does not count a connection to a different server port', async () => {
    const target = await listen();
    const other = await listen();
    const sockets: net.Socket[] = [];
    try {
      const { fake, span, attributeCalls } = makeSpan();
      trackDatabaseSpan(span, 'SELECT 1', {
        ATTR_SERVER_ADDRESS: '127.0.0.1',
        ATTR_SERVER_PORT: other.port,
      });

      await connectTo(target.port, sockets);
      fake.end();

      assert.equal(attributeCalls[0]?.['kosmo.db.connections_opened'], 0);
      assert.equal(attributeCalls[0] && 'kosmo.db.connect_ms_max' in attributeCalls[0], false);
    } finally {
      sockets.forEach((socket) => socket.destroy());
      await closeServer(target.server);
      await closeServer(other.server);
    }
  });

  it('does not count a connection when the span port matches no listening server', async () => {
    const target = await listen();
    const closed = await listen();
    await closeServer(closed.server);
    const sockets: net.Socket[] = [];
    try {
      const { fake, span, attributeCalls } = makeSpan();
      trackDatabaseSpan(span, 'SELECT 1', {
        ATTR_SERVER_ADDRESS: '127.0.0.1',
        ATTR_SERVER_PORT: String(closed.port),
      });

      await connectTo(target.port, sockets);
      fake.end();

      assert.equal(attributeCalls[0]?.['kosmo.db.connections_opened'], 0);
    } finally {
      sockets.forEach((socket) => socket.destroy());
      await closeServer(target.server);
    }
  });

  it('reports zero connections and no connect time when nothing connected', () => {
    const { fake, span, attributeCalls } = makeSpan();
    trackDatabaseSpan(span, 'SELECT 1', {
      ATTR_SERVER_ADDRESS: '127.0.0.1',
      ATTR_SERVER_PORT: 5432,
    });
    fake.end();

    const [attributes] = attributeCalls;
    assert.equal(attributes?.['kosmo.db.connections_opened'], 0);
    assert.equal(attributes && 'kosmo.db.connect_ms_max' in attributes, false);
  });

  it('sets neither connection attribute when the span has no server port', async () => {
    const { server, port } = await listen();
    const sockets: net.Socket[] = [];
    try {
      const { fake, span, attributeCalls } = makeSpan();
      trackDatabaseSpan(span, 'SELECT 1');

      await connectTo(port, sockets);
      fake.end();

      const [attributes] = attributeCalls;
      assert.equal(attributes && 'kosmo.db.connections_opened' in attributes, false);
      assert.equal(attributes && 'kosmo.db.connect_ms_max' in attributes, false);
    } finally {
      sockets.forEach((socket) => socket.destroy());
      await closeServer(server);
    }
  });

  it('sets no attributes on non-recording spans, even with a connection to the port', async () => {
    const { server, port } = await listen();
    const sockets: net.Socket[] = [];
    try {
      const { fake, span, attributeCalls, endCalls } = makeSpan(false);
      trackDatabaseSpan(span, 'SELECT 1', {
        ATTR_SERVER_ADDRESS: '127.0.0.1',
        ATTR_SERVER_PORT: port,
      });

      await connectTo(port, sockets);
      fake.end(7);

      assert.equal(attributeCalls.length, 0);
      assert.deepEqual(endCalls, [7]);
    } finally {
      sockets.forEach((socket) => socket.destroy());
      await closeServer(server);
    }
  });
});

describe('slow query logs', () => {
  const logs: SentryLog[] = [];
  let failLogs = false;
  let now = 0;

  before(() => {
    Sentry.init({
      beforeSendLog: (log) => {
        if (failLogs) {
          throw new Error('log sink failed');
        }
        logs.push(log);
        return null;
      },
      defaultIntegrations: false,
      dsn: 'https://public@example.invalid/1',
      enableLogs: true,
    });
  });

  after(() => Sentry.close(0));

  beforeEach(() => {
    logs.length = 0;
    failLogs = false;
    now = 0;
    mock.method(performance, 'now', () => now);
  });

  afterEach(() => mock.restoreAll());

  it('logs a query that takes the threshold, even when the span is not recording', () => {
    const { fake, span } = makeSpan(false);
    trackDatabaseSpan(span, 'SELECT $1', poolContext('pool-slow'));
    now = 1000;
    fake.end();

    assert.deepEqual(
      logs.map(({ level, message, attributes }) => ({
        level,
        message,
        query: attributes?.['db.query.text'],
        system: attributes?.['db.system.name'],
        durationMs: attributes?.['kosmo.db.duration_ms'],
        inFlightAtStart: attributes?.['kosmo.db.in_flight_at_start'],
        pool: attributes?.['kosmo.db.pool'],
      })),
      [
        {
          level: 'warn',
          message: 'Slow database query',
          query: 'SELECT $1',
          system: 'postgres',
          durationMs: 1000,
          inFlightAtStart: 0,
          pool: 'pool-slow:5432',
        },
      ],
    );
  });

  it('does not log a query just under the threshold', () => {
    const { fake, span } = makeSpan(false);
    trackDatabaseSpan(span, 'SELECT 1', poolContext('pool-fast'));
    now = 999;
    fake.end();

    assert.equal(logs.length, 0);
  });

  it('logs only on the first end when a span is ended twice', () => {
    const { fake, span, endCalls } = makeSpan(false);
    trackDatabaseSpan(span, 'SELECT 1', poolContext('pool-twice'));
    now = 1000;
    fake.end();
    now = 2000;
    fake.end();

    assert.equal(logs.length, 1);
    assert.equal(endCalls.length, 2);
  });

  it('finishes the span before a failing log sink throws', () => {
    const pool = poolContext('pool-failing-sink');
    const { fake, span, attributeCalls, endCalls } = makeSpan();
    trackDatabaseSpan(span, 'SELECT 1', pool);
    failLogs = true;
    now = 1500;

    assert.throws(() => fake.end(5), /log sink failed/);
    assert.deepEqual(endCalls, [5]);
    assert.equal(attributeCalls.length, 1);
    assert.equal(attributeCalls[0]?.['kosmo.db.connections_opened'], 0);

    failLogs = false;
    const later = makeSpan();
    trackDatabaseSpan(later.span, 'SELECT 2', pool);
    later.fake.end();
    assert.equal(later.attributeCalls[0]?.['kosmo.db.in_flight_at_start'], 0);
  });
});
