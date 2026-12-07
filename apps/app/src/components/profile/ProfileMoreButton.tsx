import { MoreHorizontal } from 'lucide-react-native';
import { IconButton } from '@/components/ui/IconButton';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSizes } from '@/theme/tokens';
import type { Ref } from 'react';
import type { View } from 'react-native';

type Props = {
  controlRef?: Ref<View>;
  disabled: boolean;
  expanded: boolean;
  onPress: () => void;
};

export function ProfileMoreButton({ controlRef, disabled, expanded, onPress }: Props) {
  const theme = useTheme();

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
      touchTarget="platform"
    >
      <MoreHorizontal
        color={disabled ? theme.stateDisabledForeground : theme.foregroundPrimary}
        size={iconSizes[20]}
      />
    </IconButton>
  );
}
