import assert from 'node:assert/strict';
import { before, beforeEach, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ElementType, ReactElement, ReactNode } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type * as IconButtonModule from './IconButton';
import type * as InteractionTargetModule from './interactionTarget';

type IconButtonProps = IconButtonModule.IconButtonProps;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const viewHost = 'View' as unknown as ElementType;
const animatedViewHost = 'AnimatedView' as unknown as ElementType;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

const mockPlatform: { OS: string } = { OS: 'web' };
let reducedMotion = false;
const theme = {
  actionPrimaryBase: 'primary-base',
  backgroundSurface: 'surface-bg',
  borderSubtle: 'border-subtle',
  borderDefault: 'border-default',
  stateFocusRing: 'focus-ring',
  stateHover: 'hover',
  statePressed: 'pressed',
  stateSelectedSurface: 'selected',
};
let pressState = { focused: false, hovered: false, pressed: false };
const timingCalls: Array<{
  active: boolean;
  duration: number;
  target: AnimatedColorMock;
}> = [];

class AnimatedColorMock {
  constructor(public value: string) {}
  setValue(value: string) {
    this.value = value;
  }
  stopAnimation(callback?: () => void) {
    callback?.();
  }
}

const PressableHost = ({
  children,
  ...props
}: {
  children?: ReactNode | ((state: typeof pressState) => ReactNode);
  [key: string]: unknown;
}) =>
  createElement(
    'Pressable',
    props,
    typeof children === 'function' ? children(pressState) : children,
  );

mockModule('react-native', {
  processColor: () => undefined,
  Animated: {
    Color: AnimatedColorMock,
    View: 'AnimatedView',
    timing: (
      _value: AnimatedColorMock,
      config: { duration: number; toValue: AnimatedColorMock },
    ) => {
      const timing = {
        active: false,
        duration: config.duration,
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
  Platform: mockPlatform,
  Pressable: PressableHost,
  StyleSheet: {
    absoluteFill: { bottom: 0, left: 0, position: 'absolute', right: 0, top: 0 },
    create: <T>(styles: T) => styles,
    flatten: (style: unknown) => flattenStyle(style),
  },
  View: 'View',
});
mockModule('@/theme/ThemeProvider', {
  useElevation: () => ({}),
  useReducedMotion: () => reducedMotion,
  useTheme: () => theme,
  useThemeMode: () => 'light',
});
mockModule('@/theme/tokens', {
  borderWidths: { 0: 0, 1: 1, 2: 2 },
  colors: { light: { fixedBlack: '#000000', fixedWhite: '#FFFFFF' } },
  motion: {
    duration: { fast: 120, instant: 0, standard: 200 },
    easing: { standard: 'standard-easing' },
    easingPoints: { standard: [0.17, 0.73, 0.14, 1] },
  },
  radius: { 0: 0, 4: 4, 8: 8, 12: 12, 16: 16, 20: 20, 24: 24, full: 999 },
  space: {},
});

let IconButton: typeof IconButtonModule.IconButton | undefined;
let getIconButtonGeometry: typeof IconButtonModule.getIconButtonGeometry | undefined;
let getIconButtonHitSlop: typeof IconButtonModule.getIconButtonHitSlop | undefined;
let getIconButtonOverlayGeometry: typeof IconButtonModule.getIconButtonOverlayGeometry | undefined;
let getInteractionTargetSize: typeof InteractionTargetModule.getInteractionTargetSize | undefined;

before(async () => {
  // 모듈 로드 시점의 ICON_BUTTON_TARGET_SIZE 계산이 ios 기준으로 돌도록 잠깐 바꿔 둔다.
  mockPlatform.OS = 'ios';
  try {
    const iconButtonModule = await import('./IconButton');
    IconButton = iconButtonModule.IconButton;
    getIconButtonGeometry = iconButtonModule.getIconButtonGeometry;
    getIconButtonHitSlop = iconButtonModule.getIconButtonHitSlop;
    getIconButtonOverlayGeometry = iconButtonModule.getIconButtonOverlayGeometry;
    ({ getInteractionTargetSize } = await import('./interactionTarget'));
  } finally {
    mockPlatform.OS = 'web';
  }
});

beforeEach(() => {
  mockPlatform.OS = 'web';
  pressState = { focused: false, hovered: false, pressed: false };
  reducedMotion = false;
  timingCalls.length = 0;
});

type VisualState = { focused?: boolean; hovered: boolean; pressed: boolean };

function renderVisual(button: ReactTestInstance, state: VisualState): ReactTestRenderer {
  assert.equal(typeof button.props.children, 'function');
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(button.props.children({ focused: false, ...state }) as ReactElement);
  });
  return renderer;
}

function updateVisual(renderer: ReactTestRenderer, button: ReactTestInstance, state: VisualState) {
  act(() => {
    renderer.update(button.props.children({ focused: false, ...state }) as ReactElement);
  });
}

function flattenStyle(style: unknown): Record<string, unknown> {
  if (!Array.isArray(style)) {
    return typeof style === 'object' && style !== null ? (style as Record<string, unknown>) : {};
  }

  return Object.assign({}, ...style.flat(Infinity).filter(Boolean));
}

function targetStyleOf(button: ReactTestInstance) {
  return flattenStyle(button.props.style);
}

function renderTree(props: IconButtonProps) {
  assert.ok(IconButton, 'IconButton component must exist');
  pressState = { focused: false, hovered: false, pressed: false };
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(createElement(IconButton!, props));
  });
  return {
    button: () => renderer.root.findByType(PressableHost),
    renderer,
  };
}

