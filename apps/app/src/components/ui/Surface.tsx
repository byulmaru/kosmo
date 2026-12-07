import { View } from 'react-native';
import { useElevation, useTheme } from '@/theme/ThemeProvider';
import { borderWidths, radius as radiusTokens, space } from '@/theme/tokens';
import type { ReactNode } from 'react';
import type { StyleProp, ViewProps } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';
import type { elevations as elevationTokens, ThemeColors } from '@/theme/tokens';

export type SurfaceTone =
  | 'canvas'
  | 'surface'
  | 'elevated'
  | 'inverse'
  | 'disabled'
  | 'selected'
  | 'primary';
export type SurfaceBorder = 'none' | 'subtle' | 'default' | 'strong' | 'disabled' | 'primary';

export type SurfaceProps = Omit<ViewProps, 'children' | 'style'> & {
  border?: SurfaceBorder;
  children?: ReactNode;
  elevation?: keyof typeof elevationTokens.light;
  padding?: keyof typeof space;
  radius?: keyof typeof radiusTokens;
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
} as const satisfies Record<SurfaceTone, keyof ThemeColors>;

export const surfaceBorderColorKeys = {
  subtle: 'borderSubtle',
  default: 'borderDefault',
  strong: 'borderStrong',
  disabled: 'borderDisabled',
  primary: 'actionPrimaryBase',
} as const satisfies Record<Exclude<SurfaceBorder, 'none'>, keyof ThemeColors>;

export function Surface({
  border,
  children,
  elevation,
  padding,
  radius,
  style,
  tone,
  ...props
}: SurfaceProps) {
  const theme = useTheme();
  const elevations = useElevation();

  return (
    <View
      {...props}
      style={[
        tone === undefined ? undefined : { backgroundColor: theme[surfaceToneColorKeys[tone]] },
        border === undefined || border === 'none'
          ? undefined
          : { borderColor: theme[surfaceBorderColorKeys[border]], borderWidth: borderWidths[1] },
        padding === undefined ? undefined : { padding: space[padding] },
        radius === undefined ? undefined : { borderRadius: radiusTokens[radius] },
        elevation === undefined ? undefined : elevations[elevation],
        style,
      ]}
    >
      {children}
    </View>
  );
}
