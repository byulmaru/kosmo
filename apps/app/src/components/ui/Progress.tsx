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

export function Progress({ accessibilityLabel, style, total, value }: ProgressProps) {
  const theme = useTheme();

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