function renderIconButton(props: IconButtonProps): ReactTestInstance {
  return renderTree(props).button();
}

test('sets the minimum target for each platform', () => {
  assert.ok(getInteractionTargetSize, 'target size resolver must exist');
  assert.equal(getInteractionTargetSize('web'), 32);
  assert.equal(getInteractionTargetSize('ios'), 44);
  assert.equal(getInteractionTargetSize('android'), 48);
  assert.equal(getInteractionTargetSize('windows'), 48);
});

test('hit slop preserves the requested effective region from the rendered layout box', () => {
  assert.ok(getIconButtonHitSlop, 'hit slop resolver must exist');
  assert.equal(getIconButtonHitSlop(40, 48), 4);
  assert.equal(getIconButtonHitSlop(32, 48), 8);
  assert.equal(getIconButtonHitSlop(48, 44), 0);
});

test('overlay geometry preserves the visual inset while keeping the platform target in bounds', () => {
  assert.ok(getIconButtonOverlayGeometry, 'overlay geometry resolver must exist');
  assert.deepEqual(getIconButtonOverlayGeometry('web', 32, 4), {
    targetInset: 4,
    targetSize: 32,
    visualInset: 0,
  });
  assert.deepEqual(getIconButtonOverlayGeometry('ios', 32, 4), {
    targetInset: 0,
    targetSize: 44,
    visualInset: 4,
  });
  assert.deepEqual(getIconButtonOverlayGeometry('android', 32, 4), {
    targetInset: 0,
    targetSize: 48,
    visualInset: 4,
  });
});

test('geometry keeps the layout at the larger of size and target, with native hit slop filling the platform floor', () => {
  assert.ok(getIconButtonGeometry, 'geometry resolver must exist');
  assert.deepEqual(getIconButtonGeometry('web', 32, undefined), {
    layoutSize: 32,
    minimumHitSlop: 0,
  });
  assert.deepEqual(getIconButtonGeometry('web', 32, 48), { layoutSize: 48, minimumHitSlop: 0 });
  assert.deepEqual(getIconButtonGeometry('web', 44, undefined), {
    layoutSize: 44,
    minimumHitSlop: 0,
  });
  assert.deepEqual(getIconButtonGeometry('ios', 32, undefined), {
    layoutSize: 32,
    minimumHitSlop: 6,
  });
  assert.deepEqual(getIconButtonGeometry('ios', 44, 48), { layoutSize: 48, minimumHitSlop: 0 });
  assert.deepEqual(getIconButtonGeometry('android', 40, 36), { layoutSize: 40, minimumHitSlop: 4 });
});

test('default size is the platform interaction target on each platform', () => {
  for (const [platform, expected] of [
    ['web', 32],
    ['ios', 44],
    ['android', 48],
  ] as const) {
    mockPlatform.OS = platform;
    try {
      const { button, renderer } = renderTree({ accessibilityLabel: '닫기', children: '×' });
      const visual = flattenStyle(
        renderVisual(button(), { hovered: false, pressed: false }).root.findByType(viewHost).props
          .style,
      );

      assert.equal(targetStyleOf(button()).width, expected, platform);
      assert.equal(targetStyleOf(button()).height, expected, platform);
      assert.equal(visual.width, expected, platform);
      assert.equal(visual.height, expected, platform);
      assert.equal(button().props.hitSlop, undefined, platform);
      renderer.unmount();
    } finally {
      mockPlatform.OS = 'web';
    }
  }
});

