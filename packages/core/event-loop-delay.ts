import { performance } from 'node:perf_hooks';

const intervalMs = 10;

type Watcher = { startedAt: number; maxMs: number };

const watchers = new Set<Watcher>();
let timer: NodeJS.Timeout | undefined;
let lastBeatAt = 0;

// A stall occupies the time between the moment the next beat was due and the moment it actually ran. Only the part inside the watcher's own window counts, so a stall that ended just before a span started is not blamed on it.
const stallInWindow = (watcher: Watcher, now: number): number =>
  Math.max(0, now - Math.max(lastBeatAt + intervalMs, watcher.startedAt));

const beat = (): void => {
  const now = performance.now();
  for (const watcher of watchers) {
    watcher.maxMs = Math.max(watcher.maxMs, stallInWindow(watcher, now));
  }
  lastBeatAt = now;
};

const startMonitor = (): void => {
  if (timer) {
    return;
  }
  lastBeatAt = performance.now();
  timer = setInterval(beat, intervalMs);
  timer.unref();
};

// The returned function is meant to be called once at span end ("stop and read"). A span that never ends keeps its watcher, which is the same limit as the in-flight count.
export const watchEventLoopDelay = (): (() => number) => {
  startMonitor();
  const watcher: Watcher = { startedAt: performance.now(), maxMs: 0 };
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
    // The beat that would record a stall ending right now has not run yet, so read the open gap too.
    const stalledMs = Math.max(watcher.maxMs, stallInWindow(watcher, performance.now()));
    if (watchers.size === 0) {
      clearInterval(timer);
      timer = undefined;
    }
    return stalledMs;
  };
};
