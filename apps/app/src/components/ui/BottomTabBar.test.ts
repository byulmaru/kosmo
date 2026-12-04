import assert from 'node:assert/strict';
import { afterEach, before, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { getBottomTabBarContentHeight } from './navigationChrome';
import type { ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type * as BottomTabBarModule from './BottomTabBar';

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type PressableProps = {
  children?: ReactNode | ((state: { hovered: boolean; pressed: boolean }) => ReactNode);
  [key: string]: unknown;
};

const PressableHost = ({ children, ...props }: PressableProps) =>
  createElement(
    'Pressable',
    props,
    typeof children === 'function' ? children({ hovered: false, pressed: false }) : children,
  );

class AnimatedColorMock {
  constructor(public value: string) {}
  setValue(value: string) {
    this.value = value;
  }
  stopAnimation(callback?: () => void) {
    callback?.();
  }
}

mockModule('react-native', {
  processColor: () => undefined,
  Animated: {
    Color: AnimatedColorMock,
    Value: AnimatedColorMock,
    Text: 'AnimatedText',
    View: 'AnimatedView',
    timing: () => ({ start: () => undefined, stop: () => undefined }),
  },
  Easing: { bezier: () => () => 0 },
  Pressable: PressableHost,
  StyleSheet: {
    absoluteFill: { bottom: 0, left: 0, position: 'absolute', right: 0, top: 0 },
    create: <T>(styles: T) => styles,
    flatten: (style: unknown) =>
      Object.assign({}, ...(Array.isArray(style) ? style.flat(Infinity).filter(Boolean) : [style])),
  },
  Text: 'Text',
  View: 'View',
});
const theme = {
  accent: 'accent',
  backgroundCanvas: 'canvas',
  borderSubtle: 'subtle',
  foregroundPrimary: 'primary',
  foregroundSecondary: 'secondary',
  stateDisabledForeground: 'disabled',
  stateFocusRing: 'focus',
  stateHover: 'hover',
  statePressed: 'pressed',
};

mockModule('@/theme/ThemeProvider', {
  useReducedMotion: () => false,
  useThemeMode: () => 'light',
  useTheme: () => theme,
});
mockModule('@/theme/tokens', {
  borderWidths: { 0: 0, 1: 1, 2: 2 },
  motion: {
    duration: { fast: 120, instant: 0, standard: 200 },
    easing: { standard: 'standard-easing' },
    easingPoints: { standard: [0.17, 0.73, 0.14, 1] },
  },
  radius: { full: 999 },
  space: { 4: 4 },
  textStyles: { uiLabelS: {} },
});
mockModule(new URL('./Avatar', import.meta.url), {
  Avatar: () => createElement('Avatar'),
});
mockModule(new URL('./BottomTabBarIcon', import.meta.url), {
  BottomTabBarIcon: () => createElement('BottomTabBarIcon'),
});

let bottomTabBarModule: typeof BottomTabBarModule | undefined;

before(async () => {
  bottomTabBarModule = await import('./BottomTabBar');
});

afterEach(() => {
  mock.restoreAll();
});

test('Native BottomTabBar exposes selected state on selected and unselected controls', async () => {
  assert.ok(bottomTabBarModule);
  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(
      createElement(bottomTabBarModule!.BottomTabBar, {
        currentDestination: 'home',
        onNavigate: () => undefined,
        platform: 'ios',
        profile: { label: '프로필' },
      }),
    );
  });

  assert.ok(renderer);
  const tabs = renderer.root.findAllByType(PressableHost);
  const selected = tabs.find((tab) => tab.props.accessibilityLabel === '홈');
  const unselected = tabs.find((tab) => tab.props.accessibilityLabel === '검색');
  assert.ok(selected);
  assert.ok(unselected);
  assert.deepEqual(selected.props.accessibilityState, { disabled: false, selected: true });
  assert.deepEqual(unselected.props.accessibilityState, { disabled: false, selected: false });

  await act(async () => renderer?.unmount());
});

test('BottomTabBar content height matches the rendered platform contract', () => {
  assert.equal(getBottomTabBarContentHeight('web'), 80);
  assert.equal(getBottomTabBarContentHeight('ios'), 56);
  assert.equal(getBottomTabBarContentHeight('android'), 56);
});

async function renderComposeTab(composeDisabled: boolean, navigated: string[]) {
  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(
      createElement(bottomTabBarModule!.BottomTabBar, {
        composeDisabled,
        currentDestination: 'home',
        onNavigate: (destination: string) => navigated.push(destination),
        platform: 'ios',
        profile: { label: '프로필' },
      }),
    );
  });
  assert.ok(renderer);
  const compose = renderer.root
    .findAllByType(PressableHost)
    .find((tab) => tab.props.accessibilityLabel === '글쓰기');
  assert.ok(compose);
  return { compose, renderer };
}

test('Native BottomTabBar disables the compose control while composeDisabled is set', async () => {
  assert.ok(bottomTabBarModule);
  const navigated: string[] = [];
  const { compose, renderer } = await renderComposeTab(true, navigated);

  assert.deepEqual(compose.props.accessibilityState, { disabled: true, selected: false });
  assert.equal(compose.props.disabled, true);

  await act(async () => renderer.unmount());
});

test('Native BottomTabBar enables the compose control and navigates once composeDisabled is cleared', async () => {
  assert.ok(bottomTabBarModule);
  const navigated: string[] = [];
  const { compose, renderer } = await renderComposeTab(false, navigated);

  assert.deepEqual(compose.props.accessibilityState, { disabled: false, selected: false });
  compose.props.onPress();
  assert.deepEqual(navigated, ['compose']);

  await act(async () => renderer.unmount());
});
