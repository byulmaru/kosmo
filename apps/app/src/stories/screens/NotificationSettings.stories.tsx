import { useState } from 'react';
import { View } from 'react-native';
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import { SettingsRouteLayout } from '@/app/(tabs)/(protected)/settings/_layout';
import SettingsNotificationsRoute from '@/app/(tabs)/(protected)/settings/notifications';
import { WebPushPermissionContext } from '@/components/native-push/webPushPermissionContext';
import { DevicePushControl } from '@/components/settings/DevicePushSetting';
import { profile } from '../fixtures';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { RequestParameters, Variables } from 'relay-runtime';
import type { WebPushSupport } from '@/components/native-push/webPushPermissionContext';
import type { DevicePushStatus } from '@/components/settings/DevicePushSetting';

type PreferenceChange = { enabled?: boolean; pushEnabled?: boolean };

const profileKinds = [
  'FOLLOW',
  'FOLLOW_REQUEST',
  'MENTION',
  'POST_EDITED',
  'QUOTE',
  'REACTION',
  'REPLY',
  'REPOST',
];

function preference(kind: string, change: PreferenceChange = {}) {
  return {
    __typename: 'NotificationPreference',
    enabled: true,
    kind,
    pushEnabled: kind === 'POST_EDITED' ? null : true,
    ...change,
  };
}

function settingsData(changes: Record<string, PreferenceChange> = {}) {
  return {
    currentSession: {
      account: {
        id: 'notification-settings-account',
        notificationPreferences: [preference('OPERATIONAL', changes.OPERATIONAL)],
      },
      id: 'notification-settings-session',
      selectedProfile: {
        ...profile({
          displayName: '별빛 여행자',
          handle: 'starlight',
          id: 'notification-settings-profile',
          instance: { canonicalOrigin: 'https://kosmo.example', kind: 'LOCAL' },
          relativeHandle: '@starlight',
        }),
        notificationPreferences: profileKinds.map((kind) => preference(kind, changes[kind])),
      },
    },
  };
}

const mutationResponse = {
  updateNotificationPreference: { notificationPreference: preference('REACTION') },
};
const observeMutation = fn((_request: RequestParameters, variables: Variables) => {
  const { enabled, kind, pushEnabled } = variables.input as PreferenceChange & { kind: string };
  mutationResponse.updateNotificationPreference.notificationPreference = preference(kind, {
    ...(enabled === undefined ? {} : { enabled }),
    ...(pushEnabled === undefined ? {} : { pushEnabled }),
  });
});

function NotificationSettingsScreen({
  permission = 'granted',
  support = 'supported',
}: {
  permission?: NotificationPermission;
  support?: WebPushSupport;
}) {
  const [currentPermission, setCurrentPermission] = useState(permission);
  const [deviceEnabled, setDeviceEnabled] = useState(true);

  return (
    <WebPushPermissionContext.Provider
      value={{
        deviceEnabled,
        permission: currentPermission,
        requestPermission: async () => setCurrentPermission('granted'),
        setDeviceEnabled: async (enabled) => setDeviceEnabled(enabled),
        support,
      }}
    >
      <View style={{ minHeight: '100%', width: '100%' }}>
        <SettingsRouteLayout>
          <SettingsNotificationsRoute />
        </SettingsRouteLayout>
      </View>
    </WebPushPermissionContext.Provider>
  );
}

function NativeDevicePush({ status: initialStatus }: { status: DevicePushStatus }) {
  const [status, setStatus] = useState(initialStatus);
  return (
    <DevicePushControl
      onChange={(enabled) => setStatus(enabled ? 'on' : 'off')}
      onEnable={() => setStatus('on')}
      onOpenSettings={() => setStatus('on')}
      status={status}
    />
  );
}

const meta = {
  component: NotificationSettingsScreen,
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: {
    layout: 'fullscreen',
    relay: {
      data: settingsData(),
      mutationRequestObserver: observeMutation,
      mutationResponse,
    },
    router: { pathname: '/settings/notifications' },
  },
  title: 'KOSMO/Screens/Notification Settings',
} satisfies Meta<typeof NotificationSettingsScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

const partlyOff = settingsData({
  FOLLOW: { pushEnabled: false },
  OPERATIONAL: { pushEnabled: false },
  REACTION: { enabled: false },
  REPOST: { enabled: false },
});

export const Default: Story = {};

export const PartlyOff: Story = { parameters: { relay: { data: partlyOff } } };

export const DarkTheme: Story = {
  globals: { theme: 'dark' },
  parameters: { relay: { data: partlyOff } },
};

export const English: Story = { globals: { locale: 'en' } };

export const Japanese: Story = { globals: { locale: 'ja' } };

export const FullWeb: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoFull' } },
};

export const PushUndetermined: Story = { args: { permission: 'default' } };

export const PushBlockedByBrowser: Story = { args: { permission: 'denied' } };

export const PushBlockedByOs: Story = {
  render: () => <NativeDevicePush status="blockedByOs" />,
};

export const SheetOpen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: '반응, 켜짐, 푸시' }));
    await expect(screen.findByRole('switch', { name: '반응 알림' })).resolves.toBeVisible();
  },
};

export const TurnOffReaction: Story = {
  play: async ({ canvasElement }) => {
    observeMutation.mockClear();
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: '반응, 켜짐, 푸시' }));
    await userEvent.click(await screen.findByRole('switch', { name: '반응 알림' }));

    await waitFor(() => expect(observeMutation).toHaveBeenCalledOnce());
    expect(observeMutation.mock.calls[0]?.[1]).toEqual({
      input: {
        enabled: false,
        kind: 'REACTION',
        profileId: 'notification-settings-profile',
      },
    });
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: '반응 푸시' })).toHaveAttribute(
        'aria-disabled',
        'true',
      ),
    );
  },
};
