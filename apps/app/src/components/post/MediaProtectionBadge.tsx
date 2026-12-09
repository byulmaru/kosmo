import { ShieldIcon } from 'lucide-react-native';
import { StyleSheet } from 'react-native';
import { Icon } from '@/components/ui/Icon';
import { Surface } from '@/components/ui/Surface';
import { Tooltip } from '@/components/ui/Tooltip';

export function MediaProtectionBadge() {
  return (
    <Tooltip label={'AI 학습방지 필터가 적용되었어요.\n이 표시는 나에게만 보여요.'}>
      <Surface
        accessibilityElementsHidden
        aria-hidden
        importantForAccessibility="no-hide-descendants"
        padding={4}
        pointerEvents="none"
        radius="full"
        style={styles.badge}
        testID="media-protection-badge"
        tone="scrim"
      >
        <Icon icon={ShieldIcon} size={16} tone="onMedia" />
      </Surface>
    </Tooltip>
  );
}

const styles = StyleSheet.create({
  badge: { alignItems: 'center', justifyContent: 'center' },
});
