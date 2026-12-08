import { MenuItem } from './MenuItem';
import type { StyleProp } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';

export type ListboxOptionProps = {
  active?: boolean;
  description?: string;
  disabled?: boolean;
  label: string;
  nativeID?: string;
  onSelect: () => void;
  selected?: boolean;
  style?: StyleProp<LayoutStyle>;
};

export function ListboxOption({
  active = false,
  description,
  disabled = false,
  label,
  nativeID,
  onSelect,
  selected = false,
  style,
}: ListboxOptionProps) {
  const accessibilityLabel = description ? `${label}: ${description}` : label;

  return (
    <MenuItem
      accessibilityLabel={accessibilityLabel}
      description={description}
      disabled={disabled}
      highlighted={active}
      nativeID={nativeID}
      onPress={() => {
        if (!disabled) {
          onSelect();
        }
      }}
      radius={12}
      selected={selected}
      style={style}
      title={label}
      role="option"
    />
  );
}
