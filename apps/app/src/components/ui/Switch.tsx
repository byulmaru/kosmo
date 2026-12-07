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
  const switchRef = useRef<NativeSwitch>(null);
  const describedBy = field?.describedBy;
  const invalid = field?.invalid ?? false;

  // RN Web은 알 수 없는 aria 속성을 role 없는 바깥 View에 달고 role="switch"는 안쪽 input이 가진다.
  // 스크린리더가 읽는 input에 도움말과 오류를 잇기 위해 ref(input)에 직접 설정한다.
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
  const onTrackColor = isDisabled ? theme.actionPrimaryDisabled : theme.actionPrimaryPressed;
  // 웹 RN Switch는 켜진 상태의 thumb 색을 activeThumbColor로 읽는다. RN 타입에는 없어서 spread로 넘긴다.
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
