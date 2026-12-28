import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { graphql, useMutation } from 'react-relay';
import { useSession } from '@/session/SessionProvider';
import {
  getNativeFcmToken,
  getNativeNotificationPermissionStatus,
  requestNativeNotificationPermission,
  subscribeToNativeFcmTokenRefresh,
} from './nativePushClient';
import { NativePushContext } from './nativePushPermissionContext';
import {
  syncPushInstallationToken,
  unregisterDeniedPushInstallation,
} from './pushInstallationLifecycle';
import {
  deletePushInstallationId,
  readDevicePushEnabled,
  readPushInstallationId,
  writeDevicePushEnabled,
  writePushInstallationId,
} from './pushStorage';
import { useNativePushNotificationResponses } from './useNativePushNotificationResponses.native';
import type { PropsWithChildren } from 'react';
import type { NativePushRegisterInstallationMutation as NativePushRegisterInstallationMutationType } from './__generated__/NativePushRegisterInstallationMutation.graphql';
import type { NativePushUnregisterInstallationMutation as NativePushUnregisterInstallationMutationType } from './__generated__/NativePushUnregisterInstallationMutation.graphql';
import type { NativePushUpdateInstallationMutation as NativePushUpdateInstallationMutationType } from './__generated__/NativePushUpdateInstallationMutation.graphql';

const NativePushRegisterInstallationMutation = graphql`
  mutation NativePushRegisterInstallationMutation(
    $platform: PushInstallationPlatform!
    $token: String!
  ) {
    registerPushInstallation(input: { platform: $platform, token: $token }) {
      id
    }
  }
`;

const NativePushUpdateInstallationMutation = graphql`
  mutation NativePushUpdateInstallationMutation(
    $id: ID!
    $platform: PushInstallationPlatform!
    $token: String!
  ) {
    updatePushInstallation(input: { id: $id, platform: $platform, token: $token }) {
      completed
    }
  }
`;

const NativePushUnregisterInstallationMutation = graphql`
  mutation NativePushUnregisterInstallationMutation($id: ID!) {
    unregisterPushInstallation(input: { id: $id }) {
      completed
    }
  }
`;

const platform = Platform.OS === 'ios' ? ('IOS' as const) : ('ANDROID' as const);

