import assert from 'node:assert/strict';
import { before, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ElementType, ReactElement, ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const animatedViewHost = 'AnimatedView' as unknown as ElementType;
const activityIndicatorHost = 'ActivityIndicator' as unknown as ElementType;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

const theme = {
  actionPrimaryBase: 'primary-base',
  actionPrimaryHover: 'primary-hover',
  actionPrimaryOnBase: 'primary-on-base',
  actionPrimaryPressed: 'primary-pressed',
  actionSecondaryBase: 'secondary-base',
  actionSecondaryBorder: 'secondary-border',
  actionSecondaryHover: 'secondary-hover',
  actionSecondaryOnBase: 'secondary-on-base',
  actionSecondaryPressed: 'secondary-pressed',
  feedbackDangerBase: 'danger-base',
  feedbackDangerOnBase: 'danger-on-base',
  stateDisabledForeground: 'disabled-foreground',
  stateDisabledSurface: 'disabled-surface',
  stateFocusRing: 'focus-ring',
};

const platform = { OS: 'web' };
let reducedMotion = false;
const ActivityIndicatorHost = activityIndicatorHost;
const TextHost = 'Text' as unknown as ElementType;
let pressState = { hovered: false, pressed: false };
const timingCalls: {
  duration?: number;
  toValue: unknown;
}[] = [];

class AnimatedColorMock {
  constructor(public value: string) {}

  setValue(value: string) {
    this.value = value;
  }

  stopAnimation(callback?: () => void) {
    callback?.();
  }
}

class AnimatedValueMock {
  constructor(public value: number) {}

  setValue(value: number) {
    this.value = value;
  }

  stopAnimation() {}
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
  ActivityIndicator: 'ActivityIndicator',
  Animated: {
    Color: AnimatedColorMock,
    Value: AnimatedValueMock,
    View: 'AnimatedView',
    timing: (
      value: { setValue: (next: unknown) => void },
      config: { duration?: number; toValue: unknown },
    ) => {
      timingCalls.push(config);
      return {
        start: () =>
          value.setValue(
            config.toValue instanceof AnimatedColorMock ? config.toValue.value : config.toValue,
          ),
        stop: () => undefined,
      };
    },
  },
  Easing: { bezier: () => () => 0 },
  Platform: platform,
  Pressable: PressableHost,
  StyleSheet: {
    absoluteFill: { bottom: 0, left: 0, position: 'absolute', right: 0, top: 0 },
    create: <T>(styles: T) => styles,
    flatten: flattenStyle,
  },
  Text: 'Text',
  View: 'View',
});
mockModule('@/theme/ThemeProvider', {
  useReducedMotion: () => reducedMotion,
  useTheme: () => theme,
  useThemeMode: () => 'light',
});
mockModule('@/theme/tokens', {
  borderWidths: { 0: 0, 1: 1, 2: 2 },
  motion: {
    duration: { fast: 120, instant: 0, standard: 200 },
    easing: { standard: 'standard-easing' },
    easingPoints: { standard: [0.17, 0.73, 0.14, 1] },
  },
  radii: { sm: 8 },
  radius: { 8: 8 },
  space: { 4: 4, 8: 8, 12: 12, 16: 16, 48: 48 },
  spacing: { sm: 8, lg: 16 },
  textStyles: {
    uiLabelL: { fontSize: 16, lineHeight: 24 },
    uiLabelM: { fontSize: 14, lineHeight: 20 },
    uiLabelS: { fontSize: 12, lineHeight: 16 },
  },
  typography: { sm: { fontSize: 14, lineHeight: 20 } },
});

type TestElement = ReactElement<{
  accessibilityState?: { busy?: boolean; disabled?: boolean };
  children?: ReactNode;
  style?: unknown;
}>;
type ButtonComponent = (props: {
  accessibilityLabel?: string;
  children: ReactNode;
  disabled?: boolean;
  loading?: boolean;
  loadingText?: string;
  size?: 'compact' | 'default' | 'large';
  style?: { minHeight: number } | (() => { minHeight: number });
  tone?: 'danger' | 'primary' | 'secondary';
}) => TestElement;

let Button: ButtonComponent | undefined;

before(async () => {
  Button = (await import('./Button')).Button as ButtonComponent;
});

function flattenStyle(style: unknown): Record<string, unknown> {
  return Object.assign(
    {},
    ...(Array.isArray(style) ? style.flat(Infinity).filter(Boolean) : [style]),
  );
}

