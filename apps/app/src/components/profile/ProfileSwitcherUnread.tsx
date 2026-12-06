import { StyleSheet, View } from 'react-native';
import { Badge } from '@/components/ui/Badge';

type IndicatorProps = Readonly<{
  compact: boolean;
  visible: boolean;
}>;

export function ProfileSwitcherUnreadIndicator({ compact, visible }: IndicatorProps) {
  if (!visible) {
    return null;
  }

  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={compact ? styles.compactIndicator : styles.wideIndicator}
      testID="profile-switcher-closed-unread"
    >
      {compact ? <Badge dot size={12} ring tone="primary" /> : <Badge dot tone="primary" />}
    </View>
  );
}

export function ProfileSwitcherUnreadBadge({ count }: Readonly<{ count?: number | null }>) {
  if (!count || count < 1) {
    return null;
  }

  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      testID="profile-switcher-unread-count"
    >
      <Badge count={count} tone="primary" />
    </View>
  );
}

const styles = StyleSheet.create({
  compactIndicator: {
    height: 12,
    position: 'absolute',
    right: 0,
    top: 0,
    width: 12,
  },
  wideIndicator: {
    height: 8,
    position: 'absolute',
    right: -9,
    top: -4,
    width: 8,
  },
});