test('a platform-sized visual on native keeps the target at the platform size without hit slop', () => {
  mockPlatform.OS = 'ios';
  try {
    const button = renderIconButton({
      accessibilityLabel: '닫기',
      children: '×',
      size: 'platform',
    });

    assert.equal(targetStyleOf(button).width, 44);
    assert.equal(button.props.hitSlop, undefined);
  } finally {
    mockPlatform.OS = 'web';
  }
});

test('a small visual on native fills the platform floor with hit slop, while the visual stays at its size', () => {
  mockPlatform.OS = 'ios';
  try {
    const button = renderIconButton({ accessibilityLabel: '닫기', children: '×', size: 32 });
    const visual = flattenStyle(
      renderVisual(button, { hovered: false, pressed: false }).root.findByType(viewHost).props
        .style,
    );

    assert.equal(targetStyleOf(button).width, 32);
    assert.deepEqual(button.props.hitSlop, { bottom: 6, left: 6, right: 6, top: 6 });
    assert.equal(visual.width, 32);
  } finally {
    mockPlatform.OS = 'web';
  }
});

test('Native style-only square preserves its layout and moves the platform deficit into hit slop', () => {
  for (const [platform, expectedHitSlop] of [
    ['ios', 2],
    ['android', 4],
  ] as const) {
    mockPlatform.OS = platform;
    try {
      const button = renderIconButton({
        accessibilityLabel: '미디어 추가',
        children: '+',
        size: 40,
        style: { height: 40, width: 40 },
      });
      const targetStyle = targetStyleOf(button);

      assert.equal(targetStyle.height, 40);
      assert.equal(targetStyle.width, 40);
      assert.equal(targetStyle.minHeight, 40);
      assert.equal(targetStyle.minWidth, 40);
      assert.deepEqual(button.props.hitSlop, {
        bottom: expectedHitSlop,
        left: expectedHitSlop,
        right: expectedHitSlop,
        top: expectedHitSlop,
      });
    } finally {
      mockPlatform.OS = 'web';
    }
  }
});

test('caller style cannot lower the Web interaction floor', () => {
  const button = renderIconButton({
    accessibilityLabel: '검색 지우기',
    children: '×',
    hitSlop: -4,
    size: 32,
    style: { height: 12, minHeight: 12, minWidth: 12, width: 12 },
  });
  const targetStyle = targetStyleOf(button);

  assert.equal(targetStyle.minHeight, 32);
  assert.equal(targetStyle.minWidth, 32);
  assert.equal(button.props.hitSlop, 0);
});

test('caller can preserve an interaction target larger than the size', () => {
  const button = renderIconButton({
    accessibilityLabel: '닫기',
    children: '×',
    size: 44,
    touchTarget: 48,
  });
  const targetStyle = targetStyleOf(button);

  assert.equal(targetStyle.minHeight, 48);
  assert.equal(targetStyle.minWidth, 48);
});

test('visual size remains independent from the accessible input target', () => {
  const button = renderIconButton({
    accessibilityLabel: '#공예 제거',
    children: '×',
    size: 32,
    style: { position: 'absolute' },
    touchTarget: 44,
  });
  const targetStyle = targetStyleOf(button);
  const visualRenderer = renderVisual(button, { hovered: false, pressed: false });
  const visual = visualRenderer.root.findByType(viewHost);

  assert.equal(targetStyle.minHeight, 44);
  assert.equal(targetStyle.minWidth, 44);
  assert.equal(targetStyle.position, 'absolute');
  assert.equal(targetStyle.backgroundColor, undefined);
  const visualStyle = flattenStyle(visual.props.style);
  assert.equal(visualStyle.height, 32);
  assert.equal(visualStyle.width, 32);
});

test('target without an explicit size keeps the platform visual size', () => {
  const button = renderIconButton({
    accessibilityLabel: '더보기',
    children: '…',
    touchTarget: 44,
  });
  const renderer = renderVisual(button, { hovered: false, pressed: false });
  const visualStyle = flattenStyle(renderer.root.findByType(viewHost).props.style);
  const feedbackStyle = flattenStyle(renderer.root.findByType(animatedViewHost).props.style);

  assert.equal(targetStyleOf(button).minWidth, 44);
  assert.equal(visualStyle.height, 32);
  assert.equal(visualStyle.width, 32);
  assert.equal(feedbackStyle.height, 32);
  assert.equal(feedbackStyle.width, 32);
});

