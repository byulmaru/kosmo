import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { describe, it } from 'node:test';
import { maxEventLoopDelaySince, startEventLoopDelayMonitor } from './event-loop-delay';

const busyWait = (ms: number): void => {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    // Intentionally blocks the event loop.
  }
};

describe('event loop delay monitor', () => {
  it('reports a synchronous stall that happened inside the window', async () => {
    startEventLoopDelayMonitor();
    const since = performance.now();

    busyWait(150);
    await new Promise((resolve) => setTimeout(resolve, 120));

    assert.ok(maxEventLoopDelaySince(since) >= 100);
  });

  it('does not report a stall for an idle window', async () => {
    startEventLoopDelayMonitor();
    const since = performance.now();

    await new Promise((resolve) => setTimeout(resolve, 100));

    assert.ok(maxEventLoopDelaySince(since) < 50);
  });
});
