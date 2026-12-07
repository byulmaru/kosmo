import { Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Surface } from '@/components/ui/Surface';
import { getShellLayout } from './shellLayout';
import type { PropsWithChildren } from 'react';
import type { LayoutStyle } from '@/theme/layoutStyle';

export function MobileWebRouteChrome({ children }: PropsWithChildren) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  return Platform.OS === 'web' && getShellLayout(true, width) === 'mobile' ? (
    <Surface
      style={
        {
          position: 'sticky',
          top: insets.top,
          zIndex: 10,
        } as unknown as LayoutStyle
      }
      tone="canvas"
    >
      {children}
    </Surface>
  ) : (
    children
  );
}
