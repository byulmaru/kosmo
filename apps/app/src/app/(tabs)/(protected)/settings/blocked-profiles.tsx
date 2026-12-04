import { useIsFocused, useRouter } from 'expo-router';
import { ChevronLeftIcon } from 'lucide-react-native';
import { useRef } from 'react';
import { StyleSheet } from 'react-native';
import { PageHeader } from '@/components/PageHeader';
import { PaginationScrollView } from '@/components/pagination/PaginationScrollView';
import { SettingsBlockedProfiles } from '@/components/settings/SettingsBlockedProfiles';
import { returnToSettingsParent } from '@/components/settings/settingsNavigation';
import { useSettingsDetailHeaderMode } from '@/components/settings/SettingsRouteContext';
import { MobileWebRouteChrome } from '@/components/shell/MobileWebRouteChrome';
import { IconButton } from '@/components/ui/IconButton';
import { withActorRoute } from '@/relay/ActorRouteBoundary';
import { useTheme } from '@/theme/ThemeProvider';
import type { Text } from 'react-native';

function SettingsBlockedProfilesRoute() {
  const active = useIsFocused();
  const router = useRouter();
  const theme = useTheme();
  const detailHeaderMode = useSettingsDetailHeaderMode();
  const headingRef = useRef<Text>(null);
  const backButton =
    detailHeaderMode === 'back' ? (
      <IconButton
        accessibilityLabel="뮤트 및 차단으로 돌아가기"
        onPress={() => returnToSettingsParent('/settings/blocked-profiles', router)}
        style={styles.backButton}
        targetSize={44}
      >
        <ChevronLeftIcon color={theme.text} size={20} strokeWidth={2} />
      </IconButton>
    ) : undefined;

  return (
    <PaginationScrollView
      nativeScrollProps={{
        contentContainerStyle: styles.nativeContent,
        style: styles.nativeRoot,
      }}
      webStyle={styles.webRoot}
    >
      <MobileWebRouteChrome>
        <PageHeader leading={backButton} title="차단한 프로필" titleRef={headingRef} />
      </MobileWebRouteChrome>
      <SettingsBlockedProfiles
        active={active}
        onUnblockSuccess={() => headingRef.current?.focus()}
      />
    </PaginationScrollView>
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

export default withActorRoute(SettingsBlockedProfilesRoute);
