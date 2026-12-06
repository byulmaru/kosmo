import { forwardRef } from 'react';
import { StyleSheet, TextInput as NativeTextInput } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { useTextToneColor, useTextVariantStyle } from './Text';
import type { StyleProp, TextInputProps as NativeTextInputProps, TextStyle } from 'react-native';
import type { TextLayoutStyle } from '@/theme/layoutStyle';
import type { TextVariant } from './Text';

export type TextInputTone = 'default' | 'muted';

// 색과 테두리는 이 기본 요소만 정한다. 배경, 테두리, 포커스 표시는 감싸는 쪽이 소유하므로
// style에 시각 키를 넣을 수 없다. 색 prop을 막는 이유도 같다.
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
  // 웹 TextInput은 포커스 때 기본 outline을 그린다. 포커스 표시는 감싸는 쪽이 맡으므로 여기서 지운다.
  input: {
    outlineStyle: 'solid',
    outlineWidth: 0,
  } as unknown as TextStyle,
});
