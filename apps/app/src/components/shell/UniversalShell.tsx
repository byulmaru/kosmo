import { usePathname, useRouter, useSegments } from 'expo-router';
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  BackHandler,
  PanResponder,
  Platform,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { graphql, useLazyLoadQuery } from 'react-relay';
import { identifyAnalytics } from '@/analytics/client';
import { ContentReportProvider } from '@/components/content-report/ContentReportContext';
import { FeedbackOverlay } from '@/components/feedback/FeedbackOverlay';
import { NotificationReadAllProvider } from '@/components/notification/NotificationReadAllContext';
import { NotificationStreamUpdates } from '@/components/notification/NotificationStreamUpdates';
import { PostMediaViewerScreenFallbackProvider } from '@/components/post/PostMediaViewerHost';
import { getBottomTabBarContentHeight } from '@/components/ui/navigationChrome';
import { Separator } from '@/components/ui/Separator';
import { Surface } from '@/components/ui/Surface';
import {
  RelayActorBoundary,
  useRelayActorLifecycleKey,
  useRelayAuthLifecycleKey,
} from '@/relay/RelayActorProvider';
import { useActorSettled, useSession } from '@/session/SessionProvider';
import { breakpoints, spacing } from '@/theme/tokens';
import { BottomTabBar } from './BottomTabBar';
import { NavigationGuardProvider } from './NavigationGuardContext';
import {
  PrimaryNavigationScrollProvider,
  PrimaryNavigationScrollReset,
} from './PrimaryNavigationScrollContext';
import { PublicContentInvitation } from './PublicContentInvitation';
import { getPublicContentInvitationPlacement } from './publicContentInvitationLayout';
import { RightRail, RightRailFooter } from './RightRail';
import { ShellChromeProvider } from './ShellChromeContext';
import { getShellRoutePresentation, isNativeDrawerSwipeEnabled } from './shellLayout';
import { NativeNavigationDrawer, WebNavigationDrawer } from './ShellNavigationDrawer';
import { SidebarNavigation } from './SidebarNavigation';
import { createTabReselectionRegistry } from './tabReselection';
import type { ReactNode, RefObject } from 'react';
import type { View as NativeView, ViewStyle } from 'react-native';
import type { UniversalShellQuery } from './__generated__/UniversalShellQuery.graphql';
import type {
  HomeReselectionHandler,
  TabReselectionDestination,
  TabReselectionHandler,
} from './ShellChromeContext';

const ShellQuery = graphql`
  query UniversalShellQuery {
    ...SidebarNavigation_query
    ...RightRail_query
    me {
      profiles {
        id
      }
    }
    currentSession {
      id
      selectedProfile {
        id
        ...BottomTabBar_profile
        ...RightRail_profile
        ...SettingsNavigationList_profile
      }
    }
  }
`;

type LoadedShellData = {
  actorKey: string;
  authKey: string;
  data: UniversalShellQuery['response'];
};

/**
 * Loads the shell query under its own Suspense boundary so that an actor switch only
 * suspends this loader, not the navigator frame that wraps it.
 */
function ShellDataLoader({ onLoaded }: { onLoaded: (loaded: LoadedShellData) => void }) {
  const actorKey = useRelayActorLifecycleKey();
  const authKey = useRelayAuthLifecycleKey();
  const data = useLazyLoadQuery<UniversalShellQuery>(
    ShellQuery,
    {},
    { fetchPolicy: 'store-and-network' },
  );

  // Lift before paint so the shell does not render one frame without the loaded profile.
  // The parent ignores entries whose actor or auth key no longer matches, so stale data never shows.
  useLayoutEffect(() => {
    onLoaded({ actorKey, authKey, data });
  }, [actorKey, authKey, data, onLoaded]);

  return null;
}

function getWebStickyRailStyle(insets: { bottom: number; top: number }) {
  return {
    alignSelf: 'flex-start',
    height: `calc(100vh - ${insets.top + insets.bottom}px)`,
    minHeight: 0,
    position: 'sticky',
    top: insets.top,
  } as unknown as ViewStyle;
}

const webRightRailOverflow = {
  overflowX: 'hidden',
  overflowY: 'auto',
} as unknown as ViewStyle;

const webFixedBottomBar = {
  bottom: 0,
  left: 'env(safe-area-inset-left)',
  position: 'fixed',
  right: 'env(safe-area-inset-right)',
  zIndex: 20,
} as unknown as ViewStyle;

