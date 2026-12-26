import assert from 'node:assert/strict';
import { afterEach, before, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ElementType } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type * as ActionMenuModule from './ActionMenu';

const countRenderedText = (node: unknown, text: string): number => {
  if (typeof node === 'string') {
    return node === text ? 1 : 0;
  }
  if (Array.isArray(node)) {
    return node.reduce((sum, child) => sum + countRenderedText(child, text), 0);
  }
  if (node && typeof node === 'object') {
    return countRenderedText((node as { children?: unknown }).children, text);
  }
  return 0;
};

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    namedExports: exports,
  } as unknown as Parameters<typeof mock.module>[1]);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PressableHost = 'Pressable' as unknown as ElementType;
const TextHost = 'Text' as unknown as ElementType;
const ActivityIndicatorHost = 'ActivityIndicator' as unknown as ElementType;
let exitMounted = false;
let reducedMotion = false;
let platformOS: 'android' | 'ios' | 'web' = 'ios';
type PanResponderConfig = {
  onMoveShouldSetPanResponder?: (_event: unknown, gesture: { dx: number; dy: number }) => boolean;
  onPanResponderMove?: (_event: unknown, gesture: { dy: number }) => void;
  onPanResponderRelease?: (_event: unknown, gesture: { dy: number; vy: number }) => void;
};

function flattenStyle(style: unknown) {
  return Object.assign({}, ...(Array.isArray(style) ? style : [style]).filter(Boolean));
}

class AnimatedValueMock {
  constructor(public value: number) {}
  setValue(value: number) {
    this.value = value;
  }
}

const testTheme = {
  backgroundElevated: 'elevated',
  borderDefault: 'border',
  borderStrong: 'strong',
  borderSubtle: 'subtle',
  danger: 'danger',
  feedbackDangerBase: 'danger',
  feedbackDangerOnSubtle: 'danger-on-subtle',
  feedbackDangerText: 'danger-text',
  foregroundDisabled: 'disabled',
  foregroundPrimary: 'foreground',
  overlayScrim: 'scrim',
  stateHover: 'hover',
  statePressed: 'pressed',
};

class AnimatedColorMock {
  constructor(public value: unknown) {}
  setValue(value: unknown) {
    this.value = value;
  }
  stopAnimation(callback?: () => void) {
    callback?.();
  }
}

mockModule('react-native', {
  ActivityIndicator: ActivityIndicatorHost,
  Animated: {
    Value: AnimatedValueMock,
    Color: AnimatedColorMock,
    View: 'AnimatedView',
    timing: (_value: AnimatedValueMock, config: { toValue: number; useNativeDriver?: boolean }) => {
      if (!(_value instanceof AnimatedValueMock)) {
        return { start() {}, stop() {} };
      }
      return {
        start() {
          if (!config.useNativeDriver) {
            _value.setValue(config.toValue);
          }
        },
        stop() {},
      };
    },
  },
  Easing: { bezier: () => () => 0 },
  Modal: 'Modal',
  PanResponder: {
    create: (config: PanResponderConfig) => ({
      panHandlers: {
        onMoveShouldSetResponder: config.onMoveShouldSetPanResponder,
        onResponderMove: config.onPanResponderMove,
        onResponderRelease: config.onPanResponderRelease,
      },
    }),
  },
  processColor: (color: unknown) => color,
  Platform: {
    get OS() {
      return platformOS;
    },
  },
  Pressable: (props: { children?: unknown } & Record<string, unknown>) => {
    const { children, ...rest } = props;
    const content =
      typeof children === 'function'
        ? (children as (state: { hovered: boolean; pressed: boolean }) => unknown)({
            hovered: false,
            pressed: false,
          })
        : children;
    return createElement(PressableHost, rest, content as never);
  },
  StyleSheet: {
    absoluteFill: {},
    create: <T>(styles: T) => styles,
    flatten: (style: unknown) => flattenStyle(style),
  },
  Text: TextHost,
  useWindowDimensions: () => ({ height: 844 }),
  View: 'View',
});
mockModule('react-native-safe-area-context', { useSafeAreaInsets: () => ({ bottom: 0, top: 0 }) });
mockModule('@/components/ui/Dropdown', {
  Dropdown: ({
    children,
    onRequestClose,
  }: {
    children: (maxHeight: number) => unknown;
    onRequestClose: (reason: string) => void;
  }) => createElement('Dropdown', { onRequestClose }, children(430) as never),
});
mockModule('@/theme/ThemeProvider', {
  useElevation: () => ({ floating: {}, overlay: {} }),
  useReducedMotion: () => reducedMotion,
  useTheme: () => testTheme,
});

