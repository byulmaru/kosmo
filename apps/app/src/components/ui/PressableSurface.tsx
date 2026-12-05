import { useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet } from 'react-native';
import { useReducedMotion, useTheme } from '@/theme/ThemeProvider';
import { borderWidths, radius as radiusTokens } from '@/theme/tokens';
import { useAnimatedColorTransition } from './useAnimatedColorTransition';
import type { ReactNode, Ref } from 'react';
import type { FocusEvent, PressableProps, StyleProp, View, ViewStyle } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';

export type PressableSurfaceState = {
  focused: boolean;
  hovered: boolean;
  pressed: boolean;
};

export type PressableSurfaceProps = Omit<PressableProps, 'children' | 'ref' | 'style'> & {
  children?: ReactNode | ((state: PressableSurfaceState) => ReactNode);
  radius?: keyof typeof radiusTokens;
  ref?: Ref<View>;
  style?: StyleProp<LayoutStyle>;
};

type WebPressableProps = { onPointerDown: () => void };

type FeedbackProps = {
  disabled: boolean;
  hovered: boolean;
  pressed: boolean;
  radius: number;
};

function Feedback({ disabled, hovered, pressed, radius }: FeedbackProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const color = disabled
    ? theme.stateDisabledSurface
    : pressed
      ? theme.statePressed
      : hovered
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
    />
  );
}

export function PressableSurface({
  accessibilityState,
  children,
  disabled,
  onBlur,
  onFocus,
  radius = 0,
  ref,
  style,
  ...props
}: PressableSurfaceProps) {
  const theme = useTheme();
  const web = Platform.OS === 'web';
  const [focusVisible, setFocusVisible] = useState(false);
  const surfaceDisabled = disabled === true;

  return (
    <Pressable
      {...props}
      accessibilityState={{
        ...accessibilityState,
        disabled: surfaceDisabled ? true : accessibilityState?.disabled,
      }}
      disabled={disabled}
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
      style={[
        { borderRadius: radiusTokens[radius] },
        style as StyleProp<ViewStyle>,
        focusVisible
          ? ({
              outlineColor: theme.stateFocusRing,
              outlineOffset: 2,
              outlineStyle: 'solid',
              outlineWidth: borderWidths[2],
            } as unknown as ViewStyle)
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
            <Feedback
              disabled={surfaceDisabled}
              hovered={hovered}
              pressed={state.pressed}
              radius={radiusTokens[radius]}
            />
            {typeof children === 'function'
              ? children({ focused: focusVisible, hovered, pressed: state.pressed })
              : children}
          </>
        );
      }}
    </Pressable>
  );
}
