import { StyleSheet, View } from 'react-native';
import { BrandLogo } from '@/components/BrandLogo';
import { Text } from '@/components/ui/Text';
import { breakpoints, space } from '@/theme/tokens';
import type { ReactNode } from 'react';
import type { StyleProp } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';

export function FirstProfileOnboardingFrame({
  actions,
  children,
  description,
  headerAction,
  progress,
  style,
  title,
}: {
  actions: ReactNode;
  children: ReactNode;
  description?: string;
  headerAction?: ReactNode;
  progress?: ReactNode;
  style?: StyleProp<LayoutStyle>;
  title: string;
}) {
  return (
    <View style={[styles.content, style]}>
      <View style={styles.header}>
        <BrandLogo width={38} />
        <View style={styles.spacer} />
        {headerAction}
      </View>
      {progress}
      <View style={styles.heading}>
        <Text variant="headingM">{title}</Text>
        {description ? (
          <Text tone="secondary" variant="copyL">
            {description}
          </Text>
        ) : null}
      </View>
      {children}
      <View style={styles.actions}>{actions}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: space[24],
    maxWidth: breakpoints.compact,
    padding: space[24],
    paddingBottom: space[48],
    width: '100%',
  },
  header: { alignItems: 'center', flexDirection: 'row', gap: space[12] },
  spacer: { flex: 1, minWidth: 0 },
  heading: { gap: space[12] },
  actions: { gap: space[12] },
});
