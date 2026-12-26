import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);

const Pressable = ({
  children,
  ...props
}: {
  children: (state: { pressed: boolean }) => ReactNode;
}) => createElement('Pressable', props, children({ pressed: false }));

mockModule('react-native', {
  Animated: {
    Text: 'AnimatedText',
    Value: class {
      setValue() {}
      stopAnimation() {}
    },
    View: 'AnimatedView',
  },
  Easing: {},
  Pressable,
  StyleSheet: { create: <T>(styles: T) => styles, flatten: () => undefined },
  View: 'View',
});
mockModule('@/theme/ThemeProvider', { useReducedMotion: () => true, useTheme: () => ({}) });
mockModule('@/theme/tokens', {
  borderWidths: {},
  motion: {},
  radius: {},
  space: {},
  textStyles: {},
});
mockModule(new URL('./Avatar', import.meta.url), { Avatar: 'Avatar' });
mockModule(new URL('./Badge', import.meta.url), { Badge: 'Badge' });
mockModule(new URL('./BottomTabBarIcon', import.meta.url), { BottomTabBarIcon: 'Icon' });
mockModule(new URL('./useAnimatedColorTransition', import.meta.url), {
  useAnimatedColorTransition: () => 'transparent',
});

for (const composeDisabled of [false, true]) {
  test(`native tabs expose selection when compose disabled is ${composeDisabled}`, async () => {
    const { BottomTabBar } = await import('./BottomTabBar');
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        createElement(BottomTabBar, {
          composeDisabled,
          currentDestination: 'home',
          onNavigate: () => undefined,
          platform: 'ios',
          profile: { label: '프로필' },
        }),
      );
    });
    const tab = (label: string) =>
      renderer.root
        .findAllByType(Pressable)
        .find((control) => control.props.accessibilityLabel === label)!;
    assert.deepEqual(tab('홈').props.accessibilityState, { disabled: false, selected: true });
    assert.deepEqual(tab('검색').props.accessibilityState, { disabled: false, selected: false });
    assert.deepEqual(tab('글쓰기').props.accessibilityState, {
      disabled: composeDisabled,
      selected: false,
    });
    assert.equal(tab('글쓰기').props.disabled, composeDisabled);
    act(() => renderer.unmount());
  });
}
