import { lazy } from 'react';
import { graphql, useLazyLoadQuery } from 'react-relay';
import { RouteBoundary, useRouteBoundary } from '@/components/RouteBoundary';
import { StateView } from '@/components/ui/StateView';
import type { PostMediaViewerThreadQuery } from './__generated__/PostMediaViewerThreadQuery.graphql';
import type { PostMediaViewerHostComponent } from './PostMediaViewerContext';

const PostDetailThread = lazy(async () => {
  const module = await import('./PostDetailThread');
  return { default: module.PostDetailThread };
});

const PostMediaViewerThreadOperation = graphql`
  query PostMediaViewerThreadQuery($mediaOwnerPostId: ID!) {
    currentSession {
      selectedProfile {
        ...ReplyComposerSurface_profile
      }
    }
    node(id: $mediaOwnerPostId) {
      __typename
      ... on Post {
        id
        state
        content {
          id
        }
        ...PostLayout_post @alias(as: "detail")
        ...PostDetailConversation_post @arguments(count: 20) @alias(as: "conversation")
      }
    }
  }
`;

type Props = Readonly<{
  contentId: string;
  currentPostReplyOnPress?: () => void;
  mediaOwnerPostId: string;
  mediaViewerHost: PostMediaViewerHostComponent;
  onPostDeleted?: () => void;
  replyAvailable: boolean;
  replySurfacePostId: string;
}>;

export function PostMediaViewerThread(props: Props) {
  return (
    <RouteBoundary
      error={(retry) => <ThreadState onRetry={retry} />}
      loading={<ThreadState loading />}
      title="답글을 불러오지 못했어요"
    >
      <PostMediaViewerThreadContent {...props} />
    </RouteBoundary>
  );
}

function PostMediaViewerThreadContent({
  contentId,
  currentPostReplyOnPress,
  mediaOwnerPostId,
  mediaViewerHost,
  onPostDeleted,
  replyAvailable,
  replySurfacePostId,
}: Props) {
  const { fetchKey, refetch } = useRouteBoundary();
  const queryIdentity = `${mediaOwnerPostId}:${contentId}:${fetchKey}`;
  const data = useLazyLoadQuery<PostMediaViewerThreadQuery>(
    PostMediaViewerThreadOperation,
    { mediaOwnerPostId },
    { fetchKey: queryIdentity, fetchPolicy: 'store-and-network' },
  );
  const post = data.node?.__typename === 'Post' ? data.node : null;
  if (
    !post ||
    post.state === 'DELETED' ||
    post.content?.id !== contentId ||
    !post.detail ||
    !post.conversation
  ) {
    return null;
  }

  return (
    <PostDetailThread
      header={null}
      identity={queryIdentity}
      currentPostReplyAvailable={replyAvailable}
      currentPostReplyOnPress={currentPostReplyOnPress}
      currentPostReplySurfaceId={replySurfacePostId}
      mediaViewerHost={mediaViewerHost}
      onPostDeleted={onPostDeleted}
      onReplyCreated={refetch}
      currentDetail={post.detail}
      currentId={post.id}
      post={post.conversation}
      presentation="viewer"
      replyProfile={data.currentSession?.selectedProfile ?? null}
    />
  );
}

function ThreadState({ loading = false, onRetry }: { loading?: boolean; onRetry?: () => void }) {
  return (
    <StateView
      actionLabel={onRetry ? '답글 다시 불러오기' : undefined}
      alert={!loading}
      loading={loading}
      onAction={onRetry}
      title={loading ? '답글을 불러오는 중입니다.' : '답글을 불러오지 못했어요'}
    />
  );
}
