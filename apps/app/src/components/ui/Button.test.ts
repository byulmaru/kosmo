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
  setValue() {}
  stopAnimation() {}
}

const Pressable = ({
  children,
  ...props
}: {
  children: (state: { pressed: boolean }) => ReactNode;
}) => createElement('Pressable', props, children({ pressed: false }));

mockModule('react-native', {
  ActivityIndicator: 'ActivityIndicator',
  Animated: { Color: AnimatedValueMock, Value: AnimatedValueMock, View: 'AnimatedView' },
  Easing: {},
  Platform: { OS: 'ios' },
  Pressable,
  processColor: () => undefined,
  StyleSheet: { create: <T>(styles: T) => styles },
  Text: 'Text',
  View: 'View',
});
mockModule('@/theme/ThemeProvider', { useReducedMotion: () => false, useTheme: () => ({}) });
mockModule('@/theme/tokens', {
  borderWidths: {},
  motion: { duration: {} },
  radius: {},
  space: {},
  textStyles: {},
});

test('Native loading Button exposes busy and disabled accessibility state', async () => {
  const { Button } = await import('./Button');
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(createElement(Button, { loading: true }, '저장'));
  });
  const button = renderer.root.findByType(Pressable);
  assert.deepEqual(button.props.accessibilityState, { busy: true, disabled: true });
  act(() => renderer.unmount());
});
