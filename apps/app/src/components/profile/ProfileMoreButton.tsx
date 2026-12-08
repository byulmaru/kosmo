import { MoreHorizontal } from 'lucide-react-native';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import type { Ref } from 'react';
import type { View } from 'react-native';

type Props = {
  controlRef?: Ref<View>;
  disabled: boolean;
  expanded: boolean;
  onPress: () => void;
};

export function ProfileMoreButton({ controlRef, disabled, expanded, onPress }: Props) {
  return (
    <IconButton
      accessibilityLabel="더보기"
      accessibilityState={{ expanded, busy: disabled }}
      aria-haspopup="menu"
      aria-expanded={expanded}
      background={disabled ? 'disabled' : undefined}
      border={disabled ? 'disabled' : 'default'}
      controlRef={controlRef}
      disabled={disabled}
      focusRing="outset"
      onPress={onPress}
      size={40}
    >
      <Icon icon={MoreHorizontal} size={20} tone={disabled ? 'disabled' : 'default'} />
    </IconButton>
  );
}