const webDocumentColumn = { minHeight: '100vh' } as unknown as ViewStyle;
const invitationDismissedKey = 'kosmo:public-content-invitation-dismissed';

export function UniversalShell({ children }: { children?: ReactNode }) {
  return (
    <NavigationGuardProvider>
      <PrimaryNavigationScrollProvider>
        <NotificationReadAllProvider>
          <UniversalShellContent>{children}</UniversalShellContent>
        </NotificationReadAllProvider>
      </PrimaryNavigationScrollProvider>
    </NavigationGuardProvider>
  );
}

function UniversalShellContent({ children }: { children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const routeSegments = useSegments();
  const router = useRouter();
  const { height, width } = useWindowDimensions();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const composerTriggerFocusRef = useRef<HTMLElement | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [invitationDismissed, setInvitationDismissed] = useState(() => {
    try {
      return (
        Platform.OS === 'web' && globalThis.sessionStorage?.getItem(invitationDismissedKey) === '1'
      );
    } catch {
      return false;
    }
  });
  const [invitationHeight, setInvitationHeight] = useState(0);
  const { accountId, status } = useSession();
  const menuButtonRef = useRef<NativeView>(null);
  const screenFallbackRef = useRef<NativeView>(null);
  const homeReselectionHandlerRef = useRef<HomeReselectionHandler | null>(null);
  const tabReselectionRegistryRef = useRef(createTabReselectionRegistry());
  const pendingDrawerHomeReselectionRef = useRef(false);
  const registerHomeReselection = useCallback((handler: HomeReselectionHandler) => {
    homeReselectionHandlerRef.current = handler;
    return () => {
      if (homeReselectionHandlerRef.current === handler) {
        homeReselectionHandlerRef.current = null;
      }
    };
  }, []);
  const reselectHome = useCallback(() => {
    homeReselectionHandlerRef.current?.();
  }, []);
  const registerTabReselection = useCallback(
    (destination: TabReselectionDestination, handler: TabReselectionHandler) => {
      return tabReselectionRegistryRef.current.register(destination, handler);
    },
    [],
  );
  const reselectTab = useCallback((destination: TabReselectionDestination) => {
    if (Platform.OS === 'web') {
      if (destination !== 'home') {
        window.scrollTo({ behavior: 'auto', left: 0, top: 0 });
      }
      return;
    }
    tabReselectionRegistryRef.current.reselect(destination);
  }, []);
  const queueDrawerHomeReselection = useCallback(() => {
    pendingDrawerHomeReselectionRef.current = true;
  }, []);
  const actorKey = useRelayActorLifecycleKey();
  const authKey = useRelayAuthLifecycleKey();
  const actorSettled = useActorSettled();
  const [loadedShell, setLoadedShell] = useState<LoadedShellData | null>(null);
  // Data loaded for a previous actor or account is not shown while the current query is pending.
  // accountId is read from the session without actor gating, so the auth key must gate it too.
  // The settled check covers the window where the session has not yet confirmed the new actor.
  const data =
    actorSettled &&
    loadedShell &&
    loadedShell.actorKey === actorKey &&
    loadedShell.authKey === authKey
      ? loadedShell.data
      : null;
  const profile = data?.currentSession?.selectedProfile ?? null;
  const web = Platform.OS === 'web';
  const publicContentRoute =
    pathname === '/' ||
    routeSegments.at(-1) === '[profileHandle]' ||
    (routeSegments.at(-2) === '[profileHandle]' && routeSegments.at(-1) === '[postId]') ||
    (routeSegments.at(-3) === '[profileHandle]' &&
      routeSegments.at(-2) === '[postId]' &&
      routeSegments.at(-1) === 'activity') ||
    (routeSegments.at(-3) === 'hashtags' &&
      routeSegments.at(-2) === '[hashtagId]' &&
      routeSegments.at(-1) === 'posts');
  const guestPublicContent = web && status === 'guest' && publicContentRoute;
  const guestMobileRoot = guestPublicContent && pathname === '/' && width < breakpoints.compact;
  const invitationVisible = guestPublicContent && !invitationDismissed;
  const invitationPlacement = getPublicContentInvitationPlacement({
    height,
    pinToBottom: guestMobileRoot,
    safeAreaBottom: insets.bottom,
    width,
  });
  const invitationReservedHeight =
    invitationVisible && invitationPlacement.mode === 'fixed' ? invitationHeight : 0;
  const availableProfileCount = data?.me?.profiles.length;
  useEffect(() => {
    if (web && status === 'valid' && accountId && availableProfileCount !== undefined) {
      identifyAnalytics(accountId, availableProfileCount);
    }
  }, [accountId, availableProfileCount, status, web]);
  const nativeDrawerSwipeEnabled = !web && isNativeDrawerSwipeEnabled(pathname);
  // Web keeps the shell root out of the tab order. Native View#focus() requires an explicit
  // focusable host target; tabIndex={-1} maps to focusable=false on Native.
  const screenFallbackFocusProps = web ? { tabIndex: -1 as const } : { focusable: true };
  const { layout, settingsWorkspace, showRightRail } = getShellRoutePresentation(
    web,
    width,
    pathname,
  );
  const compact = layout === 'compact';
  const full = layout === 'full';
  const mobile = layout === 'mobile';
  const rootSafeAreaStyle = { paddingLeft: insets.left, paddingRight: insets.right };
  const centerSafeAreaStyle = !mobile
    ? { paddingBottom: insets.bottom, paddingTop: insets.top }
    : null;
  const feedbackOverlayVisible =
    web && pathname !== '/feedback' && feedbackOpen && data?.currentSession != null;
  const composerMode = showRightRail && !composerOpen ? 'rail' : mobile ? 'mobile' : 'overlay';
  const composerVisible = profile !== null && (composerMode === 'rail' || composerOpen);
  const composerOverlayVisible = composerMode !== 'rail' && composerVisible;
  const composerBackgroundA11yProps = composerOverlayVisible
    ? ({
        accessibilityElementsHidden: true,
        'aria-hidden': true,
        importantForAccessibility: 'no-hide-descendants',
      } as const)
    : {};

  useEffect(() => {
    if (Platform.OS !== 'web' || !drawerOpen) {
      return;
    }

    const bodyStyle = document.body.style;
    const previousBodyStyle = {
      left: bodyStyle.left,
      overflow: bodyStyle.overflow,
      position: bodyStyle.position,
      right: bodyStyle.right,
      top: bodyStyle.top,
      width: bodyStyle.width,
    };
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    Object.assign(bodyStyle, {
      left: `-${scrollX}px`,
      overflow: 'hidden',
      position: 'fixed',
      right: '0px',
      top: `-${scrollY}px`,
      width: '100%',
    });
    return () => {
      Object.assign(bodyStyle, previousBodyStyle);
      window.scrollTo(scrollX, scrollY);
    };
  }, [drawerOpen]);

  useEffect(() => {
    if (drawerOpen || !pendingDrawerHomeReselectionRef.current) {
      return;
    }

    pendingDrawerHomeReselectionRef.current = false;
    reselectHome();
  }, [drawerOpen, reselectHome]);

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    setSwitcherOpen(false);
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      requestAnimationFrame(() => {
        // Actor changes can replace the route trigger while the drawer is open.
        if (document.activeElement === document.body) {
          (menuButtonRef.current ?? screenFallbackRef.current)?.focus();
        }
      });
    }
  }, []);

  const openComposer = useCallback(() => {
    // While the shell is loading, a guest-style redirect to /home would be wrong.
    if (!data) {
      return;
    }
    if (!profile) {
      router.push('/home');
      return;
    }
    if (web && typeof document !== 'undefined') {
      composerTriggerFocusRef.current = document.activeElement as HTMLElement | null;
    }
    setComposerOpen(true);
    setDrawerOpen(false);
    setSwitcherOpen(false);
  }, [data, profile, router, web]);

  const closeComposer = useCallback(
    (reason: 'created' | 'dismiss' = 'dismiss') => {
      setComposerOpen(false);
      if (reason === 'created' && composerMode === 'mobile') {
        router.replace('/home');
      }
    },
    [composerMode, router],
  );

  const swipeToOpenDrawer = useMemo(
    () =>
      web
        ? PanResponder.create({
            onMoveShouldSetPanResponder: (_event, gesture) =>
              mobile &&
              !drawerOpen &&
              gesture.x0 <= 24 &&
              gesture.dx > 8 &&
              Math.abs(gesture.dx) > Math.abs(gesture.dy),
            onPanResponderRelease: (_event, gesture) => {
              if (gesture.dx >= 72) {
                setDrawerOpen(true);
              }
            },
          })
        : { panHandlers: {} },
    [drawerOpen, mobile, web],
  );

  useEffect(() => {
    if (web || !drawerOpen) {
      return;
    }

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeDrawer();
      return true;
    });

    return () => subscription.remove();
  }, [closeDrawer, drawerOpen, web]);

  const openProfileSwitcher = useCallback(() => {
    if (mobile) {
      setDrawerOpen(true);
    }
    setSwitcherOpen(true);
  }, [mobile]);
  const openNavigationDrawer = useCallback(() => {
    setDrawerOpen(true);
  }, []);
  const openFeedbackOverlay = () => {
    setDrawerOpen(false);
    setSwitcherOpen(false);
    setFeedbackOpen(true);
  };
  const shellContent = (
    <Surface
      ref={screenFallbackRef}
      {...(web ? swipeToOpenDrawer.panHandlers : {})}
      accessibilityElementsHidden={feedbackOverlayVisible}
      aria-hidden={feedbackOverlayVisible || undefined}
      importantForAccessibility={feedbackOverlayVisible ? 'no-hide-descendants' : 'auto'}
      style={[
        styles.root,
        web ? styles.webRoot : styles.nativeRoot,
        rootSafeAreaStyle,
        feedbackOverlayVisible ? styles.backgroundBlocked : null,
      ]}
      {...screenFallbackFocusProps}
      testID="universal-shell-root"
      tone="canvas"
    >
      {!mobile ? (
        <View
          {...composerBackgroundA11yProps}
          style={[
            styles.sidebar,
            web && getWebStickyRailStyle(insets),
            switcherOpen && styles.sidebarWithOverlay,
            { width: full ? 320 : 80 },
          ]}
        >
          <Separator orientation="vertical" style={styles.rightSeparator} />
          <SidebarNavigation
            compact={compact}
            composeDisabled={!data}
            feedbackActive={feedbackOverlayVisible}
            guestPublicContent={guestPublicContent}
            onComposeOpen={layout === 'compact' ? openComposer : undefined}
            onFeedbackOpen={openFeedbackOverlay}
            onHomeReselect={web ? reselectHome : undefined}
            onSwitcherOpenChange={setSwitcherOpen}
            query={data}
            switcherOpen={switcherOpen}
          />
        </View>
      ) : null}

      <View
        {...composerBackgroundA11yProps}
        style={[
          styles.center,
          web && webDocumentColumn,
          centerSafeAreaStyle,
          settingsWorkspace && styles.settingsCenter,
          showRightRail && styles.centerWithRightRail,
        ]}
      >
        {showRightRail ? <Separator orientation="vertical" style={styles.rightSeparator} /> : null}
        {profile ? (
          // Kept beside the route so tab navigation does not tear down the notification stream.
          <RelayActorBoundary>
            <NotificationStreamUpdates profileId={profile.id} />
          </RelayActorBoundary>
        ) : null}
        <View
          style={[
            styles.route,
            !web && styles.nativeRoute,
            web ? { paddingBottom: invitationReservedHeight } : null,
            mobile && web
              ? {
                  paddingTop: insets.top,
                  paddingBottom:
                    invitationReservedHeight +
                    (guestMobileRoot
                      ? 0
                      : getBottomTabBarContentHeight(Platform.OS) + insets.bottom),
                }
              : null,
          ]}
          testID="universal-shell-content"
        >
          <PostMediaViewerScreenFallbackProvider fallbackFocus={screenFallbackRef}>
            <ContentReportProvider>{children}</ContentReportProvider>
          </PostMediaViewerScreenFallbackProvider>
          <PublicContentInvitation
            onDismiss={() => {
              try {
                globalThis.sessionStorage?.setItem(invitationDismissedKey, '1');
              } catch {
                // Keep the current render dismissible when browser storage is unavailable.
              }
              setInvitationDismissed(true);
              setInvitationHeight(0);
            }}
            onLayout={(nextHeight) => {
              setInvitationHeight((currentHeight) =>
                Math.round(currentHeight) === Math.round(nextHeight) ? currentHeight : nextHeight,
              );
            }}
            pinToBottom={guestMobileRoot}
            visible={invitationVisible}
          />
        </View>
        {mobile && !guestMobileRoot ? (
          <View aria-hidden={drawerOpen || undefined} style={web ? webFixedBottomBar : undefined}>
            <BottomTabBar composeDisabled={!data} onComposeOpen={openComposer} profile={profile} />
          </View>
        ) : null}
      </View>

      {(pathname !== '/compose' || composerOpen) && (profile !== null || showRightRail) ? (
        <View
          style={[
            styles.rightRail,
            web && getWebStickyRailStyle(insets),
            web && webRightRailOverflow,
            !showRightRail ? styles.composerHostSlot : null,
          ]}
        >
          {data && profile ? (
            <RightRail
              fallbackFocusRef={screenFallbackRef as unknown as RefObject<HTMLElement | null>}
              onRequestClose={closeComposer}
              open={composerVisible}
              profile={profile}
              query={data}
              triggerFocusRef={composerTriggerFocusRef}
              {...(composerMode === 'rail'
                ? { mode: composerMode, onExpand: openComposer }
                : { mode: composerMode })}
            />
          ) : null}
          {showRightRail ? (
            <View {...composerBackgroundA11yProps} style={{ marginTop: 'auto' }}>
              <RightRailFooter />
            </View>
          ) : null}
        </View>
      ) : null}

      {web ? (
        <WebNavigationDrawer
          drawerOpen={drawerOpen}
          onFeedbackOpen={openFeedbackOverlay}
          onClose={closeDrawer}
          onHomeReselect={queueDrawerHomeReselection}
          onSwitcherOpenChange={setSwitcherOpen}
          query={data}
          switcherOpen={switcherOpen}
          guestPublicContent={guestPublicContent}
        />
      ) : null}
    </Surface>
  );

  const nativeDrawer =
    !web && mobile ? (
      <NativeNavigationDrawer
        drawerOpen={drawerOpen}
        onFeedbackOpen={openFeedbackOverlay}
        onClose={closeDrawer}
        onOpen={openNavigationDrawer}
        onSwitcherOpenChange={setSwitcherOpen}
        query={data}
        switcherOpen={switcherOpen}
        swipeEnabled={nativeDrawerSwipeEnabled}
      >
        {shellContent}
      </NativeNavigationDrawer>
    ) : (
      shellContent
    );

  return (
    <ShellChromeProvider
      navigationDrawerOpen={drawerOpen}
      navigationDrawerTriggerRef={menuButtonRef}
      openComposer={openComposer}
      openNavigationDrawer={openNavigationDrawer}
      openProfileSwitcher={openProfileSwitcher}
      // undefined tells settings screens that the actor is still loading, not that no profile exists.
      selectedProfile={data ? profile : undefined}
      registerHomeReselection={registerHomeReselection}
      registerTabReselection={registerTabReselection}
      reselectTab={reselectTab}
      reselectHome={reselectHome}
    >
      <Suspense fallback={null}>
        <RelayActorBoundary>
          <ShellDataLoader onLoaded={setLoadedShell} />
        </RelayActorBoundary>
      </Suspense>
      <PrimaryNavigationScrollReset pathname={pathname} />
      {nativeDrawer}
      <FeedbackOverlay
        fallbackFocusRef={menuButtonRef}
        onRequestClose={() => setFeedbackOpen(false)}
        visible={feedbackOverlayVisible}
      />
    </ShellChromeProvider>
  );
}

