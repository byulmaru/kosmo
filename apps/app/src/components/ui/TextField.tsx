import { forwardRef, useId, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { borderWidths, layoutRecipes, radius, space, textStyles } from '@/theme/tokens';
import { TextInput } from './TextInput';
import type { TextInput as NativeTextInput, TextStyle } from 'react-native';
import type { TextInputProps } from './TextInput';

type TextFieldProps = TextInputProps & {
  error?: string;
  label?: string;
};

export const TextField = forwardRef<NativeTextInput, TextFieldProps>(function TextField(
  {
    accessibilityHint,
    editable = true,
    error,
    label,
    multiline = false,
    onBlur,
    onFocus,
    style,
    tone,
    variant,
    ...props
  },
  ref,
) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const borderWidth = focused ? borderWidths[2] : borderWidths[1];
  const errorId = useId();
  const webValidationProps =
    Platform.OS === 'web'
      ? { 'aria-describedby': error ? errorId : undefined, 'aria-invalid': Boolean(error) }
      : {};

  return (
    <View style={styles.wrapper}>
      {label ? (
        <Text style={[styles.label, { color: theme.foregroundPrimary }]}>{label}</Text>
      ) : null}
      <View
        style={[
          styles.box,
          {
            backgroundColor: editable ? theme.backgroundSurface : theme.stateDisabledSurface,
            borderColor: focused
              ? theme.borderDefault
              : error
                ? theme.feedbackDangerBorder
                : editable
                  ? theme.borderDefault
                  : theme.borderDisabled,
            borderWidth,
            ...(focused
              ? ({
                  outlineColor: error ? theme.feedbackDangerBorder : theme.stateFocusRing,
                  outlineOffset: 2,
                  outlineStyle: 'solid',
                  outlineWidth: borderWidths[2],
                } as unknown as TextStyle)
              : undefined),
          },
        ]}
      >
        <TextInput
          ref={ref}
          accessibilityHint={accessibilityHint}
          accessibilityLabel={props.accessibilityLabel ?? label}
          editable={editable}
          multiline={multiline}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          style={[
            styles.input,
            {
              // 테두리는 감싸는 상자가 그린다. 입력을 그 안쪽으로 밀면 높이와 글자 위치가 main과 달라지므로
              // 입력이 상자 테두리 자리까지 덮고 같은 크기로 안쪽 여백만 테두리 두께만큼 늘린다.
              margin: -borderWidth,
              paddingHorizontal: space[12] + borderWidth,
              paddingVertical: space[8] + borderWidth,
            },
            multiline && styles.multilineInput,
            style,
          ]}
          tone={tone}
          variant={variant ?? (multiline ? 'contentM' : 'copyL')}
          {...webValidationProps}
          {...props}
        />
      </View>
      {error ? (
        <Text
          accessibilityLiveRegion="polite"
          nativeID={errorId}
          style={[styles.error, { color: theme.feedbackDangerOnSubtle }]}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: { ...layoutRecipes.labelSupportStack },
  label: textStyles.uiLabelM,
  box: {
    borderRadius: radius[12],
    flexDirection: 'column',
  },
  input: {
    minHeight: 44,
  },
  multilineInput: {
    minHeight: 160,
    textAlignVertical: 'top',
  },
  error: textStyles.uiCopyS,
});

export const TextArea = forwardRef<NativeTextInput, TextFieldProps>(function TextArea(props, ref) {
  return <TextField {...props} ref={ref} multiline />;
});
