import { View } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { borderWidths } from '@/theme/tokens';
import type { StyleProp } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';
import type { ThemeColors } from '@/theme/tokens';

export type SeparatorTone = 'subtle' | 'default';

export type SeparatorProps = {
  orientation?: 'horizontal' | 'vertical';
  style?: StyleProp<LayoutStyle>;
  tone?: SeparatorTone;
};

const toneColorKeys = {
  subtle: 'borderSubtle',
  default: 'borderDefault',
} as const satisfies Record<SeparatorTone, keyof ThemeColors>;

// 구분선은 장식이라 읽을 내용이 없다. 표나 목록의 구조는 role로 전달하고 선은 보조기술에서 숨긴다.
export function Separator({ orientation = 'horizontal', style, tone = 'subtle' }: SeparatorProps) {
  const theme = useTheme();

  return (
    <View
      accessibilityElementsHidden
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={[
        orientation === 'horizontal'
          ? { alignSelf: 'stretch', height: borderWidths[1] }
          : { alignSelf: 'stretch', width: borderWidths[1] },
        { backgroundColor: theme[toneColorKeys[tone]] },
        style,
      ]}
    />
  );
}
