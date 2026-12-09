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

// 사진 위 IconButton처럼 컨트롤이 아이콘 색을 정하는 곳에서 호출부가 tone을 반복하지 않게 한다.
export const IconToneContext = createContext<TextTone | undefined>(undefined);

// 크고 작은 아이콘이 같은 획 굵기로 보이지 않도록 48과 64만 얇게 그린다.
function strokeWidthFor(size: IconSize): number {
  return size === 48 || size === 64 ? 1.5 : 2;
}

// react-native-svg가 Svg에 aria 속성을 웹과 네이티브 모두에서 전달한다고 보장할 수 없어서
// 아이콘을 View로 감싸 접근성 트리에서 숨긴다. View는 아이콘과 같은 크기만 가져 레이아웃을 바꾸지 않는다.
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
