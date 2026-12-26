import assert from 'node:assert/strict';
import { before, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ElementType } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type * as IconButtonModule from './IconButton';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModule = (specifier: string, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);
const mockPlatform = { OS: 'ios' };
const PressableHost = 'Pressable' as unknown as ElementType;

mockModule('react-native', {
  Animated: { View: 'AnimatedView' },
  Platform: mockPlatform,
  Pressable: PressableHost,
  StyleSheet: { create: <T>(styles: T) => styles },
  View: 'View',
});
mockModule('@/theme/ThemeProvider', { useReducedMotion: () => false, useTheme: () => ({}) });
mockModule('./Icon', { IconToneContext: { Provider: 'Provider' } });
mockModule('./Surface', { surfaceBorderColorKeys: {}, surfaceToneColorKeys: {} });
mockModule('./useAnimatedColorTransition', { useAnimatedColorTransition: () => 'transparent' });

let iconButtonModule: typeof IconButtonModule;

before(async () => {
  iconButtonModule = await import('./IconButton');
});

test('hit slop preserves the requested effective region from the rendered layout box', () => {
  assert.equal(iconButtonModule.getIconButtonHitSlop(40, 48), 4);
  assert.equal(iconButtonModule.getIconButtonHitSlop(32, 48), 8);
  assert.equal(iconButtonModule.getIconButtonHitSlop(48, 44), 0);
});

test('native adds no hit slop beyond what the caller passes', () => {
  for (const platform of ['ios', 'android']) {
    mockPlatform.OS = platform;
    for (const hitSlop of [undefined, 4]) {
      let renderer!: ReactTestRenderer;
      act(() => {
        renderer = create(
          createElement(iconButtonModule.IconButton, {
            accessibilityLabel: '미디어 추가',
            children: '+',
            hitSlop,
            size: 40,
          }),
        );
      });
      assert.equal(renderer.root.findByType(PressableHost).props.hitSlop, hitSlop, platform);
      act(() => renderer.unmount());
    }
  }
});

test('native keeps the caller accessibility state alongside disabled', () => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      createElement(iconButtonModule.IconButton, {
        accessibilityLabel: '더보기',
        accessibilityState: { busy: true, expanded: true },
        children: '+',
        disabled: true,
        size: 40,
      }),
    );
  });
  assert.deepEqual(renderer.root.findByType(PressableHost).props.accessibilityState, {
    busy: true,
    disabled: true,
    expanded: true,
  });
  act(() => renderer.unmount());
});
