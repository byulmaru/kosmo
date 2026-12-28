import { useCallback, useEffect, useRef, useState } from 'react';
import { graphql, useMutation } from 'react-relay';
import { getPublicConfig } from '@/config/public';
import { captureHandledError } from '@/observability/sentry';
import { useSession } from '@/session/SessionProvider';
import {
  deletePushInstallationId,
  readDevicePushEnabled,
  readPushInstallationId,
  writeDevicePushEnabled,
  writePushInstallationId,
} from './pushStorage';
import { WebPushPermissionContext } from './webPushPermissionContext';
import type { PropsWithChildren } from 'react';
import type { WebPushRegisterInstallationMutation as WebPushRegisterInstallationMutationType } from './__generated__/WebPushRegisterInstallationMutation.graphql';
import type { WebPushUnregisterInstallationMutation as WebPushUnregisterInstallationMutationType } from './__generated__/WebPushUnregisterInstallationMutation.graphql';
import type { WebPushUpdateInstallationMutation as WebPushUpdateInstallationMutationType } from './__generated__/WebPushUpdateInstallationMutation.graphql';
import type { WebPushSupport } from './webPushPermissionContext';

const WebPushRegisterInstallationMutation = graphql`
  mutation WebPushRegisterInstallationMutation(
    $platform: PushInstallationPlatform!
    $token: String!
  ) {
    registerPushInstallation(input: { platform: $platform, token: $token }) {
      id
    }
  }
`;

const WebPushUpdateInstallationMutation = graphql`
  mutation WebPushUpdateInstallationMutation(
    $id: ID!
    $platform: PushInstallationPlatform!
    $token: String!
  ) {
    updatePushInstallation(input: { id: $id, platform: $platform, token: $token }) {
      completed
    }
  }
`;

const WebPushUnregisterInstallationMutation = graphql`
  mutation WebPushUnregisterInstallationMutation($id: ID!) {
    unregisterPushInstallation(input: { id: $id }) {
      completed
    }
  }
`;

type WebPushResources = {
  isActive: () => boolean;
  register: () => Promise<void>;
  unregister: () => Promise<void>;
};

