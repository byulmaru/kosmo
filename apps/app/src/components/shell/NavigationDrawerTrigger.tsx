import { Menu } from 'lucide-react-native';
import { StyleSheet } from 'react-native';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { useShellChrome } from './ShellChromeContext';

export function NavigationDrawerTrigger() {
  const shellChrome = useShellChrome();

  return (
    <IconButton
      aria-controls={shellChrome?.navigationDrawerOpen ? 'mobile-sidebar' : undefined}
      accessibilityLabel="메뉴 열기"
      accessibilityState={{ expanded: shellChrome?.navigationDrawerOpen ?? false }}
      controlRef={shellChrome?.navigationDrawerTriggerRef}
      onPress={shellChrome?.openNavigationDrawer}
      style={styles.button}
      size={44}
    >
      <Icon icon={Menu} size={24} />
    </IconButton>
  );
}

const styles = StyleSheet.create({
  button: { alignItems: 'center', height: 44, justifyContent: 'center', width: 44 },
});