export function NativePushProvider({ children }: PropsWithChildren) {
  const session = useSession();
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const [deviceEnabled, setDeviceEnabledState] = useState(true);
  const installationIdRef = useRef<string | null | undefined>(undefined);
  const hasRunInitialPermissionSyncRef = useRef(false);
  const installationQueueRef = useRef(Promise.resolve());
  const deviceChangeRef = useRef(Promise.resolve());
  const [commitRegister] = useMutation<NativePushRegisterInstallationMutationType>(
    NativePushRegisterInstallationMutation,
  );
  const [commitUpdate] = useMutation<NativePushUpdateInstallationMutationType>(
    NativePushUpdateInstallationMutation,
  );
  const [commitUnregister] = useMutation<NativePushUnregisterInstallationMutationType>(
    NativePushUnregisterInstallationMutation,
  );

  const registerInstallation = useCallback(
    (token: string) =>
      new Promise<string>((resolve, reject) => {
        commitRegister({
          onCompleted: (response, errors) => {
            if (errors?.length) {
              reject(errors[0]);
              return;
            }

            resolve(response.registerPushInstallation.id);
          },
          onError: reject,
          variables: { platform, token },
        });
      }),
    [commitRegister],
  );

  const updateInstallation = useCallback(
    (id: string, token: string) =>
      new Promise<void>((resolve, reject) => {
        commitUpdate({
          onCompleted: (_response, errors) => {
            if (errors?.length) {
              reject(errors[0]);
              return;
            }

            resolve();
          },
          onError: reject,
          variables: { id, platform, token },
        });
      }),
    [commitUpdate],
  );

  const unregisterInstallation = useCallback(
    (id: string) =>
      new Promise<void>((resolve, reject) => {
        commitUnregister({
          onCompleted: (response, errors) => {
            if (errors?.length) {
              reject(errors[0]);
              return;
            }
            if (!response.unregisterPushInstallation.completed) {
              reject(new Error('Push installation unregister failed.'));
              return;
            }

            resolve();
          },
          onError: reject,
          variables: { id },
        });
      }),
    [commitUnregister],
  );

  const syncToken = useCallback(
    async (token: string) => {
      if (!token || sessionRef.current.status !== 'valid' || !(await readDevicePushEnabled())) {
        return;
      }

      if (installationIdRef.current === undefined) {
        installationIdRef.current = await readPushInstallationId();
      }

      const installationId = installationIdRef.current;
      const syncedId = await syncPushInstallationToken({
        installationId,
        registerInstallation,
        token,
        updateInstallation,
      });
      if (syncedId !== installationId) {
        installationIdRef.current = syncedId;
        await writePushInstallationId(syncedId);
      }
    },
    [registerInstallation, updateInstallation],
  );

  const removeInstallation = useCallback(async () => {
    if (installationIdRef.current === undefined) {
      installationIdRef.current = await readPushInstallationId();
    }

    const unregistered = await unregisterDeniedPushInstallation({
      deleteInstallationId: deletePushInstallationId,
      installationId: installationIdRef.current,
      unregisterInstallation,
    });
    if (unregistered) {
      installationIdRef.current = null;
    }
  }, [unregisterInstallation]);

  const enqueue = useCallback((operation: () => Promise<void>) => {
    const next = installationQueueRef.current.then(operation);
    installationQueueRef.current = next.catch(() => undefined);
    return next;
  }, []);

  const syncPermissionAndToken = useCallback(
    async (refreshedToken?: string, requestIfUndetermined = false) => {
      if (sessionRef.current.status !== 'valid') {
        return;
      }

      const enabled = await readDevicePushEnabled();
      if (sessionRef.current.status !== 'valid') {
        return;
      }
      setDeviceEnabledState(enabled);
      if (!enabled) {
        await enqueue(async () => {
          if (!(await readDevicePushEnabled())) {
            await removeInstallation();
          }
        });
        return;
      }

      let status = await getNativeNotificationPermissionStatus();
      if (sessionRef.current.status !== 'valid') {
        return;
      }
      if (status.status === 'undetermined' && requestIfUndetermined) {
        status = await requestNativeNotificationPermission();
        if (sessionRef.current.status !== 'valid') {
          return;
        }
      }
      if (!status.granted) {
        if (status.status === 'denied') {
          await enqueue(removeInstallation);
        }
        return;
      }

      const token = refreshedToken ?? (await getNativeFcmToken());
      await enqueue(() => syncToken(token));
    },
    [enqueue, removeInstallation, syncToken],
  );

  const requestPermissionAndSync = useCallback(async () => {
    await requestNativeNotificationPermission();
    await writeDevicePushEnabled(true);
    await syncPermissionAndToken();
  }, [syncPermissionAndToken]);

  const setDeviceEnabled = useCallback(
    async (enabled: boolean) => {
      const apply = async () => {
        setDeviceEnabledState(enabled);
        try {
          await writeDevicePushEnabled(enabled);
          await (enabled ? syncPermissionAndToken() : removeInstallation());
        } catch (error) {
          setDeviceEnabledState(!enabled);
          await writeDevicePushEnabled(!enabled).catch(() => undefined);
          throw error;
        }
      };
      const change = deviceChangeRef.current.then(() => (enabled ? apply() : enqueue(apply)));
      deviceChangeRef.current = change.catch(() => undefined);
      await change;
    },
    [enqueue, removeInstallation, syncPermissionAndToken],
  );

  const context = useMemo(
    () => ({ deviceEnabled, requestPermissionAndSync, setDeviceEnabled }),
    [deviceEnabled, requestPermissionAndSync, setDeviceEnabled],
  );

  useEffect(() => {
    if (session.status !== 'valid') {
      installationIdRef.current = undefined;
      hasRunInitialPermissionSyncRef.current = false;
      return;
    }

    const unsubscribe = subscribeToNativeFcmTokenRefresh((token) => {
      void syncPermissionAndToken(token).catch(() => undefined);
    });
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void syncPermissionAndToken().catch(() => undefined);
      }
    });

    const requestIfUndetermined = !hasRunInitialPermissionSyncRef.current;
    hasRunInitialPermissionSyncRef.current = true;
    void syncPermissionAndToken(undefined, requestIfUndetermined).catch(() => undefined);

    return () => {
      unsubscribe();
      appStateSubscription.remove();
    };
  }, [session.status, syncPermissionAndToken]);

  useNativePushNotificationResponses();

  return <NativePushContext.Provider value={context}>{children}</NativePushContext.Provider>;
}
