import { performance } from 'node:perf_hooks';

const intervalMs = 10;

type Watcher = { startedAt: number; maxMs: number };

const watchers = new Set<Watcher>();
let timer: NodeJS.Timeout | undefined;
let lastBeatAt = 0;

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

export const watchEventLoopDelay = (): (() => number) => {
  startMonitor();
  const watcher: Watcher = { startedAt: performance.now(), maxMs: 0 };
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);

    const stalledMs = Math.max(watcher.maxMs, stallInWindow(watcher, performance.now()));
    if (watchers.size === 0) {
      clearInterval(timer);
      timer = undefined;
    }
    return stalledMs;
  };
};
