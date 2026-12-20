import { createContext, useContext } from 'react';
import { Text as NativeText } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { textStyles } from '@/theme/tokens';
import type { ReactNode, Ref } from 'react';
import type { StyleProp, TextProps as NativeTextProps, TextStyle } from 'react-native';
import type { TextLayoutStyle } from '@/theme/layoutStyle';
import type { ThemeColors } from '@/theme/tokens';

export type TextVariant =
  | 'headingM'
  | 'headingS'
  | 'copyL'
  | 'copyM'
  | 'copyS'
  | 'labelL'
  | 'labelM'
  | 'labelS'
  | 'contentM'
  | 'contentL';

export type TextTone =
  | 'default'
  | 'secondary'
  | 'muted'
  | 'disabled'
  | 'inverse'
  | 'danger'
  | 'link'
  | 'onMedia'
  | 'onPrimary';

const variantStyles = {
  headingM: textStyles.uiHeadingM,
  headingS: textStyles.uiHeadingS,
  copyL: textStyles.uiCopyL,
  copyM: textStyles.uiCopyM,
  copyS: textStyles.uiCopyS,
  labelL: textStyles.uiLabelL,
  labelM: textStyles.uiLabelM,
  labelS: textStyles.uiLabelS,
  contentM: textStyles.contentM,
  contentL: textStyles.contentL,
} as const satisfies Record<TextVariant, TextStyle>;

const toneColorKeys = {
  default: 'foregroundPrimary',
  secondary: 'foregroundSecondary',
  muted: 'foregroundMuted',
  disabled: 'foregroundDisabled',
  inverse: 'foregroundInverse',
  danger: 'feedbackDangerText',
  link: 'actionLinkBase',
  onMedia: 'fixedWhite',
  onPrimary: 'actionPrimaryOnBase',
} as const satisfies Record<TextTone, keyof ThemeColors>;

export const linkTextDecoration = { textDecorationLine: 'underline' } as const satisfies TextStyle;

const TextNestingContext = createContext(false);

export function TextNestingBoundary({ children }: { children: ReactNode }) {
  const nested = useContext(TextNestingContext);
  return nested ? (
    children
  ) : (
    <TextNestingContext.Provider value>{children}</TextNestingContext.Provider>
  );
}

export function useTextVariantStyle(variant: TextVariant | undefined): TextStyle | undefined {
  const nested = useContext(TextNestingContext);
  const resolved = variant ?? (nested ? undefined : 'copyL');
  return resolved === undefined ? undefined : variantStyles[resolved];
}

export function useTextToneColor(tone: TextTone | undefined): string | undefined {
  const theme = useTheme();
  const nested = useContext(TextNestingContext);
  const resolved = tone ?? (nested ? undefined : 'default');
  return resolved === undefined ? undefined : theme[toneColorKeys[resolved]];
}

export function isHeadingVariant(variant: TextVariant | undefined): boolean {
  return variant === 'headingM' || variant === 'headingS';
}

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
      style={[
        variantStyle,
        color === undefined ? undefined : { color },
        tone === 'link' ? linkTextDecoration : undefined,
        style,
      ]}
    >
      <TextNestingBoundary>{children}</TextNestingBoundary>
    </NativeText>
  );
}
