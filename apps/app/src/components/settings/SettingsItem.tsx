import { ListItem } from '@/components/ui/ListItem';
import type { ReactNode } from 'react';

export type SettingsItemProps = {
  density?: 'default' | 'compact';
  description?: string;
  label: string;
  leading?: ReactNode;
  selected?: boolean;
  testID?: string;
  trailing?: ReactNode;
};

export function SettingsItem({
  density = 'default',
  description,
  label,
  leading,
  selected = false,
  testID,
  trailing,
}: SettingsItemProps) {
  return (
    <ListItem
      density={density}
      description={description}
      divider
      leading={leading}
      selected={selected}
      testID={testID}
      title={label}
      trailing={trailing}
    />
  );
}
