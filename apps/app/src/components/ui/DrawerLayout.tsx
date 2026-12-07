import { Drawer } from 'react-native-drawer-layout';
import { useElevation, useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/tokens';
import type { ComponentProps } from 'react';

type DrawerProps = ComponentProps<typeof Drawer>;

export type DrawerLayoutProps = Omit<DrawerProps, 'drawerStyle' | 'overlayStyle' | 'style'> & {
  drawerWidth: number;
};

// react-native-drawer-layout는 서랍 바탕과 가림막 기본색이 white와 rgba(0,0,0,.5)라서
// 테마와 맞지 않는다. 서랍을 Surface elevated 패널처럼 보이게 이 컴포넌트가 색과 모양을 정한다.
export function DrawerLayout({ drawerWidth, ...props }: DrawerLayoutProps) {
  const theme = useTheme();
  const elevation = useElevation();

  return (
    <Drawer
      {...props}
      drawerStyle={[
        elevation.overlay,
        {
          backgroundColor: theme.backgroundElevated,
          borderBottomRightRadius: radius[16],
          borderTopRightRadius: radius[16],
          height: '100%',
          maxWidth: '85%',
          minHeight: 0,
          overflow: 'hidden',
          width: drawerWidth,
        },
      ]}
      overlayStyle={{ backgroundColor: theme.overlayScrim }}
    />
  );
}