function render(
  tone: 'danger' | 'primary' | 'secondary' = 'primary',
  disabled = false,
  size: 'compact' | 'default' | 'large' = 'default',
  style?: { minHeight: number } | (() => { minHeight: number }),
  state = { hovered: false, pressed: false },
) {
  assert.ok(Button);
  const element = () => createElement(Button!, { children: tone, disabled, size, style, tone });
  pressState = state;
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(element());
  });
  const button = renderer.root.findByType(PressableHost);
  const rootStyle = button.props.style as (state: {
    focused?: boolean;
    hovered?: boolean;
    pressed: boolean;
  }) => unknown;
  const feedbackStyle = (nextState: typeof pressState) => {
    pressState = nextState;
    let visualRenderer!: ReactTestRenderer;
    act(() => {
      visualRenderer = create(element());
    });
    const feedback = visualRenderer.root
      .findAllByType(animatedViewHost)
      .find((node) => flattenStyle(node.props.style).backgroundColor !== undefined);
    assert.ok(feedback);
    return {
      ...flattenStyle(visualRenderer.root.findAllByType(animatedViewHost)[0]?.props.style),
      ...flattenStyle(feedback.props.style),
    };
  };
  const visualStyle = (nextState: typeof pressState) => ({
    ...flattenStyle(rootStyle(nextState)),
    ...feedbackStyle(nextState),
  });
  return {
    props: button.props,
    hovered: visualStyle({ hovered: true, pressed: false }),
    focused: flattenStyle(rootStyle({ focused: true, pressed: false })),
    resting: visualStyle({ hovered: false, pressed: false }),
    pressed: visualStyle({ hovered: false, pressed: true }),
  };
}

test('Button consumes semantic foreground pairs and state tokens', () => {
  const primary = render();
  assert.equal(primary.resting.backgroundColor, 'primary-base');
  assert.equal(primary.hovered.backgroundColor, 'primary-hover');
  assert.equal(primary.pressed.backgroundColor, 'primary-pressed');

  const secondary = render('secondary');
  assert.equal(secondary.resting.backgroundColor, 'secondary-base');
  assert.equal(secondary.resting.borderColor, 'secondary-border');
  assert.equal(secondary.hovered.backgroundColor, 'secondary-hover');
  assert.equal(secondary.pressed.backgroundColor, 'secondary-pressed');

  const danger = render('danger');
  assert.equal(danger.resting.backgroundColor, 'danger-base');
});

test('loading Button exposes shared busy and disabled accessibility state', () => {
  assert.ok(Button);
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      createElement(Button!, {
        accessibilityLabel: '업로드',
        children: '저장',
        loading: true,
      }),
    );
  });
  const button = renderer.root.findByType(PressableHost);
  const indicator = renderer.root.findByType(activityIndicatorHost);
  assert.deepEqual(button.props.accessibilityState, { busy: true, disabled: true });
  assert.equal(indicator.props.color, 'primary-on-base');
  assert.equal(indicator.props.accessibilityLabel, '업로드 처리 중');
});

function mountLoadingButton(props: { accessibilityLabel?: string; loadingText?: string }) {
  const LoadingButton = Button;
  assert.ok(LoadingButton);
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(LoadingButton, { children: '저장', loading: true, ...props }));
  });
  assert.ok(renderer);
  return renderer;
}

test('reduced-motion Button does not turn a long accessible name into visible copy', () => {
  reducedMotion = true;
  const label = '첨부된 모든 이미지를 안전하게 처리하고 게시 작업을 진행하는 중';
  const renderer = mountLoadingButton({ accessibilityLabel: label });
  try {
    assert.equal(renderer.root.findAllByType(ActivityIndicatorHost).length, 0);
    const visibleText = renderer.root.findAllByType(TextHost);
    assert.deepEqual(
      visibleText.map((node) => node.children.join('')),
      ['···'],
    );
    assert.equal(visibleText[0]?.props.accessibilityLabel, `${label} 처리 중`);
    assert.equal(renderer.root.findByType(PressableHost).props.accessibilityLabel, label);
    assert.deepEqual(renderer.root.findByType(PressableHost).props.accessibilityState, {
      busy: true,
      disabled: true,
    });
  } finally {
    act(() => renderer.unmount());
    reducedMotion = false;
  }
});

test('Button keeps explicitly supplied loading text in both motion modes', () => {
  try {
    for (const reduced of [false, true]) {
      reducedMotion = reduced;
      const renderer = mountLoadingButton({
        accessibilityLabel: '게시',
        loadingText: '게시 중',
      });
      try {
        const visibleText = renderer.root.findAllByType(TextHost);
        const contents = visibleText.map((node) => node.children.join(''));
        assert.equal(contents.filter((text) => text === '게시 중').length, 1);
        assert.equal(renderer.root.findAllByType(ActivityIndicatorHost).length, reduced ? 0 : 1);
        assert.deepEqual(contents, reduced ? ['···', '게시 중'] : ['게시 중']);
      } finally {
        act(() => renderer.unmount());
      }
    }
  } finally {
    reducedMotion = false;
  }
});

