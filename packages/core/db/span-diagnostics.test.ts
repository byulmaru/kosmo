import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { describe, it } from 'node:test';
import {
  createDatabaseDispatchDebug,
  recordDatabaseDispatch,
  trackDatabaseSpan,
} from './span-diagnostics';
import type { Span } from '@sentry/node';

type FakeSpan = {
  isRecording: () => boolean;
  setAttributes: (attributes: Record<string, unknown>) => void;
  end: (endTimestamp?: unknown) => void;
};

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

describe('trackDatabaseSpan', () => {
  it('stamps dispatch delay and event loop delay when the query was dispatched', () => {
    const { fake, span, attributeCalls, endCalls } = makeSpan();

    trackDatabaseSpan(span);
    recordDatabaseDispatch(span, performance.now());
    fake.end(42);

    assert.equal(attributeCalls.length, 1);
    const [attributes] = attributeCalls;
    assert.equal(typeof attributes?.['kosmo.db.dispatch_delay_ms'], 'number');
    assert.ok((attributes?.['kosmo.db.dispatch_delay_ms'] as number) >= 0);
    assert.equal(typeof attributes?.['kosmo.event_loop.max_delay_ms'], 'number');
    assert.equal(attributes && 'kosmo.db.queued' in attributes, false);
    assert.deepEqual(endCalls, [42]);
  });

  it('marks the span as queued when the query was never dispatched', () => {
    const { fake, span, attributeCalls, endCalls } = makeSpan();

    trackDatabaseSpan(span);
    fake.end();

    assert.equal(attributeCalls.length, 1);
    const [attributes] = attributeCalls;
    assert.equal(attributes?.['kosmo.db.queued'], true);
    assert.equal(attributes && 'kosmo.db.dispatch_delay_ms' in attributes, false);
    assert.equal(endCalls.length, 1);
  });

  it('keeps only the first dispatch time', () => {
    const { fake, span, attributeCalls } = makeSpan();

    trackDatabaseSpan(span);
    recordDatabaseDispatch(span, performance.now());
    recordDatabaseDispatch(span, performance.now() + 1_000_000);
    fake.end();

    const delay = attributeCalls[0]?.['kosmo.db.dispatch_delay_ms'];
    assert.equal(typeof delay, 'number');
    assert.ok((delay as number) < 1_000);
  });

  it('ignores dispatch records and repeated ends after the span has ended', () => {
    const { fake, span, attributeCalls, endCalls } = makeSpan();

    trackDatabaseSpan(span);
    fake.end();
    recordDatabaseDispatch(span, performance.now());
    fake.end();

    assert.equal(attributeCalls.length, 1);
    assert.equal(attributeCalls[0]?.['kosmo.db.queued'], true);
    assert.equal(endCalls.length, 2);
  });

  it('sets no attributes on non-recording spans', () => {
    const { fake, span, attributeCalls, endCalls } = makeSpan(false);

    trackDatabaseSpan(span);
    fake.end(7);

    assert.equal(attributeCalls.length, 0);
    assert.deepEqual(endCalls, [7]);
  });

  it('records the in-flight count at start for a sampled query behind another one', () => {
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
});

describe('recordDatabaseDispatch', () => {
  it('does not throw without a span', () => {
    assert.doesNotThrow(() => recordDatabaseDispatch(undefined));
  });
});

describe('createDatabaseDispatchDebug', () => {
  it('returns undefined when no Sentry client exists in the test process', () => {
    assert.equal(createDatabaseDispatchDebug(), undefined);
  });
});
