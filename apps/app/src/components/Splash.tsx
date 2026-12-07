import { StyleSheet } from 'react-native';
import { BrandLogo } from '@/components/BrandLogo';
import { LoadingIndicator } from '@/components/ui/LoadingIndicator';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing } from '@/theme/tokens';

export function Splash({ label = 'Kosmo를 불러오는 중입니다.' }: { label?: string }) {
  const theme = useTheme();

  return (
    <Surface style={styles.root} tone="canvas">
      <BrandLogo width={56} />
      <LoadingIndicator accessibilityLabel={label} color={theme.text} />
      <Text tone="secondary" variant="copyM">
        {label}
      </Text>
    </Surface>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    flex: 1,
    gap: spacing.md,
    justifyContent: 'center',
    minHeight: '100%',
  },
});
