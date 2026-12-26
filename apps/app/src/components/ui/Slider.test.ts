import assert from 'node:assert/strict';
import { before, beforeEach, mock, test } from 'node:test';
import { createElement, forwardRef } from 'react';
import { act, create } from 'react-test-renderer';
import type { ElementType, ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type * as SliderModule from './Slider';

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type PressableProps = {
  accessibilityLabel?: string;
  children?: ReactNode;
  onResponderGrant?: (event: unknown) => void;
  onResponderMove?: (event: unknown) => void;
  onResponderRelease?: (event: unknown) => void;
  onResponderTerminate?: (event: unknown) => void;
  onStartShouldSetResponder?: () => boolean;
  style?: unknown;
};

const PressableHost = forwardRef<unknown, PressableProps>(function PressableMock(props, ref) {
  const pressableProps = { ...props };
  delete pressableProps.onResponderGrant;
  delete pressableProps.onResponderMove;
  delete pressableProps.onResponderRelease;
  delete pressableProps.onResponderTerminate;
  delete pressableProps.onStartShouldSetResponder;
  return createElement('Pressable', { ...pressableProps, ref }, props.children);
});
const ViewHost = 'View' as unknown as ElementType;

let platformOS: 'ios' | 'web' = 'web';
let panResponderConfig: {
  onPanResponderGrant?: (event: unknown) => void;
  onPanResponderMove?: (event: unknown) => void;
  onPanResponderRelease?: (event: unknown) => void;
  onStartShouldSetPanResponder?: () => boolean;
} | null = null;

mockModule('react-native', {
  PanResponder: {
    create: (config: typeof panResponderConfig) => {
      panResponderConfig = config;
      return {
        panHandlers: {
          onResponderGrant: config?.onPanResponderGrant,
          onResponderMove: config?.onPanResponderMove,
          onResponderRelease: config?.onPanResponderRelease,
          onStartShouldSetResponder: config?.onStartShouldSetPanResponder,
        },
      };
    },
  },
  Platform: {
    get OS() {
      return platformOS;
    },
  },
  Pressable: PressableHost,
  StyleSheet: { create: <T>(styles: T) => styles },
  Text: 'Text' as unknown as ElementType,
  View: ViewHost,
});
mockModule('@/theme/ThemeProvider', {
  useReducedMotion: () => false,
  useTheme: () => ({
    borderDefault: 'border',
    borderDisabled: 'disabled-border',
    foregroundPrimary: 'primary',
    stateDisabledForeground: 'disabled-foreground',
    stateDisabledSurface: 'disabled-surface',
    stateFocusRing: 'focus-ring',
    stateHover: 'hover',
    statePressed: 'pressed',
    stateSelectedBorder: 'selected-border',
    stateSelectedSurface: 'selected-surface',
  }),
});
mockModule('@/theme/tokens', {
  borderWidths: { 0: 0, 1: 1, 2: 2 },
  motion: {
    duration: { fast: 120, instant: 0 },
    easing: { standard: 'standard-easing' },
  },
  radius: { 4: 4, 8: 8, full: 999 },
  space: { 4: 4, 8: 8, 12: 12, 16: 16, 48: 48 },
  textStyles: {
    uiLabelM: { fontSize: 14, lineHeight: 20 },
    uiCopyM: { fontSize: 14, lineHeight: 20 },
  },
});

let sliderModule: typeof SliderModule | undefined;

before(async () => {
  sliderModule = await import('./Slider');
});

beforeEach(() => {
  platformOS = 'web';
  panResponderConfig = null;
});

function renderSlider({
  disabled = false,
  max = 100,
  min = 0,
  onValueChange = () => undefined,
  onValueCommit = () => undefined,
  step = 10,
  value = 40,
}: Partial<SliderModule.SliderProps> = {}) {
  assert.ok(sliderModule);
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(
      createElement(sliderModule!.Slider, {
        accessibilityLabel: '볼륨',
        disabled,
        max,
        min,
        onValueChange,
        onValueCommit,
        step,
        value,
      }),
    );
  });
  assert.ok(renderer);
  return renderer;
}

function sliderNode(renderer: ReactTestRenderer) {
  return renderer.root.findByType(PressableHost);
}

function nativeResponderNode(renderer: ReactTestRenderer) {
  const responder = renderer.root
    .findAllByType(ViewHost)
    .find((node) => typeof node.props.onResponderGrant === 'function');
  assert.ok(responder);
  return responder;
}

