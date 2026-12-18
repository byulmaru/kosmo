import { useContext, useEffect, useRef } from 'react';
import { Platform, Switch as NativeSwitch } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { FieldContext } from './Field';

export type SwitchProps = {
  accessibilityLabel?: string;
  disabled?: boolean;
  onValueChange: (value: boolean) => void;
  testID?: string;
  value: boolean;
};

export function Switch({
  accessibilityLabel,
  disabled = false,
  onValueChange,
  testID,
  value,
}: SwitchProps) {
  const theme = useTheme();
  const field = useContext(FieldContext);
  const isDisabled = disabled || (field?.disabled ?? false);
  const registerToggle = field?.registerToggle;
  const switchRef = useRef<NativeSwitch>(null);
  const describedBy = field?.describedBy;
  const invalid = field?.invalid ?? false;

  useEffect(() => {
    if (Platform.OS !== 'web') {
      return;
    }
    const input = switchRef.current as unknown as HTMLInputElement | null;
    if (!input?.setAttribute) {
      return;
    }
    if (describedBy) {
      input.setAttribute('aria-describedby', describedBy);
    } else {
      input.removeAttribute('aria-describedby');
    }
    if (invalid) {
      input.setAttribute('aria-invalid', 'true');
    } else {
      input.removeAttribute('aria-invalid');
    }
  }, [describedBy, invalid]);

  useEffect(() => {
    if (!registerToggle) {
      return;
    }
    registerToggle(() => {
      if (!isDisabled) {
        onValueChange(!value);
      }
    });
    return () => registerToggle(null);
  }, [isDisabled, onValueChange, registerToggle, value]);

  const offTrackColor = isDisabled ? theme.stateDisabledForeground : theme.borderStrong;
  const onTrackColor = isDisabled ? theme.actionPrimaryDisabled : theme.actionPrimaryPressed;

  const webOnThumbProps = { activeThumbColor: theme.fixedWhite };

  return (
    <NativeSwitch
      accessibilityHint={field?.hint}
      accessibilityLabel={accessibilityLabel ?? field?.label}
      {...webOnThumbProps}
      disabled={isDisabled}
      ios_backgroundColor={offTrackColor}
      onValueChange={onValueChange}
      ref={switchRef}
      testID={testID}
      thumbColor={theme.fixedWhite}
      trackColor={{ false: offTrackColor, true: onTrackColor }}
      value={value}
    />
  );
}
