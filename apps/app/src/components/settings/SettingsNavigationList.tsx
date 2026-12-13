import { ChevronDownIcon } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';
import { graphql, useFragment } from 'react-relay';
import { getNativeNotificationPermissionStatus } from '@/components/native-push/nativePushClient';
import { useRequestNativePushPermissionAndSync } from '@/components/native-push/nativePushPermissionContext';
import { useWebPushPermission } from '@/components/native-push/webPushPermissionContext';
import { ProfileListItemRow } from '@/components/profile/ProfileListItemRow';
import { useShellChrome } from '@/components/shell/ShellChromeContext';
import { Icon } from '@/components/ui/Icon';
import { ListItem } from '@/components/ui/ListItem';
import { LoadingIndicator } from '@/components/ui/LoadingIndicator';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Separator } from '@/components/ui/Separator';
import { Text } from '@/components/ui/Text';
import { useToast } from '@/components/ui/ToastProvider';
import { getPublicConfig } from '@/config/public';
import { useTranslation } from '@/i18n';
import { useThemePreference } from '@/theme/ThemePreferenceProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { layoutRecipes, space } from '@/theme/tokens';
import { SettingsItem } from './SettingsItem';
import { SettingsLinkRow } from './SettingsLinkRow';
import type { SettingsNavigationList_profile$key } from './__generated__/SettingsNavigationList_profile.graphql';

type SettingsDestination =
  | 'profile'
  | 'profile-migration'
  | 'mute-and-block'
  | 'theme'
  | 'natural-language-mute'
  | 'info'
  | 'account-deletion';

const settingsNavigationListProfileFragment = graphql`
  fragment SettingsNavigationList_profile on Profile {
    displayName
    relativeHandle
    ...ProfileListItemRow_profile
  }
`;

