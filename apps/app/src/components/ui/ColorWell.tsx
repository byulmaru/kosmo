import { useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion, useTheme } from '@/theme/ThemeProvider';
import { borderWidths, radius } from '@/theme/tokens';
import { useAnimatedColorTransition } from './useAnimatedColorTransition';
import type { PressableStateCallbackType, ViewStyle } from 'react-native';

export type ColorWellProps = {
  accessibilityLabel: string;
  color?: string;
  disabled?: boolean;
  onPress: () => void;
};

export function ColorWell({
  accessibilityLabel,
  color,
  disabled = false,
  onPress,
}: ColorWellProps) {
  const theme = useTheme();
  const [focusVisible, setFocusVisible] = useState(false);
  const selectedColor = color || theme.actionPrimaryBase;

  return (
    <Pressable
      accessibilityLabel={`${accessibilityLabel}: ${selectedColor}`}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onBlur={() => setFocusVisible(false)}
      onFocus={(event) => {
        const target = event.currentTarget as unknown as {
          matches?: (selector: string) => boolean;
        };
        setFocusVisible(Platform.OS !== 'web' || Boolean(target.matches?.(':focus-visible')));
      }}
      onPress={onPress}
      {...(Platform.OS === 'web' ? { onPointerDown: () => setFocusVisible(false) } : {})}
      style={[
        styles.target,
        Platform.OS === 'web'
          ? ({ outlineStyle: 'none', outlineWidth: 0 } as unknown as ViewStyle)
          : undefined,
        disabled ? { opacity: 0.45 } : undefined,
      ]}
    >
      {({ hovered, pressed }: PressableStateCallbackType & { hovered?: boolean }) => (
        <ColorWellFrame
          color={selectedColor}
          disabled={disabled}
          focusVisible={focusVisible}
          hovered={Platform.OS === 'web' && hovered === true}
          pressed={pressed}
        />
      )}
    </Pressable>
  );
}

function ColorWellFrame({
  color,
  disabled,
  focusVisible,
  hovered,
  pressed,
}: {
  color: string;
  disabled: boolean;
  focusVisible: boolean;
  hovered: boolean;
  pressed: boolean;
}) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const animatedFeedback = useAnimatedColorTransition({
    color: disabled
      ? 'transparent'
      : pressed
        ? theme.statePressed
        : hovered
          ? theme.stateHover
          : 'transparent',
    instantKey: theme,
    reducedMotion,
    role: disabled ? 'instant' : 'interaction',
  });

  return (
    <View
      style={[
        styles.frame,
        {
          backgroundColor: disabled ? theme.stateDisabledSurface : 'transparent',
          borderColor: !disabled && focusVisible ? theme.stateFocusRing : 'transparent',
        },
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={[styles.feedback, { backgroundColor: animatedFeedback } as unknown as ViewStyle]}
      />
      <View
        style={[
          styles.swatch,
          {
            backgroundColor: color,
            borderColor: disabled ? theme.borderDisabled : theme.foregroundMuted,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  target: { alignItems: 'center', height: 48, justifyContent: 'center', width: 48 },
  frame: {
    alignItems: 'center',
    borderRadius: radius[8],
    borderWidth: borderWidths[2],
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  feedback: { borderRadius: radius.full, height: 40, position: 'absolute', width: 40 },
  swatch: { width: 32, height: 32, borderRadius: radius[8], borderWidth: borderWidths[1] },
});