mockModule('@/theme/tokens', {
  borderWidths: { 1: 1 },
  iconSizes: { 18: 18, 20: 20 },
  layoutRecipes: {
    actionMenuSurface: { flexDirection: 'column', gap: 0, padding: 4, borderRadius: 12 },
  },
  motion: {
    duration: { standard: 200 },
    easingPoints: { exit: [0.4, 0, 1, 1], standard: [0.17, 0.73, 0.14, 1] },
  },
  radius: { 16: 16, full: 999 },
  space: { 4: 4, 8: 8, 12: 12 },
  textStyles: {
    contentM: {},
    uiCopyL: {},
    uiCopyM: {},
    uiCopyS: {},
    uiHeadingM: {},
    uiHeadingS: {},
    uiLabelL: {},
    uiLabelM: {},
    uiLabelS: {},
  },
});
mockModule('@/theme/useOverlayMotion', {
  useOverlayMotion: (visible: boolean) => ({
    mounted: visible || exitMounted,
    progress: { interpolate: () => 0 },
  }),
});

let actionMenuModule: typeof ActionMenuModule | undefined;

before(async () => {
  actionMenuModule = await import('./ActionMenu');
});

afterEach(() => {
  platformOS = 'ios';
  exitMounted = false;
  reducedMotion = false;
  delete (globalThis as { window?: unknown }).window;
  delete (globalThis as { document?: unknown }).document;
});

test('Native ActionMenu rejects new selections after cancellation and allows reopening', async () => {
  assert.ok(actionMenuModule);
  const selected: string[] = [];
  let renderer: ReactTestRenderer;
  const props = {
    accessibilityLabel: '메뉴',
    items: [{ key: 'select', label: '선택', onSelect: () => selected.push('selected') }],
    renderTrigger: ({ onPress }: { onPress: () => void }) =>
      createElement(PressableHost, { onPress, testID: 'trigger' }),
  };
  await act(async () => {
    renderer = create(createElement(actionMenuModule!.ActionMenu, props));
  });
  await act(async () => renderer.root.findByProps({ testID: 'trigger' }).props.onPress());
  exitMounted = true;
  await act(async () =>
    renderer.root.findByProps({ testID: 'action-menu-backdrop' }).props.onPress(),
  );
  const item = renderer!.root.findByProps({ accessibilityRole: 'menuitem' });
  await act(async () => item.props.onPress());
  exitMounted = false;
  await act(async () => renderer.update(createElement(actionMenuModule!.ActionMenu, props)));
  assert.deepEqual(selected, []);
  await act(async () => renderer.root.findByProps({ testID: 'trigger' }).props.onPress());
  await act(async () =>
    renderer.root.findByProps({ accessibilityRole: 'menuitem' }).props.onPress(),
  );
  await act(async () => renderer.root.findByType('Modal' as never).props.onDismiss());
  assert.deepEqual(selected, ['selected']);
  await act(async () => renderer.unmount());
});

test('Native ActionMenu runs a selected action after its exit finishes', async () => {
  assert.ok(actionMenuModule);
  const selected: string[] = [];
  const props = {
    accessibilityLabel: '메뉴',
    items: [
      { key: 'open-modal', label: '확인 열기', onSelect: () => selected.push('first') },
      { key: 'delete', label: '삭제', onSelect: () => selected.push('second') },
    ],
    renderTrigger: ({ onPress }: { onPress: () => void }) =>
      createElement(PressableHost, { onPress, testID: 'trigger' }),
  };
  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(createElement(actionMenuModule!.ActionMenu, props));
  });

  await act(async () => renderer?.root.findByProps({ testID: 'trigger' }).props.onPress());
  exitMounted = true;
  const items = renderer?.root
    .findAllByType(PressableHost)
    .filter((node) => node.props.accessibilityRole === 'menuitem');
  await act(async () => items?.[0]?.props.onPress());
  await act(async () => items?.[1]?.props.onPress());
  assert.deepEqual(selected, []);

  exitMounted = false;
  await act(async () => renderer?.update(createElement(actionMenuModule!.ActionMenu, props)));
  assert.deepEqual(selected, []);
  const nativeModal = renderer?.root.findByType('Modal' as never);
  assert.equal(typeof nativeModal?.props.onDismiss, 'function');
  await act(async () => nativeModal?.props.onDismiss());
  assert.deepEqual(selected, ['first']);
  await act(async () => renderer?.unmount());
});

