import { useCallback, useEffect, useRef, useTransition } from 'react';
import { Platform, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { graphql, useMutation, usePaginationFragment } from 'react-relay';
import { trackAnalytics } from '@/analytics/client';
import { PaginationSurface } from '@/components/pagination/PaginationSurface';
import { useAutomaticPagination } from '@/components/pagination/useAutomaticPagination';
import { PostActionAuthenticationProvider } from '@/components/post/PostActionAuthentication';
import { PostComposerCoordinatorProvider } from '@/components/post/PostComposerCoordinator';
import { PostMediaViewerHostProvider } from '@/components/post/PostMediaViewerHost';
import { useShellChrome } from '@/components/shell/ShellChromeContext';
import { Separator } from '@/components/ui/Separator';
import { Skeleton, StateView } from '@/components/ui/StateView';
import { useToast } from '@/components/ui/ToastProvider';
import { VisuallyHidden } from '@/components/ui/VisuallyHidden';
import { useRelayEnvironmentGeneration } from '@/relay/RelayEnvironmentBoundary';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing } from '@/theme/tokens';
import {
  FollowRequestNotificationListItem,
  MentionNotificationListItem,
  NotificationListItem,
  OperationalNotificationListItem,
  PostEditedNotificationListItem,
  QuoteNotificationListItem,
  ReactionNotificationListItem,
  ReplyNotificationListItem,
  RepostNotificationListItem,
} from './NotificationListItem';
import { useNotificationReadAll } from './NotificationReadAllContext';
import type { NotificationList_profile$key } from './__generated__/NotificationList_profile.graphql';
import type { NotificationListMarkReadMutation } from './__generated__/NotificationListMarkReadMutation.graphql';
import type { NotificationListNextPageQuery } from './__generated__/NotificationListNextPageQuery.graphql';

type NotificationListProps = {
  active?: boolean;
  profile: NotificationList_profile$key;
};

const notificationListFragment = graphql`
  fragment NotificationList_profile on Profile
  @argumentDefinitions(count: { type: "Int", defaultValue: 20 }, cursor: { type: "String" })
  @refetchable(queryName: "NotificationListNextPageQuery") {
    ...ReplyComposerSurface_profile
    notifications(first: $count, after: $cursor)
      @connection(key: "NotificationList_notifications") {
      edges {
        cursor
        node {
          id
          __typename
          readAt
          ... on FollowNotification {
            ...NotificationListItem_notification @alias(as: "follow")
          }
          ... on FollowRequestNotification {
            ...FollowRequestNotificationListItem_notification @alias(as: "followRequest")
          }
          ... on MentionNotification {
            ...MentionNotificationListItem_notification @alias(as: "mention")
          }
          ... on ReactionNotification {
            ...ReactionNotificationListItem_notification @alias(as: "reaction")
          }
          ... on ReplyNotification {
            ...ReplyNotificationListItem_notification @alias(as: "reply")
          }
          ... on RepostNotification {
            ...RepostNotificationListItem_notification @alias(as: "repost")
          }
          ... on QuoteNotification {
            ...QuoteNotificationListItem_notification @alias(as: "quote")
          }
          ... on PostEditedNotification {
            ...PostEditedNotificationListItem_notification @alias(as: "postEdited")
          }
          ... on OperationalNotification {
            ...OperationalNotificationListItem_notification @alias(as: "operational")
          }
        }
      }
    }
  }
`;

const notificationListMarkReadMutation = graphql`
  mutation NotificationListMarkReadMutation($ids: [ID!]!) {
    markNotificationRead(input: { ids: $ids }) {
      notifications {
        id
        readAt
      }
      recipientProfiles {
        id
        unreadNotificationCount
      }
    }
  }
`;

