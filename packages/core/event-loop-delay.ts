import { monitorEventLoopDelay, performance } from 'node:perf_hooks';

// monitorEventLoopDelay records the whole timer interval, so the resolution is the idle baseline.
const resolutionMs = 10;
const sliceMs = 50;
const retainMs = 60_000;

type Slice = { endedAt: number; maxMs: number };

const histogram = monitorEventLoopDelay({ resolution: resolutionMs });
const slices: Slice[] = [];
let timer: NodeJS.Timeout | undefined;

const lagMs = (nanoseconds: number): number => Math.max(0, nanoseconds / 1e6 - resolutionMs);

const rotate = (): void => {
  const now = performance.now();
  slices.push({ endedAt: now, maxMs: lagMs(histogram.max) });
  histogram.reset();
  while (slices.length > 0 && now - slices[0]!.endedAt > retainMs) {
    slices.shift();
  }
};

export const startEventLoopDelayMonitor = (): void => {
  if (timer) {
    return;
  }
  histogram.enable();
  // The slices let a span ask for the worst stall inside its own window, which a cumulative histogram cannot answer.
  timer = setInterval(rotate, sliceMs);
  timer.unref();
};

export const maxEventLoopDelaySince = (since: number): number => {
  let max = lagMs(histogram.max);
  for (let index = slices.length - 1; index >= 0; index -= 1) {
    const slice = slices[index]!;
    if (slice.endedAt <= since) {
      break;
    }
    max = Math.max(max, slice.maxMs);
  }
  return max;
};
