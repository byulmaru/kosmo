import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { borderWidths, radius, space, textStyles } from '@/theme/tokens';
import type { StyleProp } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';
import type { ThemeColors } from '@/theme/tokens';

export type BadgeTone = 'primary' | 'inverse' | 'danger';

type BadgeShape =
  | { count: number; max?: number }
  | { dot: true; size?: 8 | 12; ring?: boolean }
  | { label: string };

export type BadgeProps = BadgeShape & {
  style?: StyleProp<LayoutStyle>;
  testID?: string;
  tone: BadgeTone;
};

// 배지 색은 여기서만 고른다. 호출부는 위치만 style로 정한다.
const toneColorKeys = {
  primary: {
    background: 'actionPrimaryBase',
    border: 'actionPrimaryBase',
    foreground: 'actionPrimaryOnBase',
  },
  inverse: {
    background: 'backgroundInverse',
    border: 'backgroundInverse',
    foreground: 'foregroundInverse',
  },
  danger: {
    background: 'feedbackDangerSubtle',
    border: 'feedbackDangerBorder',
    foreground: 'feedbackDangerOnSubtle',
  },
} as const satisfies Record<
  BadgeTone,
  Record<'background' | 'border' | 'foreground', keyof ThemeColors>
>;

export function Badge(props: BadgeProps) {
  const theme = useTheme();
  const colors = toneColorKeys[props.tone];
  const background = theme[colors.background];
  const border = theme[colors.border];
  const foreground = theme[colors.foreground];

  if ('count' in props) {
    const max = props.max ?? 9;
    return (
      <View
        accessible={false}
        accessibilityElementsHidden
        aria-hidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.count, { backgroundColor: background }, props.style]}
        testID={props.testID}
      >
        <Text style={[textStyles.uiLabelS, { color: foreground }]}>
          {props.count > max ? `${max}+` : props.count}
        </Text>
      </View>
    );
  }

  if ('dot' in props) {
    const size = props.size ?? 8;
    return (
      <View
        accessible={false}
        accessibilityElementsHidden
        aria-hidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.dot,
          {
            backgroundColor: background,
            borderColor: props.ring ? theme.backgroundCanvas : undefined,
            borderWidth: props.ring ? borderWidths[1] : 0,
            height: size,
            width: size,
          },
          props.style,
        ]}
        testID={props.testID}
      />
    );
  }

  return (
    <View
      style={[styles.label, { backgroundColor: background, borderColor: border }, props.style]}
      testID={props.testID}
    >
      <Text style={[textStyles.uiLabelS, { color: foreground }]}>{props.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  count: {
    alignItems: 'center',
    borderRadius: radius.full,
    height: 24,
    justifyContent: 'center',
    width: 24,
  },
  dot: { borderRadius: radius.full },
  label: {
    alignSelf: 'flex-start',
    borderRadius: radius.full,
    borderWidth: borderWidths[1],
    paddingHorizontal: space[8],
    paddingVertical: space[4],
  },
});