const styles = StyleSheet.create({
  root: { flexDirection: 'row', justifyContent: 'center', minHeight: '100%' },
  backgroundBlocked: { pointerEvents: 'none' },
  nativeRoot: { flex: 1 },
  webRoot: { flexGrow: 1 },
  // 오른쪽 구분선은 흐름 밖에 두므로 1px 오른쪽 여백으로 안쪽 내용 폭을 그대로 둔다.
  sidebar: { minHeight: '100%', paddingRight: 1 },
  rightSeparator: { bottom: 0, position: 'absolute', right: 0, top: 0 },
  sidebarWithOverlay: { zIndex: 30 },
  center: { flex: 1, maxWidth: 600, minHeight: '100%', minWidth: 0 },
  settingsCenter: { maxWidth: 950 },
  centerWithRightRail: {
    flexBasis: 600,
    flexGrow: 0,
    flexShrink: 0,
    paddingRight: 1,
  },
  route: { minHeight: 0 },
  nativeRoute: { flex: 1 },
  rightRail: {
    flexShrink: 0,
    minWidth: 320,
    paddingTop: spacing.lg,
    width: 320,
  },
  composerHostSlot: {
    height: 0,
    overflow: 'visible',
    paddingLeft: 0,
    paddingTop: 0,
    position: 'absolute',
    width: 0,
  },
});
