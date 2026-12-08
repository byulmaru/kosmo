import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { describe, it } from 'node:test';
import { watchEventLoopDelay } from './event-loop-delay';

const busyWait = (ms: number): void => {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    // Intentionally blocks the event loop.
  }
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('event loop delay watcher', () => {
  it('reports a stall that is still open when the watch is stopped', () => {
    const stop = watchEventLoopDelay();

    busyWait(150);

    assert.ok(stop() >= 100);
  });

  it('reports a stall that a heartbeat already recorded before the watch is stopped', async () => {
    const stop = watchEventLoopDelay();

    busyWait(150);
    await sleep(60);

    assert.ok(stop() >= 100);
  });

  it('does not report a stall for an idle watch', async () => {
    const stop = watchEventLoopDelay();

    await sleep(100);

    assert.ok(stop() < 50);
  });

  it('does not report a stall that ended before a later watch started', async () => {
    const first = watchEventLoopDelay();

    busyWait(150);
    await sleep(60);
    const second = watchEventLoopDelay();
    await sleep(100);

    assert.ok(second() < 50);
    assert.ok(first() >= 100);
  });

  it('counts only the part of a stall that falls after a watch started', () => {
    const first = watchEventLoopDelay();

    busyWait(100);
    const second = watchEventLoopDelay();
    busyWait(100);

    const secondMs = second();
    assert.ok(secondMs >= 80);
    assert.ok(secondMs < 150);
    assert.ok(first() >= 180);
  });

  it('measures a stall for a watch started after every earlier watch stopped', () => {
    const first = watchEventLoopDelay();
    first();

    const second = watchEventLoopDelay();
    busyWait(150);

    assert.ok(second() >= 100);
  });

  it('returns a number without throwing when stopped twice', () => {
    const stop = watchEventLoopDelay();

    stop();
    assert.equal(typeof stop(), 'number');
  });
});
