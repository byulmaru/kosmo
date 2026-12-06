import { Platform } from 'react-native';
import { Text } from './Text';
import type { TextProps } from './Text';

export type VisuallyHiddenProps = Omit<TextProps, 'ref' | 'style' | 'tone' | 'variant'>;

// 화면에서는 1x1 영역에 잘라 숨기고, 접근성 트리에는 텍스트를 그대로 남긴다. 값은 웹의 sr-only
// 관례를 따른다. clip과 clipPath는 react-native-web이 키 목록 없이 CSS 선언으로 그대로 넘기므로
// 웹에서만 붙인다. 네이티브 style에 웹 전용 키를 넣지 않으려는 이유다.
const hiddenStyle = {
  height: 1,
  left: 0,
  margin: -1,
  overflow: 'hidden',
  position: 'absolute',
  top: 0,
  width: 1,
} as const;

const webHiddenStyle = {
  clip: 'rect(0 0 0 0)',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
};

export function VisuallyHidden(props: VisuallyHiddenProps) {
  return (
    <Text
      {...props}
      pointerEvents="none"
      style={Platform.OS === 'web' ? [hiddenStyle, webHiddenStyle] : hiddenStyle}
    />
  );
}
