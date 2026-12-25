import assert from 'node:assert/strict';
import { afterEach, before, describe, it, mock } from 'node:test';
import { createContext, createElement } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { act, create } from 'react-test-renderer';
import type { PropsWithChildren, ReactElement, ReactNode, RefObject } from 'react';
import type { View as NativeView } from 'react-native';
import type { ReactTestRenderer } from 'react-test-renderer';
import type { ReplyNotificationPost_post$key } from '@/components/notification/__generated__/ReplyNotificationPost_post.graphql';
import type { ReplyNotificationPost as ReplyNotificationPostComponent } from '@/components/notification/ReplyNotificationPost';
import type { PostLayout_post$key } from './__generated__/PostLayout_post.graphql';
import type { PostListItem_post$key } from './__generated__/PostListItem_post.graphql';
import type { PostLayout as PostLayoutComponent } from './PostLayout';
import type { PostListItem as PostListItemComponent } from './PostListItem';
import type {
  PostMediaViewerHostProvider as HostProviderComponent,
  PostMediaViewerScreenFallbackProvider as ScreenFallbackProviderComponent,
} from './PostMediaViewerHost';

const PostComposerCoordinatorContext = createContext(undefined);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let actorRevision = 0;
let animationFrames: FrameRequestCallback[] = [];
let focusCalls: Array<{ fallback?: unknown; primary: unknown }> = [];
let activeElement: unknown = null;
let queriedSurfacePostId: string | null = null;
let queryError: Error | null = null;
let queryPosts = new Map<string, ReturnType<typeof hostPost>>();
let replyPostIds: string[] = [];
let navigationListeners = new Set<() => void>();
let renderer: ReactTestRenderer | null = null;
const platform = { OS: 'web' };
let fontScale = 1;
let viewportWidth = 767;

function MockPressable({
  children,
  ...props
}: {
  children?: ReactNode | ((state: { pressed: boolean }) => ReactNode);
  [key: string]: unknown;
}) {
  return createElement(
    'Pressable',
    props,
    typeof children === 'function' ? children({ pressed: false }) : children,
  );
}

Object.assign(globalThis, {
  cancelAnimationFrame: () => undefined,
  requestAnimationFrame: (callback: FrameRequestCallback) => {
    animationFrames.push(callback);
    return animationFrames.length;
  },
});