export function SettingsNavigationList({
  density = 'default',
  pathname,
  selected,
}: {
  density?: 'default' | 'compact';
  pathname?: string;
  selected?: SettingsDestination;
}) {
  const shellChrome = useShellChrome();
  const selectedProfileRef = shellChrome?.selectedProfile ?? null;
  // While the shell loads the actor, show an empty row instead of the "select a profile" prompt.
  const profileLoading = shellChrome != null && shellChrome.selectedProfile === undefined;
  const selectedProfile = useFragment<SettingsNavigationList_profile$key>(
    settingsNavigationListProfileFragment,
    selectedProfileRef,
  );
  const themePreference = useThemePreference();
  const { t } = useTranslation('settings');
  const themePreferenceLabel = {
    dark: t('navigation.themePreference.dark'),
    light: t('navigation.themePreference.light'),
    system: t('navigation.themePreference.system'),
  }[themePreference];
  const profilePickerAccessibilityLabel = selectedProfile
    ? t('navigation.profilePicker.switchFrom', {
        name: `${selectedProfile.displayName ?? selectedProfile.relativeHandle}${
          selectedProfile.displayName != null ? ` ${selectedProfile.relativeHandle}` : ''
        }`,
      })
    : t('navigation.profilePicker.select');

  return (
    <View
      accessibilityLabel={t('navigation.label')}
      role="navigation"
      style={[layoutRecipes.listStack, styles.root]}
    >
      <View style={styles.section}>
        <View
          style={[
            styles.sectionHeadingContainer,
            density === 'compact' ? styles.sectionHeadingContainerCompact : undefined,
          ]}
        >
          <Text accessibilityRole="header" tone="secondary" variant="labelS">
            {t('navigation.group.profile')}
          </Text>
        </View>
        {shellChrome ? (
          <PressableSurface
            accessibilityLabel={profilePickerAccessibilityLabel}
            accessibilityRole="button"
            disabled={profileLoading}
            disabledAppearance="none"
            onPress={profileLoading ? undefined : shellChrome.openProfileSwitcher}
            radius={8}
            style={styles.profileTrigger}
          >
            {selectedProfile ? (
              <ProfileListItemRow divider="none" profile={selectedProfile}>
                <Icon icon={ChevronDownIcon} size={20} tone="secondary" />
              </ProfileListItemRow>
            ) : (
              <View style={[layoutRecipes.listRow, styles.profileSelectionFallback]}>
                {profileLoading ? null : (
                  <Text variant="labelM">{t('navigation.profilePicker.select')}</Text>
                )}
                <Icon icon={ChevronDownIcon} size={20} tone="secondary" />
              </View>
            )}
          </PressableSurface>
        ) : null}
        <SettingsLinkRow
          accessibilityLabel={t('navigation.item.general.a11yLabel')}
          density={density}
          href="/settings/profile"
          label={t('navigation.item.general.label')}
          primary
          currentPage={
            pathname === '/settings/profile' || pathname === '/settings/default-post-visibility'
          }
          selected={selected === 'profile'}
        />
        <SettingsLinkRow
          accessibilityLabel={t('navigation.item.muteAndBlock.a11yLabel')}
          density={density}
          href="/settings/mute-and-block"
          label={t('navigation.item.muteAndBlock.label')}
          primary
          currentPage={pathname === '/settings/mute-and-block'}
          selected={selected === 'mute-and-block'}
        />
        <SettingsLinkRow
          accessibilityLabel={t('navigation.item.profileMigration.a11yLabel')}
          density={density}
          href="/settings/profile-migration"
          label={t('navigation.item.profileMigration.label')}
          primary
          currentPage={
            pathname === '/settings/profile-migration' || pathname === '/settings/following-import'
          }
          selected={selected === 'profile-migration'}
        />
        <SettingsLinkRow
          accessibilityLabel={t('navigation.item.smartFilter.a11yLabel')}
          density={density}
          href="/settings/natural-language-mute"
          label={t('navigation.item.smartFilter.label')}
          primary
          currentPage={
            pathname === '/settings/natural-language-mute' || pathname === '/settings/labs'
          }
          selected={selected === 'natural-language-mute'}
        />
      </View>
      <View style={styles.section}>
        <View
          style={[
            styles.sectionHeadingContainer,
            density === 'compact' ? styles.sectionHeadingContainerCompact : undefined,
          ]}
        >
          <Text accessibilityRole="header" tone="secondary" variant="labelS">
            {t('navigation.group.app')}
          </Text>
        </View>
        <SettingsLinkRow
          accessibilityLabel={t('navigation.item.theme.a11yLabel', {
            current: themePreferenceLabel,
          })}
          density={density}
          description={themePreferenceLabel}
          href="/settings/theme"
          label={t('navigation.item.theme.label')}
          primary
          currentPage={pathname === '/settings/theme'}
          selected={selected === 'theme'}
        />
        {Platform.OS === 'web' ? (
          getPublicConfig('webPush') ? (
            <WebNotificationSettingsAction density={density} />
          ) : null
        ) : (
          <NativeNotificationSettingsAction density={density} />
        )}
      </View>
      <View style={styles.section}>
        <View
          style={[
            styles.sectionHeadingContainer,
            density === 'compact' ? styles.sectionHeadingContainerCompact : undefined,
          ]}
        >
          <Text accessibilityRole="header" tone="secondary" variant="labelS">
            {t('navigation.group.account')}
          </Text>
        </View>
        <SettingsLinkRow
          accessibilityLabel={t('navigation.item.byulmaruId.a11yLabel')}
          density={density}
          external
          href="https://id.byulmaru.co"
          label={t('navigation.item.byulmaruId.label')}
          target="_blank"
          testID="byulmaru-id-account-settings-entry"
        />
        <SettingsLinkRow
          accessibilityLabel={t('navigation.item.accountDeletion.a11yLabel')}
          density={density}
          href="/settings/account-deletion"
          label={t('navigation.item.accountDeletion.label')}
          primary
          currentPage={pathname === '/settings/account-deletion'}
          selected={selected === 'account-deletion'}
        />
      </View>
      <View style={[styles.section, styles.footer]}>
        <Separator tone="subtle" />
        <SettingsLinkRow
          accessibilityLabel={t('navigation.item.info.a11yLabel')}
          density={density}
          href="/settings/info"
          label={t('navigation.item.info.label')}
          primary
          currentPage={pathname === '/settings/info'}
          selected={selected === 'info'}
        />
      </View>
    </View>
  );
}

