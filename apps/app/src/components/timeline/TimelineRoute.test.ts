import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, before, beforeEach, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { ConnectionHandler, ROOT_ID } from 'relay-runtime';
import type { ComponentType, ReactNode } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const require = createRequire(import.meta.url);
const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);
const platform = { OS: 'ios' };
const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
const browserWindow = {
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  scrollTo: () => undefined,
};
const browserDocument = {
  visibilityState: 'visible',
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
};
const appState = { addEventListener: () => ({ remove: () => undefined }) };
let width = 390;
let boundaryState: 'content' | 'loading' = 'content';
let routeTimeline = 'local';
let renderer: ReactTestRenderer | undefined;

function textOf(node: ReactTestInstance): string {
  return node.children.map((child) => (typeof child === 'string' ? child : textOf(child))).join('');
}
const shellChrome = {
  navigationDrawerOpen: false,
  openNavigationDrawer: () => {
    shellChrome.navigationDrawerOpen = true;
  },
};

mockModule('expo-router', {
  Redirect: () => null,
  useFocusEffect: () => undefined,
  useLocalSearchParams: () => ({ timeline: routeTimeline }),
  useRouter: () => ({ replace: () => undefined, setParams: () => undefined }),
  useIsFocused: () => true,
});
mockModule('lucide-react-native', { Menu: 'Menu', UserRoundPlus: 'UserRoundPlus' });
mockModule(require.resolve('lucide-react-native'), {
  Menu: 'Menu',
  UserRoundPlus: 'UserRoundPlus',
});
mockModule('react-native', {
  AppState: appState,
  Platform: platform,
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  useWindowDimensions: () => ({ height: 844, width }),
  View: 'View',
});
mockModule('react-native-safe-area-context', {
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
});
mockModule('react-error-boundary', {
  useErrorBoundary: () => ({ showBoundary: () => undefined }),
});
mockModule('react-relay', {
  graphql: () => ({}),
  useFragment: (_fragment: unknown, data: unknown) => data,
  useLazyLoadQuery: () => ({
    currentSession: { id: 'session', selectedProfile: { id: 'profile' } },
    me: { id: 'me', profiles: [{ id: 'profile' }] },
  }),
  useRefetchableFragment: () => [null, () => undefined],
  useRelayEnvironment: () => ({
    check: () => ({ status: 'missing' }),
    retain: () => ({ dispose: () => undefined }),
  }),
  useSubscription: () => undefined,
});
mockModule('relay-runtime', {
  ConnectionHandler,
  ROOT_ID,
  createOperationDescriptor: () => ({}),
  fetchQuery: () => ({ subscribe: () => ({ unsubscribe: () => undefined }) }),
  getRequest: () => ({}),
});
// Route tests cover screen behavior; the actor boundary is covered by ActorRouteBoundary.test.ts.
mockModule('@/relay/ActorRouteBoundary', {
  withActorRoute: (Component: unknown) => Component,
});
mockModule('@/components/BrandLogo', { BrandLogo: () => null });
mockModule('@/components/shell/NavigationLink', {
  NavigationLink: ({ children }: { children: ReactNode }) => children,
});
mockModule('@/components/ui/IconButton', {
  IconButton: ({ children, ...props }: { children: ReactNode }) =>
    createElement('Pressable', props, children),
});
mockModule('@/components/post/PostList', { PostList: () => null });
mockModule('@/components/post/PostRequestList', {
  PostRequestHomeSummaryFallback: () => null,
  PostRequestHomeSummaryLoading: () => null,
  PostRequestListSummary: () => null,
});
mockModule('@/components/timeline/HomePushPermissionBanner', {
  HomePushPermissionBanner: () => null,
});
mockModule('@/components/RelayFailOpenBoundary', {
  RelayFailOpenBoundary: ({ children }: { children: ReactNode }) => children,
});
mockModule('@/components/RouteBoundary', {
  RouteBoundary: ({ children, loading }: { children: ReactNode; loading: ReactNode }) =>
    boundaryState === 'loading' ? loading : children,
  useRouteBoundary: () => ({ fetchKey: 0 }),
});
mockModule('@/components/shell/ShellChromeContext', { useShellChrome: () => shellChrome });
mockModule('@/components/TimelineTabs', { TimelineTabs: () => null });
mockModule('@/components/ui/Button', { Button: () => null });
mockModule('@/components/ui/StateView', { Skeleton: () => null, StateView: () => null });
mockModule('@/components/ui/ToastProvider', { useToast: () => ({ showToast: () => undefined }) });
mockModule('@/session/SessionProvider', { useSession: () => ({ status: 'valid' }) });
mockModule('@/theme/ThemeProvider', {
  useElevation: () => ({}),
  useTheme: () => ({ text: '#111', textSecondary: '#777' }),
});

