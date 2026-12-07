import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Separator } from '@/components/ui/Separator';
import { spacing } from '@/theme/tokens';
import { MobileWebRouteChrome } from './MobileWebRouteChrome';
import { NavigationDrawerTrigger } from './NavigationDrawerTrigger';
import { getShellLayout } from './shellLayout';

export function MobileWebRouteMenu() {
  const { width } = useWindowDimensions();

  return Platform.OS === 'web' && getShellLayout(true, width) === 'mobile' ? (
    <MobileWebRouteChrome>
      <View style={styles.menu}>
        <NavigationDrawerTrigger />
        <Separator style={styles.separator} />
      </View>
    </MobileWebRouteChrome>
  ) : null;
}

const styles = StyleSheet.create({
  menu: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 64,
    paddingBottom: 1,
    paddingHorizontal: spacing.lg,
  },
  separator: { bottom: 0, left: 0, position: 'absolute', right: 0 },
});