export function NativePushProvider({ children }: PropsWithChildren) {
  const session = useSession();
  const webPush = getPublicConfig('webPush');
  const [permission, setPermission] = useState(readBrowserNotificationPermission);
  const [deviceEnabled, setDeviceEnabledState] = useState(true);
  const [support, setSupport] = useState<WebPushSupport>('checking');

  const resources = useRef<WebPushResources | null>(null);
  const deviceChangeRef = useRef(Promise.resolve());
  const [commitRegister] = useMutation<WebPushRegisterInstallationMutationType>(
    WebPushRegisterInstallationMutation,
  );
  const [commitUpdate] = useMutation<WebPushUpdateInstallationMutationType>(
    WebPushUpdateInstallationMutation,
  );
  const [commitUnregister] = useMutation<WebPushUnregisterInstallationMutationType>(
    WebPushUnregisterInstallationMutation,
  );

  const registerInstallation = useCallback(
    (token: string) => {
      commitRegister({
        onCompleted: (response, errors) => {
          if (errors?.length) {
            return;
          }

          const { id } = response.registerPushInstallation;
          void readDevicePushEnabled()
            .then((enabled) => {
              if (enabled && readBrowserNotificationPermission() === 'granted') {
                return writePushInstallationId(id);
              }

              commitUnregister({
                onCompleted: () => undefined,
                onError: () => undefined,
                variables: { id },
              });
            })
            .catch(() => undefined);
        },
        onError: () => undefined,
        variables: { platform: 'WEB', token },
      });
    },
    [commitRegister, commitUnregister],
  );

  const syncInstallation = useCallback(
    (token: string) => {
      const register = () => {
        void readDevicePushEnabled().then((enabled) => {
          if (enabled) {
            registerInstallation(token);
          }
        });
      };
      void readPushInstallationId()
        .then((id) => {
          if (!id) {
            register();
            return;
          }

          commitUpdate({
            onCompleted: (response, errors) => {
              if (errors?.length || !response.updatePushInstallation.completed) {
                register();
              }
            },
            onError: register,
            variables: { id, platform: 'WEB', token },
          });
        })
        .catch(register);
    },
    [commitUpdate, registerInstallation],
  );

  const removeInstallation = useCallback(async () => {
    const id = await readPushInstallationId();
    if (!id) {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      commitUnregister({
        onCompleted: (response, errors) => {
          if (errors?.length || !response.unregisterPushInstallation.completed) {
            reject(new Error('Push installation unregister failed.'));
            return;
          }
          resolve();
        },
        onError: reject,
        variables: { id },
      });
    });
    await deletePushInstallationId();
  }, [commitUnregister]);

  const unregisterInstallation = useCallback(() => {
    void removeInstallation().catch(() => undefined);
  }, [removeInstallation]);

  const enqueueDeviceChange = useCallback((operation: () => Promise<void>) => {
    const change = deviceChangeRef.current.then(operation);
    deviceChangeRef.current = change.catch(() => undefined);
    return change;
  }, []);

  const removeDisabledInstallation = useCallback(() => {
    void enqueueDeviceChange(async () => {
      if (!(await readDevicePushEnabled())) {
        await removeInstallation();
      }
    }).catch(() => undefined);
  }, [enqueueDeviceChange, removeInstallation]);

  useEffect(() => {
    let active = true;
    let unsubscribeFromMessages: () => void = () => {};
    let unsubscribeFromRegistration: () => void = () => {};
    resources.current = null;
    setSupport('checking');

    if (session.status !== 'valid') {
      setSupport('unavailable');
      return () => {
        active = false;
      };
    }

    const initialPermission = readBrowserNotificationPermission();
    setPermission(initialPermission);
    if (initialPermission === 'denied') {
      unregisterInstallation();
    }

    const syncPermissionFromBrowser = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }

      const nextPermission = readBrowserNotificationPermission();
      setPermission(nextPermission);
      if (nextPermission === 'denied') {
        unregisterInstallation();
      }
      const currentResources = resources.current;
      if (currentResources) {
        void readDevicePushEnabled()
          .then((enabled) => {
            if (!currentResources.isActive()) {
              return;
            }
            setDeviceEnabledState(enabled);
            if (!enabled) {
              removeDisabledInstallation();
            }
            return syncMessagingPermission(currentResources, nextPermission, enabled);
          })
          .catch(() => undefined);
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', syncPermissionFromBrowser);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', syncPermissionFromBrowser);
    }

    if (!webPush) {
      setSupport('unavailable');
      return () => {
        active = false;
        if (typeof window !== 'undefined') {
          window.removeEventListener('focus', syncPermissionFromBrowser);
        }
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', syncPermissionFromBrowser);
        }
      };
    }

    void (async () => {
      const [appSdk, messagingSdk] = await Promise.all([
        import('firebase/app'),
        import('firebase/messaging'),
      ]);
      if (!(await messagingSdk.isSupported())) {
        if (active) {
          const standalone =
            typeof navigator === 'undefined'
              ? undefined
              : (navigator as Navigator & { standalone?: boolean }).standalone;
          setSupport(standalone === false ? 'installation-required' : 'unsupported');
        }
        return;
      }
      if (!active) {
        return;
      }

      const { apiKey, appId, messagingSenderId, projectId, vapidKey } = webPush;
      const firebaseConfig = { apiKey, appId, messagingSenderId, projectId };
      const app =
        appSdk.getApps().find((candidate) => candidate.name === 'kosmo-web-push') ??
        appSdk.initializeApp(firebaseConfig, 'kosmo-web-push');
      const messaging = messagingSdk.getMessaging(app);
      const serviceWorkerUrl = new URL('/firebase-messaging-sw.js', globalThis.location.origin);
      serviceWorkerUrl.searchParams.set('firebase', JSON.stringify(firebaseConfig));
      const serviceWorkerRegistration = await navigator.serviceWorker.register(
        serviceWorkerUrl.toString(),
        { scope: '/' },
      );
      if (!active) {
        return;
      }

      unsubscribeFromMessages = messagingSdk.onMessage(messaging, (payload) => {
        if (!active || !payload.data) {
          return;
        }

        const { body, href, notificationId, recipientAccountId, recipientProfileId, title } =
          payload.data;
        if (!title || !notificationId) {
          return;
        }

        void serviceWorkerRegistration
          .showNotification(title, {
            ...(typeof body === 'string' ? { body } : {}),
            data: {
              notificationId,
              ...(typeof href === 'string' ? { href } : {}),
              ...(typeof recipientProfileId === 'string' ? { recipientProfileId } : {}),
              ...(typeof recipientAccountId === 'string' ? { recipientAccountId } : {}),
            },
            tag: notificationId,
          })
          .catch(() => undefined);
      });
      unsubscribeFromRegistration = messagingSdk.onRegistered(messaging, (fid) => {
        void readDevicePushEnabled().then((enabled) => {
          if (active && enabled && readBrowserNotificationPermission() === 'granted') {
            syncInstallation(fid);
          }
        });
      });

      const messagingResources: WebPushResources = {
        isActive: () => active,
        register: () =>
          messagingSdk.register(messaging, {
            serviceWorkerRegistration,
            vapidKey,
          }),
        unregister: () => messagingSdk.unregister(messaging),
      };
      const enabled = await readDevicePushEnabled();
      if (!active) {
        return;
      }
      resources.current = messagingResources;
      setDeviceEnabledState(enabled);
      if (!enabled) {
        removeDisabledInstallation();
      }
      setSupport('supported');
      void syncMessagingPermission(
        messagingResources,
        readBrowserNotificationPermission(),
        enabled,
      ).catch(() => undefined);
    })().catch((error: unknown) => {
      if (active) {
        captureHandledError(error);
        setSupport('unavailable');
      }
    });

    return () => {
      active = false;
      resources.current = null;
      unsubscribeFromMessages();
      unsubscribeFromRegistration();
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', syncPermissionFromBrowser);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', syncPermissionFromBrowser);
      }
    };
  }, [
    removeDisabledInstallation,
    session.accountId,
    session.status,
    syncInstallation,
    unregisterInstallation,
    webPush,
  ]);

  const syncPermission = useCallback(
    async (nextPermission: NotificationPermission) => {
      setPermission(nextPermission);
      if (nextPermission === 'denied') {
        unregisterInstallation();
      }
      if (nextPermission === 'default') {
        return;
      }
      const currentResources = resources.current;
      if (!currentResources || !currentResources.isActive()) {
        if (nextPermission === 'denied') {
          return;
        }
        throw new Error('Web Push is unavailable.');
      }

      if (nextPermission === 'granted') {
        await writeDevicePushEnabled(true);
        setDeviceEnabledState(true);
      }
      await syncMessagingPermission(currentResources, nextPermission, true);
    },
    [unregisterInstallation],
  );

  const requestPermission = useCallback(() => {
    let permissionRequest: Promise<NotificationPermission>;
    try {
      permissionRequest = Notification.requestPermission();
    } catch (error) {
      captureHandledError(error);
      throw error;
    }

    return permissionRequest.then(syncPermission, (error: unknown) => {
      captureHandledError(error);
      throw error;
    });
  }, [syncPermission]);

  const setDeviceEnabled = useCallback(
    (enabled: boolean) =>
      enqueueDeviceChange(async () => {
        const currentResources = resources.current;
        if (!currentResources?.isActive()) {
          throw new Error('Web Push is unavailable.');
        }

        setDeviceEnabledState(enabled);
        try {
          await writeDevicePushEnabled(enabled);
          if (enabled) {
            await syncMessagingPermission(
              currentResources,
              readBrowserNotificationPermission(),
              true,
            );
          } else {
            await removeInstallation();
          }
        } catch (error) {
          setDeviceEnabledState(!enabled);
          await writeDevicePushEnabled(!enabled).catch(() => undefined);
          if (!enabled) {
            void syncMessagingPermission(
              currentResources,
              readBrowserNotificationPermission(),
              true,
            ).catch(() => undefined);
          }
          throw error;
        }

        if (!enabled) {
          await syncMessagingPermission(
            currentResources,
            readBrowserNotificationPermission(),
            false,
          ).catch(() => undefined);
        }
      }),
    [enqueueDeviceChange, removeInstallation],
  );

  return (
    <WebPushPermissionContext.Provider
      value={{ deviceEnabled, permission, support, requestPermission, setDeviceEnabled }}
    >
      {children}
    </WebPushPermissionContext.Provider>
  );
}

async function syncMessagingPermission(
  resources: WebPushResources,
  permission: NotificationPermission,
  deviceEnabled: boolean,
): Promise<void> {
  try {
    if (permission === 'denied' || (permission === 'granted' && !deviceEnabled)) {
      await resources.unregister();
    } else if (permission === 'granted') {
      await resources.register();
    }
  } catch (error) {
    captureHandledError(error);
    throw error;
  }
}

function readBrowserNotificationPermission(): NotificationPermission {
  return typeof Notification === 'undefined' ? 'default' : Notification.permission;
}
