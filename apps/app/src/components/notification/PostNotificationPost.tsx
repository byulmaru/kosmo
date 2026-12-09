import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { graphql, useFragment } from 'react-relay';
import { PostActionSurface } from '@/components/post/PostActionSurface';
import { PostBody } from '@/components/post/PostBody';
import { PostComposerCoordinatorContext } from '@/components/post/PostComposerCoordinator';
import { usePostMediaViewerHost } from '@/components/post/PostMediaViewerContext';
import { usePostReplySurface } from '@/components/post/PostReplySurface';
import { PostSourcePreview } from '@/components/post/PostSourcePresentationView';
import { ProfileNameBlock } from '@/components/profile/ProfileNameBlock';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { Avatar } from '@/components/ui/Avatar';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Text } from '@/components/ui/Text';
import { TimestampText } from '@/components/ui/TimestampText';
import { VisuallyHidden } from '@/components/ui/VisuallyHidden';
import { formatTimelineTimestamp } from '@/lib/date';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing } from '@/theme/tokens';
import { notificationKindPresentations } from './notificationKindPresentation';
import { NotificationKindIcon, NotificationRowTarget } from './NotificationLinkTarget';
import type { PostMediaOpenHandler } from '@/components/post/PostMediaImage';
import type { PostNotificationPost_post$key } from './__generated__/PostNotificationPost_post.graphql';

const PostNotificationPostFragment = graphql`
  fragment PostNotificationPost_post on Post {
    id
    createdAt
    content {
      id
    }
    profile {
      avatar {
        url
      }
      relativeHandle
      displayName
      ...ProfileNameBlock_profile
    }
    ...PostBody_post
    ...PostActionSurface_post @alias(as: "actionSurface")
    ...PostReplySurface_post
    repostSource {
      ...PostSourcePreview_source
    }
  }
`;

type PostNotificationKind = 'mention' | 'postEdited' | 'quote' | 'reply';

/** Shared Post composition for recipient-relative Mention, Reply, and Quote notifications. */
export function PostNotificationPost({
  kind,
  onActivate,
  post: postKey,
}: {
  kind: PostNotificationKind;
  onActivate?: () => void;
  post: PostNotificationPost_post$key;
}) {
  const post = useFragment(PostNotificationPostFragment, postKey);
  const theme = useTheme();
  const router = useRouter();
  const openViewer = usePostMediaViewerHost();
  const { reply, replySurface } = usePostReplySurface(post);
  const profileHref = `/${post.profile.relativeHandle}` as const;
  const detailHref = `/${post.profile.relativeHandle}/${post.id}` as const;
  const openDetail = useCallback(() => {
    onActivate?.();
    router.push(detailHref);
  }, [detailHref, onActivate, router]);
  const { Icon, label } = notificationKindPresentations[kind];
  const reason =
    kind === 'quote'
      ? '회원님의 게시글을 인용했습니다'
      : kind === 'postEdited'
        ? '게시글을 수정했습니다'
        : null;
  const onMediaOpen = useCallback<PostMediaOpenHandler>(
    (selectedIndex, originControl) => {
      onActivate?.();
      openViewer({
        mediaOwnerPostId: post.id,
        originControl,
        selectedIndex,
        surfacePostId: post.id,
      });
    },
    [onActivate, openViewer, post.id],
  );

  if (!post.content) {
    return null;
  }

  return (
    <>
      <NotificationRowTarget
        onPress={openDetail}
        style={styles.rowTarget}
        testID={`${kind}-notification-row-target`}
      >
        <View role="article" style={styles.root} testID={`${kind}-notification-post`}>
          <VisuallyHidden>{label}</VisuallyHidden>
          <NotificationKindIcon testID={`${kind}-notification-kind`}>
            <Icon color={theme.foregroundSecondary} size={32} />
          </NotificationKindIcon>
          <View style={styles.content}>
            <View style={styles.header}>
              <NavigationLink href={profileHref}>
                <PressableSurface
                  accessibilityRole="link"
                  feedback="none"
                  focusIndicator="inset"
                  onPress={onActivate}
                  style={styles.author}
                  testID="notification-post-author"
                >
                  <View
                    aria-hidden
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    style={styles.authorAvatar}
                    testID="notification-post-avatar"
                  >
                    <Avatar
                      imageUri={post.profile.avatar?.url}
                      label={post.profile.displayName || post.profile.relativeHandle}
                      size={24}
                    />
                  </View>
                  <ProfileNameBlock profile={post.profile} variant="inline" />
                </PressableSurface>
              </NavigationLink>
              <NavigationLink href={detailHref}>
                <PressableSurface
                  accessibilityRole="link"
                  feedback="none"
                  focusIndicator="inset"
                  onPress={onActivate}
                  radius={8}
                  style={styles.timeLink}
                >
                  <TimestampText style={styles.time}>
                    {formatTimelineTimestamp(post.createdAt)}
                  </TimestampText>
                </PressableSurface>
              </NavigationLink>
            </View>
            {reason ? (
              <Text tone="secondary" variant="copyM" testID="notification-reason">
                {reason}
              </Text>
            ) : null}
            <View style={styles.bodyLink}>
              <PostBody onBodyPress={openDetail} onMediaOpen={onMediaOpen} post={post} />
            </View>
            {post.repostSource ? <PostSourcePreview source={post.repostSource} /> : null}
            <PostComposerCoordinatorContext.Provider value={undefined}>
              <PostActionSurface
                actionBarStyle={styles.actionBar}
                onReactionSummaryBackgroundPress={openDetail}
                reactionSummaryStyle={styles.reactionSummary}
                reply={reply}
                socialActionTarget={post.actionSurface!}
              />
            </PostComposerCoordinatorContext.Provider>
          </View>
        </View>
      </NotificationRowTarget>
      {replySurface}
    </>
  );
}

const styles = StyleSheet.create({
  rowTarget: { minWidth: 0 },
  root: {
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    minWidth: 0,
  },
  content: { flex: 1, gap: spacing.xs, minWidth: 0 },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  author: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 24,
    overflow: 'hidden',
  },
  authorAvatar: { flexShrink: 0, height: 24, width: 24 },
  timeLink: {
    alignItems: 'flex-end',
    flexShrink: 0,
    justifyContent: 'center',
    minHeight: 24,
    minWidth: 24,
  },
  time: { textAlign: 'right' },
  bodyLink: { minWidth: 0 },
  actionBar: { paddingTop: spacing.xs },
  reactionSummary: { marginTop: spacing.xs },
});