test('exposes the accessible name and disabled, busy, and expanded states', () => {
  const button = renderIconButton({
    accessibilityLabel: '프로필 편집 닫기',
    accessibilityState: { busy: true, expanded: true },
    children: ({ pressed }) => (pressed ? '눌림' : '기본'),
    disabled: true,
    hitSlop: 4,
    size: 44,
  });
  const disabledStyle = targetStyleOf(button);
  const pressedVisual = renderVisual(button, { hovered: false, pressed: true });

  assert.equal(button.props.accessibilityLabel, '프로필 편집 닫기');
  assert.equal(button.props.accessibilityRole, 'button');
  assert.equal(button.props.disabled, true);
  assert.deepEqual(button.props.accessibilityState, { busy: true, disabled: true, expanded: true });
  assert.equal(button.props.hitSlop, 4);
  assert.equal(disabledStyle.opacity, 0.45);
  assert.match(JSON.stringify(pressedVisual.toJSON()), /눌림/);
});

test('a navigation adapter can preserve link semantics', () => {
  const link = renderIconButton({
    accessibilityLabel: '뒤로',
    accessibilityRole: 'link',
    children: '←',
  });

  assert.equal(link.props.accessibilityRole, 'link');
});

test('every IconButton is a circle across the visual, feedback, and Pressable element', () => {
  const button = renderIconButton({ accessibilityLabel: '닫기', children: '×', size: 44 });
  const renderer = renderVisual(button, { hovered: false, pressed: false });

  assert.equal(flattenStyle(renderer.root.findByType(viewHost).props.style).borderRadius, 999);
  assert.equal(
    flattenStyle(renderer.root.findByType(animatedViewHost).props.style).borderRadius,
    999,
  );
  assert.equal(targetStyleOf(button).borderRadius, 999);
});
test('default feedback owns a circular surface while preserving state and geometry', () => {
  const button = renderIconButton({
    accessibilityLabel: '닫기',
    children: '×',
    size: 44,
  });
  const surfaceStyle = (state: { hovered: boolean; pressed: boolean }) => {
    const renderer = renderVisual(button, state);
    return flattenStyle(renderer.root.findByType(animatedViewHost).props.style);
  };

  assert.equal(targetStyleOf(button).opacity, undefined);
  assert.equal(surfaceStyle({ hovered: false, pressed: false }).backgroundColor, 'transparent');
  assert.equal(surfaceStyle({ hovered: false, pressed: false }).borderRadius, 999);
  assert.equal(surfaceStyle({ hovered: false, pressed: false }).height, 44);
  assert.equal(surfaceStyle({ hovered: true, pressed: false }).backgroundColor, 'hover');
  assert.equal(surfaceStyle({ hovered: true, pressed: true }).backgroundColor, 'pressed');
  assert.equal(surfaceStyle({ hovered: false, pressed: true }).backgroundColor, 'pressed');

  const wrapper = renderVisual(button, { hovered: false, pressed: false }).root.findByType(
    viewHost,
  );
  assert.equal(flattenStyle(wrapper.props.style).height, 44);
  assert.equal(flattenStyle(wrapper.props.style).width, 44);
});

function focusEvent(focusVisible: boolean) {
  return {
    currentTarget: {
      matches: (selector: string) => focusVisible && selector === ':focus-visible',
    },
  } as never;
}

function visualStyleOf(button: ReactTestInstance, state: VisualState) {
  return flattenStyle(renderVisual(button, state).root.findByType(viewHost).props.style);
}

function surfaceStyleOf(button: ReactTestInstance, state: VisualState) {
  return flattenStyle(renderVisual(button, state).root.findByType(animatedViewHost).props.style);
}

function rerender(renderer: ReactTestRenderer, props: IconButtonProps) {
  act(() => {
    renderer.update(createElement(IconButton!, props));
  });
}

