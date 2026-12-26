import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModule = (specifier: string, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);

class AnimatedValueMock {
  interpolate() {
    return 0;
  }
  setValue() {}
  stopAnimation() {}
}

const Pressable = ({
  children,
  ...props
}: {
  children: ReactNode | ((state: { pressed: boolean }) => ReactNode);
}) =>
  createElement(
    'Pressable',
    props,
    typeof children === 'function' ? children({ pressed: false }) : children,
  );

mockModule('react-native', {
  Animated: {
    Color: AnimatedValueMock,
    Value: AnimatedValueMock,
    View: 'View',
    createAnimatedComponent: <T>(component: T) => component,
  },
  Easing: { bezier: () => () => 0 },
  Platform: { OS: 'ios' },
  Pressable,
  processColor: () => undefined,
  StyleSheet: { create: <T>(styles: T) => styles },
  Text: 'Text',
  View: 'View',
});
mockModule('react-native-svg', { Circle: 'Circle', Svg: 'Svg' });
mockModule('@/theme/ThemeProvider', { useReducedMotion: () => false, useTheme: () => ({}) });
mockModule('@/theme/tokens', {
  borderWidths: {},
  iconSizes: {},
  layoutRecipes: {},
  motion: { duration: {}, easingPoints: { standard: [] } },
  radius: {},
  space: {},
  textStyles: {},
});

test('RadioGroup omits Web keyboard props on Native', async () => {
  const { RadioGroup, RadioOption } = await import('./RadioGroup');
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      createElement(
        RadioGroup,
        { accessibilityLabel: '알림 방식', onChange: () => undefined, value: 'email' },
        createElement(RadioOption, { option: { label: '이메일', value: 'email' } }),
      ),
    );
  });
  const radio = renderer.root.findByType(Pressable);
  assert.equal('onKeyDown' in radio.props, false);
  assert.equal('tabIndex' in radio.props, false);
  act(() => renderer.unmount());
});
