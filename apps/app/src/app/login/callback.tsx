import { StyleSheet } from 'react-native';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { spacing } from '@/theme/tokens';

export default function LoginCallbackScreen() {
  return (
    <Surface style={styles.root} tone="canvas">
      <Text variant="headingS">로그인을 마무리하고 있어요</Text>
      <Text style={styles.description} tone="secondary" variant="copyM">
        이 화면은 인증 브라우저가 자동으로 닫으면 함께 닫아도 됩니다.
      </Text>
    </Surface>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    flex: 1,
    gap: spacing.sm,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  description: { textAlign: 'center' },
});
