import { createContext, useCallback, useId, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { layoutRecipes, space } from '@/theme/tokens';
import { Text } from './Text';
import type { ReactElement } from 'react';

type FieldToggle = () => void;

export type FieldContextValue = {
  description?: string;

  describedBy?: string;
  disabled: boolean;

  hint?: string;
  invalid: boolean;
  label: string;
  registerToggle: (toggle: FieldToggle | null) => void;
};

export const FieldContext = createContext<FieldContextValue | null>(null);

export type FieldProps = {
  children: ReactElement;
  controlPosition?: 'start' | 'end';
  description?: string;
  disabled?: boolean;
  error?: string;
  label: string;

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
