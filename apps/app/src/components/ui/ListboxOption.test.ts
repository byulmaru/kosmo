import assert from 'node:assert/strict';
import { before, beforeEach, mock, test } from 'node:test';
import { createElement, forwardRef } from 'react';
import { act, create } from 'react-test-renderer';
import type { ElementType, ReactNode } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type * as ListboxOptionModule from './ListboxOption';
import type * as MenuItemModule from './MenuItem';

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type PressableProps = {
  accessibilityLabel?: string;
  children?: ReactNode | ((state: { hovered: boolean; pressed: boolean }) => ReactNode);
  style?: unknown;
};

const PressableHost = forwardRef<unknown, PressableProps>(function PressableMock(props, ref) {
  const { children, ...rest } = props;
  const state = { hovered: false, pressed: false };
  return createElement(
    'Pressable',
    { ...rest, ref },
    typeof children === 'function' ? children(state) : children,
  );
});
const TextHost = 'Text' as unknown as ElementType;
const ViewHost = 'View' as unknown as ElementType;

class AnimatedColorMock {
  constructor(public value: string) {}

  setValue(value: string) {
    this.value = value;
  }

  stopAnimation(callback?: () => void) {
    callback?.();
  }
}

let platformOS: 'android' | 'ios' | 'web' = 'web';
let reducedMotion = false;
const timingCalls: Array<{
  active: boolean;
  duration: number;
  handle: AnimatedColorMock;
  target: unknown;
}> = [];

mockModule('react-native', {
  processColor: () => undefined,
  Animated: {
    Color: AnimatedColorMock,
    View: ViewHost,
    timing: (value: unknown, config: { duration: number; toValue: unknown }) => {
      const timing = {
        active: false,
        duration: config.duration,
        handle: value as AnimatedColorMock,
        target: config.toValue,
      };
      timingCalls.push(timing);
      return {
        start: () => {
          timing.active = true;
        },
        stop: () => {
          timing.active = false;
        },
      };
    },
  },
  Easing: { bezier: () => () => 0 },
  Platform: {
    get OS() {
      return platformOS;
    },
  },
  Pressable: PressableHost,
  StyleSheet: {
    absoluteFill: { bottom: 0, left: 0, position: 'absolute', right: 0, top: 0 },
    create: <T>(styles: T) => styles,
    flatten: (style: unknown) => flattenStyle(style),
  },
  Text: TextHost,
  View: ViewHost,
});
const theme = {
  foregroundPrimary: 'primary',
  foregroundSecondary: 'secondary',
  stateDisabledForeground: 'disabled-foreground',
  stateDisabledSurface: 'disabled-surface',
  stateFocusRing: 'focus-ring',
  stateHover: 'hover',
  statePressed: 'pressed',
  stateSelectedBorder: 'selected-border',
  stateSelectedSurface: 'selected-surface',
};

mockModule('@/theme/ThemeProvider', {
  useReducedMotion: () => reducedMotion,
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
  layoutRecipes: {
    labelSupportStack: {},
    listRow: {},
  },
  radius: { 0: 0, 12: 12 },
  space: { 4: 4, 12: 12, 16: 16, 48: 48 },
  textStyles: {
    uiCopyM: { fontSize: 14, lineHeight: 20 },
    uiLabelL: { fontSize: 16, lineHeight: 24 },
  },
});

let listboxOptionModule: typeof ListboxOptionModule | undefined;
let menuItemModule: typeof MenuItemModule | undefined;

before(async () => {
  listboxOptionModule = await import('./ListboxOption');
  menuItemModule = await import('./MenuItem');
});

beforeEach(() => {
  platformOS = 'web';
  reducedMotion = false;
  timingCalls.length = 0;
});

function renderOption({
  active = true,
  description = '설명',
  disabled = false,
  label = '항목',
  nativeID,
  onSelect = () => undefined,
  selected = true,
  style,
}: Partial<ListboxOptionModule.ListboxOptionProps> = {}) {
  assert.ok(listboxOptionModule);
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(
      createElement(listboxOptionModule!.ListboxOption, {
        active,
        description,
        disabled,
        label,
        nativeID,
        onSelect,
        selected,
        style,
      }),
    );
  });
  assert.ok(renderer);
  return renderer;
}

function optionNode(renderer: ReactTestRenderer) {
  return renderer.root.findByType(PressableHost);
}

function flattenStyle(style: unknown): Record<string, unknown> {
  return Object.assign(
    {},
    ...(Array.isArray(style) ? style.flat(Infinity).filter(Boolean) : [style]),
  );
}

// 텍스트는 Text 래퍼가 중첩 경계를 넣으므로 직계 children이 아니라 하위 노드를 모아 읽는다.
function textOf(node: ReactTestInstance): string {
  return node.children.map((child) => (typeof child === 'string' ? child : textOf(child))).join('');
}

