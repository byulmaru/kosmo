import assert from 'node:assert/strict';
import * as dc from 'node:diagnostics_channel';
import { performance } from 'node:perf_hooks';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import * as Sentry from '@sentry/node';
import { trackDatabaseSpan } from './span-diagnostics';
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

const poolContext = (address: string) => ({
  ATTR_DB_NAMESPACE: address,
  ATTR_SERVER_ADDRESS: address,
  ATTR_SERVER_PORT: 5432,
});

const connect = (database: string, error?: Error): void => {
  const context: Record<string, unknown> = { database };
  dc.channel('tracing:postgres:connect:start').publish(context);
  if (error) {
    context.error = error;
  }
  dc.channel('tracing:postgres:connect:asyncEnd').publish(context);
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

  it('counts a successful connection to the span database and reports its connect time', () => {
    const { fake, span, attributeCalls } = makeSpan();
    trackDatabaseSpan(span, 'SELECT 1', { ATTR_DB_NAMESPACE: 'db-counted' });

    connect('db-counted');
    fake.end();

    const [attributes] = attributeCalls;
    assert.equal(attributes?.['kosmo.db.connections_opened'], 1);
    assert.equal(typeof attributes?.['kosmo.db.connect_ms_max'], 'number');
  });

  it('does not count a connection that finished before the span started', () => {
    const { fake, span, attributeCalls } = makeSpan();
    connect('db-before');
    trackDatabaseSpan(span, 'SELECT 1', { ATTR_DB_NAMESPACE: 'db-before' });
    fake.end();

    assert.equal(attributeCalls[0]?.['kosmo.db.connections_opened'], 0);
  });

  it('does not count a connection to a different database', () => {
    const { fake, span, attributeCalls } = makeSpan();
    trackDatabaseSpan(span, 'SELECT 1', { ATTR_DB_NAMESPACE: 'db-watched' });

    connect('db-other');
    fake.end();

    assert.equal(attributeCalls[0]?.['kosmo.db.connections_opened'], 0);
    assert.equal(attributeCalls[0] && 'kosmo.db.connect_ms_max' in attributeCalls[0], false);
  });

  it('does not count a failed connection attempt', () => {
    const { fake, span, attributeCalls } = makeSpan();
    trackDatabaseSpan(span, 'SELECT 1', { ATTR_DB_NAMESPACE: 'db-failed' });

    connect('db-failed', new Error('refused'));
    fake.end();

    assert.equal(attributeCalls[0]?.['kosmo.db.connections_opened'], 0);
  });

  it('does not count a connection whose start was not observed', () => {
    const { fake, span, attributeCalls } = makeSpan();
    trackDatabaseSpan(span, 'SELECT 1', { ATTR_DB_NAMESPACE: 'db-unseen' });

    dc.channel('tracing:postgres:connect:asyncEnd').publish({ database: 'db-unseen' });
    fake.end();

    assert.equal(attributeCalls[0]?.['kosmo.db.connections_opened'], 0);
  });

  it('reports zero connections and no connect time when nothing connected', () => {
    const { fake, span, attributeCalls } = makeSpan();
    trackDatabaseSpan(span, 'SELECT 1', { ATTR_DB_NAMESPACE: 'db-idle' });
    fake.end();

    const [attributes] = attributeCalls;
    assert.equal(attributes?.['kosmo.db.connections_opened'], 0);
    assert.equal(attributes && 'kosmo.db.connect_ms_max' in attributes, false);
  });

  it('sets neither connection attribute when the span has no database', () => {
    const { fake, span, attributeCalls } = makeSpan();
    trackDatabaseSpan(span, 'SELECT 1');

    connect('db-none');
    fake.end();

    const [attributes] = attributeCalls;
    assert.equal(attributes && 'kosmo.db.connections_opened' in attributes, false);
    assert.equal(attributes && 'kosmo.db.connect_ms_max' in attributes, false);
  });

  it('sets no attributes on non-recording spans, even with a connection to the database', () => {
    const { fake, span, attributeCalls, endCalls } = makeSpan(false);
    trackDatabaseSpan(span, 'SELECT 1', { ATTR_DB_NAMESPACE: 'db-unsampled' });

    connect('db-unsampled');
    fake.end(7);

    assert.equal(attributeCalls.length, 0);
    assert.deepEqual(endCalls, [7]);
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

  it('finishes the span when the log sink fails', () => {
    const pool = poolContext('pool-failing-sink');
    const { fake, span, attributeCalls, endCalls } = makeSpan();
    trackDatabaseSpan(span, 'SELECT 1', pool);
    failLogs = true;
    now = 1500;

    fake.end(5);
    assert.deepEqual(endCalls, [5]);
    assert.equal(attributeCalls.length, 1);
    assert.equal(attributeCalls[0]?.['kosmo.db.connections_opened'], 0);

    failLogs = false;
    const later = makeSpan();
    trackDatabaseSpan(later.span, 'SELECT 2', pool);
    later.fake.end();
    assert.equal(later.attributeCalls[0]?.['kosmo.db.in_flight_at_start'], 0);
  });

  it('keeps slow queries identifiable by summary and hash without the query text', () => {
    const pool = poolContext('pool-identity');
    const select =
      'select "post"."id" from "post" inner join "profile" on "profile"."id" = "post"."author_id" where "post"."id" = $1';
    const update = 'update "session" set "x" = $1';
    const runSlow = (query: string) => {
      const { fake, span } = makeSpan(false);
      trackDatabaseSpan(span, query, pool);
      now += 1000;
      fake.end();
    };

    runSlow(select);
    runSlow(select);
    runSlow(update);

    assert.equal(logs.length, 3);
    const summaries = logs.map(({ attributes }) => attributes?.['db.query.summary']);
    assert.deepEqual(summaries.slice(0, 2), ['SELECT post profile', 'SELECT post profile']);
    assert.equal(summaries[2], 'UPDATE session');

    const hashes = logs.map(({ attributes }) => String(attributes?.['kosmo.db.query_hash']));
    assert.equal(hashes[0], hashes[1]);
    assert.notEqual(hashes[0], hashes[2]);
    for (const hash of hashes) {
      assert.match(hash, /^[0-9a-f]{16}$/);
    }
  });
});
