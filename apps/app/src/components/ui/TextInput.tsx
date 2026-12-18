import { forwardRef } from 'react';
import { StyleSheet, TextInput as NativeTextInput } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { useTextToneColor, useTextVariantStyle } from './Text';
import type { StyleProp, TextInputProps as NativeTextInputProps, TextStyle } from 'react-native';
import type { TextLayoutStyle } from '@/theme/layoutStyle';
import type { TextVariant } from './Text';

export type TextInputTone = 'default' | 'muted';

export type TextInputProps = Omit<
  NativeTextInputProps,
  | 'cursorColor'
  | 'placeholderTextColor'
  | 'selectionColor'
  | 'selectionHandleColor'
  | 'style'
  | 'underlineColorAndroid'
> & {
  style?: StyleProp<TextLayoutStyle>;
  tone?: TextInputTone;
  variant?: TextVariant;
};

export const TextInput = forwardRef<NativeTextInput, TextInputProps>(function TextInput(
  { editable = true, style, tone, variant, ...props },
  ref,
) {
  const theme = useTheme();
  const variantStyle = useTextVariantStyle(variant ?? 'copyL');
  const toneColor = useTextToneColor(tone ?? 'default');

  return (
    <NativeTextInput
      {...props}
      editable={editable}
      placeholderTextColor={editable ? theme.foregroundMuted : theme.stateDisabledForeground}
      ref={ref}
      style={[
        styles.input,
        variantStyle,
        { color: editable ? toneColor : theme.stateDisabledForeground },
        style,
      ]}
    />
  );
});

const styles = StyleSheet.create({
  input: {
    outlineStyle: 'solid',
    outlineWidth: 0,
  } as unknown as TextStyle,
});
