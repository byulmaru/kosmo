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

// 이모지는 시스템 글꼴이 그리므로 글꼴 패밀리와 색을 정하지 않는다. 줄 높이는 크기에 묶어
// 같은 크기의 이모지가 어느 화면에서나 같은 높이를 차지하게 한다.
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
