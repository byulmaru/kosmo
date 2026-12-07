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

// The first timer tick after the monitor is enabled only sets the baseline, so start it and let one tick pass.
const warmUp = async (): Promise<void> => {
  const stop = watchEventLoopDelay();
  await sleep(60);
  stop();
};

describe('event loop delay watcher', () => {
  it('reports a synchronous stall that happened inside the watch', async () => {
    await warmUp();
    const stop = watchEventLoopDelay();

    busyWait(150);
    await sleep(120);

    assert.ok(stop() >= 100);
  });

  it('does not report a stall for an idle watch', async () => {
    await warmUp();
    const stop = watchEventLoopDelay();

    await sleep(100);

    assert.ok(stop() < 50);
  });

  it('does not carry a stall from before a later watch started', async () => {
    await warmUp();
    const first = watchEventLoopDelay();

    busyWait(150);
    await sleep(120);
    const second = watchEventLoopDelay();
    await sleep(100);

    assert.ok(second() < 50);
    assert.ok(first() >= 100);
  });

  it('returns a number without throwing when stopped twice', async () => {
    await warmUp();
    const stop = watchEventLoopDelay();

    stop();
    assert.equal(typeof stop(), 'number');
  });
});
