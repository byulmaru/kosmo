import { forwardRef, useId, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { borderWidths, layoutRecipes, radius, space, textStyles } from '@/theme/tokens';
import { TextInput } from './TextInput';
import type { ReactNode } from 'react';
import type { TextInput as NativeTextInput, TextStyle } from 'react-native';
import type { TextInputProps } from './TextInput';

type TextFieldProps = TextInputProps & {
  error?: string;
  label?: string;

  leading?: ReactNode;
};

export const TextField = forwardRef<NativeTextInput, TextFieldProps>(function TextField(
  {
    accessibilityHint,
    editable = true,
    error,
    label,
    leading,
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
          leading ? styles.boxWithLeading : undefined,
          {
            backgroundColor: editable ? theme.backgroundSurface : theme.stateDisabledSurface,
            borderColor: focused
              ? theme.borderDefault
              : error
                ? theme.feedbackDangerText
                : editable
                  ? theme.borderDefault
                  : theme.borderDisabled,
            borderWidth,
            ...(focused
              ? ({
                  outlineColor: error ? theme.feedbackDangerText : theme.stateFocusRing,
                  outlineOffset: 2,
                  outlineStyle: 'solid',
                  outlineWidth: borderWidths[2],
                } as unknown as TextStyle)
              : undefined),
          },
        ]}
      >
        {leading ? (
          <View style={{ paddingLeft: space[12] + borderWidths[1] - borderWidth }}>{leading}</View>
        ) : null}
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
              margin: -borderWidth,
              paddingHorizontal: space[12] + borderWidth,
              paddingVertical: space[8] + borderWidth,
            },
            leading ? styles.leadingInput : undefined,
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
          style={[styles.error, { color: theme.feedbackDangerText }]}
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
  boxWithLeading: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  input: {
    minHeight: 44,
  },

  leadingInput: {
    flex: 1,
    marginLeft: 0,
    paddingLeft: space[8],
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