test('feedback retargets hover and pressed colors at 120ms', () => {
  const button = renderIconButton({ accessibilityLabel: '닫기', children: '×', size: 44 });
  const renderer = renderVisual(button, { hovered: false, pressed: false });

  updateVisual(renderer, button, { hovered: true, pressed: false });
  const hoverTiming = timingCalls.at(-1);
  assert.ok(hoverTiming);
  assert.equal(hoverTiming.duration, 120);
  assert.equal(hoverTiming.target.value, 'hover');
  assert.equal(hoverTiming.active, true);

  timingCalls.length = 0;
  updateVisual(renderer, button, { hovered: false, pressed: true });
  const pressedTiming = timingCalls.at(-1);
  assert.ok(pressedTiming);
  assert.equal(pressedTiming.duration, 120);
  assert.equal(pressedTiming.target.value, 'pressed');
  assert.equal(pressedTiming.active, true);

  timingCalls.length = 0;
  updateVisual(renderer, button, { hovered: true, pressed: false });
  const hoverReturnTiming = timingCalls.at(-1);
  assert.ok(hoverReturnTiming);
  assert.equal(hoverReturnTiming.duration, 120);
  assert.equal(hoverReturnTiming.target.value, 'hover');
  assert.equal(hoverReturnTiming.active, true);

  timingCalls.length = 0;
  updateVisual(renderer, button, { hovered: false, pressed: false });
  const finalIdleTiming = timingCalls.at(-1);
  assert.ok(finalIdleTiming);
  assert.equal(finalIdleTiming.duration, 120);
  assert.equal(finalIdleTiming.target.value, 'transparent');
  assert.equal(finalIdleTiming.active, true);
});

test('reduced motion stops pending feedback and commits the latest color immediately', () => {
  const button = renderIconButton({ accessibilityLabel: '닫기', children: '×', size: 44 });
  const renderer = renderVisual(button, { hovered: false, pressed: false });

  updateVisual(renderer, button, { hovered: true, pressed: false });
  const pendingTiming = timingCalls.at(-1);
  assert.ok(pendingTiming);
  reducedMotion = true;
  updateVisual(renderer, button, { hovered: false, pressed: true });

  assert.equal(timingCalls.length, 1);
  assert.equal(pendingTiming.active, false);
  assert.equal(
    flattenStyle(renderer.root.findByType(animatedViewHost).props.style).backgroundColor,
    'pressed',
  );
});

test('disabled feedback keeps the common opacity and hides the surface', () => {
  const button = renderIconButton({
    accessibilityLabel: '닫기',
    children: '×',
    disabled: true,
    size: 44,
  });

  assert.equal(targetStyleOf(button).opacity, 0.45);
  assert.equal(
    surfaceStyleOf(button, { hovered: true, pressed: true }).backgroundColor,
    'transparent',
  );
});

test('inverse feedback uses the media contrast while reduced motion is instant', () => {
  const button = renderIconButton({
    accessibilityLabel: '이미지 뷰어 닫기',
    children: '×',
    size: 48,
    tone: 'inverse',
  });

  assert.equal(
    surfaceStyleOf(button, { hovered: true, pressed: false }).backgroundColor,
    'rgba(255, 255, 255, 0.16)',
  );
  assert.equal(
    surfaceStyleOf(button, { hovered: true, pressed: true }).backgroundColor,
    'rgba(255, 255, 255, 0.24)',
  );

  reducedMotion = true;
  const reducedButton = renderIconButton({
    accessibilityLabel: '이미지 뷰어 닫기',
    children: '×',
    size: 48,
    tone: 'inverse',
  });
  assert.equal(
    surfaceStyleOf(reducedButton, { hovered: false, pressed: false }).backgroundColor,
    'transparent',
  );
});

test('Native pressed feedback is immediate and preserves the platform target', () => {
  mockPlatform.OS = 'ios';
  try {
    const button = renderIconButton({
      accessibilityLabel: '반응한 프로필 보기',
      children: '…',
      size: 44,
    });
    const surfaceStyle = surfaceStyleOf(button, { hovered: false, pressed: true });
    const targetStyle = targetStyleOf(button);

    assert.equal(surfaceStyle.backgroundColor, 'pressed');
    assert.equal(surfaceStyle.borderRadius, 999);
    assert.equal(surfaceStyle.transitionDuration, undefined);
    assert.equal(targetStyle.height, 44);
    assert.equal(targetStyle.width, 44);
  } finally {
    mockPlatform.OS = 'web';
  }
});

test('default target has a bounded square size in a stretching parent', () => {
  const button = renderIconButton({ accessibilityLabel: 'More', children: '+', size: 32 });
  const style = targetStyleOf(button);

  assert.equal(style.width, 32);
  assert.equal(style.height, 32);
});

