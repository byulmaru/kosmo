import assert from 'node:assert/strict';
import { afterEach, before, describe, it, mock } from 'node:test';
import { createElement, useEffect } from 'react';
import { act, create } from 'react-test-renderer';
import { isNativeDrawerSwipeEnabled } from './shellLayout';
import type { ComponentProps, ElementType, PropsWithChildren, ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type { ShellChromeProvider } from './ShellChromeContext';
import type { UniversalShell as UniversalShellComponent } from './UniversalShell';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const platform = { OS: 'web' };
let renderer: ReactTestRenderer | null = null;
let hardwareBackPressListener: (() => boolean) | null = null;
let viewport = { height: 800, width: 390 };
let safeAreaBottom = 0;
let layout: 'compact' | 'full' | 'mobile' = 'mobile';
let pathname = '/home';
let routeSegments: string[] = [];
let sessionProfile: Record<string, unknown> | null = null;
let accountId: string | null = null;
let profileIds: string[] | null = null;
const identifyCalls: Array<[string, number]> = [];
let showRightRail = false;
let dismissedToPaths: string[] = [];
const router = {
  back: mock.fn(),
  dismissTo: mock.fn((href: string) => dismissedToPaths.push(href)),
  push: mock.fn(),
  replace: mock.fn(),
};
type RightRailProps = {
  mode?: string;
  onExpand?: () => void;
  onRequestClose?: (reason?: 'created' | 'dismiss') => void;
  open?: boolean;
};
let rightRailProps: RightRailProps | undefined;
let bottomTabBarProps: { composeDisabled?: boolean; onComposeOpen?: () => void } | undefined;
let sidebarNavigationProps:
  | {
      compact?: boolean;
      composeDisabled?: boolean;
      guestPublicContent?: boolean;
      onComposeOpen?: () => void;
    }
  | undefined;
// The shell also renders a non-compact SidebarNavigation, so the compact instance is tracked separately.
let compactSidebarNavigationProps:
  | { composeDisabled?: boolean; onComposeOpen?: () => void }
  | undefined;
let invitationProps:
  | {
      onDismiss?: () => void;
      onLayout?: (height: number) => void;
      pinToBottom?: boolean;
      visible?: boolean;
    }
  | undefined;
let sessionStatus: 'error' | 'guest' | 'valid' | null = null;
let shellChromeProps:
  | Pick<
      ComponentProps<typeof ShellChromeProvider>,
      | 'navigationDrawerOpen'
      | 'openComposer'
      | 'openNavigationDrawer'
      | 'openProfileSwitcher'
      | 'registerTabReselection'
      | 'reselectTab'
    >
  | undefined;
let rightRailFooterCount = 0;
let notificationStreamMounts = 0;
let notificationStreamProfileIds: string[] = [];
let actorKey = 'actor:0';
let actorSettled = true;
let routeMountCount = 0;

function MockBottomTabBar(props: typeof bottomTabBarProps) {
  bottomTabBarProps = props;
  return null;
}

function MockSidebarNavigation(props: typeof sidebarNavigationProps) {
  if (props?.compact) {
    compactSidebarNavigationProps = {
      composeDisabled: props.composeDisabled,
      ...(Object.hasOwn(props, 'onComposeOpen') ? { onComposeOpen: props.onComposeOpen } : {}),
    };
  }
  if (props) {
    sidebarNavigationProps = {
      ...sidebarNavigationProps,
      composeDisabled: props.composeDisabled,
      guestPublicContent: props.guestPublicContent,
      ...(Object.hasOwn(props, 'onComposeOpen') ? { onComposeOpen: props.onComposeOpen } : {}),
    };
  }
  return null;
}

function MockPublicContentInvitation(props: typeof invitationProps) {
  invitationProps = props ?? undefined;
  return createElement('PublicContentInvitation', props);
}

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

function PassThrough({ children }: PropsWithChildren): ReactNode {
  return children;
}

// Route-level mounts are counted on mount only, so a remount shows up as a second increment.
function MountedRoute() {
  useEffect(() => {
    routeMountCount += 1;
  }, []);
  return null;
}

mockModule('expo-router', {
  Slot: () => null,
  usePathname: () => pathname,
  useRouter: () => router,
  useSegments: () => routeSegments,
});

mockModule('react-native', {
  BackHandler: {
    addEventListener: (_event: string, listener: () => boolean) => {
      hardwareBackPressListener = listener;
      return {
        remove: () => {
          if (hardwareBackPressListener === listener) {
            hardwareBackPressListener = null;
          }
        },
      };
    },
  },
  Modal: 'Modal',
  PanResponder: { create: () => ({ panHandlers: {} }) },
  Platform: platform,
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: unknown) => styles },
  Text: 'Text',
  View: 'View',
  useWindowDimensions: () => viewport,
});