function feedbackStyle(renderer: ReactTestRenderer) {
  const feedback = renderer.root
    .findAllByType(ViewHost)
    .find((node) => node.props.pointerEvents === 'none');
  assert.ok(feedback);
  return flattenStyle(feedback.props.style);
}

test('ListboxOption exposes selected option semantics and selects on press', () => {
  let selected = 0;
  const renderer = renderOption({ onSelect: () => selected++ });
  const option = optionNode(renderer);

  assert.equal(option.props.accessibilityRole, undefined);
  assert.deepEqual(option.props.accessibilityState, { disabled: false, selected: true });
  assert.equal(option.props.role, 'option');
  assert.equal(option.props['aria-selected'], true);
  assert.equal(option.props['aria-disabled'], false);
  assert.equal(option.props.tabIndex, -1);
  assert.equal(option.props.accessibilityLabel, '항목: 설명');
  const root = flattenStyle(option.props.style);
  assert.equal(root.minHeight, 48);
  assert.equal(root.borderWidth, 1);
  assert.equal(root.paddingHorizontal, 11);
  assert.equal(root.paddingVertical, 11);
  assert.equal(root.borderRadius, 12);
  assert.equal(
    renderer.root.findAllByType(TextHost).some((node) => textOf(node) === '항목'),
    true,
  );
  assert.equal(
    renderer.root.findAllByType(TextHost).some((node) => textOf(node) === '설명'),
    true,
  );

  act(() => option.props.onPress());
  assert.equal(selected, 1);
});

test('ListboxOption takes corners from the radius prop and layout from style only', () => {
  const renderer = renderOption({ style: { width: '80%' } });
  const root = flattenStyle(optionNode(renderer).props.style);

  assert.equal(root.width, '80%');
  assert.equal(root.borderRadius, 12);
  assert.equal(feedbackStyle(renderer).borderRadius, 12);
});

test('ListboxOption uses supported native button semantics without Web option props', () => {
  for (const platform of ['android', 'ios'] as const) {
    platformOS = platform;
    for (const disabled of [false, true]) {
      let selected = 0;
      const renderer = renderOption({ disabled, onSelect: () => selected++ });
      const option = optionNode(renderer);

      assert.equal(option.props.accessibilityRole, 'button');
      assert.deepEqual(option.props.accessibilityState, { disabled, selected: true });
      assert.equal(option.props.role, undefined);
      assert.equal(option.props['aria-selected'], undefined);
      assert.equal(option.props.tabIndex, undefined);
      act(() => option.props.onPress());
      assert.equal(selected, disabled ? 0 : 1);
      act(() => renderer.unmount());
    }
  }
});

test('ListboxOption stops Web selection feedback when reduced motion is enabled', () => {
  const hoverRenderer = renderOption({ active: true, selected: false });
  const hoverLayer = hoverRenderer.root
    .findAllByType(ViewHost)
    .find((node) => node.props.pointerEvents === 'none');
  assert.ok(hoverLayer);
  assert.equal(flattenStyle(hoverLayer.props.style).backgroundColor, 'hover');

  const renderer = renderOption({ active: false, selected: false });
  const updateSelected = () =>
    act(() =>
      renderer.update(
        createElement(listboxOptionModule!.ListboxOption, {
          active: false,
          description: '설명',
          disabled: false,
          label: '항목',
          onSelect: () => undefined,
          selected: true,
        }),
      ),
    );
  updateSelected();

  const transitioningStyle = feedbackStyle(renderer);
  const backgroundHandle = transitioningStyle.backgroundColor;
  const borderHandle = transitioningStyle.borderColor;
  assert.ok(backgroundHandle instanceof AnimatedColorMock);
  assert.ok(borderHandle instanceof AnimatedColorMock);

  const backgroundTiming = timingCalls.find(({ handle }) => handle === backgroundHandle);
  assert.ok(backgroundTiming);
  assert.equal(backgroundTiming.duration, 200);
  assert.ok(backgroundTiming.target instanceof AnimatedColorMock);
  assert.equal(backgroundTiming.target.value, 'selected-surface');
  assert.equal(backgroundTiming.active, true);

  const borderTiming = timingCalls.find(({ handle }) => handle === borderHandle);
  assert.ok(borderTiming);
  assert.equal(borderTiming.duration, 200);
  assert.ok(borderTiming.target instanceof AnimatedColorMock);
  assert.equal(borderTiming.target.value, 'selected-border');
  assert.equal(borderTiming.active, true);

  reducedMotion = true;
  updateSelected();

  for (const timing of [backgroundTiming, borderTiming]) {
    assert.equal(timing.active, false);
  }

  const reducedStyle = feedbackStyle(renderer);
  assert.equal(reducedStyle.backgroundColor, 'selected-surface');
  assert.equal(reducedStyle.borderColor, 'selected-border');

  platformOS = 'ios';
  const nativeRenderer = renderOption({ selected: true });
  const nativeLayer = nativeRenderer.root
    .findAllByType(ViewHost)
    .find((node) => node.props.pointerEvents === 'none');
  assert.ok(nativeLayer);
  assert.equal(flattenStyle(nativeLayer.props.style).backgroundColor, 'selected-surface');
});

