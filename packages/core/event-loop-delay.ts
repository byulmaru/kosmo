import { monitorEventLoopDelay } from 'node:perf_hooks';

// monitorEventLoopDelay records the whole timer interval, so the resolution is the idle baseline.
const resolutionMs = 10;
const sliceMs = 50;

type Watcher = { maxMs: number };

const histogram = monitorEventLoopDelay({ resolution: resolutionMs });
const watchers = new Set<Watcher>();
let timer: NodeJS.Timeout | undefined;

const lagMs = (nanoseconds: number): number => Math.max(0, nanoseconds / 1e6 - resolutionMs);

// Each watcher keeps its own running maximum instead of reading a shared retention window, so a query that runs longer than any window still keeps the stalls from its first seconds.
const rotate = (): void => {
  const sliceMax = lagMs(histogram.max);
  for (const watcher of watchers) {
    watcher.maxMs = Math.max(watcher.maxMs, sliceMax);
  }
  histogram.reset();
};

const startEventLoopDelayMonitor = (): void => {
  if (timer) {
    return;
  }
  histogram.enable();
  timer = setInterval(rotate, sliceMs);
  timer.unref();
};

// The returned function is meant to be called once at span end ("stop and read"). A span that never ends keeps its watcher, which is the same limit as the in-flight count.
export const watchEventLoopDelay = (): (() => number) => {
  startEventLoopDelayMonitor();
  const watcher: Watcher = { maxMs: 0 };
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
    return Math.max(watcher.maxMs, lagMs(histogram.max));
  };
};
