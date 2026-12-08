import { XIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { Icon } from '@/components/ui/Icon';
import { ICON_BUTTON_TARGET_SIZE, IconButton } from '@/components/ui/IconButton';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';

export const PROFILE_TAG_CHIP_VISUAL_SIZE = 32;

export type ProfileTagChipProps =
  | {
      disabled?: never;
      label?: never;
      name: string;
      onRemove?: never;
      removable: false;
    }
  | {
      disabled?: boolean;
      label?: string;
      name: string;
      onRemove: () => void;
      removable: true;
    };

export function ProfileTagChip(props: ProfileTagChipProps) {
  const { label, name, removable } = props;
  const displayLabel = label ?? `#${name}`;
  const chip = (
    <Surface
      border="default"
      radius="full"
      style={[styles.root, removable && styles.removableChip]}
      testID="profile-tag-chip"
      tone="surface"
    >
      <Text
        accessibilityLabel={displayLabel}
        ellipsizeMode="tail"
        numberOfLines={1}
        style={styles.text}
        variant="copyM"
      >
        {displayLabel}
      </Text>
    </Surface>
  );

  if (!removable) {
    return chip;
  }

  const { disabled = false, onRemove } = props;
  const removeActionTargetInset = (ICON_BUTTON_TARGET_SIZE - PROFILE_TAG_CHIP_VISUAL_SIZE) / 2;

  return (
    <View
      style={[
        styles.removableRoot,
        { minHeight: ICON_BUTTON_TARGET_SIZE, paddingRight: removeActionTargetInset },
      ]}
    >
      {chip}
      <IconButton
        accessibilityLabel={`${displayLabel} 제거`}
        disabled={disabled}
        onPress={onRemove}
        style={styles.removeTarget}
        size={PROFILE_TAG_CHIP_VISUAL_SIZE}
        testID="profile-tag-remove-button"
      >
        <Icon icon={XIcon} size={20} />
      </IconButton>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    flexDirection: 'row',
    height: PROFILE_TAG_CHIP_VISUAL_SIZE,
    maxWidth: '100%',
    paddingHorizontal: space[8],
  },
  removableChip: {
    paddingRight: PROFILE_TAG_CHIP_VISUAL_SIZE,
    pointerEvents: 'none',
  },
  removableRoot: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
    maxWidth: '100%',
    minWidth: 0,
    position: 'relative',
  },
  removeTarget: {
    position: 'absolute',
    right: 0,
  },
  text: { flexShrink: 1 },
});