mockModule('react-native-drawer-layout', { Drawer: 'Drawer' });

mockModule('react-native-safe-area-context', {
  useSafeAreaInsets: () => ({ bottom: safeAreaBottom, left: 0, right: 0, top: 0 }),
});

// Relay returns a stable data reference until the store changes; the loader's layout effect
// depends on that identity, so the mock must not return a new object per render.
let cachedShellQuery: { key: string; value: unknown } | null = null;
mockModule('react-relay', {
  graphql: () => ({}),
  useLazyLoadQuery: () => {
    const key = JSON.stringify([sessionProfile, profileIds]);
    if (cachedShellQuery?.key !== key) {
      cachedShellQuery = {
        key,
        value: {
          currentSession: sessionProfile ? { selectedProfile: sessionProfile } : null,
          me: profileIds === null ? null : { profiles: profileIds.map((id) => ({ id })) },
        },
      };
    }
    return cachedShellQuery.value;
  },
});

mockModule(require.resolve('lucide-react-native'), {
  ChevronLeftIcon: 'ChevronLeftIcon',
  Menu: 'Menu',
});

mockModule('@/components/feedback/FeedbackOverlay', {
  FeedbackOverlay: () => null,
});
mockModule('@/components/content-report/ContentReportContext', {
  ContentReportProvider: PassThrough,
});
mockModule('@/analytics/client', {
  identifyAnalytics: (id: string, count: number) => identifyCalls.push([id, count]),
});
mockModule('@/components/notification/NotificationReadAllContext', {
  NotificationReadAllAction: () => null,
  NotificationReadAllProvider: PassThrough,
});
mockModule('@/components/PageHeader', {
  PageHeader: ({ leading, ...props }: { leading?: ReactNode; [key: string]: unknown }) =>
    createElement('PageHeader', props, leading),
  PageHeaderView: ({ leading, ...props }: { leading?: ReactNode; [key: string]: unknown }) =>
    createElement('PageHeader', props, leading),
});
mockModule('@/components/post/PostMediaViewerHost', {
  PostMediaViewerScreenFallbackProvider: PassThrough,
});
mockModule('@/components/ui/IconButton', {
  IconButton: ({ children, ...props }: { children?: ReactNode; [key: string]: unknown }) =>
    createElement('Pressable', props, children),
});
mockModule('@/components/ui/DrawerLayout', { DrawerLayout: 'Drawer' });
mockModule('@/components/ui/Icon', { Icon: 'Icon' });
mockModule('@/components/ui/ModalSheetHost', { ModalSheetHost: 'Modal' });
mockModule('@/components/ui/PressableSurface', { PressableSurface: 'Pressable' });
mockModule('@/components/ui/Separator', { Separator: 'Separator' });
mockModule('@/components/ui/Surface', { Surface: 'Surface' });
mockModule('@/components/ui/useSafeAreaPadding', {
  useSafeAreaPadding: () => ({}),
});
mockModule('@/relay/RelayActorProvider', {
  // Mirrors the real boundary: a keyed element remounts its children when the actor key changes.
  RelayActorBoundary: ({ children }: PropsWithChildren) =>
    createElement(PassThrough, { key: actorKey }, children),
  useRelayActorLifecycleKey: () => actorKey,
  // 계정이 바뀌면 auth 키도 바뀐다. 실제로는 resetSession이 두 키를 함께 올린다.
  useRelayAuthLifecycleKey: () => `auth:${accountId ?? 'guest'}`,
});