test('inverse tone draws a white media ring on focus and no Web drop shadow on the visual', () => {
  const button = renderIconButton({
    accessibilityLabel: '이미지 뷰어 닫기',
    children: '×',
    focusRing: 'outset',
    size: 48,
    tone: 'inverse',
  });
  const visual = visualStyleOf(button, { focused: true, hovered: false, pressed: false });

  assert.equal(visual.outlineColor, '#FFFFFF');
  assert.equal(visual.outlineOffset, -2);
  assert.equal(visual.outlineStyle, 'solid');
  assert.equal(visual.outlineWidth, 2);
  assert.equal(visual.filter, undefined);
});

test('inverse tone ignores focusRing and draws no ring without focus', () => {
  const button = renderIconButton({
    accessibilityLabel: '이미지 뷰어 닫기',
    children: '×',
    focusRing: 'outset',
    size: 48,
    tone: 'inverse',
  });

  assert.equal(
    visualStyleOf(button, { focused: false, hovered: false, pressed: false }).outlineStyle,
    undefined,
  );
  assert.equal(targetStyleOf(button).outlineWidth, undefined);
});

test('overlay tone adds the Web drop shadow and the media ring only on web', () => {
  const webButton = renderIconButton({
    accessibilityLabel: '사진 위 메뉴',
    children: '…',
    size: 32,
    tone: 'overlay',
  });
  const webVisual = visualStyleOf(webButton, { focused: true, hovered: false, pressed: false });

  assert.equal(webVisual.filter, 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.9))');
  assert.equal(webVisual.outlineColor, '#FFFFFF');
  assert.equal(webVisual.outlineOffset, -2);

  mockPlatform.OS = 'ios';
  try {
    const nativeButton = renderIconButton({
      accessibilityLabel: '사진 위 메뉴',
      children: '…',
      size: 32,
      tone: 'overlay',
    });
    const nativeVisual = visualStyleOf(nativeButton, {
      focused: true,
      hovered: false,
      pressed: false,
    });

    assert.equal(nativeVisual.filter, undefined);
    assert.equal(nativeVisual.outlineStyle, undefined);
  } finally {
    mockPlatform.OS = 'web';
  }
});

test('scrim tone paints a black circle with light feedback and no drop shadow', () => {
  const button = renderIconButton({
    accessibilityLabel: '사진 제거',
    children: '×',
    size: 32,
    tone: 'scrim',
  });
  const visual = visualStyleOf(button, { hovered: true, pressed: false });

  assert.equal(visual.backgroundColor, '#000000');
  assert.equal(visual.borderRadius, 999);
  assert.equal(visual.filter, undefined);
  assert.equal(
    surfaceStyleOf(button, { hovered: true, pressed: false }).backgroundColor,
    'rgba(255, 255, 255, 0.16)',
  );
});

test('scrim tone follows the outset focus ring rules', () => {
  const { button, renderer } = renderTree({
    accessibilityLabel: '사진 제거',
    children: '×',
    focusRing: 'outset',
    size: 32,
    tone: 'scrim',
  });
  act(() => {
    button().props.onFocus(focusEvent(true));
  });

  const visual = visualStyleOf(button(), { hovered: false, pressed: false });
  assert.equal(visual.backgroundColor, '#000000');
  assert.equal(visual.outlineColor, 'focus-ring');
  assert.equal(visual.outlineOffset, 2);
  renderer.unmount();
});

test('default focus ring uses the browser outline and leaves the Pressable outline alone', () => {
  const { button, renderer } = renderTree({
    accessibilityLabel: '더보기',
    children: '…',
    size: 40,
  });
  act(() => {
    button().props.onFocus(focusEvent(true));
  });

  assert.equal(visualStyleOf(button(), { hovered: false, pressed: false }).outlineStyle, undefined);
  assert.equal(targetStyleOf(button()).outlineWidth, undefined);
  renderer.unmount();
});

