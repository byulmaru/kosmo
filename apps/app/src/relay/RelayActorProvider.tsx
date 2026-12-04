import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import { deleteSelectedProfile, writeSelectedProfile } from '@/auth/selectedProfileStorage';
import { deleteSessionToken, readSessionToken, writeSessionToken } from '@/auth/tokenStorage';
import { Splash } from '@/components/Splash';
import { initialActorState, reduceActorState } from './actorState';
import { createRelayEnvironment } from './environment';
import { RelayEnvironmentBoundary } from './RelayEnvironmentBoundary';
import type { PropsWithChildren } from 'react';
import type { Environment } from 'relay-runtime';

type RelayActorValue = {
  clearNativeSession: () => Promise<void>;
  nativeToken: string | null;
  resetActor: (profileId?: string | null) => void;
  resetCurrentActor: (
    profileId?: string | null,
    remainingFallbackProfileIds?: readonly string[],
  ) => boolean;
  resetRejectedCurrentActor: () => boolean;
  resetSession: () => void;
  selectedProfileId: string | null;
  setNativeSession: (token: string) => Promise<void>;
};

type NativeTokenState = { phase: 'restoring' } | { phase: 'ready'; token: string | null };

const RelayActorContext = createContext<RelayActorValue | null>(null);
const RelayActorLifecycleContext = createContext<string | null>(null);
const RelayAuthLifecycleContext = createContext<string | null>(null);

export function RelayActorProvider({
  children,
  createEnvironment = createRelayEnvironment,
}: PropsWithChildren<{
  createEnvironment?: (token: string | null, selectedProfileId: string | null) => Environment;
}>) {
  const [nativeTokenState, setNativeTokenState] = useState<NativeTokenState>(
    Platform.OS === 'web' ? { phase: 'ready', token: null } : { phase: 'restoring' },
  );
  const nativeToken = nativeTokenState.phase === 'ready' ? nativeTokenState.token : null;
  const [actor, dispatchActor] = useReducer(reduceActorState, initialActorState);
  const environmentGenerationRef = useRef(0);
  const authLifecycleGenerationRef = useRef(0);

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    void readSessionToken().then(
      (token) => setNativeTokenState({ phase: 'ready', token }),
      () => setNativeTokenState({ phase: 'ready', token: null }),
    );
  }, []);

  const environmentGeneration = environmentGenerationRef.current;
  const transitionActor = useCallback(
    (profileId?: string | null, remainingFallbackProfileIds?: readonly string[]) => {
      environmentGenerationRef.current += 1;
      dispatchActor({ type: 'profile-selected', profileId, remainingFallbackProfileIds });
    },
    [],
  );

  const resetActor = useCallback(
    (profileId?: string | null) => {
      transitionActor(profileId);
    },
    [transitionActor],
  );

  const resetRejectedCurrentActor = useCallback(() => {
    if (environmentGenerationRef.current !== environmentGeneration) {
      return false;
    }

    const [nextProfileId, ...remainingFallbackProfileIds] = actor.remainingFallbackProfileIds ?? [];
    if (actor.remainingFallbackProfileIds === undefined) {
      transitionActor(null);
      return true;
    }

    if (nextProfileId) {
      void writeSelectedProfile(nextProfileId);
      transitionActor(nextProfileId, remainingFallbackProfileIds);
    } else {
      void deleteSelectedProfile();
      transitionActor(null);
    }
    return true;
  }, [actor.remainingFallbackProfileIds, environmentGeneration, transitionActor]);

  const resetSession = useCallback(() => {
    authLifecycleGenerationRef.current += 1;
    resetActor(null);
  }, [resetActor]);

  const setNativeSession = useCallback(
    async (token: string) => {
      await writeSessionToken(token);
      await deleteSelectedProfile();
      resetSession();
      setNativeTokenState({ phase: 'ready', token });
    },
    [resetSession],
  );

  const clearNativeSession = useCallback(async () => {
    await deleteSessionToken();
    resetSession();
    setNativeTokenState({ phase: 'ready', token: null });
  }, [resetSession]);

  const resetCurrentActor = useCallback(
    (profileId?: string | null, remainingFallbackProfileIds?: readonly string[]) => {
      if (environmentGenerationRef.current !== environmentGeneration) {
        return false;
      }

      transitionActor(profileId, remainingFallbackProfileIds);
      return true;
    },
    [environmentGeneration, transitionActor],
  );

  const environment = useMemo(
    () => createEnvironment(nativeToken ?? null, actor.id === 'session' ? null : actor.id),
    // Actor state identity intentionally invalidates selected-profile-scoped cached fields. Route
    // retries are owned by RouteBoundary and must not replace this Environment or Store.
    [actor, createEnvironment, nativeToken, nativeTokenState.phase],
  );
  const value = useMemo(
    () => ({
      clearNativeSession,
      nativeToken: nativeToken ?? null,
      resetActor,
      resetCurrentActor,
      resetRejectedCurrentActor,
      resetSession,
      selectedProfileId: actor.id === 'session' ? null : actor.id,
      setNativeSession,
    }),
    [
      actor.id,
      clearNativeSession,
      nativeToken,
      resetActor,
      resetCurrentActor,
      resetRejectedCurrentActor,
      resetSession,
      setNativeSession,
    ],
  );

  if (nativeTokenState.phase === 'restoring') {
    return <Splash label="세션을 복원하는 중입니다." />;
  }

  // This value is intentionally private and opaque to routes. It changes only when the actor or
  // authentication lifecycle changes, while the route-level fetch key remains independent.
  const actorLifecycleKey = `${actor.id}:${environmentGenerationRef.current}`;
  const authLifecycleKey = `auth:${authLifecycleGenerationRef.current}`;

  return (
    <RelayActorContext.Provider value={value}>
      <RelayActorLifecycleContext.Provider value={actorLifecycleKey}>
        <RelayAuthLifecycleContext.Provider value={authLifecycleKey}>
          <RelayEnvironmentBoundary
            environment={environment}
            generationRef={environmentGenerationRef}
          >
            {children}
          </RelayEnvironmentBoundary>
        </RelayAuthLifecycleContext.Provider>
      </RelayActorLifecycleContext.Provider>
    </RelayActorContext.Provider>
  );
}

