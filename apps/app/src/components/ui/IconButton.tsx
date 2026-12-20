import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion, useTheme } from '@/theme/ThemeProvider';
import { borderWidths, colors, radius } from '@/theme/tokens';
import { IconToneContext } from './Icon';
import { INTERACTION_TARGET_SIZE } from './interactionTarget';
import { surfaceBorderColorKeys, surfaceToneColorKeys } from './Surface';
import { useAnimatedColorTransition } from './useAnimatedColorTransition';
import type { ReactNode, Ref } from 'react';
import type { PressableProps, StyleProp, ViewStyle } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';
import type { SurfaceBorder, SurfaceTone } from './Surface';

export type IconButtonPixelSize = 32 | 36 | 40 | 44 | 48;
export type IconButtonSize = IconButtonPixelSize;
export type IconButtonTarget = IconButtonPixelSize;
export type IconButtonTone = 'default' | 'scrim' | 'inverse' | 'overlay';
export type IconButtonFocusRing = 'browser' | 'outset' | 'none';

export function getIconButtonHitSlop(
  renderedTargetSize: number,
  effectiveTargetSize: number,
): number {
  return Math.max(0, (effectiveTargetSize - renderedTargetSize) / 2);
}

export const ICON_BUTTON_TARGET_SIZE = INTERACTION_TARGET_SIZE;

const DROP_SHADOW = 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.9))';

export type IconButtonProps = Omit<
  PressableProps,
  'accessibilityLabel' | 'accessibilityRole' | 'children' | 'role' | 'style'
> & {
  accessibilityLabel: string;
  accessibilityRole?: 'button' | 'link';
  children: PressableProps['children'];
  controlRef?: Ref<View>;

  size?: IconButtonSize;

  touchTarget?: IconButtonTarget;

  tone?: IconButtonTone;

  background?: SurfaceTone;
  border?: SurfaceBorder;

  focusRing?: IconButtonFocusRing;
  style?: StyleProp<LayoutStyle>;
};

type IconButtonRing = 'none' | 'media' | 'outset';

function ringStyle(ring: Exclude<IconButtonRing, 'none'>, focusColor: string): ViewStyle {
  const isMedia = ring === 'media';

  return {
    outlineColor: isMedia ? colors.light.fixedWhite : focusColor,
    outlineOffset: isMedia ? -2 : 2,
    outlineStyle: 'solid',
    outlineWidth: borderWidths[2],
  } as unknown as ViewStyle;
}

type IconButtonVisualProps = {
  background: SurfaceTone | undefined;
  border: SurfaceBorder | undefined;
  borderRadius: number;
  children: ReactNode;
  disabled: boolean;
  hovered: boolean;
  pressed: boolean;
  ring: IconButtonRing;
  size: number;
  tone: IconButtonTone;
};

function IconButtonVisual({
  background,
  border,
  borderRadius,
  children,
  disabled,
  hovered,
  pressed,
  ring,
  size,
  tone,
}: IconButtonVisualProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const onMedia = tone === 'inverse' || tone === 'overlay' || tone === 'scrim';
  const feedbackBackground = disabled
    ? 'transparent'
    : pressed
      ? onMedia
        ? 'rgba(255, 255, 255, 0.24)'
        : theme.statePressed
      : hovered
        ? onMedia
          ? 'rgba(255, 255, 255, 0.16)'
          : theme.stateHover
        : 'transparent';
  const animatedFeedback = useAnimatedColorTransition({
    color: feedbackBackground,
    instantKey: theme,
    reducedMotion,
    role: disabled ? 'instant' : 'interaction',
  });
  const dimensions = { borderRadius, height: size, width: size };

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.visual,
        dimensions,
        tone === 'scrim' ? { backgroundColor: colors.light.fixedBlack } : undefined,
        background === undefined
          ? undefined
          : { backgroundColor: theme[surfaceToneColorKeys[background]] },

        border === undefined || border === 'none'
          ? undefined
          : { borderColor: theme[surfaceBorderColorKeys[border]], borderWidth: borderWidths[1] },
        tone === 'overlay' && Platform.OS === 'web'
          ? ({ filter: DROP_SHADOW } as unknown as ViewStyle)
          : undefined,
        ring === 'none' ? undefined : ringStyle(ring, theme.stateFocusRing),
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.feedbackSurface,
          dimensions,
          { backgroundColor: animatedFeedback } as unknown as ViewStyle,
        ]}
      />
      <IconToneContext.Provider value={tone === 'default' ? undefined : 'onMedia'}>
        {children}
      </IconToneContext.Provider>
    </View>
  );
}

export function IconButton({
  accessibilityLabel,
  accessibilityRole = 'button',
  accessibilityState,
  background,
  border,
  children,
  controlRef,
  disabled = false,
  focusRing = 'browser',
  hitSlop,
  onBlur,
  onFocus,
  size = INTERACTION_TARGET_SIZE,
  style,
  touchTarget,
  tone = 'default',
  ...props
}: IconButtonProps): ReactNode {
  const buttonDisabled = disabled === true;
  const [focusVisible, setFocusVisible] = useState(false);

  useEffect(() => {
    if (buttonDisabled) {
      setFocusVisible(false);
    }
  }, [buttonDisabled]);

  const onMedia = tone === 'inverse' || tone === 'overlay';
  const layoutSize = Math.max(size, touchTarget ?? size);
  const webFocusRing = Platform.OS === 'web' && !onMedia ? focusRing : 'browser';

  const suppressPressableOutline = webFocusRing !== 'browser';

  const handleFocus: NonNullable<PressableProps['onFocus']> = (event) => {
    const element = event.currentTarget as unknown as {
      matches?: (selector: string) => boolean;
    } | null;
    setFocusVisible(webFocusRing === 'outset' && element?.matches?.(':focus-visible') === true);
    onFocus?.(event);
  };

  const handleBlur: NonNullable<PressableProps['onBlur']> = (event) => {
    setFocusVisible(false);
    onBlur?.(event);
  };

  return (
    <Pressable
      {...props}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityRole}
      accessibilityState={{ ...accessibilityState, disabled: buttonDisabled }}
      disabled={buttonDisabled}
      hitSlop={hitSlop}
      onBlur={handleBlur}
      onFocus={handleFocus}
      ref={controlRef}
      style={[
        styles.target,
        { borderRadius: radius.full, height: layoutSize, width: layoutSize },
        style,

        suppressPressableOutline
          ? ({ outlineStyle: 'none', outlineWidth: 0 } as unknown as ViewStyle)
          : undefined,
        buttonDisabled ? { opacity: 0.45 } : undefined,
        { minHeight: layoutSize, minWidth: layoutSize },
      ]}
    >
      {(state) => {
        const content = typeof children === 'function' ? children(state) : children;
        const hovered = Platform.OS === 'web' && Boolean((state as { hovered?: boolean }).hovered);
        const focused = Platform.OS === 'web' && Boolean((state as { focused?: boolean }).focused);

        const ring: IconButtonRing = onMedia
          ? focused
            ? 'media'
            : 'none'
          : webFocusRing === 'outset' && focusVisible && !buttonDisabled
            ? 'outset'
            : 'none';

        return (
          <IconButtonVisual
            background={background}
            border={border}
            borderRadius={radius.full}
            disabled={buttonDisabled}
            hovered={hovered}
            pressed={state.pressed}
            ring={ring}
            size={size}
            tone={tone}
          >
            {content}
          </IconButtonVisual>
        );
      }}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  target: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  visual: {
    alignItems: 'center',
    justifyContent: 'center',
    pointerEvents: 'none',
  },
  feedbackSurface: { position: 'absolute' },
});
