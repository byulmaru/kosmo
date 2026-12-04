import { useRouter } from 'expo-router';
import { ChevronLeftIcon } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { PageHeader } from '@/components/PageHeader';
import { SettingsFollowingImportDetail } from '@/components/settings/SettingsFollowingImportDetail';
import { returnToSettingsParent } from '@/components/settings/settingsNavigation';
import { SettingsProfileMigrationDetail } from '@/components/settings/SettingsProfileMigrationDetail';
import { useSettingsDetailHeaderMode } from '@/components/settings/SettingsRouteContext';
import { MobileWebRouteChrome } from '@/components/shell/MobileWebRouteChrome';
import { IconButton } from '@/components/ui/IconButton';
import { RouteScrollContainer } from '@/components/ui/RouteScrollContainer';
import { withActorRoute } from '@/relay/ActorRouteBoundary';
import { useTheme } from '@/theme/ThemeProvider';
import { borderWidths, spacing, textStyles } from '@/theme/tokens';

function SettingsProfileMigrationRoute() {
  const router = useRouter();
  const theme = useTheme();
  const detailHeaderMode = useSettingsDetailHeaderMode();
  const backButton =
    detailHeaderMode === 'back' ? (
      <IconButton
        accessibilityLabel="설정으로 돌아가기"
        onPress={() => returnToSettingsParent('/settings/profile-migration', router)}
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
        <PageHeader leading={backButton} title="다른 서비스에서 이전" />
      </MobileWebRouteChrome>
      <View style={styles.sections}>
        <View style={[styles.section, styles.accountSection, { borderColor: theme.divider }]}>
          <Text accessibilityRole="header" style={[styles.sectionHeading, { color: theme.text }]}>
            계정 이전
          </Text>
          <SettingsProfileMigrationDetail />
        </View>
        <View style={styles.section}>
          <Text accessibilityRole="header" style={[styles.sectionHeading, { color: theme.text }]}>
            팔로잉 가져오기
          </Text>
          <SettingsFollowingImportDetail />
        </View>
      </View>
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
  accountSection: { borderBottomWidth: borderWidths[1] },
  section: { minWidth: 0, width: '100%' },
  sectionHeading: { ...textStyles.uiHeadingS, paddingHorizontal: spacing.lg },
  sections: { gap: spacing.xl, minWidth: 0, paddingTop: spacing.lg, width: '100%' },
  webRoot: { minWidth: 0, width: '100%' },
});

export default withActorRoute(SettingsProfileMigrationRoute);
