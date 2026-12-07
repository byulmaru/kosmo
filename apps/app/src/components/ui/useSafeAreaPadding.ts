import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { LayoutStyle } from '@/theme/layoutStyle';

export function useSafeAreaPadding(padding = 0): LayoutStyle {
  const insets = useSafeAreaInsets();

  return {
    paddingBottom: padding + insets.bottom || undefined,
    paddingLeft: padding + insets.left || undefined,
    paddingRight: padding + insets.right || undefined,
    paddingTop: padding + insets.top || undefined,
  };
}
