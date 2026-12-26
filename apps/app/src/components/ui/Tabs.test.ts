import assert from 'node:assert/strict';
import { before, beforeEach, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ElementType, ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type * as TabsModule from './Tabs';

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let platformOS: 'android' | 'ios' | 'web' = 'web';
let pressState = { hovered: false, pressed: false };
let reducedMotion = false;
const PressableHost = 'Pressable' as unknown as ElementType;
const ViewHost = 'View' as unknown as ElementType;
const standardEasing = (value: number) => value;
const timingCalls: {
  duration: number;
  toValue: unknown;
}[] = [];
const theme = {
  actionPrimaryBase: 'primary',
  backgroundCanvas: 'canvas',
  backgroundSurface: 'surface',
  borderDefault: 'border',
  borderSubtle: 'border-subtle',
  foregroundPrimary: 'text',
  foregroundSecondary: 'text-secondary',
  stateDisabledForeground: 'disabled-foreground',
  stateFocusRing: 'focus',
  stateHover: 'hover',
  statePressed: 'pressed',
};

class AnimatedValueMock {
  value: number;

  constructor(value: number) {
    this.value = value;
  }

  setValue(value: number) {
    this.value = value;
  }

  stopAnimation(callback?: (value: number) => void) {
    callback?.(this.value);
  }
}

class AnimatedColorMock {
  constructor(public value: string) {}

  setValue(value: string) {
    this.value = value;
  }

  stopAnimation(callback?: () => void) {
    callback?.();
  }
}

type AnimationMock = {
  start: (callback?: (result: { finished: boolean }) => void) => void;
  stop: () => void;
};

mockModule('react-native', {
  processColor: () => undefined,
  Animated: {
    Color: AnimatedColorMock,
    Text: 'Text',
    Value: AnimatedValueMock,
    View: ViewHost,
    subtract: () => 0,
    timing: (
      value: { setValue: (value: unknown) => void },
      config: {
        duration: number;
        toValue: unknown;
      },
    ): AnimationMock => {
      timingCalls.push(config);
      return {
        start: (callback) => {
          const target =
            config.toValue instanceof AnimatedColorMock ? config.toValue.value : config.toValue;
          value.setValue(target);
          callback?.({ finished: true });
        },
        stop: () => undefined,
      };
    },
  },
  Easing: { bezier: () => standardEasing },
  Platform: {
    get OS() {
      return platformOS;
    },
  },
  Pressable: ({
    children,
    style,
    ...props
  }: {
    children: ReactNode | ((state: typeof pressState) => ReactNode);
    style?: unknown;
  }) =>
    createElement(
      PressableHost,
      {
        ...props,
        style:
          typeof style === 'function'
            ? (style as (state: typeof pressState) => unknown)(pressState)
            : style,
      },
      typeof children === 'function' ? children(pressState) : children,
    ),
  ScrollView: 'ScrollView',
  StyleSheet: { create: <T>(styles: T) => styles },
  Text: 'Text',
  View: ViewHost,
});
mockModule('@/theme/ThemeProvider', {
  useReducedMotion: () => reducedMotion,
  useTheme: () => theme,
});
mockModule('@/theme/tokens', {
  borderWidths: { 1: 1, 2: 2 },
  iconSizes: { 64: 64 },
  motion: {
    duration: { fast: 120, instant: 0, standard: 200 },
    easing: { standard: 'standard-easing' },
    easingPoints: { standard: [0.17, 0.73, 0.14, 1] },
  },
  radius: { 8: 8, full: 999 },
  space: { 4: 4, 8: 8, 16: 16 },
  textStyles: { uiLabelM: {} },
});

let Tab: typeof TabsModule.Tab | undefined;
let TabList: typeof TabsModule.TabList | undefined;

before(async () => {
  ({ Tab, TabList } = await import('./Tabs'));
});

beforeEach(() => {
  platformOS = 'web';
  pressState = { hovered: false, pressed: false };
  reducedMotion = false;
  timingCalls.length = 0;
});

function tabListElement(variant: TabsModule.TabVariant, disabled = false, selected = true) {
  assert.ok(Tab && TabList);
  return createElement(TabList!, {
    accessibilityLabel: '탭',
    onValueChange: () => undefined,
    value: selected ? 'one' : 'two',
    variant,
    children: createElement(Tab!, { option: { disabled, label: '첫째', value: 'one' } }),
  });
}

function renderTab(variant: TabsModule.TabVariant, disabled = false, selected = true) {
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(tabListElement(variant, disabled, selected));
  });
  assert.ok(renderer);
  return renderer;
}

function feedbackColors(renderer: ReactTestRenderer) {
  return renderer.root.findAllByType(ViewHost).flatMap(({ props }) => {
    const style = flattenStyle(props.style);
    return style?.backgroundColor === 'hover' || style?.backgroundColor === 'pressed'
      ? [style.backgroundColor as string]
      : [];
  });
}

function flattenStyle(style: unknown): Record<string, unknown> {
  return Object.assign(
    {},
    ...(Array.isArray(style) ? style.flat(Infinity).filter(Boolean) : [style]),
  );
}

function feedbackStyles(renderer: ReactTestRenderer) {
  return renderer.root
    .findAllByType(ViewHost)
    .map(({ props }) => flattenStyle(props.style))
    .filter(({ position, top }) => position === 'absolute' && top === 0);
}

test('Native Tabs show pressed feedback only while enabled', () => {
  platformOS = 'ios';
  pressState = { hovered: false, pressed: true };
  for (const variant of ['underline', 'pill'] as const) {
    assert.deepEqual(feedbackColors(renderTab(variant)), ['pressed']);
    assert.deepEqual(feedbackColors(renderTab(variant, true)), []);
  }
});

test('Tabs animate Native pressed feedback with the shared motion contract', () => {
  platformOS = 'ios';
  pressState = { hovered: false, pressed: false };
  const renderer = renderTab('underline');
  assert.equal(feedbackStyles(renderer)[0].backgroundColor, 'transparent');
  timingCalls.length = 0;

  pressState = { hovered: false, pressed: true };
  act(() => renderer.update(tabListElement('underline')));
  assert.ok(
    timingCalls.some(
      ({ duration, toValue }) =>
        duration === 120 && toValue instanceof AnimatedColorMock && toValue.value === 'pressed',
    ),
  );
  assert.equal((feedbackStyles(renderer)[0].backgroundColor as AnimatedColorMock).value, 'pressed');

  timingCalls.length = 0;
  pressState = { hovered: false, pressed: false };
  act(() => renderer.update(tabListElement('underline')));
  assert.ok(
    timingCalls.some(
      ({ duration, toValue }) =>
        duration === 120 && toValue instanceof AnimatedColorMock && toValue.value === 'transparent',
    ),
  );
  assert.equal(
    (feedbackStyles(renderer)[0].backgroundColor as AnimatedColorMock).value,
    'transparent',
  );

  timingCalls.length = 0;
  reducedMotion = true;
  pressState = { hovered: false, pressed: true };
  act(() => renderer.update(tabListElement('underline')));
  assert.deepEqual(timingCalls, []);
  assert.equal(feedbackStyles(renderer)[0].backgroundColor, 'pressed');
});
