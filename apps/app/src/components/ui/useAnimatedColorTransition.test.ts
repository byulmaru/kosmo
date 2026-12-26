import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ElementType } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type * as AnimatedColorTransitionModule from './useAnimatedColorTransition';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);

type AnimatedColorValue = {
  setValue: (value: string) => void;
  stopAnimation: (callback?: () => void) => void;
  value: string;
};

class AnimatedColorMock implements AnimatedColorValue {
  constructor(public value: string) {}

  setValue(value: string) {
    this.value = value;
  }

  stopAnimation(callback?: () => void) {
    callback?.();
  }
}

type TimingCall = {
  duration: number;
  handle: AnimatedColorMock;
  toValue: AnimatedColorMock;
};

const timingCalls: TimingCall[] = [];
const themeKey = {};

mockModule('react-native', {
  processColor: () => undefined,
  Animated: {
    Color: AnimatedColorMock,
    timing: (handle: AnimatedColorMock, config: Omit<TimingCall, 'handle'>) => {
      const call = { handle, ...config };
      timingCalls.push(call);
      return {
        start: () => undefined,
        stop: () => undefined,
      };
    },
  },
  Easing: { bezier: () => 'standard-easing' },
});
mockModule('@/theme/tokens', {
  motion: {
    duration: { fast: 120, instant: 0, standard: 200 },
    easingPoints: { standard: [0.17, 0.73, 0.14, 1] },
  },
});

const probeHost = 'Probe' as unknown as ElementType;
const Probe = ({ value }: { value: unknown }) => createElement(probeHost, { value });

type HarnessProps = {
  color: string;
  interactionKey?: unknown;
  instantKey?: unknown;
  reducedMotion?: boolean;
  role: 'instant' | 'interaction' | 'selection';
  selectionKey?: unknown;
};

let useAnimatedColorTransition: typeof AnimatedColorTransitionModule.useAnimatedColorTransition;

beforeEach(async () => {
  timingCalls.length = 0;
  if (!useAnimatedColorTransition) {
    ({ useAnimatedColorTransition } = await import('./useAnimatedColorTransition'));
  }
});

function Harness({
  color,
  interactionKey,
  instantKey = themeKey,
  reducedMotion = false,
  role,
  selectionKey,
}: HarnessProps) {
  const value = useAnimatedColorTransition({
    color,
    interactionKey,
    instantKey,
    reducedMotion,
    role,
    selectionKey,
  });
  return createElement(Probe, { value });
}

function renderHarness(props: HarnessProps): ReactTestRenderer {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(createElement(Harness, props));
  });
  return renderer;
}

function probeValue(renderer: ReactTestRenderer): unknown {
  return renderer.root.findByType(probeHost).props.value;
}

test('stops and commits immediately when an instant role replaces an active target', () => {
  const renderer = renderHarness({ color: 'selected', role: 'selection' });
  act(() => {
    renderer.update(createElement(Harness, { color: 'next', role: 'selection' }));
  });
  const handle = timingCalls.at(-1)?.handle;
  assert.ok(handle);
  handle.setValue('midpoint');
  const callCount = timingCalls.length;

  act(() => {
    renderer.update(createElement(Harness, { color: 'next', role: 'instant' }));
  });

  assert.equal(timingCalls.length, callCount);
  assert.equal(handle.value, 'next');
  assert.equal(probeValue(renderer), 'next');
});

test('instant and reduced transitions stop the active handle and set the latest endpoint', () => {
  const renderer = renderHarness({ color: 'base', role: 'selection' });
  act(() => {
    renderer.update(createElement(Harness, { color: 'selected', role: 'selection' }));
  });
  const handle = timingCalls.at(-1)?.handle;
  assert.ok(handle);

  act(() => {
    renderer.update(createElement(Harness, { color: 'disabled', role: 'instant' }));
  });
  assert.equal(timingCalls.length, 1);
  assert.equal(handle.value, 'disabled');

  act(() => {
    renderer.update(
      createElement(Harness, { color: 'reduced', reducedMotion: true, role: 'selection' }),
    );
  });
  assert.equal(timingCalls.length, 1);
  assert.equal(handle.value, 'reduced');
  assert.equal(probeValue(renderer), 'reduced');
});

test('theme changes and reduced motion commit selected color immediately', () => {
  const firstTheme = {};
  const secondTheme = {};
  const renderer = renderHarness({
    color: 'surface',
    interactionKey: 'hovered',
    instantKey: firstTheme,
    role: 'interaction',
    selectionKey: false,
  });
  act(() => {
    renderer.update(
      createElement(Harness, {
        color: 'selected-hover',
        interactionKey: 'hovered',
        instantKey: firstTheme,
        role: 'interaction',
        selectionKey: true,
      }),
    );
  });
  const transition = timingCalls.at(-1);
  assert.ok(transition);
  assert.equal(transition.duration, 200);
  transition.handle.setValue('midpoint');
  const activeCallCount = timingCalls.length;

  act(() => {
    renderer.update(
      createElement(Harness, {
        color: 'new-theme-selected',
        interactionKey: 'hovered',
        instantKey: secondTheme,
        role: 'interaction',
        selectionKey: true,
      }),
    );
  });
  assert.equal(timingCalls.length, activeCallCount);
  assert.equal(probeValue(renderer), 'new-theme-selected');

  act(() => {
    renderer.update(
      createElement(Harness, {
        color: 'unselected-hover',
        interactionKey: 'hovered',
        instantKey: secondTheme,
        role: 'interaction',
        selectionKey: false,
      }),
    );
  });
  const reducedTransition = timingCalls.at(-1);
  assert.ok(reducedTransition);
  assert.equal(reducedTransition.duration, 200);
  reducedTransition.handle.setValue('midpoint');
  const reducedCallCount = timingCalls.length;

  act(() => {
    renderer.update(
      createElement(Harness, {
        color: 'reduced-selected',
        interactionKey: 'hovered',
        instantKey: secondTheme,
        reducedMotion: true,
        role: 'interaction',
        selectionKey: false,
      }),
    );
  });
  assert.equal(timingCalls.length, reducedCallCount);
  assert.equal(reducedTransition.handle.value, 'reduced-selected');
  assert.equal(probeValue(renderer), 'reduced-selected');
});
