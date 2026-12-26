import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { before, beforeEach, mock, test } from 'node:test';
import { createElement, forwardRef } from 'react';
import { act, create } from 'react-test-renderer';
import type { ElementType, ReactNode } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type * as ColorPickerPanelModule from './ColorPickerPanel';

const require = createRequire(import.meta.url);

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type HostProps = {
  children?: ReactNode;
  onMoveShouldSetResponder?: (event: unknown) => void;
  onResponderGrant?: (event: unknown) => void;
  onResponderMove?: (event: unknown) => void;
  onResponderRelease?: (event: unknown) => void;
  onResponderTerminate?: (event: unknown) => void;
  onResponderTerminationRequest?: (event: unknown) => void;
  onShouldBlockNativeResponder?: (event: unknown) => void;
  onStartShouldSetResponder?: (event: unknown) => void;
  style?: unknown;
};

const PressableHost = forwardRef<unknown, HostProps>(function PressableMock(props, ref) {
  const pressableProps = { ...props };
  delete pressableProps.onMoveShouldSetResponder;
  delete pressableProps.onResponderGrant;
  delete pressableProps.onResponderMove;
  delete pressableProps.onResponderRelease;
  delete pressableProps.onResponderTerminate;
  delete pressableProps.onResponderTerminationRequest;
  delete pressableProps.onShouldBlockNativeResponder;
  delete pressableProps.onStartShouldSetResponder;
  return createElement('Pressable', { ...pressableProps, ref }, props.children);
});
const ButtonHost = forwardRef<unknown, HostProps>(function ButtonMock(props, ref) {
  return createElement('Button', { ...props, ref }, props.children);
});
const TextFieldHost = forwardRef<unknown, HostProps>(function TextFieldMock(props, ref) {
  return createElement('TextField', { ...props, ref }, props.children);
});
const DefsHost = 'Defs' as unknown as ElementType;
const LinearGradientHost = 'LinearGradient' as unknown as ElementType;
const RectHost = 'Rect' as unknown as ElementType;
const StopHost = 'Stop' as unknown as ElementType;
const SvgHost = 'Svg' as unknown as ElementType;
const WarningIconHost = 'WarningIcon' as unknown as ElementType;
const TextHost = 'Text' as unknown as ElementType;
const TextInputHost = 'TextInput' as unknown as ElementType;
const ViewHost = 'View' as unknown as ElementType;

let platformOS: 'ios' | 'web' = 'web';
let reducedMotion = false;

type PanResponderConfig = {
  onPanResponderGrant?: (event: unknown) => void;
  onPanResponderMove?: (event: unknown) => void;
  onPanResponderRelease?: (event: unknown) => void;
  onStartShouldSetPanResponder?: () => boolean;
};

mockModule('react-native', {
  PanResponder: {
    create: (config: PanResponderConfig) => ({
      panHandlers: {
        onResponderGrant: config.onPanResponderGrant,
        onResponderMove: config.onPanResponderMove,
        onResponderRelease: config.onPanResponderRelease,
      },
    }),
  },
  Platform: {
    get OS() {
      return platformOS;
    },
  },
  Pressable: PressableHost,
  StyleSheet: { create: <T>(styles: T) => styles },
  Text: TextHost,
  TextInput: TextInputHost,
  View: ViewHost,
});
mockModule('react-native-svg', {
  Defs: DefsHost,
  LinearGradient: LinearGradientHost,
  Rect: RectHost,
  Stop: StopHost,
  Svg: SvgHost,
});
mockModule(require.resolve('lucide-react-native'), { TriangleAlert: WarningIconHost });
mockModule('@/components/ui/Button', { Button: ButtonHost });
mockModule('@/components/ui/TextField', { TextField: TextFieldHost });
mockModule('@/theme/ThemeProvider', {
  useReducedMotion: () => reducedMotion,
  useElevation: () => ({ floating: { boxShadow: 'shadow' } }),
  useTheme: () => ({
    backgroundCanvas: 'canvas',
    backgroundElevated: 'elevated',
    backgroundSurface: 'surface',
    borderDefault: 'border',
    borderDisabled: 'disabled-border',
    feedbackWarningBorder: 'warning-border',
    feedbackWarningOnSubtle: 'warning-text',
    feedbackWarningSubtle: 'warning-surface',
    fixedWhite: 'white',
    foregroundPrimary: 'primary',
    foregroundSecondary: 'secondary',
    stateDisabledForeground: 'disabled-foreground',
    stateDisabledSurface: 'disabled-surface',
    stateFocusRing: 'focus-ring',
    stateHover: 'hover',
    statePressed: 'pressed',
  }),
});
mockModule('@/theme/tokens', {
  borderWidths: { 0: 0, 1: 1, 2: 2 },
  colors: {
    dark: { backgroundSurface: 'dark-surface', foregroundPrimary: 'dark-foreground' },
    light: { backgroundSurface: 'light-surface', foregroundPrimary: 'light-foreground' },
  },
  motion: {
    duration: { fast: 120, instant: 0 },
    easing: { standard: 'standard-easing' },
  },
  radius: { 4: 4, 8: 8, 12: 12, full: 999 },
  space: { 4: 4, 8: 8, 12: 12, 16: 16, 24: 24, 48: 48 },
  textStyles: {
    uiCopyM: { fontSize: 14, lineHeight: 20 },
    uiCopyS: { fontSize: 12, lineHeight: 16 },
    uiHeadingS: { fontSize: 20, lineHeight: 26 },
    uiLabelL: { fontSize: 16, lineHeight: 24 },
    uiLabelM: { fontSize: 14, lineHeight: 20 },
    uiLabelS: { fontSize: 12, lineHeight: 16 },
  },
});

