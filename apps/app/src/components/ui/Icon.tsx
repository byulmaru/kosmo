import { createContext, useContext } from 'react';
import { View } from 'react-native';
import { useTextToneColor } from './Text';
import type { LucideIcon } from 'lucide-react-native';
import type { TextTone } from './Text';

export type IconSize = 16 | 18 | 20 | 24 | 48 | 64;

export type IconProps = {
  icon: LucideIcon;
  size: IconSize;
  tone?: TextTone;
};

export const IconToneContext = createContext<TextTone | undefined>(undefined);

function strokeWidthFor(size: IconSize): number {
  return size === 48 || size === 64 ? 1.5 : 2;
}

export function Icon({ icon: Glyph, size, tone }: IconProps) {
  const contextTone = useContext(IconToneContext);
  const color = useTextToneColor(tone ?? contextTone ?? 'default');

  return (
    <View
      accessibilityElementsHidden
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={{ height: size, width: size }}
    >
      <Glyph color={color} size={size} strokeWidth={strokeWidthFor(size)} />
    </View>
  );
}
