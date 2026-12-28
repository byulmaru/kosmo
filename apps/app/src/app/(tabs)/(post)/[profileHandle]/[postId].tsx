import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeftIcon } from 'lucide-react-native';
import { Suspense, useEffect, useId, useReducer, useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { Platform, StyleSheet, useWindowDimensions } from 'react-native';
import { graphql, useLazyLoadQuery } from 'react-relay';
import { NativeResumeRetry } from '@/components/NativeResumeRetry';
import { PageHeader } from '@/components/PageHeader';
import { PostDetailFrame, PostDetailThread } from '@/components/post/PostDetailThread';
import { PostMediaViewerHostProvider } from '@/components/post/PostMediaViewerHost';
import { RouteBoundary, useRouteBoundary } from '@/components/RouteBoundary';
import { NavigationDrawerTrigger } from '@/components/shell/NavigationDrawerTrigger';
import { usePrimaryNavigationScroll } from '@/components/shell/PrimaryNavigationScrollContext';
import { getShellLayout } from '@/components/shell/shellLayout';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { StateView } from '@/components/ui/StateView';
import { withActorRoute } from '@/relay/ActorRouteBoundary';
import { useSession } from '@/session/SessionProvider';
import { spacing } from '@/theme/tokens';
import type { Href } from 'expo-router';
import type { ReactNode } from 'react';
import type { PostDetailConversation_post$key } from '@/components/post/__generated__/PostDetailConversation_post.graphql';
import type { PostDetailConversationQuery } from './__generated__/PostDetailConversationQuery.graphql';
import type { PostDetailQuery } from './__generated__/PostDetailQuery.graphql';

const PostQuery = graphql`
  query PostDetailQuery($postId: ID!) {
    currentSession {
      id
      selectedProfile {
        id
        ...ReplyComposerSurface_profile
      }
    }
    node(id: $postId) {
      __typename
      ... on Post {
        id
        state
        profile {
          id
          relativeHandle
        }
        content {
          id
        }
        replyParent {
          id
        }
        repostSource {
          id
          profile {
            relativeHandle
          }
        }
        ...PostLayout_post @alias(as: "detail")
      }
    }
  }
`;

const ConversationQuery = graphql`
  query PostDetailConversationQuery($postId: ID!) {
    node(id: $postId) {
      __typename
      ... on Post {
        id
        ...PostDetailConversation_post @arguments(count: 20) @alias(as: "conversation")
      }
    }
  }
`;

function PostDetailScreen() {
  const active = useIsFocused();
  const params = useLocalSearchParams<{
    postId: string;
    profileHandle: string;
  }>();
  const postId = params.postId ?? '';
  const routeRelativeHandle = params.profileHandle ?? '';
  const header = <PostDetailHeader />;
  const entry = useId();

  return (
    <RouteBoundary
      error={(retry) => (
        <PostDetailFrame header={header}>
          <StateView
            actionLabel="다시 시도"
            alert
            onAction={retry}
            title="게시글을 불러오지 못했어요"
          />
        </PostDetailFrame>
      )}
      key={`${routeRelativeHandle}:${postId}`}
      loading={
        <PostDetailFrame header={header}>
          <StateView loading title="게시글을 불러오는 중입니다." />
          <Conversation postId={postId} fetchKey={entry} />
        </PostDetailFrame>
      }
      title="게시글을 불러오지 못했어요"
    >
      <PostDetailContent
        active={active}
        entry={entry}
        header={header}
        postId={postId}
        routeRelativeHandle={routeRelativeHandle}
      />
    </RouteBoundary>
  );
}

function PostDetailHeader() {
  const { status } = useSession();
  const { width } = useWindowDimensions();
  const mobileWeb = Platform.OS === 'web' && getShellLayout(true, width) === 'mobile';
  const router = useRouter();

  return (
    <PageHeader
      leading={
        mobileWeb && status === 'guest' ? (
          <NavigationDrawerTrigger />
        ) : (
          <IconButton
            accessibilityLabel="뒤로 가기"
            onPress={() => router.back()}
            style={mobileWeb ? undefined : styles.back}
            size={44}
          >
            <Icon icon={ArrowLeftIcon} size={20} />
          </IconButton>
        )
      }
      title="게시글"
    />
  );
}

function PostDetailContent({
  active,
  entry,
  header,
  postId,
  routeRelativeHandle,
}: {
  active: boolean;
  entry: string;
  header: ReactNode;
  postId: string;
  routeRelativeHandle: string;
}) {
  const router = useRouter();
  const { fetchKey } = useRouteBoundary();
  const [revision, refresh] = useReducer((value: number) => value + 1, 0);
  const conversationKey = revision ? `${entry}:${revision}` : entry;
  const [locallyDeleted, setLocallyDeleted] = useState(false);
  const data = useLazyLoadQuery<PostDetailQuery>(
    PostQuery,
    { postId },
    { fetchKey, fetchPolicy: 'store-and-network' },
  );
  const { isHistoryEntryRestoration } = usePrimaryNavigationScroll();
  const post = data.node?.__typename === 'Post' ? data.node : null;
  const pureRepostSource = post && !post.content && !post.replyParent ? post.repostSource : null;
  const pureRepostSourceHref: Href | null = pureRepostSource
    ? `/${pureRepostSource.profile.relativeHandle}/${pureRepostSource.id}`
    : null;

  useEffect(() => {
    setLocallyDeleted(false);
  }, [fetchKey]);

  useEffect(() => {
    if (pureRepostSourceHref) {
      router.replace(pureRepostSourceHref);
    } else if (post && post.profile.relativeHandle !== routeRelativeHandle) {
      router.replace(`/${post.profile.relativeHandle}/${postId}`);
    }
  }, [post, postId, pureRepostSourceHref, routeRelativeHandle, router]);

  return pureRepostSourceHref ? null : locallyDeleted ? (
    <PostDetailFrame header={header}>
      <StateView description="작성자가 이 게시글을 삭제했어요." title="삭제된 게시글이에요" />
    </PostDetailFrame>
  ) : !post ? (
    <PostDetailFrame header={header}>
      <StateView
        description="이미 삭제되었거나 존재하지 않는 게시글이에요."
        title="게시글을 찾을 수 없어요"
      />
    </PostDetailFrame>
  ) : post.state === 'DELETED' ? (
    <PostDetailFrame header={header}>
      <StateView description="작성자가 이 게시글을 삭제했어요." title="삭제된 게시글이에요" />
    </PostDetailFrame>
  ) : !post.detail ? (
    <PostDetailFrame header={header}>
      <StateView
        description="게시글 데이터를 다시 불러와 주세요."
        title="게시글을 표시할 수 없어요"
      />
    </PostDetailFrame>
  ) : (
    <PostDetailThread
      active={active}
      header={header}
      identity={postId}
      mediaViewerHost={PostMediaViewerHostProvider}
      onCurrentPostBackgroundPress={() => router.push(`/${post.profile.relativeHandle}/${post.id}`)}
      onPostDeleted={() => setLocallyDeleted(true)}
      onReplyCreated={refresh}
      currentDetail={post.detail}
      currentId={post.id}
      renderConversation={(section, render) => (
        <Conversation
          fetchKey={conversationKey}
          postId={post.id}
          retry={section === 'descendants' ? refresh : undefined}
        >
          {render}
        </Conversation>
      )}
      preserveScrollPosition={isHistoryEntryRestoration}
      replyProfile={data.currentSession?.selectedProfile ?? null}
    />
  );
}

type ConversationProps = {
  children?: (post: PostDetailConversation_post$key) => ReactNode;
  fetchKey: string;
  postId: string;
  retry?: () => void;
};

function Conversation({ retry, ...props }: ConversationProps) {
  return (
    <ErrorBoundary
      resetKeys={[props.fetchKey]}
      fallback={
        retry ? (
          <>
            <NativeResumeRetry onRetry={retry} />
            <StateView
              alert
              actionLabel="다시 시도"
              onAction={retry}
              title="답글을 불러오지 못했어요"
            />
          </>
        ) : null
      }
    >
      <Suspense fallback={retry ? <StateView loading title="답글을 불러오는 중입니다." /> : null}>
        <ConversationContent {...props} />
      </Suspense>
    </ErrorBoundary>
  );
}

function ConversationContent({ children, postId, fetchKey }: ConversationProps) {
  const data = useLazyLoadQuery<PostDetailConversationQuery>(
    ConversationQuery,
    { postId },
    { fetchKey, fetchPolicy: 'store-and-network', UNSTABLE_renderPolicy: 'full' },
  );
  if (!children) {
    return null;
  }
  if (data.node?.__typename !== 'Post' || !data.node.conversation) {
    throw new Error('Missing post conversation');
  }
  return children(data.node.conversation);
}

const styles = StyleSheet.create({
  back: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    marginLeft: -spacing.sm,
    width: 44,
  },
});

export default withActorRoute(PostDetailScreen);
