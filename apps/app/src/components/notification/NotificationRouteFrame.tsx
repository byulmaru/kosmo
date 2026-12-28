import { useRouter } from 'expo-router';
import { Settings } from 'lucide-react-native';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { PageHeader } from '@/components/PageHeader';
import { MobileWebRouteChrome } from '@/components/shell/MobileWebRouteChrome';
import { NavigationDrawerTrigger } from '@/components/shell/NavigationDrawerTrigger';
import { getShellLayout } from '@/components/shell/shellLayout';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { useTranslation } from '@/i18n';
import { space } from '@/theme/tokens';
import { NotificationReadAllAction } from './NotificationReadAllContext';
import type { PropsWithChildren } from 'react';

export function NotificationRouteFrame({ children }: PropsWithChildren) {
  const router = useRouter();
  const { t } = useTranslation('settings');
  const { width } = useWindowDimensions();
  const mobileWeb = Platform.OS === 'web' && getShellLayout(true, width) === 'mobile';

  return (
    <>
      <MobileWebRouteChrome>
        <PageHeader
          leading={mobileWeb ? <NavigationDrawerTrigger /> : undefined}
          title="알림"
          trailing={
            <View style={styles.actions}>
              <NotificationReadAllAction />
              <IconButton
                accessibilityLabel={t('navigation.item.notifications.a11yLabel')}
                onPress={() => router.push('/settings/notifications')}
                size={44}
              >
                <Icon icon={Settings} size={24} />
              </IconButton>
            </View>
          }
        />
      </MobileWebRouteChrome>
      {children}
    </>
  );
}

const styles = StyleSheet.create({
  actions: { alignItems: 'center', flexDirection: 'row', gap: space[8] },
});
