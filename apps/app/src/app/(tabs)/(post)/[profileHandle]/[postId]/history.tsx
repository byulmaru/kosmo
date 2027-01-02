import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeftIcon } from 'lucide-react-native';
import { useCallback, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { graphql, useLazyLoadQuery } from 'react-relay';
import { PageHeader } from '@/components/PageHeader';
import { PostHistory } from '@/components/post/PostHistory';
import { normalizeProfileHandle } from '@/components/profile/route';
import { ReactionPeopleRouteContainer } from '@/components/reaction/ReactionPeopleScreen';
import { RouteBoundary, useRouteBoundary } from '@/components/RouteBoundary';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { StateView } from '@/components/ui/StateView';
import { withActorRoute } from '@/relay/ActorRouteBoundary';
import { spacing } from '@/theme/tokens';
import type { Href } from 'expo-router';
import type { PostHistoryRouteQuery } from './__generated__/PostHistoryRouteQuery.graphql';

const postHistoryRouteQuery = graphql`
  query PostHistoryRouteQuery($postId: ID!) {
    node(id: $postId) {
      __typename
      ... on Post {
        id
        state
        profile {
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
        ...PostHistory_post @alias(as: "history")
      }
    }
  }
`;

function PostHistoryRoute() {
  const active = useIsFocused();
  const params = useLocalSearchParams<{
    postId?: string | string[];
    profileHandle?: string | string[];
  }>();
  const router = useRouter();
  const postId = firstParam(params.postId);
  const rawProfileHandle = firstParam(params.profileHandle);
  const handle = normalizeProfileHandle(rawProfileHandle);
  const routeRelativeHandle = rawProfileHandle.startsWith('@')
    ? rawProfileHandle
    : `@${rawProfileHandle}`;
  const fallbackPostHref = `/${routeRelativeHandle}/${postId}` as Href;
  const onBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(fallbackPostHref);
    }
  }, [fallbackPostHref, router]);

  return (
    <ReactionPeopleRouteContainer scrollKey={postId}>
      <PageHeader
        leading={
          <IconButton accessibilityLabel="뒤로 가기" onPress={onBack} size={44} style={styles.back}>
            <Icon icon={ArrowLeftIcon} size={20} />
          </IconButton>
        }
        title="수정 이력"
      />
      <View style={styles.content}>
        <RouteBoundary
          error={(retry) => <PostHistoryRouteState onRetry={retry} state="error" />}
          key={`${handle}:${postId}`}
          loading={<PostHistoryRouteState state="loading" />}
          title="수정 이력을 불러오지 못했어요"
        >
          <PostHistoryRouteContent
            active={active}
            postId={postId}
            routeRelativeHandle={routeRelativeHandle}
          />
        </RouteBoundary>
      </View>
    </ReactionPeopleRouteContainer>
  );
}

function PostHistoryRouteContent({
  active,
  postId,
  routeRelativeHandle,
}: {
  active: boolean;
  postId: string;
  routeRelativeHandle: string;
}) {
  const { fetchKey } = useRouteBoundary();
  const router = useRouter();
  const data = useLazyLoadQuery<PostHistoryRouteQuery>(
    postHistoryRouteQuery,
    { postId },
    { fetchKey, fetchPolicy: 'store-and-network' },
  );
  const post = data.node?.__typename === 'Post' ? data.node : null;
  const pureRepostSource = post && !post.content && !post.replyParent ? post.repostSource : null;
  const pureRepostSourceHref = pureRepostSource
    ? (`/${pureRepostSource.profile.relativeHandle}/${pureRepostSource.id}/history` as Href)
    : null;
  const canonicalHistoryHref = post
    ? (`/${post.profile.relativeHandle}/${post.id}/history` as Href)
    : null;

  useEffect(() => {
    if (pureRepostSourceHref) {
      router.replace(pureRepostSourceHref);
    } else if (post && post.profile.relativeHandle !== routeRelativeHandle) {
      router.replace(canonicalHistoryHref!);
    }
  }, [canonicalHistoryHref, post, pureRepostSourceHref, routeRelativeHandle, router]);

  if (pureRepostSourceHref || (post && post.profile.relativeHandle !== routeRelativeHandle)) {
    return null;
  }

  if (!post || !post.history) {
    return <PostHistoryRouteState state="missing" />;
  }

  if (post.state === 'DELETED') {
    return <StateView title="삭제된 게시글이에요" />;
  }

  return <PostHistory active={active} post={post.history} />;
}

function PostHistoryRouteState({
  onRetry,
  state,
}: {
  onRetry?: () => void;
  state: 'error' | 'loading' | 'missing';
}) {
  return state === 'loading' ? (
    <StateView loading title="수정 이력을 불러오는 중입니다." />
  ) : state === 'error' ? (
    <StateView
      actionLabel="다시 시도"
      alert
      onAction={onRetry}
      title="수정 이력을 불러오지 못했어요"
    />
  ) : (
    <StateView title="게시글을 찾을 수 없어요" />
  );
}

function firstParam(value?: string | string[]) {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

const styles = StyleSheet.create({
  back: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    marginLeft: -spacing.sm,
    width: 44,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
});

export default withActorRoute(PostHistoryRoute);
