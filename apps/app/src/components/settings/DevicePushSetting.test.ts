import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, before, describe, it, mock } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ReactNode } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { WebPushSupport } from '@/components/native-push/webPushPermissionContext';
import type { DevicePushSetting as DevicePushSettingExport } from './DevicePushSetting';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const require = createRequire(import.meta.url);
let platform: 'ios' | 'web' = 'web';
let webPushConfigured = true;
let webSupport: WebPushSupport = 'supported';
let webPermission: NotificationPermission = 'granted';
let nativePermission = { granted: true, status: 'granted' };
let deviceEnabled = true;
let appStateListener: ((state: string) => void) | null = null;
let renderer: ReactTestRenderer | null = null;
let DevicePushSetting: typeof DevicePushSettingExport;
const toasts: string[] = [];
const requestPermission = mock.fn(async () => undefined);
const setDeviceEnabled = mock.fn(async (enabled: boolean) => void enabled);
const openSettings = mock.fn(async () => undefined);

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);
const icons = { Bell: 'Bell', BellOff: 'BellOff' };

mockModule('lucide-react-native', icons);
mockModule(require.resolve('lucide-react-native'), icons);
mockModule('react-native', {
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      appStateListener = listener;
      return {
        remove: () => {
          appStateListener = null;
        },
      };
    },
  },
  Linking: { openSettings },
  Platform: {
    get OS() {
      return platform;
    },
  },
  StyleSheet: { create: <T>(styles: T) => styles },
});
mockModule('@/config/public', { getPublicConfig: () => (webPushConfigured ? {} : undefined) });
mockModule('@/components/native-push/nativePushClient', {
  getNativeNotificationPermissionStatus: async () => nativePermission,
});
mockModule('@/components/native-push/nativePushPermissionContext', {
  useNativePush: () => ({
    deviceEnabled,
    requestPermissionAndSync: requestPermission,
    setDeviceEnabled,
  }),
});
mockModule('@/components/native-push/webPushPermissionContext', {
  useWebPushPermission: () => ({
    deviceEnabled,
    permission: webPermission,
    requestPermission,
    setDeviceEnabled,
    support: webSupport,
  }),
});
mockModule('@/components/ui/Banner', {
  Banner: ({ action, message }: { action?: ReactNode; message: string }) =>
    createElement('Banner', { message }, action),
});
mockModule('@/components/ui/Button', {
  Button: ({ children, ...props }: { children?: ReactNode }) =>
    createElement('Button', props, children),
});
mockModule('@/components/ui/ListItem', {
  ListItem: ({ trailing }: { trailing: ReactNode }) => createElement('ListItem', null, trailing),
});
mockModule('@/components/ui/Switch', {
  Switch: (props: object) => createElement('Switch', props),
});
mockModule('@/components/ui/ToastProvider', {
  useToast: () => ({ showToast: (message: string) => toasts.push(message) }),
});
mockModule(new URL('./SettingsItem.tsx', import.meta.url), {
  SettingsItem: (props: object) => createElement('SettingsItem', props),
});

before(async () => {
  ({ DevicePushSetting } = await import('./DevicePushSetting'));
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = null;
  platform = 'web';
  webPushConfigured = true;
  webSupport = 'supported';
  webPermission = 'granted';
  nativePermission = { granted: true, status: 'granted' };
  deviceEnabled = true;
  toasts.length = 0;
  requestPermission.mock.resetCalls();
  setDeviceEnabled.mock.resetCalls();
  openSettings.mock.resetCalls();
});

async function render() {
  await act(async () => {
    renderer = create(createElement(DevicePushSetting));
  });
}

function all(type: string): ReactTestInstance[] {
  assert.ok(renderer);
  return renderer.root.findAll((node) => (node.type as unknown) === type);
}

describe('DevicePushSetting', () => {
  it('권한이 있으면 스위치로 이 기기의 푸시를 끄고 켠다', async () => {
    for (const nextPlatform of ['web', 'ios'] as const) {
      platform = nextPlatform;
      await render();
      assert.equal(all('Switch')[0]?.props.value, true);
      await act(async () => all('Switch')[0]?.props.onValueChange(false));
      await act(async () => renderer?.unmount());
    }

    assert.deepEqual(
      setDeviceEnabled.mock.calls.map((call) => call.arguments),
      [[false], [false]],
    );
  });

  it('바꾸지 못하면 실패를 알린다', async () => {
    setDeviceEnabled.mock.mockImplementationOnce(async () => {
      throw new Error('unregister failed');
    });
    await render();

    await act(async () => all('Switch')[0]?.props.onValueChange(false));

    assert.deepEqual(toasts, ['푸시 설정을 바꾸지 못했어요. 잠시 후 다시 시도해 주세요.']);
    assert.equal(all('Switch')[0]?.props.disabled, false);
  });

  it('브라우저 권한 요청은 press 안에서 바로 시작하고 동기 실패도 알린다', async () => {
    webPermission = 'default';
    await render();

    await act(async () => {
      all('Button')[0]?.props.onPress();
      assert.equal(requestPermission.mock.callCount(), 1);
    });
    assert.deepEqual(toasts, []);

    requestPermission.mock.mockImplementationOnce(() => {
      throw new Error('permission request failed');
    });
    await act(async () => all('Button')[0]?.props.onPress());
    assert.deepEqual(toasts, [
      '브라우저 알림 권한을 요청하지 못했어요. 잠시 후 다시 시도해 주세요.',
    ]);
  });

  it('브라우저가 막았거나 쓸 수 없으면 조작을 보여 주지 않는다', async () => {
    webPermission = 'denied';
    await render();
    assert.equal(all('Banner')[0]?.props.message, '브라우저 설정에서 알림을 허용해 주세요');
    assert.equal(all('Button').length + all('Switch').length, 0);
    await act(async () => renderer?.unmount());

    webPermission = 'default';
    for (const support of ['installation-required', 'unsupported', 'unavailable'] as const) {
      webSupport = support;
      await render();
      assert.equal(all('SettingsItem').length, 1);
      assert.equal(all('Button').length + all('Switch').length, 0);
      await act(async () => renderer?.unmount());
    }

    webPushConfigured = false;
    await render();
    assert.equal(renderer?.toJSON(), null);
  });

  it('OS가 막았으면 기기 설정을 열고 돌아왔을 때 권한을 다시 읽는다', async () => {
    platform = 'ios';
    nativePermission = { granted: false, status: 'denied' };
    await render();

    await act(async () => all('Button')[0]?.props.onPress());
    assert.equal(openSettings.mock.callCount(), 1);

    nativePermission = { granted: true, status: 'granted' };
    await act(async () => appStateListener?.('active'));
    assert.equal(all('Switch')[0]?.props.value, true);
  });

  it('OS 권한을 아직 묻지 않았으면 권한을 요청한다', async () => {
    platform = 'ios';
    nativePermission = { granted: false, status: 'undetermined' };
    await render();

    await act(async () => all('Button')[0]?.props.onPress());

    assert.equal(requestPermission.mock.callCount(), 1);
    assert.equal(openSettings.mock.callCount(), 0);
  });
});
