import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { it, mock } from 'node:test';

const require = createRequire(import.meta.url);
const buildDirectory = dirname(require.resolve('expo-router'));

// global-state/utils.js reads react-native and expo-constants while it loads. The real react-native
// entry uses Flow `import typeof`, which the tsx loader cannot transform, and this test only needs
// the history modules, so both are replaced before the require calls below.
mock.module('react-native', {
  exports: { useColorScheme: () => 'light' },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module('expo-constants', {
  exports: { __esModule: true, default: { expoConfig: undefined } },
} as unknown as Parameters<typeof mock.module>[1]);

type NavigationState = {
  index: number;
  key: string;
  routeNames: string[];
  routes: Array<{ key: string; name: string; state?: NavigationState }>;
  stale: false;
  type: 'stack';
};

type BrowserHistoryEntry = { id: string; path: string; state: NavigationState };

type BrowserHistory = {
  entries: readonly BrowserHistoryEntry[];
  index: number;
  idPrefix: string;
  entrySeq: number;
};

type BrowserHistoryEvent =
  | { type: 'browser-history'; op: 'push' | 'replace'; entryId: string; path: string }
  | { type: 'browser-history'; op: 'go'; delta: number };

type BrowserHistoryProjection = {
  history: BrowserHistory | undefined;
  events: BrowserHistoryEvent[];
};

type BrowserHistoryConfig = {
  browserHistoryIdPrefix: string;
  linking?: unknown;
};

type ResetIntent = {
  type: 'ACTION';
  payload: { action: { type: 'RESET'; payload: NavigationState; target: string } };
};

type BrowserHistoryAdapter = {
  apply: (event: BrowserHistoryEvent) => void;
  listen: (listener: (change: { id: string | null; path: string }) => void) => () => void;
};

const browserHistoryModule = require(join(buildDirectory, 'global-state/browserHistory.js')) as {
  applyRouterHistoryAction: (
    history: BrowserHistory,
    nextState: NavigationState,
    config: BrowserHistoryConfig,
    action?: { type: 'push' },
  ) => BrowserHistoryProjection;
  createBrowserHistory: (
    state: NavigationState,
    config: BrowserHistoryConfig,
  ) => BrowserHistoryProjection;
  restoreNavigationFromBrowser: <Result extends { state: NavigationState }>(
    history: BrowserHistory,
    result: Result,
    change: { id: string | null; path: string },
    config: BrowserHistoryConfig,
    reduce: (result: Result, intent: ResetIntent) => Result,
  ) => BrowserHistoryProjection & { result: Result };
};

const { createBrowserHistoryAdapter } = require(
  join(buildDirectory, 'global-state/browserHistoryAdapter.js'),
) as { createBrowserHistoryAdapter: () => BrowserHistoryAdapter };

// Paths are fixed per state key so the assertions do not depend on the default linking config.
const pathByStateKey: Record<string, string> = {
  'local-root': '/local',
  'post-root': '/post',
  'replacement-root': '/search',
};

const config: BrowserHistoryConfig = {
  browserHistoryIdPrefix: 'test',
  linking: {
    getPathFromState: (state: NavigationState) => pathByStateKey[state.key] ?? '/',
    getStateFromPath: () => undefined,
  },
};

function createStackState(
  key: string,
  name: string,
  routeState?: NavigationState,
): NavigationState {
  return {
    index: 0,
    key,
    routeNames: [name],
    routes: [{ key: `${key}-route`, name, ...(routeState ? { state: routeState } : {}) }],
    stale: false,
    type: 'stack',
  };
}

// expo-router 58 requires every root navigation state to start with the `__root` slot route; the named
// route and its nested state live inside that slot.
function createNavigationState(
  key: string,
  name: string,
  routeState?: NavigationState,
): NavigationState {
  return {
    index: 0,
    key,
    routeNames: ['__root'],
    routes: [
      {
        key: `${key}-root`,
        name: '__root',
        state: createStackState(`${key}-slot`, name, routeState),
      },
    ],
    stale: false,
    type: 'stack',
  };
}

function requireHistory(projection: BrowserHistoryProjection): BrowserHistory {
  assert.ok(projection.history);
  return projection.history;
}

it('preserves route state through browser Back, Forward, and a new branch', async () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const browserEntries: Array<{ path: string; state: { id: string } | null }> = [
    { path: '/', state: null },
  ];
  let browserIndex = 0;
  const browserWindow = Object.assign(new EventTarget(), {
    history: {
      get state() {
        return browserEntries[browserIndex]?.state ?? null;
      },
      pushState(state: { id: string }, _title: string, path: string) {
        browserEntries.splice(browserIndex + 1);
        browserEntries.push({ path, state });
        browserIndex = browserEntries.length - 1;
      },
      replaceState(state: { id: string }, _title: string, path: string) {
        browserEntries[browserIndex] = { path, state };
      },
      // Like a browser, traversal moves the cursor and then reports it through popstate asynchronously.
      go(delta: number) {
        browserIndex = Math.min(Math.max(browserIndex + delta, 0), browserEntries.length - 1);
        setImmediate(() => browserWindow.dispatchEvent(new Event('popstate')));
      },
    },
  });

  // A getter inside Object.assign would be read once and copied as a fixed value, so define it directly.
  Object.defineProperty(browserWindow, 'location', {
    get: () => ({ pathname: browserEntries[browserIndex]?.path ?? '/', search: '', hash: '' }),
  });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: browserWindow });

  const adapter = createBrowserHistoryAdapter();
  let unsubscribe: (() => void) | undefined;
  // Flushes the adapter's queued browser commands, which run asynchronously.
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

  try {
    const localState = createNavigationState('local-root', '(protected)');
    const postProtectedState = createStackState('post-protected', 'post/[postId]');
    const postState = createNavigationState('post-root', '(protected)', postProtectedState);
    const replacementState = createNavigationState('replacement-root', 'search');

    const initial = browserHistoryModule.createBrowserHistory(localState, config);
    initial.events.forEach((event) => adapter.apply(event));
    let history = requireHistory(initial);
    let result = { state: localState };

    const pushed = browserHistoryModule.applyRouterHistoryAction(history, postState, config, {
      type: 'push',
    });
    pushed.events.forEach((event) => adapter.apply(event));
    history = requireHistory(pushed);
    // The router has moved to the pushed state; Back must restore a different state than the one already shown.
    result = { state: postState };
    const postEntryId = history.entries[1]?.id;
    await flush();

    unsubscribe = adapter.listen((change) => {
      const restored = browserHistoryModule.restoreNavigationFromBrowser(
        history,
        result,
        change,
        config,
        (current, intent) => ({
          ...current,
          state: intent.payload.action.payload,
        }),
      );
      restored.events.forEach((event) => adapter.apply(event));
      history = requireHistory(restored);
      result = restored.result;
    });

    browserIndex = 0;
    browserWindow.dispatchEvent(new Event('popstate'));
    await flush();

    assert.equal(history.index, 0);
    assert.equal(history.entries[0]?.path, '/local');
    assert.deepEqual(history.entries[0]?.state, localState);
    assert.deepEqual(result.state, localState);

    browserIndex = 1;
    browserWindow.dispatchEvent(new Event('popstate'));
    await flush();

    assert.equal(history.index, 1);
    assert.equal(history.entries[1]?.path, '/post');
    assert.deepEqual(history.entries[1]?.state, postState);
    assert.equal(history.entries[1]?.id, postEntryId);
    assert.deepEqual(
      history.entries[1]?.state.routes[0]?.state?.routes[0]?.state,
      postProtectedState,
    );
    assert.deepEqual(result.state, postState);

    browserIndex = 0;
    browserWindow.dispatchEvent(new Event('popstate'));
    await flush();

    const branched = browserHistoryModule.applyRouterHistoryAction(
      history,
      replacementState,
      config,
      { type: 'push' },
    );
    branched.events.forEach((event) => adapter.apply(event));
    history = requireHistory(branched);
    await flush();

    assert.equal(history.index, 1);
    assert.equal(history.entries[1]?.path, '/search');
    assert.deepEqual(history.entries[1]?.state, replacementState);
    assert.equal(history.entries[2], undefined);
    assert.equal(browserEntries.length, 2);
  } finally {
    unsubscribe?.();
    if (originalWindow) {
      Object.defineProperty(globalThis, 'window', originalWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  }
});
