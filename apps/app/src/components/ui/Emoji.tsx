import { Text as NativeText } from 'react-native';
import type { ReactNode } from 'react';
import type { StyleProp, TextProps as NativeTextProps } from 'react-native';
import type { TextLayoutStyle } from '@/theme/layoutStyle';

export type EmojiSize = 20 | 24;

export type EmojiProps = Pick<NativeTextProps, 'accessibilityLabel' | 'testID'> & {
  children: ReactNode;
  size: EmojiSize;
  style?: StyleProp<TextLayoutStyle>;
};

const metrics = {
  20: { fontSize: 20, lineHeight: 24 },
  24: { fontSize: 24, lineHeight: 32 },
} as const satisfies Record<EmojiSize, { fontSize: number; lineHeight: number }>;

export function Emoji({ accessibilityLabel, children, size, style, testID }: EmojiProps) {
  return (
    <NativeText
      accessibilityLabel={accessibilityLabel}
      style={[metrics[size], { textAlign: 'center' }, style]}
      testID={testID}
    >
      {children}
    </NativeText>
  );
}