test('Native Android ActionMenu runs a selected action after exit presence ends', async () => {
  assert.ok(actionMenuModule);
  platformOS = 'android';
  const selected: string[] = [];
  const props = {
    accessibilityLabel: '메뉴',
    items: [{ key: 'select', label: '선택', onSelect: () => selected.push('selected') }],
    renderTrigger: ({ onPress }: { onPress: () => void }) =>
      createElement(PressableHost, { onPress, testID: 'trigger' }),
  };
  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(createElement(actionMenuModule!.ActionMenu, props));
  });
  await act(async () => renderer?.root.findByProps({ testID: 'trigger' }).props.onPress());

  exitMounted = true;
  const item = renderer?.root.findByProps({ accessibilityRole: 'menuitem' });
  await act(async () => item?.props.onPress());
  assert.deepEqual(selected, []);
  assert.equal(renderer?.root.findByType('Modal' as never).props.onDismiss, undefined);

  exitMounted = false;
  await act(async () => renderer?.update(createElement(actionMenuModule!.ActionMenu, props)));
  assert.deepEqual(selected, ['selected']);
  await act(async () => renderer?.unmount());
});

test('Native ActionMenu keeps a non-dismissible busy action and its error visible', async () => {
  assert.ok(actionMenuModule);
  const selected: string[] = [];
  const props = {
    accessibilityLabel: '메뉴',
    error: '다시 시도해주세요.',
    items: [
      {
        dismissOnSelect: false,
        key: 'logout',
        label: '로그아웃',
        onSelect: () => selected.push('logout'),
      },
      { busy: true, disabled: true, key: 'switch', label: '전환 중', onSelect: () => undefined },
    ],
    renderTrigger: ({ onPress }: { onPress: () => void }) =>
      createElement(PressableHost, { onPress, testID: 'trigger' }),
  };
  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(createElement(actionMenuModule!.ActionMenu, props));
  });

  await act(async () => renderer?.root.findByProps({ testID: 'trigger' }).props.onPress());
  const item = renderer?.root
    .findAllByType(PressableHost)
    .find((node) => node.props.accessibilityRole === 'menuitem');
  await act(async () => item?.props.onPress());

  assert.deepEqual(selected, ['logout']);
  const busy = renderer?.root
    .findAllByType(PressableHost)
    .find((node) => node.props.accessibilityLabel === '전환 중');
  assert.deepEqual(busy?.props.accessibilityState, { busy: true, disabled: true, selected: false });
  assert.equal(renderer?.root.findByType('Modal' as unknown as ElementType).props.visible, true);
  assert.equal(
    renderer?.root.findByProps({ accessibilityRole: 'alert' }).props.children,
    '다시 시도해주세요.',
  );
  await act(async () => renderer?.unmount());
});

test('ActionMenu cannot be dismissed while disabled', async () => {
  assert.ok(actionMenuModule);
  const props = {
    accessibilityLabel: '메뉴',
    items: [{ key: 'logout', label: '로그아웃', onSelect() {} }],
    renderTrigger: ({ onPress }: { onPress: () => void }) =>
      createElement(PressableHost, { onPress, testID: 'trigger' }),
  };
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(createElement(actionMenuModule!.ActionMenu, props));
  });
  await act(async () => renderer.root.findByProps({ testID: 'trigger' }).props.onPress());
  await act(async () =>
    renderer.update(createElement(actionMenuModule!.ActionMenu, { ...props, disabled: true })),
  );

  const modal = renderer.root.findByType('Modal' as unknown as ElementType);
  await act(async () => modal.props.onRequestClose());
  await act(async () =>
    renderer.root.findByProps({ testID: 'action-menu-backdrop' }).props.onPress(),
  );
  await act(async () =>
    renderer.root.findByProps({ accessibilityViewIsModal: true }).props.onAccessibilityEscape(),
  );
  const handle = renderer.root.findByProps({ accessibilityLabel: '시트 닫기' }).parent;
  assert.ok(handle);
  assert.equal(handle.props.onMoveShouldSetResponder(null, { dx: 0, dy: 100 }), false);
  assert.equal(handle.props.onMoveShouldSetResponder(null, { dx: 0, dy: -100 }), false);
  await act(async () => handle.props.onResponderRelease(null, { dy: 100, vy: 1 }));
  assert.equal(modal.props.visible, true);

  await act(async () => renderer.unmount());
});

test('Native ActionMenu handle closes its sheet for assistive input', async () => {
  assert.ok(actionMenuModule);
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(
      createElement(actionMenuModule!.ActionMenu, {
        accessibilityLabel: '재게시 메뉴',
        items: [{ key: 'repost', label: '재게시하기', onSelect() {} }],
        renderTrigger: ({ onPress }: { onPress: () => void }) =>
          createElement(PressableHost, { onPress, testID: 'trigger' }),
      }),
    );
  });
  await act(async () => renderer.root.findByProps({ testID: 'trigger' }).props.onPress());
  const handle = renderer.root.findByProps({ accessibilityLabel: '시트 닫기' });
  assert.equal(handle.props.accessibilityState?.expanded, undefined);
  await act(async () => handle.props.onPress());
  assert.equal(renderer.root.findByType('Modal' as unknown as ElementType).props.visible, false);
  await act(async () => renderer.unmount());
});

