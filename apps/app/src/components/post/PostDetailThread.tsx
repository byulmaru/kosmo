import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { graphql, useFragment, usePaginationFragment } from 'react-relay';
import { useAutomaticPagination } from '@/components/pagination/useAutomaticPagination';
import { PostActionAuthenticationProvider } from '@/components/post/PostActionAuthentication';
import { PostComposerCoordinatorProvider } from '@/components/post/PostComposerCoordinator';
import { PostLayout } from '@/components/post/PostLayout';
import { PostListItem } from '@/components/post/PostListItem';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { getShellLayout } from '../shell/shellLayout';
import { PostThreadFrame, PostThreadRows } from './PostThreadLayout';
import type { PropsWithChildren, ReactNode, RefObject } from 'react';
import type {
  LayoutChangeEvent,
  ScrollView as NativeScrollView,
  ScrollViewProps,
  View as NativeView,
} from 'react-native';
import type { PostDetailConversation_post$key } from './__generated__/PostDetailConversation_post.graphql';
import type { PostDetailConversationNextPageQuery } from './__generated__/PostDetailConversationNextPageQuery.graphql';
import type { PostLayout_post$key } from './__generated__/PostLayout_post.graphql';
import type { PostListItem_post$key } from './__generated__/PostListItem_post.graphql';
import type { ReplyComposerSurface_profile$key } from './__generated__/ReplyComposerSurface_profile.graphql';
import type { PostComposerCreatedPost } from './PostComposerController';
import type { PostListPresentation } from './postListMetrics';
import type { PostMediaViewerHostComponent } from './PostMediaViewerContext';

const PostDetailConversationFragment = graphql`
  fragment PostDetailConversation_post on Post
  @argumentDefinitions(count: { type: "Int", defaultValue: 20 }, cursor: { type: "String" })
  @refetchable(queryName: "PostDetailConversationNextPageQuery") {
    id
    replyAncestors {
      id
      ...PostListItem_post @alias(as: "listItem")
    }
    replyDescendants(first: $count, after: $cursor)
      @connection(key: "PostDetailConversation_replyDescendants") {
      edges {
        node {
          id
          ...PostListItem_post @alias(as: "listItem")
        }
      }
    }
  }
`;

type PostDetailFrameProps = PropsWithChildren<{
  header: ReactNode;
  headerRef?: RefObject<NativeView | null>;
  onHeaderLayout?: (event: LayoutChangeEvent) => void;
  nativeScrollRef?: RefObject<NativeScrollView | null>;
  nativeScrollProps?: Pick<
    ScrollViewProps,
    'onContentSizeChange' | 'onLayout' | 'onScroll' | 'onScrollBeginDrag' | 'scrollEventThrottle'
  >;
}>;

export function PostDetailFrame({
  children,
  header,
  headerRef,
  nativeScrollProps,
  nativeScrollRef,
  onHeaderLayout,
}: PostDetailFrameProps) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  return Platform.OS === 'web' ? (
    <View style={styles.frame} testID="post-detail-scroll">
      <View
        onLayout={onHeaderLayout}
        ref={headerRef}
        style={[
          styles.header,
          webStickyHeader(getShellLayout(true, width) === 'mobile' ? insets.top : 0),
        ]}
      >
        {header}
      </View>
      {children}
    </View>
  ) : (
    <ScrollView
      {...nativeScrollProps}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.frame}
      onScrollBeginDrag={nativeScrollProps?.onScrollBeginDrag}
      ref={nativeScrollRef}
      stickyHeaderIndices={[0]}
      testID="post-detail-scroll"
    >
      <View onLayout={onHeaderLayout} ref={headerRef} style={styles.header}>
        {header}
      </View>
      {children}
    </ScrollView>
  );
}

