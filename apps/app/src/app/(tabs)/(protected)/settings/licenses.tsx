import { useRouter } from 'expo-router';
import { ChevronLeftIcon } from 'lucide-react-native';
import { StyleSheet } from 'react-native';
import { PageHeader } from '@/components/PageHeader';
import { OpenSourceLicenseList } from '@/components/settings/OpenSourceLicenseList';
import { returnToSettingsParent } from '@/components/settings/settingsNavigation';
import { useSettingsDetailHeaderMode } from '@/components/settings/SettingsRouteContext';
import { MobileWebRouteChrome } from '@/components/shell/MobileWebRouteChrome';
import { IconButton } from '@/components/ui/IconButton';
import { RouteScrollContainer } from '@/components/ui/RouteScrollContainer';
import openSourceLicenseData from '@/data/open-source-licenses.json';
import { withActorRoute } from '@/relay/ActorRouteBoundary';
import { useTheme } from '@/theme/ThemeProvider';

function SettingsLicensesRoute() {
  const router = useRouter();
  const theme = useTheme();
  const detailHeaderMode = useSettingsDetailHeaderMode();
  const backButton =
    detailHeaderMode === 'back' ? (
      <IconButton
        accessibilityLabel="정보로 돌아가기"
        onPress={() => returnToSettingsParent('/settings/licenses', router)}
        style={styles.backButton}
        targetSize={44}
      >
        <ChevronLeftIcon color={theme.text} size={20} strokeWidth={2} />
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
        <PageHeader leading={backButton} title="오픈소스 라이선스" />
      </MobileWebRouteChrome>
      <OpenSourceLicenseList notices={openSourceLicenseData.notices} />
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

export default withActorRoute(SettingsLicensesRoute);
