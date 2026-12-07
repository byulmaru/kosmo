import { createContext, useCallback, useId, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { layoutRecipes, space } from '@/theme/tokens';
import { Text } from './Text';
import type { ReactElement } from 'react';

type FieldToggle = () => void;

export type FieldContextValue = {
  description?: string;
  // 웹 컨트롤의 aria-describedby 값이다. 있는 도움말과 오류 id만 공백으로 잇는다.
  describedBy?: string;
  disabled: boolean;
  // 네이티브 accessibilityHint 값이다. 도움말에 오류가 있으면 이어 붙인다.
  hint?: string;
  invalid: boolean;
  label: string;
  registerToggle: (toggle: FieldToggle | null) => void;
};

// 컨트롤이 라벨과 도움말을 알고 라벨 누르기를 자기 토글에 연결하도록 Field와 Switch가 함께 쓴다.
export const FieldContext = createContext<FieldContextValue | null>(null);

export type FieldProps = {
  children: ReactElement;
  controlPosition?: 'start' | 'end';
  description?: string;
  disabled?: boolean;
  error?: string;
  label: string;
  // body는 체크 문장처럼 본문 크기 글을 컨트롤 옆에 둘 때 쓴다. label은 입력 컨트롤의 이름표 모양이다.
  labelVariant?: 'label' | 'body';
};

export function Field({
  children,
  controlPosition = 'end',
  description,
  disabled = false,
  error,
  label,
  labelVariant = 'label',
}: FieldProps) {
  const body = labelVariant === 'body';
  const toggleRef = useRef<FieldToggle | null>(null);
  const registerToggle = useCallback((toggle: FieldToggle | null) => {
    toggleRef.current = toggle;
  }, []);
  const descriptionId = useId();
  const errorId = useId();
  const describedBy =
    [description ? descriptionId : null, error ? errorId : null].filter(Boolean).join(' ') ||
    undefined;
  const hint = [description, error].filter(Boolean).join(' ') || undefined;
  const invalid = Boolean(error);
  const contextValue = useMemo(
    () => ({ description, describedBy, disabled, hint, invalid, label, registerToggle }),
    [description, describedBy, disabled, hint, invalid, label, registerToggle],
  );

  // 라벨은 컨트롤의 접근 이름으로도 읽히므로 보조기술에는 따로 노출하지 않는다.
  const labelNode = (
    <Pressable
      accessible={false}
      disabled={disabled}
      onPress={() => toggleRef.current?.()}
      style={styles.labelPressable}
    >
      {body ? (
        <Text tone="secondary" variant="copyM">
          {label}
        </Text>
      ) : (
        <Text tone={disabled ? 'disabled' : 'default'} variant="labelM">
          {label}
        </Text>
      )}
    </Pressable>
  );

  return (
    <FieldContext.Provider value={contextValue}>
      <View style={body ? styles.bodyRow : styles.row}>
        {controlPosition === 'start' ? children : null}
        <View style={styles.copy}>
          {labelNode}
          {description ? (
            <Text nativeID={descriptionId} tone="secondary" variant="copyS">
              {description}
            </Text>
          ) : null}
          {error ? (
            <Text accessibilityRole="alert" nativeID={errorId} tone="danger" variant="copyS">
              {error}
            </Text>
          ) : null}
        </View>
        {controlPosition === 'end' ? children : null}
      </View>
    </FieldContext.Provider>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', flexDirection: 'row', gap: space[12] },
  bodyRow: { alignItems: 'center', flexDirection: 'row', gap: space[8], minHeight: 48 },
  copy: { ...layoutRecipes.labelSupportStack, flex: 1, minWidth: 0 },
  labelPressable: { alignSelf: 'flex-start' },
});
