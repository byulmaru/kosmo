import { Bell, BellOff } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { AppState, Linking, Platform, StyleSheet } from 'react-native';
import { getNativeNotificationPermissionStatus } from '@/components/native-push/nativePushClient';
import { useNativePush } from '@/components/native-push/nativePushPermissionContext';
import { useWebPushPermission } from '@/components/native-push/webPushPermissionContext';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { ListItem } from '@/components/ui/ListItem';
import { Switch } from '@/components/ui/Switch';
import { useToast } from '@/components/ui/ToastProvider';
import { getPublicConfig } from '@/config/public';
import { useTranslation } from '@/i18n';
import { space } from '@/theme/tokens';
import { SettingsItem } from './SettingsItem';
import type { NativeNotificationPermissionStatus } from '@/components/native-push/nativePushClient';

export type DevicePushStatus = 'blockedByBrowser' | 'blockedByOs' | 'off' | 'on' | 'undetermined';

export function DevicePushSetting() {
  if (Platform.OS !== 'web') {
    return <NativeDevicePushSetting />;
  }
  return getPublicConfig('webPush') ? <WebDevicePushSetting /> : null;
}

function WebDevicePushSetting() {
  const { deviceEnabled, permission, requestPermission, setDeviceEnabled, support } =
    useWebPushPermission();
  const { t } = useTranslation('settings');
  const { pending, run } = usePendingAction();

  if (support === 'checking') {
    return null;
  }
  if (support !== 'supported') {
    const label = {
      'installation-required': t('notification.web.installationRequired'),
      unavailable: t('notification.web.unavailable'),
      unsupported: t('notification.web.unsupported'),
    }[support];
    return <SettingsItem label={label} />;
  }

  return (
    <DevicePushControl
      onChange={(enabled) =>
        run(() => setDeviceEnabled(enabled), t('notification.device.changeFailed'))
      }
      onEnable={() => run(requestPermission, t('notification.web.requestFailed'))}
      pending={pending}
      status={
        permission === 'denied'
          ? 'blockedByBrowser'
          : permission === 'default'
            ? 'undetermined'
            : deviceEnabled
              ? 'on'
              : 'off'
      }
    />
  );
}

function NativeDevicePushSetting() {
  const { deviceEnabled, requestPermissionAndSync, setDeviceEnabled } = useNativePush();
  const { t } = useTranslation('settings');
  const { pending, run } = usePendingAction();
  const [permission, setPermission] = useState<NativeNotificationPermissionStatus | null>(null);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void getNativeNotificationPermissionStatus()
        .then((next) => {
          if (active) {
            setPermission(next);
          }
        })
        .catch(() => undefined);
    };
    refresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refresh();
      }
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [pending]);

  if (!permission) {
    return null;
  }

  return (
    <DevicePushControl
      onChange={(enabled) =>
        run(() => setDeviceEnabled(enabled), t('notification.device.changeFailed'))
      }
      onEnable={() => run(requestPermissionAndSync, t('notification.native.requestFailed'))}
      onOpenSettings={() =>
        run(() => Linking.openSettings(), t('notification.native.openSettingsFailed'))
      }
      pending={pending}
      status={
        permission.granted
          ? deviceEnabled
            ? 'on'
            : 'off'
          : permission.status === 'denied'
            ? 'blockedByOs'
            : 'undetermined'
      }
    />
  );
}

function usePendingAction() {
  const { showToast } = useToast();
  const [pending, setPending] = useState(false);
  const run = (action: () => Promise<void>, failureMessage: string) => {
    const fail = () => {
      showToast(failureMessage, { tone: 'danger' });
    };
    let result: Promise<void>;
    try {
      result = action();
    } catch {
      fail();
      return;
    }
    setPending(true);
    void result.catch(fail).finally(() => setPending(false));
  };
  return { pending, run };
}

export function DevicePushControl({
  onChange,
  onEnable,
  onOpenSettings,
  pending = false,
  status,
}: {
  onChange: (enabled: boolean) => void;
  onEnable: () => void;
  onOpenSettings?: () => void;
  pending?: boolean;
  status: DevicePushStatus;
}) {
  const { t } = useTranslation('settings');

  if (status === 'blockedByBrowser') {
    return (
      <Banner
        icon={BellOff}
        message={t('notification.device.blockedByBrowser')}
        style={styles.banner}
      />
    );
  }
  if (status === 'blockedByOs') {
    return (
      <Banner
        action={
          <Button loading={pending} onPress={onOpenSettings} size="compact">
            {t('notification.device.blockedByOs.action')}
          </Button>
        }
        icon={BellOff}
        message={t('notification.device.blockedByOs.message')}
        style={styles.banner}
      />
    );
  }
  if (status === 'undetermined') {
    return (
      <Banner
        action={
          <Button
            accessibilityLabel={t('notification.device.undetermined.a11yLabel')}
            loading={pending}
            onPress={onEnable}
            size="compact"
          >
            {t('notification.device.undetermined.action')}
          </Button>
        }
        icon={Bell}
        message={t('notification.device.undetermined.message')}
        style={styles.banner}
      />
    );
  }

  const label = t('notification.device.label');
  return (
    <ListItem
      divider
      title={label}
      trailing={
        <Switch
          accessibilityLabel={label}
          disabled={pending}
          onValueChange={onChange}
          value={status === 'on'}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  banner: { marginHorizontal: space[12], marginVertical: space[12] },
});
