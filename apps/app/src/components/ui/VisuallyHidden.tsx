import { Platform } from 'react-native';
import { Text } from './Text';
import type { TextProps } from './Text';

export type VisuallyHiddenProps = Omit<TextProps, 'ref' | 'style' | 'tone' | 'variant'>;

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
