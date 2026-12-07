import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion, useTheme } from '@/theme/ThemeProvider';
import { borderWidths, colors, radius } from '@/theme/tokens';
import { getInteractionTargetSize } from './interactionTarget';
import { surfaceBorderColorKeys, surfaceToneColorKeys } from './Surface';
import { useAnimatedColorTransition } from './useAnimatedColorTransition';
import type { ReactNode, Ref } from 'react';
import type { PressableProps, StyleProp, ViewStyle } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';
import type { SurfaceBorder, SurfaceTone } from './Surface';

export type IconButtonPixelSize = 32 | 36 | 40 | 44 | 48;
export type IconButtonSize = 'platform' | IconButtonPixelSize;
export type IconButtonTarget = IconButtonSize;
export type IconButtonTone = 'default' | 'scrim' | 'inverse' | 'overlay';
export type IconButtonFocusRing = 'browser' | 'outset' | 'none';

export function getIconButtonHitSlop(
  renderedTargetSize: number,
  effectiveTargetSize: number,
): number {
  return Math.max(0, (effectiveTargetSize - renderedTargetSize) / 2);
}

// 웹은 시각 크기와 무관하게 플랫폼 최소 크기를 레이아웃으로 잡고, 네이티브는 레이아웃을
// 시각 크기 이상으로만 두고 부족한 터치 영역은 hitSlop으로 채운다. 웹 hitSlop은 겹치는 영역을
// 다른 컨트롤과 나누므로 쓰지 않는다.
export function getIconButtonGeometry(
  platform: string,
  size: number,
  target: number | undefined,
): { layoutSize: number; minimumHitSlop: number } {
  const platformTargetSize = getInteractionTargetSize(platform);
  const layoutSize = Math.max(size, target ?? size);

  if (platform === 'web') {
    return { layoutSize: Math.max(platformTargetSize, layoutSize), minimumHitSlop: 0 };
  }

  return {
    layoutSize,
    minimumHitSlop: Math.max(0, (platformTargetSize - layoutSize) / 2),
  };
}

// 시각 요소를 터치 영역 가장자리에서 inset만큼 띄울 때, 터치 영역이 플랫폼 최소 크기보다
// 작아지지 않도록 시각 요소의 inset을 줄인다.
export function getIconButtonOverlayGeometry(
  platform: string,
  visualSize: number,
  visualInset: number,
): { targetInset: number; targetSize: number; visualInset: number } {
  const targetSize = Math.max(getInteractionTargetSize(platform), visualSize);
  const targetInset = Math.max(0, visualInset - (targetSize - visualSize) / 2);

  return {
    targetInset,
    targetSize,
    visualInset: visualInset - targetInset,
  };
}

export const ICON_BUTTON_TARGET_SIZE = getInteractionTargetSize(Platform.OS);

const DROP_SHADOW = 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.9))';

function resolveSize(platform: string, size: IconButtonSize): number {
  return size === 'platform' ? getInteractionTargetSize(platform) : size;
}

function mergeHitSlop(
  hitSlop: PressableProps['hitSlop'],
  minimumHitSlop: number,
): PressableProps['hitSlop'] {
  if (hitSlop == null && minimumHitSlop === 0) {
    return hitSlop;
  }

  if (typeof hitSlop === 'number') {
    return Math.max(hitSlop, minimumHitSlop);
  }

  return {
    bottom: Math.max(hitSlop?.bottom ?? 0, minimumHitSlop),
    left: Math.max(hitSlop?.left ?? 0, minimumHitSlop),
    right: Math.max(hitSlop?.right ?? 0, minimumHitSlop),
    top: Math.max(hitSlop?.top ?? 0, minimumHitSlop),
  };
}

export type IconButtonProps = Omit<
  PressableProps,
  'accessibilityLabel' | 'accessibilityRole' | 'children' | 'role' | 'style'
> & {
  accessibilityLabel: string;
  accessibilityRole?: 'button' | 'link';
  children: PressableProps['children'];
  controlRef?: Ref<View>;
  // 눈에 보이는 원의 지름이다. 터치 영역과 다를 수 있다.
  size?: IconButtonSize;
  // 레이아웃이 차지하는 한 변 길이다. 생략하면 size와 같다.
  touchTarget?: IconButtonTarget;
  // inverse와 overlay는 사진 위에 놓이는 컨트롤용이라 포커스 링도 흰색 고정이다.
  tone?: IconButtonTone;
  // 시각 요소에 직접 칠한다. Surface로 감싸면 테두리가 안쪽 상자를 줄여 아이콘 위치가 밀린다.
  background?: SurfaceTone;
  border?: SurfaceBorder;
  // web 전용. inverse와 overlay에서는 무시한다.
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
        // 테두리는 시각 요소 안쪽(border-box)에 그려 레이아웃 크기를 바꾸지 않는다.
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
      {children}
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
  size = 'platform',
  style,
  touchTarget,
  tone = 'default',
  ...props
}: IconButtonProps): ReactNode {
  const buttonDisabled = disabled === true;
  const [focusVisible, setFocusVisible] = useState(false);
  // 비활성화된 뒤 다시 켜졌을 때 이전 포커스 상태가 남아 링이 나타나지 않도록 지운다.
  useEffect(() => {
    if (buttonDisabled) {
      setFocusVisible(false);
    }
  }, [buttonDisabled]);

  const onMedia = tone === 'inverse' || tone === 'overlay';
  const visualSize = resolveSize(Platform.OS, size);
  const targetSize = touchTarget === undefined ? undefined : resolveSize(Platform.OS, touchTarget);
  const { layoutSize, minimumHitSlop } = getIconButtonGeometry(Platform.OS, visualSize, targetSize);
  const webFocusRing = Platform.OS === 'web' && !onMedia ? focusRing : 'browser';
  // outset 링을 시각 요소에 그리므로 Pressable 기본 outline은 겹치지 않게 끈다.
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
      hitSlop={mergeHitSlop(hitSlop, minimumHitSlop)}
      onBlur={handleBlur}
      onFocus={handleFocus}
      ref={controlRef}
      style={[
        styles.target,
        { borderRadius: radius.full, height: layoutSize, width: layoutSize },
        style,
        // Chrome의 :focus-visible 기본 outline은 outline-width 0을 무시하므로 style도 끈다.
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

        // 사진 위 컨트롤은 focus-visible을 구분하지 않고 포커스 상태 전체에 흰 링을 그린다.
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
            size={visualSize}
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
