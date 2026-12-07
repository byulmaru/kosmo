import { Slot, Stack, usePathname } from 'expo-router';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { PageHeader } from '@/components/PageHeader';
import { getSettingsMenuSelection } from '@/components/settings/settingsNavigation';
import { SettingsNavigationList } from '@/components/settings/SettingsNavigationList';
import { SettingsRouteProvider } from '@/components/settings/SettingsRouteContext';
import { getShellLayout } from '@/components/shell/shellLayout';
import { Separator } from '@/components/ui/Separator';
import type { ReactNode } from 'react';
import type { SettingsDetailHeaderMode } from '@/components/settings/SettingsRouteContext';

export const unstable_settings = {
  anchor: Platform.OS === 'web' ? undefined : 'index',
};

export default function SettingsLayout() {
  return (
    <SettingsRouteLayout>
      {Platform.OS === 'web' ? <Slot /> : <Stack screenOptions={{ headerShown: false }} />}
    </SettingsRouteLayout>
  );
}

export function SettingsRouteLayout({ children }: { children?: ReactNode }) {
  const pathname = usePathname();
  const { width } = useWindowDimensions();
  const web = Platform.OS === 'web';
  const layout = getShellLayout(web, width);
  const root = pathname === '/settings' || pathname === '/settings/';
  const selected = getSettingsMenuSelection(pathname);
  const detailHeaderMode: SettingsDetailHeaderMode = root ? 'plain' : 'back';

  if (layout === 'full') {
    return (
      <SettingsRouteProvider detailHeaderMode={detailHeaderMode}>
        <View style={styles.workspace} testID="settings-workspace">
          <View style={styles.masterPane} testID="settings-master-pane">
            <View style={styles.masterContent}>
              <PageHeader title="설정" />
              <SettingsNavigationList density="compact" pathname={pathname} selected={selected} />
            </View>
            <Separator orientation="vertical" tone="default" />
          </View>
          <View style={styles.detailPane} testID="settings-detail-pane">
            {children}
          </View>
        </View>
      </SettingsRouteProvider>
    );
  }

  return (
    <SettingsRouteProvider detailHeaderMode={detailHeaderMode}>
      {web ? (
        <View style={styles.onePane}>{children}</View>
      ) : (
        <View style={styles.nativeOnePane}>{children}</View>
      )}
    </SettingsRouteProvider>
  );
}

const styles = StyleSheet.create({
  workspace: { flex: 1, flexDirection: 'row', minHeight: '100%', minWidth: 0, width: '100%' },
  masterPane: { flexDirection: 'row', flexShrink: 0, minWidth: 0, width: 320 },
  masterContent: { flex: 1, minWidth: 0 },
  detailPane: { flex: 1, minWidth: 0 },
  onePane: { minHeight: '100%', minWidth: 0, width: '100%' },
  nativeOnePane: { flex: 1, minWidth: 0, width: '100%' },
});