mockModule('@/components/notification/NotificationStreamUpdates', {
  NotificationStreamUpdates: ({ profileId }: { profileId: string }) => {
    useEffect(() => {
      notificationStreamMounts += 1;
      notificationStreamProfileIds.push(profileId);
      return () => {
        notificationStreamMounts -= 1;
      };
    }, [profileId]);
    return null;
  },
});

mockModule('@/session/SessionProvider', {
  useActorSettled: () => actorSettled,
  useSession: () => ({
    accountId,
    status: sessionStatus ?? (accountId ? 'valid' : 'guest'),
  }),
});
mockModule('@/theme/ThemeProvider', {
  useElevation: () => ({ overlay: {} }),
  useTheme: () => ({
    backgroundCanvas: '#ffffff',
    backgroundElevated: '#ffffff',
    borderSubtle: '#dddddd',
    foregroundPrimary: '#111111',
    overlayScrim: '#000000',
  }),
});
mockModule('@/theme/tokens', {
  breakpoints: { compact: 768, full: 1280 },
  spacing: { lg: 24, xl: 32 },
  textStyles: { uiLabelL: {} },
});

mockModule('./BottomTabBar', {
  BottomTabBar: MockBottomTabBar,
});
mockModule('./NavigationGuardContext', { NavigationGuardProvider: PassThrough });
mockModule('./PrimaryNavigationScrollContext', {
  PrimaryNavigationScrollProvider: PassThrough,
  PrimaryNavigationScrollReset: () => null,
});
mockModule('./RightRail', {
  RightRail: (props: typeof rightRailProps) => {
    rightRailProps = props;
    return null;
  },
  RightRailFooter: () => {
    useEffect(() => {
      rightRailFooterCount += 1;
      return () => {
        rightRailFooterCount -= 1;
      };
    }, []);
    return null;
  },
});
mockModule('./ShellChromeContext', {
  ShellChromeProvider: ({ children, ...props }: ComponentProps<typeof ShellChromeProvider>) => {
    shellChromeProps = props;
    return children;
  },
});
mockModule('./SidebarNavigation', {
  SidebarNavigation: MockSidebarNavigation,
});
mockModule('./PublicContentInvitation', {
  PublicContentInvitation: MockPublicContentInvitation,
});
mockModule('./shellLayout', {
  getShellRoutePresentation: () => ({
    layout,
    settingsWorkspace: false,
    showRightRail,
  }),
  isNativeDrawerSwipeEnabled,
  isSettingsRoute: (route: string) => route.startsWith('/settings/'),
  isTimelineRoute: (route: string) =>
    route === '/home' || route === '/local' || route === '/federated',
});

let UniversalShell: typeof UniversalShellComponent;

before(async () => {
  ({ UniversalShell } = await import('./UniversalShell'));
});

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
  globalThis.sessionStorage?.removeItem('kosmo:public-content-invitation-dismissed');
  platform.OS = 'web';
  layout = 'mobile';
  viewport = { height: 800, width: 390 };
  safeAreaBottom = 0;
  pathname = '/home';
  routeSegments = [];
  sessionProfile = null;
  accountId = null;
  profileIds = null;
  identifyCalls.length = 0;
  showRightRail = false;
  dismissedToPaths = [];
  bottomTabBarProps = undefined;
  rightRailProps = undefined;
  sidebarNavigationProps = undefined;
  compactSidebarNavigationProps = undefined;
  invitationProps = undefined;
  sessionStatus = null;
  shellChromeProps = undefined;
  rightRailFooterCount = 0;
  notificationStreamMounts = 0;
  notificationStreamProfileIds = [];
  actorKey = 'actor:0';
  actorSettled = true;
  routeMountCount = 0;
  router.back.mock.resetCalls();
  router.dismissTo.mock.resetCalls();
  router.push.mock.resetCalls();
  router.replace.mock.resetCalls();
  hardwareBackPressListener = null;
  mock.restoreAll();
});