test('ListboxOption transitions selection under a stable active state for 200ms', () => {
  const renderer = renderOption({ active: true, selected: false });
  const updateSelected = (selected: boolean) =>
    act(() =>
      renderer.update(
        createElement(listboxOptionModule!.ListboxOption, {
          active: true,
          description: '설명',
          label: '항목',
          onSelect: () => undefined,
          selected,
        }),
      ),
    );

  for (const [selected, target] of [
    [true, 'selected-surface'],
    [false, 'hover'],
  ] as const) {
    const previousTimingCount = timingCalls.length;
    updateSelected(selected);

    assert.equal(optionNode(renderer).props['aria-selected'], selected);
    const backgroundHandle = feedbackStyle(renderer).backgroundColor;
    assert.ok(backgroundHandle instanceof AnimatedColorMock);

    const timing = timingCalls
      .slice(previousTimingCount)
      .find((call) => call.handle === backgroundHandle);
    assert.ok(timing);
    assert.equal(timing.duration, 200);
    assert.ok(timing.target instanceof AnimatedColorMock);
    assert.equal(timing.target.value, target);
    assert.equal(timing.active, true);
  }
});

test('Listbox selection keeps its 200ms color transition while focus makes only the border instant', () => {
  const renderer = renderOption({ active: false, selected: false });
  const option = optionNode(renderer);

  act(() => {
    option.props.onFocus({ currentTarget: { matches: () => true } });
  });
  timingCalls.length = 0;

  act(() => {
    renderer.update(
      createElement(listboxOptionModule!.ListboxOption, {
        active: false,
        description: '설명',
        disabled: false,
        label: '항목',
        onSelect: () => undefined,
        selected: true,
      }),
    );
  });

  assert.equal(
    timingCalls.some(({ duration }) => duration === 200),
    true,
  );
  const focusedRoot = flattenStyle(optionNode(renderer).props.style);
  assert.equal(focusedRoot.outlineWidth, 2);
  assert.equal(focusedRoot.outlineColor, 'focus-ring');
});

test('disabled ListboxOption exposes disabled semantics and ignores selection', () => {
  let selected = 0;
  const renderer = renderOption({ disabled: true, onSelect: () => selected++ });
  const option = optionNode(renderer);

  assert.deepEqual(option.props.accessibilityState, { disabled: true, selected: true });
  assert.equal(option.props['aria-disabled'], true);
  assert.equal(option.props.tabIndex, -1);
  act(() => option.props.onPress());
  assert.equal(selected, 0);
});

test('ListboxOption exposes an optional id for combobox active descendant semantics', () => {
  const renderer = renderOption({ nativeID: 'settings-option-1' });

  assert.equal(optionNode(renderer).props.nativeID, 'settings-option-1');
});

test('MenuItem announces an explicit aria-selected independently of the selected prop', () => {
  assert.ok(menuItemModule);
  const render = (extra: Record<string, unknown>) => {
    let renderer: ReactTestRenderer | undefined;
    act(() => {
      renderer = create(
        createElement(menuItemModule!.MenuItem, {
          highlighted: true,
          role: 'option',
          selected: false,
          title: '항목',
          ...extra,
        }),
      );
    });
    assert.ok(renderer);
    return renderer;
  };

  const active = render({ 'aria-selected': true });
  assert.equal(optionNode(active).props['aria-selected'], true);
  assert.equal(optionNode(active).props.accessibilityState.selected, true);

  const inactive = render({});
  assert.equal(optionNode(inactive).props['aria-selected'], false);
  assert.equal(optionNode(inactive).props.accessibilityState.selected, false);
});

test('MenuItem truncates title and description to one line only when truncate is set', () => {
  assert.ok(menuItemModule);
  const render = (extra: Record<string, unknown>) => {
    let renderer: ReactTestRenderer | undefined;
    act(() => {
      renderer = create(
        createElement(menuItemModule!.MenuItem, {
          description: '@alice · remote.example',
          onPress: () => undefined,
          role: 'option',
          title: '앨리스',
          ...extra,
        }),
      );
    });
    assert.ok(renderer);
    return renderer;
  };
  const textNode = (renderer: ReactTestRenderer, text: string) => {
    const node = renderer.root.findAllByType(TextHost).find((host) => textOf(host) === text);
    assert.ok(node, `"${text}" 텍스트 노드가 없다`);
    return node;
  };

  const truncated = render({ truncate: true });
  assert.equal(textNode(truncated, '앨리스').props.numberOfLines, 1);
  assert.equal(textNode(truncated, '@alice · remote.example').props.numberOfLines, 1);
  assert.equal(optionNode(truncated).props.truncate, undefined);

  const plain = render({});
  assert.equal(textNode(plain, '앨리스').props.numberOfLines, undefined);
  assert.equal(textNode(plain, '@alice · remote.example').props.numberOfLines, undefined);
});
