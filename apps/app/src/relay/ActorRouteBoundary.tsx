import { Suspense } from 'react';
import { View } from 'react-native';
import { LoadingIndicator } from '@/components/ui/LoadingIndicator';
import { useActorSettled } from '@/session/SessionProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { RelayActorBoundary } from './RelayActorProvider';
import type { ComponentType, PropsWithChildren } from 'react';

const actorRouteLoadingLabel = '프로필 불러오는 중';

/**
 * Keeps actor-dependent route queries inside each leaf screen. The tabs navigator stays mounted
 * across actor switches, so the suspense and remount boundary must not sit above it.
 */
export function ActorRouteBoundary({ children }: PropsWithChildren) {
  const settled = useActorSettled();

  return (
    <RelayActorBoundary>
      {settled ? (
        <Suspense fallback={<ActorRouteLoading />}>{children}</Suspense>
      ) : (
        <ActorRouteLoading />
      )}
    </RelayActorBoundary>
  );
}

export function withActorRoute<Props extends object>(Component: ComponentType<Props>) {
  function ActorRoute(props: Props) {
    return (
      <ActorRouteBoundary>
        <Component {...props} />
      </ActorRouteBoundary>
    );
  }

  ActorRoute.displayName = Component.displayName ?? Component.name;
  return ActorRoute;
}

function ActorRouteLoading() {
  const theme = useTheme();

  return (
    <View
      accessibilityLabel={actorRouteLoadingLabel}
      accessibilityRole="progressbar"
      accessible
      style={{ alignItems: 'center', flex: 1, justifyContent: 'center', minHeight: '100%' }}
    >
      <LoadingIndicator aria-hidden color={theme.text} />
    </View>
  );
}
