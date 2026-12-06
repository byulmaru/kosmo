import { ListItem } from './ListItem';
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
    <ListItem
      accessibilityLabel={accessibilityLabel}
      description={description}
      disabled={disabled}
      highlighted={active}
      itemRole="option"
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
      variant="option"
    />
  );
}