type PostDetailThreadProps = Readonly<{
  active?: boolean;
  onCurrentPostBackgroundPress?: () => void;
  currentPostReplyAvailable?: boolean;
  currentPostReplyOnPress?: () => void;
  currentPostReplySurfaceId?: string;
  currentDetail: PostLayout_post$key;
  header: ReactNode;
  identity: string;
  mediaViewerHost: PostMediaViewerHostComponent;
  onReplyCreated?: (post: PostComposerCreatedPost) => void;
  onPostDeleted?: () => void;
  currentId: string;
  presentation?: 'route' | 'viewer';
  preserveScrollPosition?: () => boolean;
  replyProfile?: ReplyComposerSurface_profile$key | null;
}> &
  (
    | { post: PostDetailConversation_post$key; renderConversation?: never }
    | {
        post?: never;
        renderConversation: (
          section: 'ancestors' | 'descendants',
          render: (key: PostDetailConversation_post$key) => ReactNode,
        ) => ReactNode;
      }
  );

type ScrollHandlers = ReturnType<typeof useAutomaticPagination>['nativeScrollProps'];

export function PostDetailThread(props: PostDetailThreadProps) {
  return <PostDetailThreadContent key={props.identity} {...props} />;
}

function PostDetailThreadContent({
  active = true,
  currentDetail,
  currentId,
  currentPostReplyAvailable,
  currentPostReplyOnPress,
  currentPostReplySurfaceId,
  header,
  mediaViewerHost: MediaViewerHost,
  onCurrentPostBackgroundPress,
  onPostDeleted,
  onReplyCreated,
  post,
  presentation = 'route',
  preserveScrollPosition,
  renderConversation,
  replyProfile,
}: PostDetailThreadProps) {
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [headerHeight, setHeaderHeight] = useState(0);
  const [nativeViewportHeight, setNativeViewportHeight] = useState(0);
  const shouldKeepCurrentInViewRef = useRef(presentation === 'route');
  const currentRowRef = useRef<NativeView>(null);
  const headerRef = useRef<NativeView>(null);
  const nativeScrollRef = useRef<NativeScrollView>(null);
  const nativeScrollOffsetRef = useRef(0);
  const nativeHeaderHeightRef = useRef(0);
  const lastProgrammaticScrollOffsetRef = useRef<number | null>(null);
  const initialScrollFrameRef = useRef<number | null>(null);
  const postListPresentation: PostListPresentation =
    getShellLayout(Platform.OS === 'web', width) === 'mobile' ? 'mobile' : 'wide';
  const metrics = useRef({
    height: 0,
    contentHeight: 0,
    currentHeight: 0,
    currentY: undefined as number | undefined,
  });
  const handlers = useRef<ScrollHandlers | null>(null);
  const register = useCallback((next: ScrollHandlers) => {
    handlers.current = next;
    const { height, contentHeight } = metrics.current;
    if (height > 0 && contentHeight > 0) {
      next.onScroll({
        nativeEvent: {
          contentOffset: { y: nativeScrollOffsetRef.current },
          contentSize: { height: contentHeight },
          layoutMeasurement: { height },
        },
      });
    } else if (height > 0) {
      next.onLayout({ nativeEvent: { layout: { height } } });
    } else if (contentHeight > 0) {
      next.onContentSizeChange(0, contentHeight);
    }
    return () => {
      handlers.current = null;
    };
  }, []);
  const cancelInitialScroll = useCallback(() => {
    shouldKeepCurrentInViewRef.current = false;
    lastProgrammaticScrollOffsetRef.current = null;
    if (initialScrollFrameRef.current !== null) {
      cancelAnimationFrame(initialScrollFrameRef.current);
      initialScrollFrameRef.current = null;
    }
  }, []);
  const scheduleInitialScroll = useCallback(() => {
    if (
      preserveScrollPosition?.() ||
      !shouldKeepCurrentInViewRef.current ||
      initialScrollFrameRef.current !== null
    ) {
      return;
    }
    if (Platform.OS === 'web' && typeof window === 'undefined') {
      return;
    }

    initialScrollFrameRef.current = requestAnimationFrame(() => {
      initialScrollFrameRef.current = null;
      if (!shouldKeepCurrentInViewRef.current || preserveScrollPosition?.()) {
        return;
      }

      const currentRow = currentRowRef.current;
      const headerView = headerRef.current;
      if (!currentRow || !headerView) {
        return;
      }

      currentRow.measureInWindow((_x, currentTop) => {
        if (!shouldKeepCurrentInViewRef.current || preserveScrollPosition?.()) {
          return;
        }
        const measuredScrollOffset = Platform.OS === 'web' ? window.scrollY : null;

        const boundary =
          Platform.OS === 'web' ? headerView : nativeScrollRef.current?.getNativeScrollRef();
        boundary?.measureInWindow((_headerX, headerTop, _headerWidth, measuredHeight) => {
          const headerHeight =
            Platform.OS === 'web' ? measuredHeight : nativeHeaderHeightRef.current;
          if (!shouldKeepCurrentInViewRef.current || preserveScrollPosition?.()) {
            return;
          }

          const currentOffset =
            Platform.OS === 'web' ? window.scrollY : nativeScrollOffsetRef.current;

          const headerViewportTop =
            Platform.OS === 'web'
              ? Number.parseFloat(window.getComputedStyle(headerView as unknown as Element).top) ||
                0
              : headerTop;
          const correction = currentTop - (headerViewportTop + headerHeight);
          let nextOffset = Math.max(0, (measuredScrollOffset ?? currentOffset) + correction);

          if (Platform.OS === 'web') {
            const maxOffset = Math.max(
              0,
              document.documentElement.scrollHeight - window.innerHeight,
            );
            nextOffset = Math.min(nextOffset, maxOffset);
          }

          lastProgrammaticScrollOffsetRef.current = nextOffset;
          if (Math.abs(nextOffset - currentOffset) <= 1) {
            return;
          }

          if (Platform.OS === 'web') {
            window.scrollTo({ behavior: 'auto', left: 0, top: nextOffset });
          } else {
            nativeScrollRef.current?.scrollTo({ animated: false, y: nextOffset });
          }
        });
      });
    });
  }, [preserveScrollPosition]);
  const headerLaidOut = useCallback(
    (event: LayoutChangeEvent) => {
      nativeHeaderHeightRef.current = event.nativeEvent.layout.height;
      setHeaderHeight(event.nativeEvent.layout.height);
      scheduleInitialScroll();
    },
    [scheduleInitialScroll],
  );
  const nativeLaidOut: NonNullable<ScrollViewProps['onLayout']> = useCallback(
    (event) => {
      metrics.current.height = event.nativeEvent.layout.height;
      handlers.current?.onLayout(event);
      setNativeViewportHeight(event.nativeEvent.layout.height);
      scheduleInitialScroll();
    },
    [scheduleInitialScroll],
  );
  const nativeContentSizeChanged: NonNullable<ScrollViewProps['onContentSizeChange']> = useCallback(
    (contentWidth, contentHeight) => {
      metrics.current.contentHeight = contentHeight;
      handlers.current?.onContentSizeChange(contentWidth, contentHeight);
      scheduleInitialScroll();
    },
    [scheduleInitialScroll],
  );
  const nativeScrolled: NonNullable<ScrollViewProps['onScroll']> = useCallback((event) => {
    nativeScrollOffsetRef.current = event.nativeEvent.contentOffset.y;
    handlers.current?.onScroll(event);
  }, []);

  useEffect(() => {
    if (!shouldKeepCurrentInViewRef.current) {
      return;
    }

    scheduleInitialScroll();
    return cancelInitialScroll;
  }, [cancelInitialScroll, scheduleInitialScroll]);

  useEffect(() => {
    if (
      Platform.OS !== 'web' ||
      !shouldKeepCurrentInViewRef.current ||
      typeof window === 'undefined'
    ) {
      return;
    }

    const scrollingKeys = new Set([
      'ArrowDown',
      'ArrowUp',
      'End',
      'Home',
      'PageDown',
      'PageUp',
      ' ',
    ]);
    const cancelForKeyboardScroll = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        event.defaultPrevented ||
        target?.isContentEditable ||
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA'
      ) {
        return;
      }
      if (scrollingKeys.has(event.key)) {
        cancelInitialScroll();
      }
    };
    const cancelForUnexpectedScroll = () => {
      const expectedOffset = lastProgrammaticScrollOffsetRef.current;
      if (expectedOffset !== null && Math.abs(window.scrollY - expectedOffset) > 1) {
        cancelInitialScroll();
      }
    };

    window.addEventListener('wheel', cancelInitialScroll, { passive: true });
    window.addEventListener('touchmove', cancelInitialScroll, { passive: true });
    window.addEventListener('keydown', cancelForKeyboardScroll);
    window.addEventListener('scroll', cancelForUnexpectedScroll, { passive: true });
    return () => {
      window.removeEventListener('wheel', cancelInitialScroll);
      window.removeEventListener('touchmove', cancelInitialScroll);
      window.removeEventListener('keydown', cancelForKeyboardScroll);
      window.removeEventListener('scroll', cancelForUnexpectedScroll);
    };
  }, [cancelInitialScroll]);
  const viewportHeight =
    Platform.OS === 'web'
      ? height - (getShellLayout(true, width) === 'mobile' ? insets.top : 0)
      : nativeViewportHeight;

  const sectionLayout = (event: LayoutChangeEvent) => {
    if (Platform.OS !== 'web' && presentation === 'route') {
      const { y } = event.nativeEvent.layout;
      const previous = metrics.current.currentY;
      metrics.current.currentY = y;
      if (
        previous !== undefined &&
        y !== previous &&
        !shouldKeepCurrentInViewRef.current &&
        !preserveScrollPosition?.()
      ) {
        const offset = nativeScrollOffsetRef.current;
        if (
          previous + metrics.current.currentHeight > offset &&
          previous < offset + metrics.current.height - nativeHeaderHeightRef.current
        ) {
          const next = Math.max(0, offset + y - previous);
          nativeScrollOffsetRef.current = next;
          nativeScrollRef.current?.scrollTo({ animated: false, y: next });
        }
      }
    }
    scheduleInitialScroll();
  };
  const ancestors = (key: PostDetailConversation_post$key) => (
    <Ancestors post={key} presentation={postListPresentation} />
  );
  const descendants = (key: PostDetailConversation_post$key) => (
    <Replies
      post={key}
      presentation={postListPresentation}
      active={active}
      viewer={presentation === 'viewer'}
      register={register}
    />
  );
  const thread = (
    <PostThreadFrame
      ancestors={renderConversation ? renderConversation('ancestors', ancestors) : ancestors(post)}
      currentId={currentId}
      currentRef={currentRowRef}
      currentSectionMinHeight={
        presentation === 'route' ? Math.max(0, viewportHeight - headerHeight) : undefined
      }
      descendants={
        renderConversation ? renderConversation('descendants', descendants) : descendants(post)
      }
      onCurrentLayout={(event) => {
        metrics.current.currentHeight = event.nativeEvent.layout.height;
        scheduleInitialScroll();
      }}
      onSectionLayout={sectionLayout}
      onLayout={scheduleInitialScroll}
      presentation={postListPresentation}
    >
      <View>
        <PostLayout
          contentWarningPresentation={presentation === 'viewer' ? 'revealed' : 'default'}
          mediaPresentation={presentation === 'viewer' ? 'hidden' : 'default'}
          onActionBarBackgroundPress={onCurrentPostBackgroundPress}
          onDeleted={onPostDeleted}
          onReplyPress={currentPostReplyOnPress}
          post={currentDetail}
          replyAvailable={currentPostReplyAvailable}
          replySurfacePostId={currentPostReplySurfaceId}
        />
      </View>
    </PostThreadFrame>
  );
  return (
    <PostActionAuthenticationProvider>
      <PostComposerCoordinatorProvider
        onPostCreated={onReplyCreated}
        owner="detail"
        profile={replyProfile ?? null}
      >
        <MediaViewerHost>
          {presentation === 'viewer' ? (
            <ScrollView
              onLayout={nativeLaidOut}
              scrollEventThrottle={16}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.frame}
              onScroll={nativeScrolled}
              onContentSizeChange={nativeContentSizeChanged}
              onScrollBeginDrag={cancelInitialScroll}
              testID="post-media-viewer-thread-scroll"
            >
              {thread}
            </ScrollView>
          ) : (
            <PostDetailFrame
              header={header}
              headerRef={headerRef}
              nativeScrollProps={{
                scrollEventThrottle: 16,
                onContentSizeChange: nativeContentSizeChanged,
                onLayout: nativeLaidOut,
                onScroll: nativeScrolled,
                onScrollBeginDrag: cancelInitialScroll,
              }}
              nativeScrollRef={nativeScrollRef}
              onHeaderLayout={headerLaidOut}
            >
              {thread}
            </PostDetailFrame>
          )}
        </MediaViewerHost>
      </PostComposerCoordinatorProvider>
    </PostActionAuthenticationProvider>
  );
}

