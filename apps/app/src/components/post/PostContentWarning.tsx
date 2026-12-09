import { EyeOff } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { Icon } from '@/components/ui/Icon';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';

export type PostContentWarningProps = Readonly<{
  imageCount: number | null;
  onPress: () => void;
  revealed: boolean;
  summary: string;
}>;

export function PostContentWarning({
  imageCount,
  onPress,
  revealed,
  summary,
}: PostContentWarningProps) {
  const metadata = imageCount ? `본문 · 이미지 ${imageCount}개` : '본문';
  const action = revealed ? '다시 가리기' : '보기';

  return (
    <PressableSurface
      accessibilityLabel={`${summary}, ${metadata}, ${action}`}
      accessibilityRole="button"
      accessibilityState={{ expanded: revealed }}
      aria-expanded={revealed}
      background="surface"
      onPress={(event) => {
        event.stopPropagation();
        onPress();
      }}
      radius={16}
      style={styles.root}
      testID="post-content-warning"
    >
      <Icon icon={EyeOff} size={20} />
      <View style={styles.copy}>
        <Text style={styles.summary} variant="labelM">
          {summary}
        </Text>
        <Text tone="secondary" variant="copyS">
          {metadata}
        </Text>
      </View>
      <Text numberOfLines={1} style={styles.action} variant="labelM">
        {action}
      </Text>
    </PressableSurface>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space[8],
    minHeight: 56,
    paddingHorizontal: space[24],
    paddingVertical: space[8],
  },
  copy: { flex: 1, gap: space[4], marginLeft: space[8], minWidth: 0 },
  summary: { flexShrink: 1 },
  action: { flexShrink: 0 },
});