export function NotificationList({ active = true, profile }: NotificationListProps) {
  const theme = useTheme();
  const scrollRef = useRef<ScrollView>(null);
  const shellChrome = useShellChrome();
  const scrollToTop = useCallback(() => {
    scrollRef.current?.scrollTo({ animated: true, y: 0 });
  }, []);
  useEffect(() => {
    if (Platform.OS === 'web' || !shellChrome?.registerTabReselection) {
      return;
    }

    return shellChrome.registerTabReselection('notifications', scrollToTop);
  }, [scrollToTop, shellChrome]);
  const pagination = usePaginationFragment<
    NotificationListNextPageQuery,
    NotificationList_profile$key
  >(notificationListFragment, profile);
  const { getCurrentTarget, publishUnreadIds } = useNotificationReadAll();
  const { showToast } = useToast();
  const environmentGenerationRef = useRelayEnvironmentGeneration();
  const [commitMarkRead, isMarkReadInFlight] = useMutation<NotificationListMarkReadMutation>(
    notificationListMarkReadMutation,
  );
  const [refreshing, startTransition] = useTransition();
  const notificationConnection = pagination.data.notifications;
  const edges = notificationConnection?.edges;
  const visibleEdges = edges ?? [];
  const { endRef, loadError, loadNextPage, nativeScrollProps, resetError } = useAutomaticPagination(
    {
      hasNext: notificationConnection != null && pagination.hasNext,
      isLoadingNext: notificationConnection != null && pagination.isLoadingNext,
      itemCount: visibleEdges.length,
      loadNext: pagination.loadNext,
      pageSize: 20,
      webScrollTarget: 'container',
    },
  );

  useEffect(() => {
    if (!active) {
      return;
    }
    return publishUnreadIds(
      edges?.flatMap(({ node }) => (node.readAt === null ? [node.id] : [])) ?? [],
    );
  }, [active, edges, publishUnreadIds]);
  const notifications = visibleEdges.flatMap(({ node }) => {
    if (node.__typename === 'FollowNotification' && node.follow) {
      return <NotificationListItem key={node.id} notification={node.follow} />;
    }
    if (node.__typename === 'FollowRequestNotification' && node.followRequest) {
      return <FollowRequestNotificationListItem key={node.id} notification={node.followRequest} />;
    }
    if (node.__typename === 'MentionNotification' && node.mention) {
      return <MentionNotificationListItem key={node.id} notification={node.mention} />;
    }
    if (node.__typename === 'ReactionNotification' && node.reaction) {
      return <ReactionNotificationListItem key={node.id} notification={node.reaction} />;
    }
    if (node.__typename === 'ReplyNotification' && node.reply) {
      return <ReplyNotificationListItem key={node.id} notification={node.reply} />;
    }
    if (node.__typename === 'RepostNotification' && node.repost) {
      return <RepostNotificationListItem key={node.id} notification={node.repost} />;
    }
    if (node.__typename === 'QuoteNotification' && node.quote) {
      return <QuoteNotificationListItem key={node.id} notification={node.quote} />;
    }
    if (node.__typename === 'PostEditedNotification' && node.postEdited) {
      return <PostEditedNotificationListItem key={node.id} notification={node.postEdited} />;
    }
    if (node.__typename === 'OperationalNotification' && node.operational) {
      return <OperationalNotificationListItem key={node.id} notification={node.operational} />;
    }
    return [];
  });

  const refresh = () => {
    if (refreshing || isMarkReadInFlight) {
      return;
    }

    const unreadIds = getCurrentTarget();
    if (unreadIds === null) {
      return;
    }
    const refetch = () => {
      startTransition(() => {
        pagination.refetch(
          { count: 20 },
          {
            fetchPolicy: 'network-only',
            onComplete: (error) => {
              if (!error) {
                resetError();
              }
            },
          },
        );
      });
    };
    const handleReadFailure = () => {
      showToast('알림을 읽지 못했어요.', {
        action: { label: '다시 시도', onPress: refresh },
        tone: 'danger',
      });
    };

    if (!unreadIds.length) {
      refetch();
      return;
    }

    const requestGeneration = environmentGenerationRef?.current;
    commitMarkRead({
      onCompleted: (response) => {
        if (response.markNotificationRead == null) {
          handleReadFailure();
          return;
        }
        if (
          environmentGenerationRef?.current === requestGeneration &&
          response.markNotificationRead.notifications?.some(
            (notification) => notification.readAt != null,
          )
        ) {
          trackAnalytics('notifications_read', { scope: 'all' });
        }
        refetch();
      },
      onError: handleReadFailure,
      variables: { ids: [...unreadIds] },
    });
  };

  return (
    <PostActionAuthenticationProvider>
      <PostComposerCoordinatorProvider
        key={pagination.data.id}
        owner="list"
        profile={pagination.data}
      >
        <PostMediaViewerHostProvider>
          <ScrollView
            {...nativeScrollProps}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.root}
            ref={scrollRef}
            refreshControl={
              Platform.OS === 'web' ? undefined : (
                <RefreshControl
                  onRefresh={refresh}
                  refreshing={refreshing || isMarkReadInFlight}
                  tintColor={theme.text}
                />
              )
            }
          >
            {notifications.length ? (
              notifications
            ) : (
              <StateView
                description="새로운 계정 공지나 팔로우, 팔로우 요청, 답글, 인용, 반응 또는 재게시 알림이 생기면 여기에 표시돼요."
                style={styles.state}
                title="아직 알림이 없어요"
              />
            )}
            <PaginationSurface
              endRef={endRef}
              error={loadError}
              errorMessage="알림을 더 불러오지 못했어요"
              hasNext={notificationConnection != null && pagination.hasNext}
              isLoading={notificationConnection != null && pagination.isLoadingNext}
              loadingLabel="알림을 더 불러오는 중"
              onRetry={loadNextPage}
              style={styles.pagination}
            />
          </ScrollView>
        </PostMediaViewerHostProvider>
      </PostComposerCoordinatorProvider>
    </PostActionAuthenticationProvider>
  );
}

