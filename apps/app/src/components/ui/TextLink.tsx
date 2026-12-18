import { useState } from 'react';
import { Platform, Text as NativeText } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { linkTextDecoration, TextNestingBoundary, useTextVariantStyle } from './Text';
import type { GestureResponderEvent } from 'react-native';
import type { TextProps } from './Text';

export type TextLinkProps = Omit<TextProps, 'tone'>;

type WebTextLinkProps = {
  onKeyDown?: (event: { key: string }) => void;
  onPointerCancel: () => void;
  onPointerDown: () => void;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onPointerUp: () => void;
  tabIndex?: -1 | 0;
};

export function TextLink({
  accessibilityRole = 'link',
  accessibilityState,
  children,
  disabled,
  onPress,
  onPressIn,
  onPressOut,
  ref,
  style,
  variant,
  ...props
}: TextLinkProps) {
  const theme = useTheme();
  const variantStyle = useTextVariantStyle(variant);
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);
  const web = Platform.OS === 'web';

  const keyboardOperable =
    web && !disabled && (props as { href?: unknown }).href == null && onPress !== undefined;
  const color = pressed
    ? theme.actionLinkPressed
    : hovered
      ? theme.actionLinkHover
      : theme.actionLinkBase;

  return (
    <NativeText
      {...props}
      accessibilityRole={accessibilityRole}
      accessibilityState={disabled ? { ...accessibilityState, disabled: true } : accessibilityState}
      aria-disabled={disabled ? true : undefined}
      disabled={disabled}
      onPress={disabled ? undefined : onPress}
      onPressIn={(event) => {
        if (disabled) {
          return;
        }
        setPressed(true);
        onPressIn?.(event);
      }}
      ref={ref}
      onPressOut={(event) => {
        setPressed(false);
        onPressOut?.(event);
      }}
      style={[variantStyle, { color }, linkTextDecoration, style]}
      {...(web
        ? ({
            ...(keyboardOperable
              ? {
                  onKeyDown: (event: { key: string }) => {
                    if (event.key === 'Enter') {
                      onPress?.(event as unknown as GestureResponderEvent);
                    }
                  },
                  tabIndex: 0,
                }
              : undefined),
            ...(disabled ? { tabIndex: -1 } : undefined),
            onPointerCancel: () => setPressed(false),
            onPointerDown: () => !disabled && setPressed(true),
            onPointerEnter: () => !disabled && setHovered(true),
            onPointerLeave: () => {
              setHovered(false);
              setPressed(false);
            },
            onPointerUp: () => setPressed(false),
          } as WebTextLinkProps)
        : undefined)}
    >
      <TextNestingBoundary>{children}</TextNestingBoundary>
    </NativeText>
  );
}