test('Slider maps responder coordinates inside its horizontal inset to stepped values', () => {
  const values: number[] = [];
  const commits: number[] = [];
  platformOS = 'ios';
  const renderer = renderSlider({
    onValueChange: (value) => values.push(value),
    onValueCommit: (value) => commits.push(value),
  });
  const slider = sliderNode(renderer);
  const responder = nativeResponderNode(renderer);

  act(() => slider.props.onLayout({ nativeEvent: { layout: { width: 124 } } }));
  for (const locationX of [12, 112, 62]) {
    act(() => responder.props.onResponderGrant({ nativeEvent: { locationX } }));
    act(() => responder.props.onResponderRelease({ nativeEvent: { locationX } }));
  }

  assert.deepEqual(values, [0, 100, 50]);
  assert.deepEqual(commits, [0, 100, 50]);
});

test('Slider emits changes during a drag and commits the final value only on release', () => {
  const values: number[] = [];
  const commits: number[] = [];
  platformOS = 'ios';
  const renderer = renderSlider({
    onValueChange: (value) => values.push(value),
    onValueCommit: (value) => commits.push(value),
  });
  const slider = sliderNode(renderer);
  const responder = nativeResponderNode(renderer);

  act(() => slider.props.onLayout({ nativeEvent: { layout: { width: 124 } } }));
  assert.equal(slider.props.onResponderGrant, undefined);
  assert.equal(panResponderConfig?.onStartShouldSetPanResponder?.(), true);
  act(() => responder.props.onResponderGrant({ nativeEvent: { locationX: 32 } }));
  assert.deepEqual(values, [20]);
  assert.deepEqual(commits, []);

  act(() => responder.props.onResponderMove({ nativeEvent: { locationX: 87 } }));
  assert.deepEqual(values, [20, 80]);
  assert.deepEqual(commits, []);

  act(() => responder.props.onResponderRelease({ nativeEvent: { locationX: 87 } }));
  assert.deepEqual(values, [20, 80]);
  assert.deepEqual(commits, [80]);
});

test('Slider maps a Web pointer press that arrives before its layout callback', () => {
  const values: number[] = [];
  const renderer = renderSlider({ onValueChange: (value) => values.push(value) });
  const slider = sliderNode(renderer);

  act(() =>
    slider.props.onPointerDown?.({
      currentTarget: {
        getBoundingClientRect: () => ({ left: 0, width: 124 }),
        setPointerCapture: () => undefined,
      },
      nativeEvent: { button: 0, isPrimary: true, locationX: 32, pointerId: 1 },
    }),
  );

  assert.deepEqual(values, [20]);
});

test('disabled Slider blocks responder drag callbacks', () => {
  const values: number[] = [];
  const commits: number[] = [];
  platformOS = 'ios';
  const renderer = renderSlider({
    disabled: true,
    onValueChange: (value) => values.push(value),
    onValueCommit: (value) => commits.push(value),
  });
  const responder = nativeResponderNode(renderer);

  assert.deepEqual(sliderNode(renderer).props.accessibilityState, { disabled: true });
  assert.equal(panResponderConfig?.onStartShouldSetPanResponder?.(), false);
  act(() => responder.props.onResponderGrant({ nativeEvent: { locationX: 32 } }));
  act(() => responder.props.onResponderMove({ nativeEvent: { locationX: 87 } }));
  act(() => responder.props.onResponderRelease({ nativeEvent: { locationX: 87 } }));
  assert.deepEqual(values, []);
  assert.deepEqual(commits, []);
});

test('Slider native accessibility actions adjust and commit by one step', () => {
  const values: number[] = [];
  const commits: number[] = [];
  const renderer = renderSlider({
    onValueChange: (value) => values.push(value),
    onValueCommit: (value) => commits.push(value),
  });
  const slider = sliderNode(renderer);

  assert.deepEqual(slider.props.accessibilityActions, [
    { name: 'increment' },
    { name: 'decrement' },
  ]);
  assert.deepEqual(slider.props.accessibilityValue, { max: 100, min: 0, now: 40 });
  act(() => slider.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
  act(() => slider.props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } }));
  assert.deepEqual(values, [50, 30]);
  assert.deepEqual(commits, [50, 30]);
});
