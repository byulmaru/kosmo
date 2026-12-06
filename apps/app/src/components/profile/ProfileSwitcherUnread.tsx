import { StyleSheet } from 'react-native';
import { Badge } from '@/components/ui/Badge';

type IndicatorProps = Readonly<{
  compact: boolean;
  visible: boolean;
}>;

export function ProfileSwitcherUnreadIndicator({ compact, visible }: IndicatorProps) {
  if (!visible) {
    return null;
  }

  if (compact) {
    return (
      <Badge
        dot
        ring
        size={12}
        style={styles.compactIndicator}
        testID="profile-switcher-closed-unread"
        tone="primary"
      />
    );
  }

  return (
    <Badge
      dot
      style={styles.wideIndicator}
      testID="profile-switcher-closed-unread"
      tone="primary"
    />
  );
}

export function ProfileSwitcherUnreadBadge({ count }: Readonly<{ count?: number | null }>) {
  if (!count || count < 1) {
    return null;
  }

  return <Badge count={count} testID="profile-switcher-unread-count" tone="primary" />;
}

const styles = StyleSheet.create({
  compactIndicator: {
    position: 'absolute',
    right: 0,
    top: 0,
  },
  wideIndicator: {
    position: 'absolute',
    right: -9,
    top: -4,
  },
});