describe('UniversalShell screen fallback focus target', () => {
  it('removes guest root tabs and reserves only the measured panel until dismissed', async () => {
    pathname = '/';
    sessionStatus = 'guest';
    viewport = { height: 480, width: 320 };
    safeAreaBottom = 24;
    await renderShell();
    const route = () => renderer!.root.findByProps({ testID: 'universal-shell-content' });
    const padding = () => Object.assign({}, ...route().props.style).paddingBottom;
    assert.equal(bottomTabBarProps, undefined);
    assert.equal(invitationProps?.pinToBottom, true);
    assert.equal(padding(), 0);
    await act(async () => invitationProps?.onLayout?.(224));
    assert.equal(padding(), 224);
    await act(async () => invitationProps?.onLayout?.(280));
    assert.equal(padding(), 280);
    await act(async () => invitationProps?.onDismiss?.());
    assert.equal(invitationProps?.visible, false);
    assert.equal(padding(), 0);
    assert.equal(bottomTabBarProps, undefined);
    assert.equal(sidebarNavigationProps?.guestPublicContent, true);
  });

  it('preserves tabs for other routes, session states and Native', async () => {
    for (const scenario of [
      { os: 'web', path: '/@writer', status: 'guest' },
      { os: 'web', path: '/', status: 'error' },
      { os: 'web', path: '/', status: 'valid' },
      { os: 'ios', path: '/', status: 'guest' },
      { os: 'android', path: '/', status: 'guest' },
    ] as const) {
      platform.OS = scenario.os;
      pathname = scenario.path;
      sessionStatus = scenario.status;
      bottomTabBarProps = undefined;
      await renderShell();
      assert.ok(bottomTabBarProps);
      assert.equal(invitationProps?.pinToBottom, false);
      await act(async () => renderer?.unmount());
      renderer = null;
    }
  });

  it('shows the closable Web invitation and guest navigation only on public content', async () => {
    platform.OS = 'web';
    layout = 'mobile';
    pathname = '/';
    routeSegments = [];
    sessionStatus = 'guest';
    await renderShell();

    assert.equal(invitationProps?.visible, true);
    assert.equal(sidebarNavigationProps?.guestPublicContent, true);

    pathname = '/hashtags/tag-id/posts';
    routeSegments = ['(tabs)', '(profile)', 'hashtags', '[hashtagId]', 'posts'];
    await act(async () => renderer?.update(createElement(UniversalShell)));
    assert.equal(invitationProps?.visible, true);
    assert.equal(sidebarNavigationProps?.guestPublicContent, true);

    pathname = '/@writer/post-id/activity';
    routeSegments = ['(tabs)', '(post)', '[profileHandle]', '[postId]', 'activity'];
    await act(async () => renderer?.update(createElement(UniversalShell)));
    assert.equal(invitationProps?.visible, true);
    assert.equal(sidebarNavigationProps?.guestPublicContent, true);

    await act(async () => invitationProps?.onDismiss?.());
    assert.equal(invitationProps?.visible, false);

    pathname = '/home';
    routeSegments = ['(tabs)', '(protected)', 'home'];
    await act(async () => renderer?.update(createElement(UniversalShell)));
    assert.equal(invitationProps?.visible, false);
    assert.equal(sidebarNavigationProps?.guestPublicContent, false);
  });

  it('keeps dismissal within the tab after the shell remounts', async () => {
    const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    const values = new Map<string, string>();
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
      },
    });
    try {
      pathname = '/';
      routeSegments = [];
      sessionStatus = 'guest';
      await renderShell();
      assert.equal(invitationProps?.visible, true);
      await act(async () => invitationProps?.onDismiss?.());
      await act(async () => renderer?.unmount());
      renderer = null;
      pathname = '/@writer';
      routeSegments = ['(tabs)', '(profile)', '[profileHandle]'];
      await renderShell();
      assert.equal(invitationProps?.visible, false);
      assert.equal(sidebarNavigationProps?.guestPublicContent, true);
    } finally {
      if (previousStorage) {
        Object.defineProperty(globalThis, 'sessionStorage', previousStorage);
      } else {
        Reflect.deleteProperty(globalThis, 'sessionStorage');
      }
    }
  });

  it('does not show the invitation for session errors or authenticated visitors', async () => {
    platform.OS = 'web';
    pathname = '/';
    routeSegments = [];
    sessionStatus = 'error';
    await renderShell();
    assert.equal(invitationProps?.visible, false);

    sessionStatus = 'valid';
    await act(async () => renderer?.update(createElement(UniversalShell)));
    assert.equal(invitationProps?.visible, false);
    assert.equal(sidebarNavigationProps?.guestPublicContent, false);

    sessionProfile = { id: 'profile-1' };
    await act(async () => renderer?.update(createElement(UniversalShell)));
    assert.equal(invitationProps?.visible, false);
    assert.equal(sidebarNavigationProps?.guestPublicContent, false);
  });

  it('Native route 전환 뒤에도 이미 열린 메뉴 동작이 계속 작동한다', async () => {
    platform.OS = 'android';
    await renderShell();
    assert.ok(shellChromeProps);
    const { openNavigationDrawer } = shellChromeProps;

    pathname = '/@other/post-id';
    await act(async () => renderer!.update(createElement(UniversalShell)));

    assert.equal(shellChromeProps.navigationDrawerOpen, false);

    await act(async () => openNavigationDrawer());
    assert.equal(shellChromeProps.navigationDrawerOpen, true);
    assert.equal(renderer!.root.findByType('Drawer' as ElementType).props.open, true);
  });

  it('알려진 Profile 수 0과 변경값만 현재 Account의 Person 속성으로 전달한다', async () => {
    accountId = 'account-a';
    await renderShell();
    assert.deepEqual(identifyCalls, []);

    profileIds = [];
    await act(async () => renderer?.update(createElement(UniversalShell)));
    profileIds = ['profile-a', 'profile-b'];
    await act(async () => renderer?.update(createElement(UniversalShell)));
    accountId = 'account-b';
    profileIds = ['profile-c'];
    await act(async () => renderer?.update(createElement(UniversalShell)));

    assert.deepEqual(identifyCalls, [
      ['account-a', 0],
      ['account-a', 2],
      ['account-b', 1],
    ]);
  });

  it('Web에서는 shell root를 tab 순서에서 제외한다', async () => {
    platform.OS = 'web';
    const root = await renderShell();

    assert.equal(root.props.tabIndex, -1);
    assert.equal('focusable' in root.props, false);
  });

  it('mobile Web은 route가 렌더링한 메뉴를 중복하지 않는다', async () => {
    platform.OS = 'web';
    layout = 'mobile';
    pathname = '/bookmarks';
    await act(async () => {
      renderer = create(
        createElement(
          UniversalShell,
          null,
          createElement('Pressable', { accessibilityLabel: '메뉴 열기' }),
        ),
      );
    });
    assert.equal(
      renderer!.root.findAll(
        (node) =>
          (node.type as unknown) === 'Pressable' && node.props.accessibilityLabel === '메뉴 열기',
      ).length,
      1,
    );
  });

  it('Native에서는 shell root를 실제 focusable 접근성 target으로 만든다', async () => {
    platform.OS = 'android';
    const root = await renderShell();

    assert.equal(root.props.focusable, true);
    assert.equal('tabIndex' in root.props, false);
  });

  it('Native main route는 edge swipe를 허용하고 명시적 메뉴 열기를 유지한다', async () => {
    platform.OS = 'android';
    pathname = '/home';
    await renderShell();

    const drawerType = 'Drawer' as ElementType;
    const drawer = renderer?.root.findByType(drawerType);
    assert.ok(drawer);
    assert.equal(drawer.props.open, false);
    assert.equal(drawer.props.swipeEnabled, true);
    assert.equal(shellChromeProps?.navigationDrawerOpen, false);

    await act(async () => shellChromeProps?.openNavigationDrawer?.());
    assert.equal(renderer?.root.findByType(drawerType).props.open, true);
    assert.equal(shellChromeProps?.navigationDrawerOpen, true);
    assert.ok(hardwareBackPressListener);

    let handled = false;
    await act(async () => {
      handled = hardwareBackPressListener?.() ?? false;
    });
    assert.equal(handled, true);
    assert.equal(drawer.props.open, false);
  });

  it('Native detail과 Profile Home route는 edge swipe만 비활성화하고 명시적 메뉴로 drawer를 연다', async () => {
    for (const nativePlatform of ['android', 'ios'] as const) {
      for (const disabledPathname of ['/@writer/post-id', '/@writer']) {
        platform.OS = nativePlatform;
        pathname = disabledPathname;
        await renderShell();

        const drawer = renderer?.root.findByType('Drawer' as ElementType);
        assert.ok(drawer);
        assert.equal(drawer.props.open, false);
        assert.equal(drawer.props.swipeEnabled, false);
        assert.equal(shellChromeProps?.navigationDrawerOpen, false);

        await act(async () => shellChromeProps?.openNavigationDrawer?.());
        assert.equal(drawer.props.open, true);
        assert.equal(shellChromeProps?.navigationDrawerOpen, true);
        assert.ok(hardwareBackPressListener);

        await act(async () => renderer?.unmount());
        renderer = null;
        hardwareBackPressListener = null;
      }
    }
  });

  it('Native drawer는 route가 gesture-disabled가 되어도 열린 상태를 유지한다', async () => {
    for (const disabledPathname of ['/@writer/post-id', '/@writer']) {
      platform.OS = 'android';
      pathname = '/home';
      await renderShell();

      const drawerType = 'Drawer' as ElementType;
      await act(async () => shellChromeProps?.openNavigationDrawer?.());
      assert.equal(renderer?.root.findByType(drawerType).props.open, true);

      pathname = disabledPathname;
      await act(async () => {
        renderer?.update(createElement(UniversalShell));
      });

      const backStackDrawer = renderer?.root.findByType(drawerType);
      assert.ok(backStackDrawer);
      assert.equal(backStackDrawer.props.open, true);
      assert.equal(backStackDrawer.props.swipeEnabled, false);
      assert.equal(shellChromeProps?.navigationDrawerOpen, true);
      assert.ok(hardwareBackPressListener);

      let handled = false;
      await act(async () => {
        handled = hardwareBackPressListener?.() ?? false;
      });
      assert.equal(handled, true);
      assert.equal(backStackDrawer.props.open, false);

      await act(async () => renderer?.unmount());
      renderer = null;
      hardwareBackPressListener = null;
    }
  });

  it('Native 비타임라인은 route PageHeader와 중복되는 shell fallback을 렌더링하지 않는다', async () => {
    platform.OS = 'ios';
    pathname = '/notifications';
    await renderShell();

    assert.equal(renderer?.root.findAllByType('PageHeader' as ElementType).length, 0);
  });

  it('Web은 기존 Modal drawer surface를 유지한다', async () => {
    platform.OS = 'web';
    await renderShell();

    const modal = renderer?.root.findByType('Modal' as ElementType);
    assert.ok(modal);
    assert.equal(modal.props.visible, false);
    assert.equal(renderer?.root.findAllByType('Drawer' as ElementType).length, 0);

    assert.ok(shellChromeProps?.openNavigationDrawer);

    const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const scrollTo = mock.fn();
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { body: { style: {} } },
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { scrollTo, scrollX: 0, scrollY: 0 },
    });

    try {
      await act(async () => shellChromeProps?.openNavigationDrawer());
      assert.equal(modal.props.visible, true);
    } finally {
      await act(async () => renderer?.unmount());
      renderer = null;
      if (previousDocument) {
        Object.defineProperty(globalThis, 'document', previousDocument);
      } else {
        Reflect.deleteProperty(globalThis, 'document');
      }
      if (previousWindow) {
        Object.defineProperty(globalThis, 'window', previousWindow);
      } else {
        Reflect.deleteProperty(globalThis, 'window');
      }
    }
  });

  it('Full Rail의 Expand는 같은 Host를 Overlay로 전환한다', async () => {
    layout = 'full';
    showRightRail = true;
    sessionProfile = { id: 'profile-1' };
    await renderShell();

    assert.equal(rightRailProps?.mode, 'rail');
    assert.equal(rightRailProps?.open, true);
    await act(async () => rightRailProps?.onRequestClose?.());
    assert.equal(rightRailProps?.mode, 'rail');

    await act(async () => rightRailProps?.onExpand?.());

    assert.equal(rightRailProps?.mode, 'overlay');
    assert.equal(rightRailProps?.open, true);
  });

  it('셸에서 연 Composer를 닫아도 route history fallback을 실행하지 않는다', async () => {
    layout = 'mobile';
    sessionProfile = { id: 'profile-1' };
    await renderShell();

    await act(async () => bottomTabBarProps?.onComposeOpen?.());
    await act(async () => rightRailProps?.onRequestClose?.());

    assert.equal(router.back.mock.callCount(), 0);
    assert.equal(router.replace.mock.callCount(), 0);
  });

  it('모바일 Composer 제출 성공은 Home으로 한 번만 이동한다', async () => {
    layout = 'mobile';
    sessionProfile = { id: 'profile-1' };
    await renderShell();

    await act(async () => bottomTabBarProps?.onComposeOpen?.());
    await act(async () => rightRailProps?.onRequestClose?.('created'));

    assert.equal(router.back.mock.callCount(), 0);
    assert.equal(router.replace.mock.callCount(), 1);
  });

  it('프로필이 없어도 표시 대상인 Right Rail footer는 유지한다', async () => {
    layout = 'full';
    showRightRail = true;
    await renderShell();

    assert.equal(rightRailProps, undefined);
    assert.equal(rightRailFooterCount, 1);
  });

  it('keeps one selected Profile notification stream mounted across tab routes', async () => {
    sessionProfile = { id: 'profile-a' };
    await renderShell();

    assert.equal(notificationStreamMounts, 1);
    assert.deepEqual(notificationStreamProfileIds, ['profile-a']);

    pathname = '/notifications';
    await act(async () => {
      renderer?.update(createElement(UniversalShell, null, createElement('NotificationsRoute')));
    });

    assert.equal(notificationStreamMounts, 1);
    assert.deepEqual(notificationStreamProfileIds, ['profile-a']);
  });

  it('keeps the route subtree mounted when the actor changes', async () => {
    sessionProfile = { id: 'profile-a' };
    await act(async () => {
      renderer = create(createElement(UniversalShell, null, createElement(MountedRoute)));
    });
    assert.equal(routeMountCount, 1);

    sessionProfile = { id: 'profile-b' };
    actorKey = 'actor:1';
    await act(async () => {
      renderer?.update(createElement(UniversalShell, null, createElement(MountedRoute)));
    });

    assert.equal(routeMountCount, 1);
    assert.equal(notificationStreamProfileIds.at(-1), 'profile-b');
  });

  it('does not mount the notification stream for the previous actor before the session settles', async () => {
    sessionProfile = { id: 'profile-a' };
    await renderShell();
    assert.equal(notificationStreamMounts, 1);

    sessionProfile = { id: 'profile-b' };
    actorKey = 'actor:1';
    actorSettled = false;
    await act(async () => {
      renderer?.update(createElement(UniversalShell));
    });
    assert.equal(notificationStreamMounts, 0);

    actorSettled = true;
    await act(async () => {
      renderer?.update(createElement(UniversalShell));
    });
    assert.equal(notificationStreamProfileIds.at(-1), 'profile-b');
  });

  it('compact와 mobile compose control은 route 이동 없이 같은 Host를 연다', async () => {
    layout = 'compact';
    sessionProfile = { id: 'profile-1' };
    await renderShell();

    assert.ok(shellChromeProps?.openComposer);
    await act(async () => shellChromeProps?.openComposer?.());
    assert.equal(rightRailProps?.mode, 'overlay');
    assert.equal(rightRailProps?.open, true);
    assert.equal(router.push.mock.callCount(), 0);

    assert.ok(sidebarNavigationProps?.onComposeOpen);
    await act(async () => sidebarNavigationProps?.onComposeOpen?.());
    assert.equal(rightRailProps?.mode, 'overlay');
    assert.equal(rightRailProps?.open, true);
    assert.equal(router.push.mock.callCount(), 0);

    await act(async () => renderer?.unmount());
    renderer = null;
    layout = 'mobile';
    platform.OS = 'android';
    rightRailProps = undefined;
    await renderShell();

    assert.ok(bottomTabBarProps?.onComposeOpen);
    await act(async () => bottomTabBarProps?.onComposeOpen?.());
    const mobileHost = rightRailProps as RightRailProps | undefined;
    assert.equal(mobileHost?.mode, 'mobile');
    assert.equal(mobileHost?.open, true);
    assert.equal(router.push.mock.callCount(), 0);
  });

  it('keeps compose disabled until the shell data settles, then opens the composer', async () => {
    // Reads through a function so TypeScript does not narrow the reset `let` to `undefined`.
    const isRightRailOpen = () => rightRailProps?.open;
    sessionProfile = { id: 'profile-1' };
    layout = 'compact';
    actorSettled = false;
    await renderShell();
    assert.equal(compactSidebarNavigationProps?.composeDisabled, true);
    await act(async () => compactSidebarNavigationProps?.onComposeOpen?.());
    assert.notEqual(rightRailProps?.open, true);
    await act(async () => renderer?.unmount());
    renderer = null;

    layout = 'mobile';
    platform.OS = 'android';
    rightRailProps = undefined;
    await renderShell();
    assert.equal(bottomTabBarProps?.composeDisabled, true);
    await act(async () => bottomTabBarProps?.onComposeOpen?.());
    assert.notEqual(isRightRailOpen(), true);
    await act(async () => renderer?.unmount());
    renderer = null;

    actorSettled = true;
    layout = 'compact';
    rightRailProps = undefined;
    await renderShell();
    assert.equal(compactSidebarNavigationProps?.composeDisabled, false);
    await act(async () => compactSidebarNavigationProps?.onComposeOpen?.());
    assert.equal(isRightRailOpen(), true);
  });
});