export function NotificationListState({
  onRetry,
  state,
}: {
  onRetry?: () => void;
  state: 'error' | 'loading' | 'profileRequired';
}) {
  return (
    <ScrollView contentContainerStyle={styles.root}>
      {state === 'loading' ? (
        <>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {[0, 1, 2].map((item) => (
              <View key={item}>
                <View style={styles.skeletonItem}>
                  <Skeleton circular height={48} width={48} />
                  <View style={styles.skeletonContent}>
                    <View style={styles.skeletonAvatarRow}>
                      <Skeleton circular height={28} width={28} />
                      <Skeleton height={12} width={48} />
                    </View>
                    <View style={styles.skeletonCopy}>
                      <Skeleton height={12} width="80%" />
                    </View>
                  </View>
                </View>
                <Separator tone="default" />
              </View>
            ))}
          </View>
          <VisuallyHidden accessibilityLiveRegion="polite">
            알림을 불러오는 중입니다.
          </VisuallyHidden>
        </>
      ) : state === 'error' ? (
        <StateView
          actionLabel={onRetry ? '다시 시도' : undefined}
          alert
          description="잠시 후 다시 시도해주세요."
          onAction={onRetry}
          style={styles.state}
          title="알림을 불러오지 못했어요"
        />
      ) : (
        <StateView
          description="알림을 보려면 사용할 프로필을 먼저 선택해주세요."
          style={styles.state}
          title="프로필이 필요해요"
        />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flexGrow: 1, paddingBottom: spacing.xxxl },
  state: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xxxl,
  },
  pagination: { alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  skeletonItem: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
  },
  skeletonAvatarRow: {
    alignItems: 'center',
    flexDirection: 'row',
    height: 28,
    justifyContent: 'space-between',
  },
  skeletonContent: { flex: 1, gap: spacing.sm, minWidth: 0 },
  skeletonCopy: { flex: 1, gap: spacing.sm, minWidth: 0 },
});