test('Button renders non-text children outside the label Text so they stay centred', () => {
  assert.ok(Button);
  const iconHost = 'Icon' as unknown as ElementType;
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      createElement(Button!, {
        accessibilityLabel: '닫기',
        children: createElement(iconHost),
      }),
    );
  });
  const icon = renderer.root.findByType(iconHost);
  for (let node = icon.parent; node; node = node.parent) {
    assert.notEqual(node.type, 'Text');
  }
  assert.equal(renderer.root.findAllByType(TextHost).length, 0);
  act(() => renderer.unmount());
});

test('Button keeps Text element children inside the label Text so they inherit its colour', () => {
  assert.ok(Button);
  for (const disabled of [false, true]) {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        createElement(Button!, {
          children: createElement(TextHost, null, '건너뛰기'),
          disabled,
        }),
      );
    });
    const [label] = renderer.root.findAllByType(TextHost);
    assert.ok(label);
    assert.equal(
      flattenStyle(label.props.style).color,
      disabled ? 'disabled-foreground' : 'primary-on-base',
    );
    act(() => renderer.unmount());
  }
});

test('Button keeps string children inside the label Text', () => {
  assert.ok(Button);
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(createElement(Button!, { children: '저장' }));
  });
  const visibleText = renderer.root.findAllByType(TextHost);
  assert.deepEqual(
    visibleText.map((node) => node.children.join('')),
    ['저장'],
  );
  act(() => renderer.unmount());
});

test('disabled Button uses the semantic disabled pair instead of opacity alone', () => {
  const disabled = render('primary', true);
  assert.equal(disabled.resting.backgroundColor, 'disabled-surface');
  assert.equal((disabled.resting.opacity as AnimatedValueMock).value, 1);
});

test('web Button exposes the semantic focus ring', () => {
  const button = render();
  assert.equal(button.focused.outlineColor, 'focus-ring');
  assert.equal(button.focused.outlineWidth, 2);
});

test('Button exposes the Figma default and compact sizes', () => {
  const defaultButton = render();
  assert.equal(defaultButton.resting.minHeight, 40);
  assert.equal(defaultButton.resting.minWidth, 120);
  assert.equal(defaultButton.resting.paddingHorizontal, 16);
  assert.equal(defaultButton.resting.paddingVertical, 8);

  const compactButton = render('primary', false, 'compact');
  assert.equal(compactButton.resting.minHeight, 32);
  assert.equal(compactButton.resting.minWidth, 72);
  assert.equal(compactButton.resting.paddingHorizontal, 12);
  assert.equal(compactButton.resting.paddingVertical, 4);
});

test('Button exposes a large size with the 16px label', () => {
  const largeButton = render('primary', false, 'large');
  assert.equal(largeButton.resting.minHeight, 48);
  assert.equal(largeButton.resting.minWidth, 120);
  assert.equal(largeButton.resting.paddingHorizontal, 16);
  assert.equal(largeButton.resting.paddingVertical, 8);

  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(createElement(Button!, { children: '계속하기', size: 'large' }));
  });
  const label = renderer.root.findByType(TextHost);
  assert.equal(flattenStyle(label.props.style).fontSize, 16);
  assert.equal(flattenStyle(label.props.style).color, 'primary-on-base');
});

test('Native Button keeps the same size heights as Web', () => {
  try {
    for (const os of ['ios', 'android'] as const) {
      platform.OS = os;
      assert.equal(render('secondary', false, 'compact').resting.minHeight, 32);
      assert.equal(render('secondary', false, 'default').resting.minHeight, 40);
      assert.equal(
        render('secondary', false, 'default', () => ({ minHeight: 64 })).resting.minHeight,
        64,
      );
    }
  } finally {
    platform.OS = 'web';
  }
});

test('danger feedback transitions opacity as it appears and clears', () => {
  assert.ok(Button);
  const element = () => createElement(Button!, { children: '삭제', tone: 'danger' });
  let renderer!: ReactTestRenderer;
  pressState = { hovered: false, pressed: false };
  timingCalls.length = 0;
  act(() => {
    renderer = create(element());
  });

  pressState = { hovered: true, pressed: false };
  act(() => renderer.update(element()));
  const enter = timingCalls.filter(({ toValue }) => typeof toValue === 'number').at(-1);
  pressState = { hovered: false, pressed: false };
  act(() => renderer.update(element()));
  const exit = timingCalls.filter(({ toValue }) => typeof toValue === 'number').at(-1);

  assert.equal(enter?.duration, 120);
  assert.equal(enter?.toValue, 0.9);
  assert.equal(exit?.duration, 120);
  assert.equal(exit?.toValue, 1);
});
