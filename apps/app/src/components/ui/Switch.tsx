import { useContext, useEffect } from 'react';
import { Switch as NativeSwitch } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { FieldContext } from './Field';

export type SwitchProps = {
  accessibilityLabel?: string;
  disabled?: boolean;
  onValueChange: (value: boolean) => void;
  testID?: string;
  value: boolean;
};

// 색은 토큰으로만 고정한다. RN Switch는 기본 색을 플랫폼마다 다르게 그려서 화면마다 색이 갈린다.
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

  // Field 라벨을 누르면 이 토글을 호출한다. 비활성이면 라벨 누르기도 무시해야 해서 등록 시점에 막는다.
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
  const onTrackColor = isDisabled ? theme.actionPrimaryDisabled : theme.actionPrimaryBase;
  // 웹 RN Switch는 켜진 상태의 thumb 색을 activeThumbColor로 읽는다. RN 타입에는 없어서 spread로 넘긴다.
  const webOnThumbProps = { activeThumbColor: theme.backgroundElevated };

  return (
    <NativeSwitch
      accessibilityHint={field?.description}
      accessibilityLabel={accessibilityLabel ?? field?.label}
      {...webOnThumbProps}
      disabled={isDisabled}
      ios_backgroundColor={offTrackColor}
      onValueChange={onValueChange}
      testID={testID}
      thumbColor={theme.backgroundElevated}
      trackColor={{ false: offTrackColor, true: onTrackColor }}
      value={value}
    />
  );
}