let colorPickerPanelModule: typeof ColorPickerPanelModule | undefined;

before(async () => {
  colorPickerPanelModule = await import('./ColorPickerPanel');
});

beforeEach(() => {
  platformOS = 'web';
  reducedMotion = false;
});

function renderPanel({
  disabled = false,
  onCancel = () => undefined,
  onChange = () => undefined,
  onCommit = () => undefined,
  value = { brightness: 75, hue: 180, saturation: 25 },
  contrastWarning,
}: Partial<ColorPickerPanelModule.ColorPickerPanelProps> = {}) {
  assert.ok(colorPickerPanelModule);
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(
      createElement(colorPickerPanelModule!.ColorPickerPanel, {
        contrastWarning,
        disabled,
        onCancel,
        onChange,
        onCommit,
        value,
      }),
    );
  });
  assert.ok(renderer);
  return renderer;
}

function pressables(renderer: ReactTestRenderer) {
  return renderer.root.findAllByType(PressableHost);
}

function nativeResponder(node: ReactTestInstance) {
  const responder = node
    .findAllByType(ViewHost)
    .find((candidate) => typeof candidate.props.onResponderGrant === 'function');
  assert.ok(responder);
  return responder;
}

test('ColorPickerPanel maps native accessibility actions to saturation and brightness', () => {
  platformOS = 'ios';
  const changes: ColorPickerPanelModule.ColorPickerValue[] = [];
  const renderer = renderPanel({ onChange: (value) => changes.push(value) });
  const surface = pressables(renderer)[0];
  assert.ok(surface);
  assert.deepEqual(surface.props.accessibilityValue, {
    max: 100,
    min: 0,
    now: 25,
    text: '채도 25, 밝기 75',
  });
  for (const { name: actionName } of surface.props.accessibilityActions) {
    act(() => surface.props.onAccessibilityAction({ nativeEvent: { actionName } }));
  }
  assert.deepEqual(changes, [
    { brightness: 75, hue: 180, saturation: 26 },
    { brightness: 75, hue: 180, saturation: 24 },
    { brightness: 76, hue: 180, saturation: 25 },
    { brightness: 74, hue: 180, saturation: 25 },
  ]);
});

test('ColorPickerPanel emits continuous native drag changes for surface and hue', () => {
  platformOS = 'ios';
  const surfaceChanges: ColorPickerPanelModule.ColorPickerValue[] = [];
  const surfaceRenderer = renderPanel({ onChange: (value) => surfaceChanges.push(value) });
  const surfacePressable = pressables(surfaceRenderer)[0];
  assert.ok(surfacePressable);
  const surface = nativeResponder(surfacePressable);
  act(() => surfacePressable.props.onLayout({ nativeEvent: { layout: { width: 328 } } }));

  act(() => surface.props.onResponderGrant?.({ nativeEvent: { locationX: 82, locationY: 135 } }));
  assert.deepEqual(surfaceChanges, [{ brightness: 25, hue: 180, saturation: 25 }]);
  act(() => surface.props.onResponderMove?.({ nativeEvent: { locationX: 246, locationY: 45 } }));
  assert.deepEqual(surfaceChanges, [
    { brightness: 25, hue: 180, saturation: 25 },
    { brightness: 75, hue: 180, saturation: 75 },
  ]);
  act(() => surface.props.onResponderRelease?.({ nativeEvent: {} }));

  const hueChanges: ColorPickerPanelModule.ColorPickerValue[] = [];
  const hueRenderer = renderPanel({ onChange: (value) => hueChanges.push(value) });
  const huePressable = pressables(hueRenderer)[1];
  assert.ok(huePressable);
  const hue = nativeResponder(huePressable);
  act(() => huePressable.props.onLayout({ nativeEvent: { layout: { width: 328 } } }));

  act(() => hue.props.onResponderGrant?.({ nativeEvent: { locationX: 82 } }));
  assert.deepEqual(hueChanges, [{ brightness: 75, hue: 90, saturation: 25 }]);
  act(() => hue.props.onResponderMove?.({ nativeEvent: { locationX: 246 } }));
  assert.deepEqual(hueChanges, [
    { brightness: 75, hue: 90, saturation: 25 },
    { brightness: 75, hue: 270, saturation: 25 },
  ]);
  act(() => hue.props.onResponderRelease?.({ nativeEvent: {} }));
});