type ListProps = { post: PostDetailConversation_post$key; presentation: PostListPresentation };
function listItem(
  post: PostListItem_post$key | null | undefined,
  presentation: PostListPresentation,
) {
  if (!post) {
    throw new Error('Missing post list item');
  }
  return (
    <View>
      <PostListItem
        post={post}
        presentation={presentation}
        showDivider={false}
        showReplyAttribution={false}
      />
    </View>
  );
}

function Ancestors({ post, presentation }: ListProps) {
  const data = useFragment(PostDetailConversationFragment, post);
  return (
    <PostThreadRows
      currentId={data.id}
      items={data.replyAncestors
        .filter((node) => node != null)
        .reverse()
        .map((node, index) => ({
          id: node.id,
          connectedToPrevious: index > 0,
          post: node.listItem,
        }))}
      role="ancestor"
      presentation={presentation}
      renderPost={({ item }) => listItem(item.post, presentation)}
    />
  );
}

function Replies({
  post,
  presentation,
  active,
  viewer,
  register,
}: ListProps & {
  active: boolean;
  viewer: boolean;
  register: (value: ScrollHandlers) => () => void;
}) {
  const { data, hasNext, isLoadingNext, loadNext } = usePaginationFragment<
    PostDetailConversationNextPageQuery,
    PostDetailConversation_post$key
  >(PostDetailConversationFragment, post);
  const { loadError, loadNextPage, nativeScrollProps } = useAutomaticPagination({
    hasNext,
    isLoadingNext,
    itemCount: data.replyDescendants.edges.length,
    loadNext,
    pageSize: 20,
    webDocumentActive: active,
    webScrollTarget: viewer ? 'container' : 'document',
  });
  useEffect(() => register(nativeScrollProps), [register, nativeScrollProps]);
  return (
    <>
      <PostThreadRows
        items={data.replyDescendants.edges
          .filter(({ node }) => node != null)
          .map(({ node }) => ({
            id: node.id,
            connectedToPrevious: false,
            post: node.listItem,
          }))}
        role="descendant"
        presentation={presentation}
        renderPost={({ item }) => listItem(item.post, presentation)}
      />
      {isLoadingNext ? (
        <Text accessibilityLiveRegion="polite" variant="copyM">
          답글을 더 불러오는 중입니다.
        </Text>
      ) : loadError ? (
        <View accessibilityRole="alert">
          <Text variant="copyM">답글을 더 불러오지 못했어요</Text>
          <Text variant="copyM">이미 불러온 답글은 그대로 유지돼요.</Text>
          <Button onPress={loadNextPage} style={styles.retryButton} tone="secondary">
            답글 다시 불러오기
          </Button>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  frame: { flexGrow: 1 },
  header: { zIndex: 10 },
  retryButton: { minHeight: 44 },
});

function webStickyHeader(top: number) {
  return { position: 'sticky' as never, top, zIndex: 10 };
}
