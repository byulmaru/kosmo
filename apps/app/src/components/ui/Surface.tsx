import { View } from 'react-native';
import { useElevation, useTheme } from '@/theme/ThemeProvider';
import { borderWidths, radius as radiusTokens, space } from '@/theme/tokens';
import type { ReactNode, Ref } from 'react';
import type { StyleProp, View as NativeView, ViewProps } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';
import type { elevations as elevationTokens, ThemeColors } from '@/theme/tokens';

export type SurfaceTone =
  | 'canvas'
  | 'surface'
  | 'elevated'
  | 'inverse'
  | 'disabled'
  | 'selected'
  | 'primary'
  | 'hover'
  | 'pressedSubtle'
  | 'scrim'
  | 'dangerSubtle';
export type SurfaceBorder =
  | 'none'
  | 'subtle'
  | 'default'
  | 'strong'
  | 'disabled'
  | 'selected'
  | 'primary'
  | 'danger';

// 모서리 일부만 둥글게 하는 패널(드로어 등)용이다. all이 아니면 지정한 쪽 모서리에만 radius를 준다.
export type SurfaceCorners = 'all' | 'left' | 'right' | 'top' | 'bottom';

export type SurfaceProps = Omit<ViewProps, 'children' | 'style'> & {
  border?: SurfaceBorder;
  children?: ReactNode;
  corners?: SurfaceCorners;
  elevation?: keyof typeof elevationTokens.light;
  padding?: keyof typeof space;
  radius?: keyof typeof radiusTokens;
  ref?: Ref<NativeView>;
  style?: StyleProp<LayoutStyle>;
  tone?: SurfaceTone;
};

export const surfaceToneColorKeys = {
  canvas: 'backgroundCanvas',
  surface: 'backgroundSurface',
  elevated: 'backgroundElevated',
  inverse: 'backgroundInverse',
  disabled: 'stateDisabledSurface',
  selected: 'stateSelectedSurface',
  primary: 'actionPrimaryBase',
  hover: 'stateHover',
  pressedSubtle: 'statePressedSubtle',
  scrim: 'overlayScrim',
  dangerSubtle: 'feedbackDangerSubtle',
} as const satisfies Record<SurfaceTone, keyof ThemeColors>;

export const surfaceBorderColorKeys = {
  subtle: 'borderSubtle',
  default: 'borderDefault',
  strong: 'borderStrong',
  disabled: 'borderDisabled',
  selected: 'stateSelectedBorder',
  primary: 'actionPrimaryBase',
  danger: 'feedbackDangerText',
} as const satisfies Record<Exclude<SurfaceBorder, 'none'>, keyof ThemeColors>;

function cornerRadius(corners: SurfaceCorners, value: number) {
  if (corners === 'all') {
    return { borderRadius: value };
  }
  return {
    borderBottomLeftRadius: corners === 'left' || corners === 'bottom' ? value : 0,
    borderBottomRightRadius: corners === 'right' || corners === 'bottom' ? value : 0,
    borderTopLeftRadius: corners === 'left' || corners === 'top' ? value : 0,
    borderTopRightRadius: corners === 'right' || corners === 'top' ? value : 0,
  };
}

export function Surface({
  border,
  children,
  corners = 'all',
  elevation,
  padding,
  radius,
  ref,
  style,
  tone,
  ...props
}: SurfaceProps) {
  const theme = useTheme();
  const elevations = useElevation();

  return (
    <View
      {...props}
      ref={ref}
      style={[
        tone === undefined ? undefined : { backgroundColor: theme[surfaceToneColorKeys[tone]] },
        border === undefined || border === 'none'
          ? undefined
          : { borderColor: theme[surfaceBorderColorKeys[border]], borderWidth: borderWidths[1] },
        padding === undefined ? undefined : { padding: space[padding] },
        radius === undefined ? undefined : cornerRadius(corners, radiusTokens[radius]),
        elevation === undefined ? undefined : elevations[elevation],
        style,
      ]}
    >
      {children}
    </View>
  );
}
