import assert from 'node:assert/strict';
import { afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import { createElement, useEffect } from 'react';
import { act, create } from 'react-test-renderer';
import { Environment, Network, RecordSource, Store } from 'relay-runtime';
import type { ComponentType, ElementType, PropsWithChildren } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ViewHost = 'View' as unknown as ElementType;
const TextHost = 'Text' as unknown as ElementType;
const ActivityIndicatorHost = 'ActivityIndicator' as unknown as ElementType;
const platform = { OS: 'web' };
const actorLoadingLabel = '프로필 불러오는 중';

let settled = true;
let pendingQuery: Promise<void> | null = null;
let routeMountCount = 0;
let resetActor: ((profileId: string | null) => void) | null = null;
let renderer: ReactTestRenderer | null = null;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

mockModule('react-native', {
  ActivityIndicator: ActivityIndicatorHost,
  Platform: platform,
  Text: TextHost,
  View: ViewHost,
});
mockModule('@/theme/ThemeProvider', {
  useReducedMotion: () => false,
  useTheme: () => ({ text: '#111111' }),
});
mockModule('@/session/SessionProvider', {
  useActorSettled: () => settled,
});
mockModule('@/observability/sentry', {
  captureHandledMessage: () => undefined,
});
mockModule('expo-secure-store', {
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'after-first-unlock-this-device-only',
  deleteItemAsync: async () => undefined,
  getItemAsync: async () => null,
  isAvailableAsync: async () => true,
  setItemAsync: async () => undefined,
});
mockModule(new URL('../components/Splash.tsx', import.meta.url), {
  Splash: () => null,
});

let ActorRouteBoundary: ComponentType<PropsWithChildren>;
let RelayActorProvider: ComponentType<
  PropsWithChildren<{
    createEnvironment?: (token: string | null, selectedProfileId: string | null) => Environment;
  }>
>;
let useRelayActor: () => { resetActor: (profileId: string | null) => void };
let withActorRoute: <Props extends object>(Component: ComponentType<Props>) => ComponentType<Props>;

before(async () => {
  ({ ActorRouteBoundary, withActorRoute } = await import('./ActorRouteBoundary'));
  ({ RelayActorProvider, useRelayActor } = await import('./RelayActorProvider'));
});

beforeEach(() => {
  settled = true;
  pendingQuery = null;
  routeMountCount = 0;
  resetActor = null;
  platform.OS = 'web';
});

afterEach(async () => {
  if (renderer) {
    const current = renderer;
    renderer = null;
    await act(async () => current.unmount());
  }
});

function createEnvironment(token: string | null): Environment {
  return new Environment({
    network: Network.create(async () => ({ data: { token } })),
    store: new Store(new RecordSource()),
  });
}

function ActorCapture({ children }: PropsWithChildren) {
  const actor = useRelayActor();
  resetActor = actor.resetActor;
  return createElement(ActorRouteBoundary, null, children);
}

function actorTree(child: ReturnType<typeof createElement>) {
  return createElement(
    RelayActorProvider,
    { createEnvironment },
    createElement(ActorCapture, null, child),
  );
}

async function renderInActor(child: ReturnType<typeof createElement>) {
  await act(async () => {
    renderer = create(actorTree(child));
  });
  const current = renderer;
  assert.ok(current);
  return current;
}

function progressbars(current: ReactTestRenderer) {
  return current.root.findAll(
    (node) => node.type === ViewHost && node.props.accessibilityRole === 'progressbar',
  );
}

function routeNodes(current: ReactTestRenderer, type: string) {
  return current.root.findAll((node) => node.type === type);
}

function RouteChild() {
  useEffect(() => {
    routeMountCount += 1;
  }, []);
  return createElement('RouteChild');
}

describe('ActorRouteBoundary', () => {
  it('shows a labelled loading state and keeps the route unmounted until the actor settles', async () => {
    settled = false;
    const current = await renderInActor(createElement(RouteChild));

    const indicators = progressbars(current);
    assert.equal(indicators.length, 1);
    assert.equal(indicators[0]?.props.accessibilityLabel, actorLoadingLabel);
    assert.equal(routeNodes(current, 'RouteChild').length, 0);
    assert.equal(routeMountCount, 0);
  });

  it('shows the same loading state while a route query suspends, then renders the route', async () => {
    let resolveQuery!: () => void;
    pendingQuery = new Promise<void>((resolve) => {
      resolveQuery = resolve;
    });
    function SuspendingRoute() {
      if (pendingQuery) {
        throw pendingQuery;
      }
      return createElement(RouteChild);
    }

    const current = await renderInActor(createElement(SuspendingRoute));

    assert.equal(progressbars(current).length, 1);
    assert.equal(routeNodes(current, 'RouteChild').length, 0);

    await act(async () => {
      pendingQuery = null;
      resolveQuery();
    });

    assert.equal(progressbars(current).length, 0);
    assert.equal(routeNodes(current, 'RouteChild').length, 1);
  });

  it('remounts route children when the actor changes', async () => {
    const current = await renderInActor(createElement(RouteChild));
    const initialMounts = routeMountCount;
    assert.ok(resetActor);

    await act(async () => resetActor?.('profile-a'));
    assert.equal(routeMountCount, initialMounts + 1);

    await act(async () => resetActor?.('profile-b'));
    assert.equal(routeMountCount, initialMounts + 2);
    assert.equal(routeNodes(current, 'RouteChild').length, 1);
  });

  it('wraps a route screen so it receives its props only after the actor settles', async () => {
    function Screen({ label }: { label: string }) {
      return createElement('Screen', { label });
    }
    const Wrapped = withActorRoute(Screen);

    settled = false;
    const current = await renderInActor(createElement(Wrapped, { label: 'home' }));
    assert.equal(progressbars(current).length, 1);
    assert.equal(routeNodes(current, 'Screen').length, 0);

    settled = true;
    await act(async () => {
      current.update(actorTree(createElement(Wrapped, { label: 'home' })));
    });

    assert.equal(progressbars(current).length, 0);
    assert.equal(routeNodes(current, 'Screen')[0]?.props.label, 'home');
  });
});
