import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModule = (specifier: string, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);

let platformOS: 'android' | 'ios' = 'ios';

class AnimatedColorMock {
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
  Animated: { Color: AnimatedColorMock, View: 'View' },
  Easing: { bezier: () => () => 0 },
  Platform: {
    get OS() {
      return platformOS;
    },
  },
  Pressable,
  processColor: () => undefined,
  StyleSheet: { create: <T>(styles: T) => styles, flatten: () => undefined },
  Text: 'Text',
  View: 'View',
});
mockModule('@/theme/ThemeProvider', { useReducedMotion: () => false, useTheme: () => ({}) });
mockModule('@/theme/tokens', {
  borderWidths: {},
  layoutRecipes: {},
  motion: { duration: {}, easingPoints: { standard: [] } },
  radius: {},
  space: {},
  textStyles: {},
});

test('ListboxOption uses supported native button semantics without Web option props', async () => {
  const { ListboxOption } = await import('./ListboxOption');
  for (const platform of ['android', 'ios'] as const) {
    platformOS = platform;
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        createElement(ListboxOption, { label: '항목', onSelect: () => undefined, selected: true }),
      );
    });
    const option = renderer.root.findByType(Pressable);
    assert.equal(option.props.accessibilityRole, 'button');
    assert.deepEqual(option.props.accessibilityState, { disabled: false, selected: true });
    assert.equal(option.props.role, undefined);
    assert.equal(option.props['aria-selected'], undefined);
    assert.equal(option.props.tabIndex, undefined);
    act(() => renderer.unmount());
  }
});