test('Native ActionMenu handle closes its sheet after a downward drag', async () => {
  assert.ok(actionMenuModule);
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(
      createElement(actionMenuModule!.ActionMenu, {
        accessibilityLabel: '재게시 메뉴',
        items: [{ key: 'repost', label: '재게시하기', onSelect() {} }],
        renderTrigger: ({ onPress }: { onPress: () => void }) =>
          createElement(PressableHost, { onPress, testID: 'trigger' }),
      }),
    );
  });
  await act(async () => renderer.root.findByProps({ testID: 'trigger' }).props.onPress());
  const handle = renderer.root.findByProps({ accessibilityLabel: '시트 닫기' }).parent;
  assert.ok(handle);
  assert.equal(handle.props.onMoveShouldSetResponder(null, { dx: 0, dy: 100 }), true);
  await act(async () => handle.props.onResponderRelease(null, { dy: 100, vy: 1 }));
  assert.equal(renderer.root.findByType('Modal' as unknown as ElementType).props.visible, false);
  await act(async () => renderer.unmount());
});

test('Native ActionMenu stays open after an upward drag', async () => {
  assert.ok(actionMenuModule);
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(
      createElement(actionMenuModule!.ActionMenu, {
        accessibilityLabel: '재게시 메뉴',
        items: [{ key: 'repost', label: '재게시하기', onSelect() {} }],
        renderTrigger: ({ onPress }: { onPress: () => void }) =>
          createElement(PressableHost, { onPress, testID: 'trigger' }),
      }),
    );
  });
  await act(async () => renderer.root.findByProps({ testID: 'trigger' }).props.onPress());
  const handle = renderer.root.findByProps({ accessibilityLabel: '시트 닫기' }).parent;
  assert.ok(handle);
  assert.equal(handle.props.onMoveShouldSetResponder(null, { dx: 0, dy: -200 }), true);
  await act(async () => handle.props.onResponderMove(null, { dy: -200 }));
  await act(async () => handle.props.onResponderRelease(null, { dy: -200, vy: -1 }));
  assert.equal(renderer.root.findByType('Modal' as unknown as ElementType).props.visible, true);
  await act(async () => renderer.unmount());
});

test('Web ActionMenu stays mounted through exit motion before unmounting', async () => {
  assert.ok(actionMenuModule);
  platformOS = 'web';
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { addEventListener: () => undefined, removeEventListener: () => undefined },
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { addEventListener: () => undefined, removeEventListener: () => undefined },
  });
  const selected: string[] = [];
  const props = {
    accessibilityLabel: '메뉴',
    items: [{ key: 'open-modal', label: '확인 열기', onSelect: () => selected.push('selected') }],
    renderTrigger: ({ onPress }: { onPress: () => void }) =>
      createElement(PressableHost, { onPress, testID: 'trigger' }),
  };
  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(createElement(actionMenuModule!.ActionMenu, props));
  });

  await act(async () => renderer?.root.findByProps({ testID: 'trigger' }).props.onPress());
  const item = renderer?.root
    .findAllByType(PressableHost)
    .find((node) => (node.props.role ?? node.props.accessibilityRole) === 'menuitem');
  exitMounted = true;
  await act(async () => item?.props.onPress());
  assert.deepEqual(selected, ['selected']);
  const exitingMenu = renderer?.root.findByProps({ role: 'menu' });
  assert.equal(exitingMenu?.props['aria-hidden'], true);
  assert.equal(exitingMenu?.props.accessibilityElementsHidden, true);

  const nextProps = {
    ...props,
    items: [{ ...props.items[0]!, label: '더 길어진 다음 메뉴 항목' }],
  };
  await act(async () => renderer?.update(createElement(actionMenuModule!.ActionMenu, nextProps)));
  assert.equal(countRenderedText(renderer?.toJSON(), '확인 열기'), 1);
  assert.equal(countRenderedText(renderer?.toJSON(), '더 길어진 다음 메뉴 항목'), 0);

  exitMounted = false;
  await act(async () => renderer?.update(createElement(actionMenuModule!.ActionMenu, props)));
  assert.equal(renderer?.root.findAllByProps({ role: 'menu' }).length, 0);
  await act(async () => renderer?.update(createElement(actionMenuModule!.ActionMenu, nextProps)));
  await act(async () => renderer?.root.findByProps({ testID: 'trigger' }).props.onPress());
  assert.equal(countRenderedText(renderer?.toJSON(), '더 길어진 다음 메뉴 항목'), 1);
  await act(async () => renderer?.unmount());
  platformOS = 'ios';
});
