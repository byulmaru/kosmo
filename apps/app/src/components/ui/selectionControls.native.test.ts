import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mock, test } from 'node:test';
import { createContext, createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ReactElement, ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModule = (specifier: string | URL, exports: object) =>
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
mockModule(createRequire(import.meta.url).resolve('lucide-react-native'), { Check: 'Check' });
mockModule(new URL('./Field.tsx', import.meta.url), { FieldContext: createContext(null) });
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

function renderNative(element: ReactElement) {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(element);
  });
  return renderer;
}

const accessibilityStates = (renderer: ReactTestRenderer) =>
  renderer.root.findAllByType(Pressable).map((control) => control.props.accessibilityState);

for (const disabled of [false, true]) {
  test(`native selection controls expose their state when disabled is ${disabled}`, async () => {
    const { Checkbox } = await import('./Checkbox');
    const { RadioGroup, RadioOption } = await import('./RadioGroup');
    const { SegmentedControl } = await import('./SegmentedControl');
    const checkbox = renderNative(
      createElement(Checkbox, {
        accessibilityLabel: '모두 선택',
        checked: 'mixed',
        disabled,
        onCheckedChange: () => undefined,
      }),
    );
    const radio = renderNative(
      createElement(
        RadioGroup,
        { accessibilityLabel: '알림 방식', disabled, onChange: () => undefined, value: 'email' },
        createElement(RadioOption, { option: { label: '이메일', value: 'email' } }),
        createElement(RadioOption, { option: { label: '푸시', value: 'push' } }),
      ),
    );
    const segmented = renderNative(
      createElement(SegmentedControl, {
        accessibilityLabel: '표시 방식',
        disabled,
        onValueChange: () => undefined,
        options: [
          { label: '이메일', value: 'email' },
          { label: '푸시', value: 'push' },
        ],
        value: 'email',
      }),
    );

    assert.deepEqual(accessibilityStates(checkbox), [{ checked: 'mixed', disabled }]);
    for (const group of [radio, segmented]) {
      assert.deepEqual(accessibilityStates(group), [
        { checked: true, disabled },
        { checked: false, disabled },
      ]);
    }
    for (const control of radio.root.findAllByType(Pressable)) {
      assert.equal('onKeyDown' in control.props, false);
      assert.equal('tabIndex' in control.props, false);
    }
    act(() => [checkbox, radio, segmented].forEach((renderer) => renderer.unmount()));
  });
}