let HomeScreen: ComponentType;
let HomeTimelineScreen: ComponentType;
let LocalTimelineScreen: ComponentType<{ publicEntry?: boolean }>;

before(async () => {
  ({ default: HomeScreen } = await import('../../app/(tabs)/(protected)/home'));
  ({ default: HomeTimelineScreen } = await import('./HomeTimelineScreen'));
  ({ default: LocalTimelineScreen } = await import('./LocalTimelineScreen'));
});

beforeEach(() => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: browserWindow });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: browserDocument });
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  platform.OS = 'ios';
  width = 390;
  boundaryState = 'content';
  routeTimeline = 'local';
  shellChrome.navigationDrawerOpen = false;
  if (originalWindowDescriptor) {
    Object.defineProperty(globalThis, 'window', originalWindowDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, 'window');
  }
  if (originalDocumentDescriptor) {
    Object.defineProperty(globalThis, 'document', originalDocumentDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, 'document');
  }
});

test('Native 타임라인 파라미터가 Local 또는 Federated이면 같은 route에서 해당 콘텐츠를 표시한다', async () => {
  await act(async () => {
    renderer = create(createElement(HomeScreen));
  });

  const timelineHeading = () => {
    const heading = renderer!.root
      .findAll((node) => (node.type as unknown) === 'Text')
      .find((node) => node.props.accessibilityRole === 'header');
    return heading && textOf(heading);
  };
  assert.equal(timelineHeading(), '로컬');

  routeTimeline = 'federated';
  await act(async () => renderer!.update(createElement(HomeScreen)));
  assert.equal(timelineHeading(), '연합');
});

test('모바일 Web route는 로딩부터 콘텐츠까지 자기 메뉴와 단일 타임라인 제목을 유지한다', async () => {
  platform.OS = 'web';
  for (const [Screen, title, props] of [
    [HomeTimelineScreen, '홈', {}],
    [LocalTimelineScreen, '로컬', {}],
    [LocalTimelineScreen, '타임라인 둘러보기', { publicEntry: true }],
  ] as const) {
    boundaryState = 'loading';
    await act(async () => {
      renderer = create(createElement(Screen as ComponentType<{ publicEntry?: boolean }>, props));
    });
    for (const state of ['loading', 'content'] as const) {
      boundaryState = state;
      await act(async () =>
        renderer!.update(createElement(Screen as ComponentType<{ publicEntry?: boolean }>, props)),
      );
      const headings = renderer!.root
        .findAll((node) => (node.type as unknown) === 'Text')
        .filter((node) => node.props.accessibilityRole === 'header' && textOf(node) === title);
      assert.equal(headings.length, 1);
      const menu = renderer!.root
        .findAll((node) => (node.type as unknown) === 'Pressable')
        .filter((node) => node.props.accessibilityLabel === '메뉴 열기');
      assert.equal(menu.length, 1);
      assert.equal(
        renderer!.root
          .findAll((node) => (node.type as unknown) === 'Pressable')
          .filter((node) => node.props.accessibilityRole === 'link').length,
        0,
      );
      await act(async () => menu[0]!.props.onPress());
      await act(async () =>
        renderer!.update(createElement(Screen as ComponentType<{ publicEntry?: boolean }>, props)),
      );
      assert.equal(
        renderer!.root
          .findAll((node) => (node.type as unknown) === 'Pressable')
          .find((node) => node.props.accessibilityLabel === '메뉴 열기')!.props.accessibilityState
          .expanded,
        true,
      );
    }
    await act(async () => renderer!.unmount());
    renderer = undefined;
  }
});
