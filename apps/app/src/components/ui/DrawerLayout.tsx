import { Drawer } from 'react-native-drawer-layout';
import { useElevation, useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/tokens';
import type { ComponentProps } from 'react';

type DrawerProps = ComponentProps<typeof Drawer>;

export type DrawerLayoutProps = Omit<DrawerProps, 'drawerStyle' | 'overlayStyle' | 'style'> & {
  drawerWidth: number;
};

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
