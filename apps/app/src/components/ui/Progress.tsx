import { Platform, StyleSheet, View } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { StyleProp } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';

export type ProgressProps = {
  accessibilityLabel: string;
  style?: StyleProp<LayoutStyle>;
  total: number;
  value: number;
};

type WebProgressProps = {
  'aria-valuemax': number;
  'aria-valuemin': number;
  'aria-valuenow': number;
};

// 호출부가 value를 1..total 정수로 검증한다. 여기서는 단계 수만 그린다.
export function Progress({ accessibilityLabel, style, total, value }: ProgressProps) {
  const theme = useTheme();
  // RNW 0.21은 accessibilityValue 객체를 읽지 않으므로 web에서는 aria-value*를 직접 넘긴다.
  const webValueProps: WebProgressProps | undefined =
    Platform.OS === 'web'
      ? { 'aria-valuemax': total, 'aria-valuemin': 1, 'aria-valuenow': value }
      : undefined;

  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="progressbar"
      accessibilityValue={{ max: total, min: 1, now: value }}
      style={[styles.track, style]}
      {...webValueProps}
    >
      {Array.from({ length: total }, (_, index) => (
        <View
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          key={index}
          style={[
            styles.segment,
            { backgroundColor: index < value ? theme.actionPrimaryBase : theme.borderDefault },
          ]}
          testID="progress-segment"
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', gap: space[4], minWidth: 0 },
  segment: { borderRadius: radius.full, flex: 1, height: space[4], minWidth: 0 },
});
