import assert from 'node:assert/strict';
import { afterEach, before, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ElementType } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type * as StateViewModule from './StateView';

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TextHost = 'Text' as unknown as ElementType;
const ViewHost = 'View' as unknown as ElementType;
const ButtonHost = 'Button' as unknown as ElementType;
const AnimatedViewHost = 'AnimatedView' as unknown as ElementType;
const DefsHost = 'Defs' as unknown as ElementType;
const LinearGradientHost = 'LinearGradient' as unknown as ElementType;
const RectHost = 'Rect' as unknown as ElementType;
const StopHost = 'Stop' as unknown as ElementType;
const SvgHost = 'Svg' as unknown as ElementType;
let reducedMotion = false;

class MockAnimatedValue {
  constructor(public value: number) {}

  interpolate(config: Record<string, unknown>) {
    return { config, type: 'interpolation' };
  }

  setValue(value: number) {
    this.value = value;
  }
}

const Animated = {
  Easing: { linear: 'linear' },
  View: AnimatedViewHost,
  Value: MockAnimatedValue,
  loop: (animation: { start: () => void; stop: () => void }) => animation,
  delay: () => ({ start: () => undefined, stop: () => undefined }),
  sequence: (animations: Array<{ start: () => void; stop: () => void }>) => ({
    start: () => animations[0]?.start(),
    stop: () => animations[0]?.stop(),
  }),
  timing: () => ({ start: () => undefined, stop: () => undefined }),
};

mockModule('react-native', {
  ActivityIndicator: 'ActivityIndicator',
  Animated,
  Easing: Animated.Easing,
  Platform: { OS: 'web' },
  StyleSheet: { create: <T>(styles: T) => styles },
  Text: TextHost,
  View: ViewHost,
});
mockModule('react-native-svg', {
  Defs: DefsHost,
  LinearGradient: LinearGradientHost,
  Rect: RectHost,
  Stop: StopHost,
  Svg: SvgHost,
});
mockModule('@/theme/ThemeProvider', {
  useReducedMotion: () => reducedMotion,
  useThemeMode: () => 'light',
  useTheme: () => ({
    fixedWhite: '#FFFFFF',
    feedbackDangerOnSubtle: 'danger-on-subtle',
    feedbackDangerText: 'danger-text',
    feedbackDangerSubtle: 'danger-subtle',
    foregroundPrimary: 'foreground',
    foregroundSecondary: 'secondary',
    stateDisabledSurface: 'disabled-surface',
  }),
});
mockModule('@/theme/tokens', {
  radius: { 8: 8, 12: 12, full: 999 },
  space: { 8: 8, 16: 16, 32: 32 },
  motion: { duration: { skeletonWave: 2000 } },
  textStyles: { uiCopyM: {}, uiLabelL: {} },
});
mockModule('./Button', { Button: ButtonHost });

let stateViewModule: typeof StateViewModule | undefined;

before(async () => {
  stateViewModule = await import('./StateView');
});

afterEach(() => {
  reducedMotion = false;
});

test('Skeleton stays static while reduced motion is enabled', async () => {
  assert.ok(stateViewModule);
  const { Skeleton } = stateViewModule;
  reducedMotion = true;
  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(createElement(Skeleton, { height: 20, width: 160 }));
  });

  const skeleton = renderer?.root.findByType(ViewHost);
  assert.ok(skeleton);
  await act(async () => {
    skeleton.props.onLayout({ nativeEvent: { layout: { width: 160 } } });
  });
  assert.equal(renderer?.root.findAllByType(AnimatedViewHost).length, 0);

  await act(async () => renderer?.unmount());
});

test('Skeleton stops its wave when reduced motion becomes enabled', async () => {
  assert.ok(stateViewModule);
  const { Skeleton } = stateViewModule;
  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(createElement(Skeleton, { height: 20, width: 160 }));
  });
  const skeleton = renderer?.root.findByType(ViewHost);
  assert.ok(skeleton);
  await act(async () => {
    skeleton.props.onLayout({ nativeEvent: { layout: { width: 160 } } });
  });

  reducedMotion = true;
  await act(async () => {
    renderer?.update(createElement(Skeleton, { height: 20, width: 160 }));
  });
  assert.equal(renderer?.root.findAllByType(AnimatedViewHost).length, 0);
  await act(async () => renderer?.unmount());
});