async function renderShell() {
  await act(async () => {
    renderer = create(createElement(UniversalShell));
  });
  assert.ok(renderer);
  return renderer.root.findByProps({ testID: 'universal-shell-root' });
}

describe('UniversalShell tab reselection scroll owner', () => {
  for (const destination of ['search', 'notifications', 'profile'] as const) {
    it(`Web ${destination} scrolls the document once without invoking a Native handler`, async () => {
      platform.OS = 'web';
      pathname = destination === 'profile' ? '/@me' : `/${destination}`;
      const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
      const scrollTo = mock.fn();
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: { scrollTo, scrollX: 0, scrollY: 600 },
      });
      try {
        await renderShell();
        const nativeScroll = mock.fn();
        shellChromeProps!.registerTabReselection!(destination, nativeScroll);
        shellChromeProps!.reselectTab!(destination);

        assert.equal(scrollTo.mock.callCount(), 1);
        assert.deepEqual(scrollTo.mock.calls[0].arguments, [{ behavior: 'auto', left: 0, top: 0 }]);
        assert.equal(nativeScroll.mock.callCount(), 0);
        assert.equal(router.push.mock.callCount(), 0);
        assert.equal(router.replace.mock.callCount(), 0);
      } finally {
        await act(async () => renderer?.unmount());
        renderer = null;
        if (previousWindow) {
          Object.defineProperty(globalThis, 'window', previousWindow);
        } else {
          Reflect.deleteProperty(globalThis, 'window');
        }
      }
    });
  }

  it('Web Home leaves document scrolling to the timeline refresh handler', async () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const scrollTo = mock.fn();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { scrollTo },
    });
    try {
      await renderShell();
      shellChromeProps!.reselectTab!('home');
      assert.equal(scrollTo.mock.callCount(), 0);
    } finally {
      await act(async () => renderer?.unmount());
      renderer = null;
      if (previousWindow) {
        Object.defineProperty(globalThis, 'window', previousWindow);
      } else {
        Reflect.deleteProperty(globalThis, 'window');
      }
    }
  });

  for (const os of ['ios', 'android']) {
    it(`${os} reselection invokes only the registered destination and cleanup removes it`, async () => {
      platform.OS = os;
      await renderShell();
      const scrollSearch = mock.fn();
      const scrollProfile = mock.fn();
      const unregister = shellChromeProps!.registerTabReselection!('search', scrollSearch);
      shellChromeProps!.registerTabReselection!('profile', scrollProfile);
      shellChromeProps!.reselectTab!('search');
      assert.equal(scrollSearch.mock.callCount(), 1);
      assert.equal(scrollProfile.mock.callCount(), 0);
      unregister();
      shellChromeProps!.reselectTab!('search');
      assert.equal(scrollSearch.mock.callCount(), 1);
    });
  }
});
