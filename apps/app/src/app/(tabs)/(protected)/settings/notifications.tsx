import { useRouter } from 'expo-router';
import { ChevronLeftIcon } from 'lucide-react-native';
import { StyleSheet } from 'react-native';
import { PageHeader } from '@/components/PageHeader';
import { DevicePushSetting } from '@/components/settings/DevicePushSetting';
import { returnToSettingsParent } from '@/components/settings/settingsNavigation';
import { SettingsNotificationPreferences } from '@/components/settings/SettingsNotificationPreferences';
import { useSettingsDetailHeaderMode } from '@/components/settings/SettingsRouteContext';
import { MobileWebRouteChrome } from '@/components/shell/MobileWebRouteChrome';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { RouteScrollContainer } from '@/components/ui/RouteScrollContainer';
import { useTranslation } from '@/i18n';
import { withActorRoute } from '@/relay/ActorRouteBoundary';

function SettingsNotificationsRoute() {
  const router = useRouter();
  const detailHeaderMode = useSettingsDetailHeaderMode();
  const { t } = useTranslation('settings');
  const backButton =
    detailHeaderMode === 'back' ? (
      <IconButton
        accessibilityLabel="설정으로 돌아가기"
        onPress={() => returnToSettingsParent('/settings/notifications', router)}
        style={styles.backButton}
        size={44}
      >
        <Icon icon={ChevronLeftIcon} size={20} />
      </IconButton>
    ) : undefined;

  return (
    <RouteScrollContainer
      nativeScrollProps={{
        contentContainerStyle: styles.nativeContent,
        style: styles.nativeRoot,
      }}
      webStyle={styles.webRoot}
    >
      <MobileWebRouteChrome>
        <PageHeader leading={backButton} title={t('notification.preference.title')} />
      </MobileWebRouteChrome>
      <DevicePushSetting />
      <SettingsNotificationPreferences />
    </RouteScrollContainer>
  );
}

const styles = StyleSheet.create({
  backButton: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    minHeight: 44,
    width: 44,
  },
  nativeContent: { flexGrow: 1, minWidth: 0, width: '100%' },
  nativeRoot: { flex: 1, minWidth: 0, width: '100%' },
  webRoot: { minWidth: 0, width: '100%' },
});

export default withActorRoute(SettingsNotificationsRoute);