/**
 * Remounts its children when the actor lifecycle changes. Wrap only actor-dependent leaves: route
 * components (via `withActorRoute`), shell owners that must follow the actor, or overlays holding
 * actor-scoped content. Never wrap a navigator, since remounting it drops the native back stack.
 */
export function RelayActorBoundary({ children }: PropsWithChildren) {
  const actorLifecycleKey = useRelayActorLifecycleKey();

  return <RelayActorBoundaryContent key={actorLifecycleKey}>{children}</RelayActorBoundaryContent>;
}

/**
 * Returns an opaque identity for infrastructure boundaries that need to distinguish actor
 * lifecycles. Route components should use their nearest RouteBoundary instead.
 */
export function useRelayActorLifecycleKey(): string {
  const actorLifecycleKey = useContext(RelayActorLifecycleContext);

  if (!actorLifecycleKey) {
    throw new Error('useRelayActorLifecycleKey must be used inside RelayActorProvider.');
  }

  return actorLifecycleKey;
}

/**
 * Returns an opaque identity that changes only when the authentication session changes.
 */
export function useRelayAuthLifecycleKey(): string {
  const authLifecycleKey = useContext(RelayAuthLifecycleContext);

  if (!authLifecycleKey) {
    throw new Error('useRelayAuthLifecycleKey must be used inside RelayActorProvider.');
  }

  return authLifecycleKey;
}

function RelayActorBoundaryContent({ children }: PropsWithChildren) {
  return children;
}

export function useRelayActor(): RelayActorValue {
  const value = useContext(RelayActorContext);

  if (!value) {
    throw new Error('useRelayActor must be used inside RelayActorProvider.');
  }

  return value;
}
