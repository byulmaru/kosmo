import { Text as NativeText } from 'react-native';
import {
  isHeadingVariant,
  TextNestingBoundary,
  useTextToneColor,
  useTextVariantStyle,
} from './textBase';
import type { Ref } from 'react';
import type { StyleProp, TextProps as NativeTextProps } from 'react-native';
import type { TextLayoutStyle } from './layoutStyle';
import type { TextTone, TextVariant } from './textBase';

export type { TextTone, TextVariant };

export type TextProps = Omit<NativeTextProps, 'style'> & {
  ref?: Ref<NativeText>;
  style?: StyleProp<TextLayoutStyle>;
  tone?: TextTone;
  variant?: TextVariant;
};

export function Text({
  accessibilityRole,
  children,
  ref,
  role,
  style,
  tone,
  variant,
  ...props
}: TextProps) {
  const variantStyle = useTextVariantStyle(variant);
  const color = useTextToneColor(tone);

  return (
    <NativeText
      {...props}
      accessibilityRole={
        accessibilityRole ??
        (role === undefined && isHeadingVariant(variant) ? 'header' : undefined)
      }
      ref={ref}
      role={role}
      style={[variantStyle, color === undefined ? undefined : { color }, style]}
    >
      <TextNestingBoundary>{children}</TextNestingBoundary>
    </NativeText>
  );
}
