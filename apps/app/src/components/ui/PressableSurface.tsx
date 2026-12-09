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
  // 배경과 테두리는 Pressable 자신에 칠하고, 피드백 층이 그 위(테두리 안쪽)에 겹친다.
  background?: SurfaceTone;
  border?: SurfaceBorder;
  children?: ReactNode | ((state: PressableSurfaceState) => ReactNode);
  // 비활성일 때의 모습이다. overlay는 회색 덮개, dim은 컨트롤 전체 흐림, none은 그대로 둔다.
  disabledAppearance?: 'overlay' | 'dim' | 'none';
  // 영역 전체가 눌리는 헤더처럼 hover·pressed 배경이 어색한 곳은 none으로 피드백 층을 뺀다.
  feedback?: 'default' | 'none';
  // 프로필 전환 트리거처럼 테두리 링이 어색한 자리에서 키보드 포커스를 배경으로 보인다.
  // inset은 잘리는 컨테이너나 맞닿은 이웃 안에서 링이 가려지지 않도록 링을 요소 안쪽에 그린다.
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
  // feedback이 none이면 배경 강조를 그릴 층이 없으므로 background여도 링으로 대신한다.
  // focusable이 false인 누름 대상은 키보드 포커스 정지점이 아니므로 포커스 표시를 그리지 않는다.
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
        // 링을 그리지 않는 동안에는 브라우저 기본 포커스 테두리도 끈다. 키보드로 탭한 뒤 클릭하면
        // 브라우저는 :focus-visible을 유지해 기본 테두리를 그리지만, 이 컴포넌트는 포인터 입력에서
        // 링을 숨기는 것이 계약이다.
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
                // 피드백은 배경이 아니라 이 층에 그려지므로 테스트가 hover, pressed 색을 읽을 자리가 필요하다.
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
