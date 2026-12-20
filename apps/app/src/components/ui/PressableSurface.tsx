import { useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet } from 'react-native';
import { useReducedMotion, useTheme } from '@/theme/ThemeProvider';
import { borderWidths, radius as radiusTokens } from '@/theme/tokens';
import { surfaceBorderColorKeys, surfaceToneColorKeys } from './Surface';
import { useAnimatedColorTransition } from './useAnimatedColorTransition';
import type { ReactNode, Ref } from 'react';
import type { FocusEvent, PressableProps, StyleProp, View, ViewStyle } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';
import type { SurfaceBorder, SurfaceTone } from './Surface';

export type PressableSurfaceState = {
  focused: boolean;
  hovered: boolean;
  pressed: boolean;
};

export type PressableSurfaceProps = Omit<PressableProps, 'children' | 'ref' | 'style'> & {
  background?: SurfaceTone;
  border?: SurfaceBorder;
  children?: ReactNode | ((state: PressableSurfaceState) => ReactNode);

  disabledAppearance?: 'overlay' | 'dim' | 'none';

  feedback?: 'default' | 'none';

  focusIndicator?: 'ring' | 'background' | 'inset';
  radius?: keyof typeof radiusTokens;
  ref?: Ref<View>;
  style?: StyleProp<LayoutStyle>;
};

type WebPressableProps = { onPointerDown: () => void };

type FeedbackProps = {
  dim: boolean;
  disabled: boolean;
  focused: boolean;
  hovered: boolean;
  pressed: boolean;
  radius: number;
  testID?: string;
};

function Feedback({ dim, disabled, focused, hovered, pressed, radius, testID }: FeedbackProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const color = dim
    ? 'transparent'
    : disabled
      ? theme.stateDisabledSurface
      : pressed
        ? theme.statePressed
        : hovered || focused
          ? theme.stateHover
          : 'transparent';
  const animatedColor = useAnimatedColorTransition({
    color,
    instantKey: theme,
    reducedMotion,
    role: disabled ? 'instant' : 'interaction',
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={
        [
          StyleSheet.absoluteFill,
          { backgroundColor: animatedColor, borderRadius: radius },
        ] as unknown as ViewStyle
      }
      testID={testID}
    />
  );
}

export function PressableSurface({
  accessibilityState,
  background,
  border,
  children,
  disabled,
  disabledAppearance = 'overlay',
  feedback = 'default',
  focusIndicator = 'ring',
  focusable,
  onBlur,
  onFocus,
  radius = 0,
  ref,
  style,
  testID,
  ...props
}: PressableSurfaceProps) {
  const theme = useTheme();
  const web = Platform.OS === 'web';
  const [focusVisible, setFocusVisible] = useState(false);
  const surfaceDisabled = disabled === true;

  const focusStop = focusable !== false;
  const ringVisible =
    focusStop && focusVisible && (focusIndicator !== 'background' || feedback === 'none');
  const backgroundFocused =
    focusStop && focusVisible && focusIndicator === 'background' && feedback !== 'none';

  return (
    <Pressable
      {...props}
      accessibilityState={{
        ...accessibilityState,
        disabled: surfaceDisabled ? true : accessibilityState?.disabled,
      }}
      disabled={disabled}
      focusable={focusable}
      onBlur={(event) => {
        setFocusVisible(false);
        onBlur?.(event);
      }}
      onFocus={(event: FocusEvent) => {
        if (web) {
          const target = event.currentTarget as unknown as {
            matches?: (selector: string) => boolean;
          };
          setFocusVisible(Boolean(target.matches?.(':focus-visible')));
        }
        onFocus?.(event);
      }}
      ref={ref}
      testID={testID}
      style={[
        { borderRadius: radiusTokens[radius] },
        background === undefined
          ? undefined
          : { backgroundColor: theme[surfaceToneColorKeys[background]] },
        border === undefined || border === 'none'
          ? undefined
          : { borderColor: theme[surfaceBorderColorKeys[border]], borderWidth: borderWidths[1] },
        surfaceDisabled && disabledAppearance === 'dim' ? { opacity: 0.6 } : undefined,
        style as StyleProp<ViewStyle>,
        ringVisible
          ? ({
              outlineColor: theme.stateFocusRing,
              outlineOffset: focusIndicator === 'inset' ? -borderWidths[2] : 2,
              outlineStyle: 'solid',
              outlineWidth: borderWidths[2],
            } as unknown as ViewStyle)
          : undefined,

        backgroundFocused || !focusStop || (web && !ringVisible)
          ? ({ outlineStyle: 'none', outlineWidth: 0 } as unknown as ViewStyle)
          : undefined,
      ]}
      {...(web
        ? ({ onPointerDown: () => setFocusVisible(false) } as WebPressableProps)
        : undefined)}
    >
      {(state) => {
        const hovered = web && Boolean((state as { hovered?: boolean }).hovered);
        return (
          <>
            {feedback === 'none' ? null : (
              <Feedback
                dim={surfaceDisabled && disabledAppearance !== 'overlay'}
                disabled={surfaceDisabled}
                focused={backgroundFocused}
                hovered={hovered}
                pressed={state.pressed}
                radius={radiusTokens[radius]}
                testID={testID === undefined ? undefined : `${testID}-feedback`}
              />
            )}
            {typeof children === 'function'
              ? children({ focused: focusVisible, hovered, pressed: state.pressed })
              : children}
          </>
        );
      }}
    </Pressable>
  );
}