mock.module('expo-router', {
  exports: {
    Link: ({ children }: { children?: unknown }) => children,
    useRouter: () => ({ push: () => undefined }),
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('expo-router/build/global-state/internalNavigationEvents', {
  exports: {
    internalNavigationEvents: {
      addListener: (event: string, listener: () => void) => {
        if (event === 'actionDispatched') {
          navigationListeners.add(listener);
        }
        return () => navigationListeners.delete(listener);
      },
    },
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('@/lib/RemoteImage', {
  exports: { Image: 'Image' },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('react-native', {
  exports: {
    Animated: { View: 'AnimatedView' },
    Modal: 'Modal',
    PanResponder: { create: () => ({ panHandlers: {} }) },
    PixelRatio: { getFontScale: () => fontScale },
    Platform: platform,
    Pressable: MockPressable,
    ScrollView: 'ScrollView',
    StyleSheet: { create: <T>(styles: T) => styles, flatten: flattenStyle },
    Text: 'Text',
    View: 'View',
    useWindowDimensions: () => ({ height: 800, width: viewportWidth }),
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('react-native-safe-area-context', {
  exports: { useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('react-relay', {
  exports: {
    graphql: () => ({}),
    useFragment: (_fragment: unknown, key: unknown) => key,
    useLazyLoadQuery: (_query: unknown, variables: { surfacePostId: string }) => {
      if (queryError) {
        throw queryError;
      }
      queriedSurfacePostId = variables.surfacePostId;
      return queryPosts.get(variables.surfacePostId) ?? { surface: null };
    },
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module(require.resolve('lucide-react-native'), {
  exports: {
    AtSignIcon: 'AtSignIcon',
    ChevronLeftIcon: 'ChevronLeftIcon',
    ChevronRightIcon: 'ChevronRightIcon',
    GlobeIcon: 'GlobeIcon',
    LockIcon: 'LockIcon',
    MessageCircle: 'MessageCircle',
    MoonIcon: 'MoonIcon',
    XIcon: 'XIcon',
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('@/components/RouteBoundary', {
  exports: {
    RouteBoundary: ({
      children,
      error,
    }: {
      children?: ReactElement;
      error?: (reset: () => void) => ReactElement;
    }) =>
      createElement(
        ErrorBoundary,
        {
          fallbackRender: ({ resetErrorBoundary }: { resetErrorBoundary: () => void }) =>
            error?.(resetErrorBoundary) ?? null,
        },
        children,
      ),
    useRouteBoundary: () => ({ fetchKey: 0, refetch: () => undefined }),
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('@/components/profile/ProfileNameBlock', {
  exports: {
    ProfileNameBlock: (props: Record<string, unknown>) =>
      createElement('ProfileNameBlock', { ...props, testID: 'profile-name-block' }),
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('@/components/shell/NavigationLink', {
  exports: { NavigationLink: ({ children }: { children?: unknown }) => children },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('@/components/ui/Avatar', {
  exports: {
    Avatar: (props: Record<string, unknown>) =>
      createElement('Avatar', { ...props, testID: 'avatar' }),
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('@/lib/date', {
  exports: { formatPostDate: () => '2026. 8. 4.', formatTimelineTimestamp: () => '방금' },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('@/relay/RelayActorProvider', {
  exports: { useRelayActorLifecycleKey: () => String(actorRevision) },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('@/theme/ThemeProvider', {
  exports: {
    useElevation: () => ({ floating: {} }),
    useReducedMotion: () => false,
    useTheme: () => ({
      background: '#ffffff',
      backgroundCanvas: '#ffffff',
      border: '#dddddd',
      card: '#fafafa',
      divider: '#dddddd',
      surface: '#111111',
      text: '#111111',
      textSecondary: '#666666',
    }),
  },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module(new URL('../ui/useAnimatedColorTransition', import.meta.url), {
  exports: {
    useAnimatedColorTransition: ({ color }: { color: string }) => color,
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('@/theme/useOverlayMotion', {
  exports: {
    useToastMotion: (visible: boolean) => ({
      mounted: visible,
      progress: { interpolate: () => 1 },
    }),
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('./PostActionAuthentication', {
  exports: {
    usePostActionAuthentication: (enabled: boolean) => ({
      execution: { kind: enabled ? 'enabled' : 'disabled' },
      resolve: () => undefined,
    }),
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('./postMediaViewerSession', {
  exports: {
    focusPostMediaViewerTarget: (
      primary: { current?: { focus?: () => void } | null },
      fallback?: { current?: { focus?: () => void } | null },
    ) => {
      focusCalls.push({ fallback, primary });
      const target = primary.current ?? fallback?.current;
      target?.focus?.();
    },
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('./PostActionSurface', {
  exports: {
    PostActionSurface: (props: Record<string, unknown>) =>
      createElement('PostActionSurface', { ...props, testID: 'post-action-surface' }),
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('./PostDetailCoachmark', {
  exports: { PostDetailCoachmark: () => null },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('./PostBody', {
  exports: {
    PostBody: (props: Record<string, unknown>) =>
      createElement('PostBody', { ...props, testID: 'post-body' }),
  },
} as unknown as Parameters<typeof mock.module>[1]);

const replyBinding = {
  expanded: false,
  onPostCreated: () => undefined,
  onPress: () => undefined,
  onRequestClose: () => undefined,
  owner: 'list',
  profile: null,
  surfaceRef: { current: null },
};

mock.module('./PostComposerCoordinator', {
  exports: {
    PostComposerCoordinatorContext,
    usePostComposerBinding: (postId: string) => {
      replyPostIds.push(postId);
      return replyBinding;
    },
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('./PostMediaViewerThread', {
  exports: {
    PostMediaViewerThread: (props: Record<string, unknown>) =>
      createElement('PostMediaViewerThread', {
        ...props,
        testID: 'post-media-viewer-thread',
      }),
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('./PostSourcePresentationView', {
  exports: {
    PostSourcePresentationView: (props: Record<string, unknown>) =>
      createElement('PostSourcePresentationView', {
        ...props,
        testID: 'post-source-presentation',
      }),
    PostSourcePreview: (props: Record<string, unknown>) =>
      createElement('PostSourcePreview', { ...props, testID: 'post-source-preview' }),
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('./ReplyComposerSurface', {
  exports: {
    ReplyComposerSurface: (props: Record<string, unknown>) =>
      createElement('ReplyComposerSurface', { ...props, testID: 'reply-composer-surface' }),
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('./replySurface', {
  exports: { getReplyProcessingState: (execution: { kind: string }) => execution.kind },
} as unknown as Parameters<typeof mock.module>[1]);

let HostProvider: typeof HostProviderComponent;
let ScreenFallbackProvider: typeof ScreenFallbackProviderComponent;
let PostLayout: typeof PostLayoutComponent;
let PostListItem: typeof PostListItemComponent;
let ReplyNotificationPost: typeof ReplyNotificationPostComponent;

before(async () => {
  ({
    PostMediaViewerHostProvider: HostProvider,
    PostMediaViewerScreenFallbackProvider: ScreenFallbackProvider,
  } = await import('./PostMediaViewerHost'));
  ({ PostLayout } = await import('./PostLayout'));
  ({ PostListItem } = await import('./PostListItem'));
  ({ ReplyNotificationPost } = await import('@/components/notification/ReplyNotificationPost'));
});

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
  actorRevision = 0;
  animationFrames = [];
  focusCalls = [];
  activeElement = null;
  queriedSurfacePostId = null;
  queryError = null;
  queryPosts = new Map();
  replyPostIds = [];
  navigationListeners = new Set();
  fontScale = 1;
  platform.OS = 'web';
  viewportWidth = 767;
});

describe('Post Media Viewer Host production wiring', () => {
  it('Post presentation은 Web·Native에서 canvas 배경을 소유한다', async () => {
    const post = storyPost('surface-post', 'surface-content');

    for (const os of ['web', 'ios', 'android']) {
      platform.OS = os;
      await renderHost(
        createElement(PostListItem, { post: asListItemKey(post), presentation: 'wide' }),
      );
      assert.equal(
        flattenStyle(
          findByTestId('post-list-item-canvas').find((node) => (node.type as unknown) === 'View')
            ?.props.style,
        ).backgroundColor,
        '#ffffff',
      );

      await updateHost(createElement(PostLayout, { post: asLayoutKey(post) }));
      const postLayoutRoot = byTestId('post-layout-engagement').parent?.parent;
      assert.ok(postLayoutRoot);
      assert.equal(flattenStyle(postLayoutRoot.props.style).backgroundColor, '#ffffff');

      await act(async () => renderer?.unmount());
      renderer = null;
    }
  });

  it('ordinary·Quote·pure Repost launcher가 surface와 Media owner identity를 보존한다', async () => {
    const originControl = { current: { focus: () => undefined } };
    const ordinary = storyPost('ordinary', 'ordinary-content');
    queryPosts.set(ordinary.id, hostPost(ordinary));

    await renderHost(
      createElement(PostListItem, {
        post: asListItemKey(ordinary),
        presentation: viewportWidth < 768 ? 'mobile' : 'wide',
      }),
    );
    await openFromBody(originControl, 1);
    assert.equal(queriedSurfacePostId, 'ordinary');
    assert.equal(currentImage().props.source.uri, 'https://media.example/ordinary-content-2.webp');
    await closeViewer();

    const source = storyPost('source', 'source-content');
    const quote = { ...storyPost('quote', 'quote-content'), repostSource: source };
    queryPosts.set(quote.id, hostPost(storyPost('quote', 'quote-content')));
    await updateHost(
      createElement(PostListItem, {
        post: asListItemKey(quote),
        presentation: viewportWidth < 768 ? 'mobile' : 'wide',
      }),
    );
    await act(async () => byTestId('post-source-presentation').props.onMediaOpen(0, originControl));
    assert.equal(queriedSurfacePostId, 'quote');
    await closeViewer();

    const pureRepost = { ...storyPost('repost', null), repostSource: source };
    queryPosts.set(pureRepost.id, hostPost(pureRepost));
    queryPosts.set(source.id, hostPost(source));
    await updateHost(
      createElement(PostListItem, {
        post: asListItemKey(pureRepost),
        presentation: viewportWidth < 768 ? 'mobile' : 'wide',
      }),
    );
    await openFromBody(originControl);
    assert.equal(queriedSurfacePostId, 'repost');
    assert.equal(currentImage().props.source.uri, 'https://media.example/source-content-1.webp');
    const viewerActionSurface = byTestId('post-media-viewer-dialog').findByProps({
      testID: 'post-action-surface',
    });
    assert.equal(viewerActionSurface.props.reply.processing, 'disabled');
    assert.equal(viewerActionSurface.props.socialActionTarget.id, 'action-source');
    assert.equal(replyPostIds.at(-1), 'repost');

    viewportWidth = 1024;
    await updateHost(
      createElement(PostListItem, {
        post: asListItemKey(pureRepost),
        presentation: viewportWidth < 768 ? 'mobile' : 'wide',
      }),
    );
    const viewerThread = byTestId('post-media-viewer-thread');
    assert.equal(viewerThread.props.mediaOwnerPostId, 'source');
    assert.equal(viewerThread.props.replyAvailable, false);
    assert.equal(viewerThread.props.replySurfacePostId, 'repost');
  });

  it('Reply 알림의 Media identity와 focus 복귀를 유지한다', async () => {
    let focused = false;
    const originControl = {
      current: {
        focus: () => {
          focused = true;
        },
      },
    };
    const post = storyPost('reply-notification', 'reply-content');
    queryPosts.set(post.id, hostPost(post));
    await renderHost(
      createElement(ReplyNotificationPost, {
        post: post as unknown as ReplyNotificationPost_post$key,
      }),
    );
    await openFromBody(originControl, 1);
    assert.equal(queriedSurfacePostId, post.id);
    assert.equal(currentImage().props.source.uri, 'https://media.example/reply-content-2.webp');
    await closeViewer();
    await act(async () => {
      animationFrames.splice(0).forEach((callback) => callback(0));
    });
    assert.equal(focused, true);
  });

  it('Relay actor generation이 바뀌면 열린 Viewer와 이전 query projection을 닫는다', async () => {
    const post = storyPost('actor-post', 'actor-content');
    queryPosts.set(post.id, hostPost(post));
    await renderHost(createElement(PostLayout, { post: asLayoutKey(post) }));
    await openFromBody({ current: { focus: () => undefined } });
    assert.ok(byTestId('post-media-viewer-dialog'));
    await flushAnimationFrames();
    const focusCallCountBeforeActorChange = focusCalls.length;

    actorRevision = 1;
    await updateHost(createElement(PostLayout, { post: asLayoutKey(post) }));
    await flushAnimationFrames();
    assert.equal(findByTestId('post-media-viewer-dialog').length, 0);
    assert.equal(focusCalls.length, focusCallCountBeforeActorChange + 1);
    assert.ok(focusCalls.at(-1)?.primary);
  });

  it('route를 떠나면 Viewer를 닫고 이전 trigger로 focus를 돌리지 않는다', async () => {
    const post = storyPost('route-transition-post', 'route-transition-content');
    queryPosts.set(post.id, hostPost(post));
    await renderHost(createElement(PostLayout, { post: asLayoutKey(post) }));
    await openFromBody({ current: { focus: () => undefined } });
    await flushAnimationFrames();
    const focusCallCountBeforeNavigation = focusCalls.length;

    await act(async () => navigationListeners.forEach((listener) => listener()));
    await flushAnimationFrames();

    assert.equal(findByTestId('post-media-viewer-dialog').length, 0);
    assert.equal(focusCalls.length, focusCallCountBeforeNavigation);
  });

  it('actor-scoped route remount에서도 Viewer focus fallback을 복구한다', async () => {
    const post = storyPost('actor-scoped-post', 'actor-scoped-content');
    queryPosts.set(post.id, hostPost(post));
    const originControl: { current: { focus: () => void } | null } = {
      current: { focus: () => undefined },
    };
    const screenFallback = {
      current: {
        focus: () => {
          activeElement = screenFallback.current;
        },
        isConnected: true,
      },
    };
    const screenFallbackRef = screenFallback as unknown as RefObject<NativeView | null>;

    await act(async () => {
      renderer = create(
        createElement(
          ScreenFallbackProvider,
          { fallbackFocus: screenFallbackRef },
          actorScopedHostTree(createElement(PostLayout, { post: asLayoutKey(post) })),
        ),
      );
    });
    await openFromBody(originControl);
    assert.ok(byTestId('post-media-viewer-dialog'));
    await flushAnimationFrames();
    const focusCallCountBeforeActorChange = focusCalls.length;

    originControl.current = null;
    actorRevision = 1;
    await act(async () => {
      renderer?.update(actorScopedHostTree(createElement(PostLayout, { post: asLayoutKey(post) })));
    });
    await flushAnimationFrames();

    assert.equal(findByTestId('post-media-viewer-dialog').length, 0);
    assert.equal(focusCalls.length, focusCallCountBeforeActorChange + 1);
    assert.ok(focusCalls.at(-1)?.primary);
    assert.strictEqual(activeElement, screenFallback.current);
    assert.notEqual(screenFallback.current.isConnected, false);
  });

  it('같은 Content unavailable 복구는 index를 유지하고 Media 오류는 reload하며 다른 revision은 original index로 reset한다', async () => {
    const post = storyPost('revision-post', 'content-1');
    queryPosts.set(post.id, hostPost(post));
    await renderHost(createElement(PostLayout, { post: asLayoutKey(post) }));
    await openFromBody({ current: { focus: () => undefined } });
    await act(async () => pressable('다음 이미지').props.onPress());
    await act(async () => currentImage().props.onError());
    assert.ok(byTestId('post-media-viewer-error-toast'));

    queryPosts.set(post.id, hostPost({ ...post, content: null }));
    await updateHost(createElement(PostLayout, { post: asLayoutKey(post) }));
    assert.ok(byTestId('post-media-viewer-unavailable'));

    queryPosts.set(post.id, hostPost(post));
    await updateHost(createElement(PostLayout, { post: asLayoutKey(post) }));
    assert.equal(findByTestId('post-media-viewer-error-toast').length, 0);
    assert.equal(currentImage().props.source.uri, 'https://media.example/content-1-2.webp');

    const nextRevision = storyPost('revision-post', 'content-2');
    queryPosts.set(post.id, hostPost(nextRevision));
    await updateHost(createElement(PostLayout, { post: asLayoutKey(nextRevision) }));
    assert.equal(currentImage().props.source.uri, 'https://media.example/content-2-1.webp');
    assert.equal(findByTestId('post-media-viewer-error-toast').length, 0);
  });

  it('RouteBoundary error fallback unmount 뒤 같은 Content 복구는 Media를 reload한다', async () => {
    const originalConsoleError = console.error;
    console.error = () => undefined;
    try {
      const post = storyPost('route-error-post', 'content-1');
      queryPosts.set(post.id, hostPost(post));
      await renderHost(createElement(PostLayout, { post: asLayoutKey(post) }));
      await openFromBody({ current: { focus: () => undefined } });
      await act(async () => currentImage().props.onError());
      assert.equal(findByTestId('post-media-viewer-error-toast').length, 1);

      queryError = new Error('route query failed');
      await updateHost(createElement(PostLayout, { post: asLayoutKey(post) }));
      assert.equal(findByTestId('post-media-viewer-error').length, 1);
      assert.equal(findByTestId('post-media-viewer-image').length, 0);

      queryError = null;
      await act(async () => pressable('다시 시도').props.onPress());
      assert.equal(findByTestId('post-media-viewer-error-toast').length, 0);
      assert.equal(currentImage().props.source.uri, 'https://media.example/content-1-1.webp');
      assert.equal(currentImage().props.accessibilityState.busy, true);

      await act(async () => currentImage().props.onError());
      assert.equal(findByTestId('post-media-viewer-error-toast').length, 1);
      await closeViewer();
      await openFromBody({ current: { focus: () => undefined } });
      assert.equal(currentImage().props.source.uri, 'https://media.example/content-1-1.webp');
      assert.equal(findByTestId('post-media-viewer-error-toast').length, 0);
    } finally {
      console.error = originalConsoleError;
    }
  });

  it('Compact PostLayout은 긴 원문만 펼치고 Action Bar 밖의 본문만 scroll한다', async () => {
    const post = storyPost('compact-detail', 'compact-detail-content');
    post.content!.bodyText = Array.from({ length: 12 }, (_, index) => `${index + 1}번째 줄`).join(
      '\n',
    );

    await renderHost(
      createElement(PostLayout, {
        post: asLayoutKey(post),
        presentation: 'compact',
      }),
    );

    assert.equal(byTestId('post-body').props.numberOfLines, 3);
    assert.equal(byTestId('post-body').props.size, 'md');
    assert.equal(byTestId('avatar').props.size, 40);
    assert.equal(
      renderer?.root.findAll((node) =>
        node.children.some((child) => typeof child === 'string' && child.includes('전체 공개')),
      ).length,
      0,
    );
    assert.equal(byTestId('post-layout-body-measure-container').props['aria-hidden'], true);
    assert.equal(findByTestId('post-layout-body-scroll').length, 0);
    assert.equal(
      renderer?.root.findAll((node) => node.props.accessibilityLabel === '원문 더 보기').length,
      0,
    );

    await act(async () =>
      byTestId('post-layout-body-measure').props.onLayout({
        nativeEvent: { layout: { height: 73 } },
      }),
    );
    const more = pressable('원문 더 보기');
    assert.deepEqual(more.props.accessibilityState, { expanded: false });

    await act(async () => more.props.onPress());
    const bodyScroll = byTestId('post-layout-body-scroll');
    assert.equal(bodyScroll.findByProps({ testID: 'post-body' }).props.numberOfLines, undefined);
    assert.equal(bodyScroll.findAllByProps({ testID: 'post-action-surface' }).length, 0);
    assert.ok(byTestId('post-action-surface'));
    assert.deepEqual(pressable('원문 접기').props.accessibilityState, { expanded: true });

    await updateHost(
      createElement(PostLayout, {
        post: asLayoutKey({ ...post, content: null }),
        presentation: 'compact',
      }),
    );
    await updateHost(
      createElement(PostLayout, {
        post: asLayoutKey(post),
        presentation: 'compact',
      }),
    );

    assert.ok(byTestId('post-layout-body-scroll'));
    assert.deepEqual(pressable('원문 접기').props.accessibilityState, { expanded: true });

    await updateHost(
      createElement(PostLayout, {
        post: asLayoutKey({ ...post, content: null }),
        presentation: 'compact',
      }),
    );

    const nextRevision = storyPost('compact-detail', 'compact-detail-content-next');
    nextRevision.content!.bodyText = '새 revision의 짧은 원문';
    await updateHost(
      createElement(PostLayout, {
        post: asLayoutKey(nextRevision),
        presentation: 'compact',
      }),
    );

    assert.equal(findByTestId('post-layout-body-scroll').length, 0);
    assert.equal(byTestId('post-body').props.numberOfLines, 3);
    assert.equal(
      renderer?.root.findAll((node) => node.props.accessibilityLabel === '원문 접기').length,
      0,
    );
    assert.equal(
      renderer?.root.findAll((node) => node.props.accessibilityLabel === '원문 더 보기').length,
      0,
    );
  });

  it('동일 높이의 긴 revision으로 교체해도 측정 노드를 remount하고 더 보기를 제공한다', async () => {
    const post = storyPost('same-height', 'revision-a');
    post.content!.bodyText = '긴 원문\n두 번째\n세 번째\n네 번째';
    await renderHost(
      createElement(PostLayout, { post: asLayoutKey(post), presentation: 'compact' }),
    );
    const firstMeasure = byTestId('post-layout-body-measure');
    await act(async () => firstMeasure.props.onLayout({ nativeEvent: { layout: { height: 96 } } }));
    await act(async () => pressable('원문 더 보기').props.onPress());
    const next = { ...post, content: { ...post.content!, id: 'revision-b' } };
    await updateHost(
      createElement(PostLayout, { post: asLayoutKey(next), presentation: 'compact' }),
    );
    const nextMeasure = byTestId('post-layout-body-measure');
    assert.notEqual(nextMeasure, firstMeasure);
    assert.equal(byTestId('post-body').props.numberOfLines, 3);
    await act(async () => nextMeasure.props.onLayout({ nativeEvent: { layout: { height: 96 } } }));
    assert.deepEqual(pressable('원문 더 보기').props.accessibilityState, { expanded: false });
  });

  it('Compact 원문 토글은 font scaling된 3-line 높이를 초과할 때만 표시한다', async () => {
    fontScale = 1.5;
    const post = storyPost('compact-toggle-font-scale', 'compact-toggle-font-scale-content');
    post.content!.bodyText = Array.from({ length: 4 }, (_, index) => `${index + 1}번째 줄`).join(
      '\n',
    );

    await renderHost(
      createElement(PostLayout, {
        post: asLayoutKey(post),
        presentation: 'compact',
      }),
    );

    await act(async () =>
      byTestId('post-layout-body-measure').props.onLayout({
        nativeEvent: { layout: { height: 108 } },
      }),
    );
    assert.equal(findByTestId('post-layout-body-scroll').length, 0);
    assert.equal(
      renderer?.root.findAll((node) => node.props.accessibilityLabel === '원문 더 보기').length,
      0,
    );

    await act(async () =>
      byTestId('post-layout-body-measure').props.onLayout({
        nativeEvent: { layout: { height: 144 } },
      }),
    );
    assert.deepEqual(pressable('원문 더 보기').props.accessibilityState, { expanded: false });
  });

  it('Compact 원문 토글은 모든 플랫폼에서 같은 target을 쓴다', async () => {
    const post = storyPost('compact-toggle-target', 'compact-toggle-target-content');
    post.content!.bodyText = Array.from({ length: 4 }, (_, index) => `${index + 1}번째 줄`).join(
      '\n',
    );

    for (const os of ['web', 'ios', 'android'] as const) {
      platform.OS = os;
      await renderHost(
        createElement(PostLayout, {
          post: asLayoutKey(post),
          presentation: 'compact',
        }),
      );
      await act(async () =>
        byTestId('post-layout-body-measure').props.onLayout({
          nativeEvent: { layout: { height: 96 } },
        }),
      );

      for (const label of ['원문 더 보기', '원문 접기']) {
        const toggle = pressable(label);
        const style = Object.assign(
          {},
          ...(Array.isArray(toggle.props.style) ? toggle.props.style : [toggle.props.style]),
        );
        assert.equal(style.minHeight, 44);
        assert.equal(style.minWidth, undefined);
        await act(async () => toggle.props.onPress());
      }

      await act(async () => renderer?.unmount());
      renderer = null;
    }
  });
});

async function renderHost(child: ReactElement) {
  await act(async () => {
    renderer = create(createElement(HostProvider, null, child));
  });
}

function actorScopedHostTree(child: ReactElement) {
  return createElement(ActorScopedBoundary, null, createElement(HostProvider, null, child));
}

function ActorScopedBoundary({ children }: PropsWithChildren) {
  return createElement(ActorScopedBoundaryContent, { key: String(actorRevision) }, children);
}

function ActorScopedBoundaryContent({ children }: PropsWithChildren) {
  return children;
}

async function updateHost(child: ReactElement) {
  assert.ok(renderer);
  await act(async () => renderer?.update(createElement(HostProvider, null, child)));
}

async function openFromBody(
  originControl: { current: { focus: () => void } | null },
  selectedIndex = 0,
) {
  await act(async () => byTestId('post-body').props.onMediaOpen(selectedIndex, originControl));
}

async function closeViewer() {
  await act(async () => pressable('이미지 뷰어 닫기').props.onPress());
}

async function flushAnimationFrames() {
  const frames = animationFrames.splice(0);
  await act(async () => {
    frames.forEach((frame) => frame(0));
  });
}

function byTestId(testID: string) {
  assert.ok(renderer);
  return renderer.root.findByProps({ testID });
}

function findByTestId(testID: string) {
  assert.ok(renderer);
  return renderer.root.findAllByProps({ testID });
}

function pressable(accessibilityLabel: string) {
  assert.ok(renderer);
  return renderer.root.find((node) => node.props.accessibilityLabel === accessibilityLabel);
}

function currentImage() {
  return byTestId('post-media-viewer-image');
}

function flattenStyle(style: unknown): Record<string, unknown> {
  if (!Array.isArray(style)) {
    return style && typeof style === 'object' ? (style as Record<string, unknown>) : {};
  }
  return Object.assign({}, ...style.flat(Infinity).filter(Boolean));
}

function asListItemKey(value: unknown): PostListItem_post$key {
  return value as PostListItem_post$key;
}

function asLayoutKey(value: unknown): PostLayout_post$key {
  return value as PostLayout_post$key;
}

type StoryPostFixture = Omit<ReturnType<typeof storyPost>, 'repostSource'> & {
  repostSource: StoryPostFixture | null;
};

function hostPost(post: StoryPostFixture): { surface: Record<string, unknown> } {
  return { surface: hostPostNode(post) };
}

function hostPostNode(post: StoryPostFixture): Record<string, unknown> {
  return {
    __typename: 'Post',
    actionSurface: post.actionSurface,
    content: post.content ? { id: post.content.id } : null,
    id: post.id,
    repostSource: post.repostSource ? hostPostNode(post.repostSource) : null,
    state: 'ACTIVE',
    viewer: post,
  };
}

function storyPost(postId: string, contentId: string | null) {
  return {
    actionSurface: { id: `action-${postId}` },
    content: contentId
      ? {
          bodyText: `${postId} 본문`,
          contentWarning: null,
          document: { body: { attrs: { sensitiveMedia: false }, content: [], type: 'doc' } },
          id: contentId,
          media: [1, 2, 3].map((index) => ({
            altText: `${index}번째 이미지`,
            id: `media-${contentId}-${index}`,
            thumbhash: null,
            url: `https://media.example/${contentId}-${index}.webp`,
          })),
        }
      : null,
    createdAt: '2026-08-04T00:00:00.000Z',
    lastEditedAt: null,
    id: postId,
    profile: {
      avatar: null,
      displayName: postId,
      handle: postId,
      id: `profile-${postId}`,
      relativeHandle: `@${postId}`,
    },
    replyParent: null,
    replySurface: null,
    repostSource: null,
    visibility: 'PUBLIC',
  };
}
