import { View } from 'react-native';
import { useElevation, useTheme } from '@/theme/ThemeProvider';
import { borderWidths, radius as radiusTokens, space } from '@/theme/tokens';
import type { ReactNode } from 'react';
import type { StyleProp, ViewProps } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';
import type { elevations as elevationTokens, ThemeColors } from '@/theme/tokens';

export type SurfaceTone = 'canvas' | 'surface' | 'elevated' | 'inverse' | 'disabled';
export type SurfaceBorder = 'none' | 'subtle' | 'default' | 'strong' | 'disabled';

export type SurfaceProps = Omit<ViewProps, 'children' | 'style'> & {
  border?: SurfaceBorder;
  children?: ReactNode;
  elevation?: keyof typeof elevationTokens.light;
  padding?: keyof typeof space;
  radius?: keyof typeof radiusTokens;
  style?: StyleProp<LayoutStyle>;
  tone?: SurfaceTone;
};

const toneColorKeys = {
  canvas: 'backgroundCanvas',
  surface: 'backgroundSurface',
  elevated: 'backgroundElevated',
  inverse: 'backgroundInverse',
  disabled: 'stateDisabledSurface',
} as const satisfies Record<SurfaceTone, keyof ThemeColors>;

const borderColorKeys = {
  subtle: 'borderSubtle',
  default: 'borderDefault',
  strong: 'borderStrong',
  disabled: 'borderDisabled',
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
        tone === undefined ? undefined : { backgroundColor: theme[toneColorKeys[tone]] },
        border === undefined || border === 'none'
          ? undefined
          : { borderColor: theme[borderColorKeys[border]], borderWidth: borderWidths[1] },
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