function NativeNotificationSettingsAction({ density }: { density: 'default' | 'compact' }) {
  const theme = useTheme();
  const { showToast } = useToast();
  const requestPermissionAndSync = useRequestNativePushPermissionAndSync();
  const { t } = useTranslation('settings');
  const [pending, setPending] = useState(false);

  const handlePress = async () => {
    if (pending) {
      return;
    }

    setPending(true);
    try {
      const permission = await getNativeNotificationPermissionStatus();
      if (permission.granted || permission.status === 'denied') {
        await Linking.openSettings().catch(() => {
          showToast(t('notification.native.openSettingsFailed'), {
            tone: 'danger',
          });
        });
      } else {
        await requestPermissionAndSync();
      }
    } catch {
      showToast(t('notification.native.requestFailed'), {
        tone: 'danger',
      });
    } finally {
      setPending(false);
    }
  };

  return (
    <ListItem
      accessibilityLabel={t('notification.native.a11yLabel')}
      busy={pending}
      density={density}
      description={t('notification.native.description')}
      divider
      onPress={() => void handlePress()}
      testID="native-notification-settings"
      title={t('notification.native.title')}
      trailing={
        pending ? (
          <LoadingIndicator
            accessibilityLabel={t('notification.pending.a11yLabel')}
            color={theme.foregroundSecondary}
          />
        ) : null
      }
    />
  );
}

function WebNotificationSettingsAction({ density }: { density: 'default' | 'compact' }) {
  const theme = useTheme();
  const { showToast } = useToast();
  const { permission, support, requestPermission } = useWebPushPermission();
  const { t } = useTranslation('settings');
  const [pending, setPending] = useState(false);

  if (support === 'checking') {
    return null;
  }
  if (support === 'installation-required') {
    return <SettingsItem density={density} label={t('notification.web.installationRequired')} />;
  }
  if (support === 'unsupported') {
    return <SettingsItem density={density} label={t('notification.web.unsupported')} />;
  }
  if (support === 'unavailable') {
    return <SettingsItem density={density} label={t('notification.web.unavailable')} />;
  }
  if (permission === 'denied') {
    return (
      <SettingsItem
        density={density}
        description={t('notification.web.blocked.description')}
        label={t('notification.web.blocked.label')}
      />
    );
  }

  const handlePress = () => {
    if (pending) {
      return;
    }

    let permissionRequest: Promise<void>;
    try {
      permissionRequest = requestPermission();
    } catch {
      showToast(t('notification.web.requestFailed'), {
        tone: 'danger',
      });
      return;
    }

    setPending(true);
    void permissionRequest
      .catch(() => {
        showToast(t('notification.web.requestFailed'), {
          tone: 'danger',
        });
      })
      .finally(() => setPending(false));
  };

  return (
    <ListItem
      accessibilityLabel={
        permission === 'granted'
          ? t('notification.web.reconnect.a11yLabel')
          : t('notification.web.enable.a11yLabel')
      }
      busy={pending}
      density={density}
      divider
      onPress={handlePress}
      testID="web-notification-settings"
      title={
        permission === 'granted'
          ? t('notification.web.reconnect.title')
          : t('notification.web.enable.title')
      }
      trailing={
        pending ? (
          <LoadingIndicator
            accessibilityLabel={t('notification.pending.a11yLabel')}
            color={theme.foregroundSecondary}
          />
        ) : null
      }
    />
  );
}

const styles = StyleSheet.create({
  profileSelectionFallback: { minHeight: 64, width: '100%' },
  profileTrigger: { width: '100%' },
  root: { width: '100%' },
  section: { minWidth: 0, width: '100%' },
  footer: { marginTop: space[16] },
  sectionHeadingContainer: {
    paddingBottom: space[8],
    paddingHorizontal: space[16],
    paddingTop: space[16],
  },
  sectionHeadingContainerCompact: { paddingBottom: space[4], paddingTop: space[12] },
});