test('outset focus ring draws on the visual at offset 2 only for focus-visible focus', () => {
  const { button, renderer } = renderTree({
    accessibilityLabel: '더보기',
    children: '…',
    focusRing: 'outset',
    size: 40,
  });
  act(() => {
    button().props.onFocus(focusEvent(true));
  });

  const focused = visualStyleOf(button(), { hovered: false, pressed: false });
  assert.equal(focused.outlineColor, 'focus-ring');
  assert.equal(focused.outlineOffset, 2);
  assert.equal(focused.outlineWidth, 2);
  assert.equal(focused.outlineStyle, 'solid');
  assert.equal(targetStyleOf(button()).outlineWidth, 0);
  assert.equal(targetStyleOf(button()).outlineStyle, 'none');

  act(() => {
    button().props.onBlur(focusEvent(false));
  });
  assert.equal(visualStyleOf(button(), { hovered: false, pressed: false }).outlineStyle, undefined);

  act(() => {
    button().props.onFocus(focusEvent(false));
  });
  assert.equal(visualStyleOf(button(), { hovered: false, pressed: false }).outlineStyle, undefined);
  renderer.unmount();
});

test('none focus ring draws no ring and suppresses the browser outline', () => {
  const { button, renderer } = renderTree({
    accessibilityLabel: '더보기',
    children: '…',
    focusRing: 'none',
    size: 40,
  });
  act(() => {
    button().props.onFocus(focusEvent(true));
  });

  assert.equal(visualStyleOf(button(), { hovered: false, pressed: false }).outlineStyle, undefined);
  assert.equal(targetStyleOf(button()).outlineWidth, 0);
  assert.equal(targetStyleOf(button()).outlineStyle, 'none');
  renderer.unmount();
});

test('focus handlers chain the caller callbacks', () => {
  const calls: string[] = [];
  const { button, renderer } = renderTree({
    accessibilityLabel: '더보기',
    children: '…',
    focusRing: 'outset',
    onBlur: () => calls.push('blur'),
    onFocus: () => calls.push('focus'),
    size: 40,
  });
  act(() => {
    button().props.onFocus(focusEvent(true));
  });
  act(() => {
    button().props.onBlur(focusEvent(false));
  });

  assert.deepEqual(calls, ['focus', 'blur']);
  renderer.unmount();
});

test('disabling clears a focus-visible ring that would otherwise return on re-enable', () => {
  const props: IconButtonProps = {
    accessibilityLabel: '더보기',
    children: '…',
    focusRing: 'outset',
    size: 40,
  };
  const { button, renderer } = renderTree(props);
  act(() => {
    button().props.onFocus(focusEvent(true));
  });
  assert.equal(visualStyleOf(button(), { hovered: false, pressed: false }).outlineStyle, 'solid');

  rerender(renderer, { ...props, disabled: true });
  rerender(renderer, { ...props, disabled: false });

  assert.equal(visualStyleOf(button(), { hovered: false, pressed: false }).outlineStyle, undefined);
  renderer.unmount();
});

test('native platforms ignore focusRing and never draw the outset ring', () => {
  mockPlatform.OS = 'ios';
  try {
    const { button, renderer } = renderTree({
      accessibilityLabel: '더보기',
      children: '…',
      focusRing: 'outset',
      size: 44,
    });
    act(() => {
      button().props.onFocus(focusEvent(true));
    });

    assert.equal(
      visualStyleOf(button(), { hovered: false, pressed: false }).outlineStyle,
      undefined,
    );
    assert.equal(targetStyleOf(button()).outlineWidth, undefined);
    renderer.unmount();
  } finally {
    mockPlatform.OS = 'web';
  }
});

test('background and border use Surface values and paint the visual box inside its size', () => {
  const button = renderIconButton({
    accessibilityLabel: '더보기',
    background: 'surface',
    border: 'subtle',
    children: '…',
    size: 32,
  });
  const visual = visualStyleOf(button, { hovered: false, pressed: false });
  const target = targetStyleOf(button);

  assert.equal(visual.backgroundColor, 'surface-bg');
  assert.equal(visual.borderColor, 'border-subtle');
  assert.equal(visual.borderWidth, 1);
  assert.equal(visual.width, 32);
  assert.equal(visual.height, 32);
  assert.equal(target.backgroundColor, undefined);
  assert.equal(target.borderWidth, undefined);
});

test('without background and border the visual box is unpainted, and border none draws nothing', () => {
  const plain = visualStyleOf(renderIconButton({ accessibilityLabel: '닫기', children: '×' }), {
    hovered: false,
    pressed: false,
  });
  const none = visualStyleOf(
    renderIconButton({ accessibilityLabel: '닫기', border: 'none', children: '×' }),
    { hovered: false, pressed: false },
  );

  for (const visual of [plain, none]) {
    assert.equal(visual.backgroundColor, undefined);
    assert.equal(visual.borderWidth, undefined);
  }
});
