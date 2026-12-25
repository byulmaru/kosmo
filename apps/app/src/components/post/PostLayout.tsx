import { useCallback, useEffect, useRef, useState } from 'react';
import { PixelRatio, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { graphql, useFragment } from 'react-relay';
import { ProfileNameBlock } from '@/components/profile/ProfileNameBlock';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { Avatar } from '@/components/ui/Avatar';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { formatPostDate, formatPostEditedDate } from '@/lib/date';
import { spacing, typography } from '@/theme/tokens';
import { usePostActionAuthentication } from './PostActionAuthentication';
import { PostActionSurface } from './PostActionSurface';
import { PostBody } from './PostBody';
import { usePostComposerBinding } from './PostComposerCoordinator';
import { PostContentPrivacyBoundary } from './PostContentPrivacyBoundary';
import { PostDetailCoachmark } from './PostDetailCoachmark';
import { usePostMediaViewerHost } from './PostMediaViewerContext';
import { getPostReplyActionCount } from './postReplyCount';
import { PostSourcePreview } from './PostSourcePresentationView';
import { ReplyComposerSurface } from './ReplyComposerSurface';
import { getReplyProcessingState } from './replySurface';
import type { LayoutChangeEvent } from 'react-native';
import type { CoachmarkController_account$key } from '@/components/coachmark/CoachmarkController';
import type { PostLayout_post$key } from './__generated__/PostLayout_post.graphql';
import type { PostActionBarProps } from './PostActionBar';
import type { PostContentWarningPresentation } from './PostContentRenderer';
import type { PostDetailCoachmarkTargets } from './PostDetailCoachmarkSteps';
import type { PostMediaOpenHandler } from './PostMediaImage';

const PostLayoutFragment = graphql`
  fragment PostLayout_post on Post {
    id
    createdAt
    lastEditedAt
    visibility
    replyCount
    reactionCounts {
      count
    }
    content {
      id
      bodyText
      media {
        id
        altText
        url
      }
      contentWarning
    }
    profile {
      avatar {
        id
        url
      }
      id
      relativeHandle
      displayName
      ...ProfileNameBlock_profile
    }
    replyParent {
      id
    }
    ...ReplyComposerSurface_parent @alias(as: "replySurface")
    ...PostActionSurface_post @alias(as: "actionSurface")
    repostSource {
      ...PostSourcePreview_source
      ...PostActionSurface_post @alias(as: "actionSurface")
    }
    ...PostBody_post
  }
`;

const visibilityLabels: Record<string, string> = {
  PUBLIC: '전체 공개',
  UNLISTED: '조용히 공개',
  FOLLOWERS: '팔로워 공개',
  DIRECT: '언급한 프로필만',
};

export function PostLayout({
  coachmarkAccount,
  contentWarningPresentation = 'default',
  mediaPresentation = 'default',
  onActionBarBackgroundPress,
  onDeleted,
  onReplyPress,
  post: postKey,
  presentation = 'default',
  replyAvailable,
  replySurfacePostId,
}: {
  contentWarningPresentation?: PostContentWarningPresentation;
  coachmarkAccount?: CoachmarkController_account$key | null;
  mediaPresentation?: 'default' | 'hidden';
  onActionBarBackgroundPress?: () => void;
  onDeleted?: () => void;
  onReplyPress?: () => void;
  post: PostLayout_post$key;
  presentation?: 'compact' | 'default';
  replyAvailable?: boolean;
  replySurfacePostId?: string;
}) {
  const post = useFragment(PostLayoutFragment, postKey);
  const [bodyExpanded, setBodyExpanded] = useState(false);
  const bodyMeasurementKey = JSON.stringify([post.content?.id, post.content?.bodyText]);
  const currentBodyMeasurementKey = useRef(bodyMeasurementKey);
  currentBodyMeasurementKey.current = bodyMeasurementKey;
  const [bodyMeasurement, setBodyMeasurement] = useState({ key: '', overflow: false });
  const bodyHasOverflow = bodyMeasurement.key === bodyMeasurementKey && bodyMeasurement.overflow;
  const lastContentRevision = useRef<string | null>(post.content?.id ?? null);
  const compact = presentation === 'compact';
  const bodyVisible = contentWarningPresentation === 'revealed' || !post.content?.contentWarning;
  useEffect(() => {
    const contentRevision = post.content?.id;
    if (
      contentRevision &&
      lastContentRevision.current &&
      contentRevision !== lastContentRevision.current
    ) {
      setBodyExpanded(false);
    }
    if (contentRevision) {
      lastContentRevision.current = contentRevision;
    }
  }, [post.content?.id]);
  const openViewer = usePostMediaViewerHost();
  const composerPostId = replySurfacePostId ?? post.id;
  const replyBinding = usePostComposerBinding(composerPostId);
  const replyAuthentication = usePostActionAuthentication(replyAvailable ?? Boolean(post.content));
  const [coachmarkReadyState, setCoachmarkReadyState] = useState({
    postId: post.id,
    ready: false,
  });
  const replyTriggerRef = useRef<View>(null);
  const bookmarkCoachmarkRef = useRef<View>(null);
  const reactionCoachmarkRef = useRef<View>(null);
  const reactionSummaryCoachmarkRef = useRef<View>(null);
  const repostCoachmarkRef = useRef<View>(null);
  const coachmarkTargets: PostDetailCoachmarkTargets = {
    bookmark: bookmarkCoachmarkRef,
    reaction: reactionCoachmarkRef,
    reactionSummary: reactionSummaryCoachmarkRef,
    repost: repostCoachmarkRef,
    reply:
      replyBinding &&
      (replyAuthentication.execution.kind === 'resolution-required' ||
        (replyAuthentication.execution.kind === 'enabled' && Boolean(replyBinding.profile)))
        ? replyTriggerRef
        : null,
  };
  const coachmarkReady = coachmarkReadyState.postId === post.id && coachmarkReadyState.ready;
  const coachmarkSummaryAvailable = post.reactionCounts?.some(({ count }) => count > 0) ?? false;
  const markCoachmarkReady = useCallback(() => {
    setCoachmarkReadyState((current) =>
      current.postId === post.id && current.ready ? current : { postId: post.id, ready: true },
    );
  }, [post.id]);
  const profileHref = `/${post.profile.relativeHandle}` as const;
  const source = post.repostSource;
  const pureRepost = !post.content && !post.replyParent && post.repostSource;
  const socialActionTarget = pureRepost ? post.repostSource?.actionSurface : post.actionSurface;
  const handleReplyPress = useCallback(() => {
    if (replyAuthentication.execution.kind === 'resolution-required') {
      replyAuthentication.resolve(replyAuthentication.execution.reason);
    } else if (replyAuthentication.execution.kind === 'enabled') {
      (onReplyPress ?? replyBinding?.onPress)?.();
    }
  }, [onReplyPress, replyAuthentication, replyBinding]);
  const handleDeleted = useCallback(() => onDeleted?.(), [onDeleted]);
  const handleMediaOpen = useCallback<PostMediaOpenHandler>(
    (selectedIndex, originControl) => {
      openViewer({
        mediaOwnerPostId: post.id,
        onDeleted: handleDeleted,
        originControl,
        selectedIndex,
        surfacePostId: post.id,
      });
    },
    [handleDeleted, openViewer, post.id],
  );
  const handleBodyLayout = useCallback(
    (event: LayoutChangeEvent) => {
      if (currentBodyMeasurementKey.current !== bodyMeasurementKey) {
        return;
      }
      setBodyMeasurement({
        key: bodyMeasurementKey,
        overflow:
          event.nativeEvent.layout.height >
          typography.md.lineHeight * PixelRatio.getFontScale() * 3 + 0.5,
      });
    },
    [bodyMeasurementKey],
  );
  const reply: PostActionBarProps['reply'] = replyBinding
    ? {
        accessibilityLabel: '답글',
        controlRef: replyTriggerRef,
        count: getPostReplyActionCount(Boolean(post.content), post.replyCount),
        expanded: replyAuthentication.execution.kind === 'enabled' && replyBinding.expanded,
        onPress: handleReplyPress,
        processing: getReplyProcessingState(
          replyAuthentication.execution,
          Boolean(replyBinding.profile),
        ),
      }
    : undefined;
  const body = (
    <PostBody
      contentWarningPresentation={contentWarningPresentation}
      mediaLayout={compact ? 'grid' : 'stacked'}
      mediaPresentation={mediaPresentation}
      numberOfLines={compact && !bodyExpanded ? 3 : undefined}
      onMediaOpen={mediaPresentation === 'hidden' ? undefined : handleMediaOpen}
      post={post}
      size={compact ? 'md' : 'lg'}
    />
  );
  return (
    <Surface style={[styles.root, compact ? styles.compactRoot : null]} tone="canvas">
      <View style={[styles.header, compact ? styles.compactHeader : null]}>
        <NavigationLink resetScroll href={profileHref} push={Platform.OS !== 'web'}>
          <PressableSurface
            aria-hidden
            accessibilityElementsHidden
            accessible={false}
            feedback="none"
            focusable={false}
            importantForAccessibility="no-hide-descendants"
            radius="full"
            tabIndex={-1}
          >
            <Avatar
              imageUri={post.profile.avatar?.url}
              label={post.profile.displayName || post.profile.relativeHandle}
              size={compact ? 40 : 48}
            />
          </PressableSurface>
        </NavigationLink>
        <View style={styles.headerContent}>
          <ProfileNameBlock href={profileHref} profile={post.profile} />
        </View>
        {!compact && coachmarkAccount !== undefined ? (
          <PostDetailCoachmark
            account={coachmarkAccount}
            ready={coachmarkReady}
            summaryAvailable={coachmarkSummaryAvailable}
            targets={coachmarkTargets}
          />
        ) : null}
      </View>
      <View style={[styles.body, compact ? styles.compactBody : null]}>
        {compact ? (
          <View style={styles.compactBodyRegion} testID="post-layout-body-region">
            {post.content?.bodyText && bodyVisible ? (
              <View
                {...(Platform.OS === 'web'
                  ? { 'aria-hidden': true }
                  : {
                      accessibilityElementsHidden: true,
                      importantForAccessibility: 'no-hide-descendants' as const,
                    })}
                style={styles.bodyMeasureBoundary}
                testID="post-layout-body-measure-container"
              >
                <PostContentPrivacyBoundary
                  style={styles.bodyMeasurePrivacyBoundary}
                  testID="post-layout-body-measure-privacy-boundary"
                >
                  <Text
                    key={bodyMeasurementKey}
                    accessible={false}
                    onLayout={handleBodyLayout}
                    testID="post-layout-body-measure"
                    variant="contentM"
                  >
                    {post.content.bodyText}
                  </Text>
                </PostContentPrivacyBoundary>
              </View>
            ) : null}
            {bodyExpanded ? (
              <ScrollView
                accessibilityLabel="펼친 원문"
                style={styles.bodyScroll}
                tabIndex={0}
                testID="post-layout-body-scroll"
              >
                {body}
              </ScrollView>
            ) : (
              <View style={styles.collapsedBody} testID="post-layout-collapsed-body">
                {body}
              </View>
            )}
            {bodyHasOverflow && bodyVisible && post.content?.bodyText ? (
              <PressableSurface
                accessibilityLabel={bodyExpanded ? '원문 접기' : '원문 더 보기'}
                accessibilityRole="button"
                accessibilityState={{ expanded: bodyExpanded }}
                aria-expanded={bodyExpanded}
                feedback="none"
                onPress={() => setBodyExpanded((value) => !value)}
                style={styles.moreButton}
              >
                <Text tone="secondary" variant="labelM">
                  {bodyExpanded ? '접기' : '더 보기'}
                </Text>
              </PressableSurface>
            ) : null}
          </View>
        ) : (
          body
        )}
        {!compact && source ? <PostSourcePreview source={source} style={styles.source} /> : null}
        {!compact ? (
          <Text style={styles.meta} tone="secondary" variant="copyS">
            {formatPostDate(post.createdAt)} ·{' '}
            {visibilityLabels[post.visibility] ?? post.visibility}
          </Text>
        ) : null}
        {!compact && post.lastEditedAt ? (
          <Text
            style={styles.meta}
            testID="post-layout-edited-meta"
            tone="secondary"
            variant="copyS"
          >
            {`마지막 수정 ${formatPostEditedDate(post.lastEditedAt)}`}
          </Text>
        ) : null}
        <View style={styles.engagement} testID="post-layout-engagement">
          <PostActionSurface
            actionBarDivided
            actionBarStyle={[
              styles.actionBarFrame,
              !compact && Platform.OS === 'web' ? styles.webActionBarFrame : null,
            ]}
            onActionBarBackgroundPress={onActionBarBackgroundPress}
            onDeleted={handleDeleted}
            coachmarkTargets={coachmarkAccount !== undefined ? coachmarkTargets : undefined}
            onCoachmarkSummaryReady={
              coachmarkAccount !== undefined ? markCoachmarkReady : undefined
            }
            reactionSummaryStyle={compact ? styles.compactReactionSummary : undefined}
            reply={reply}
            socialActionTarget={socialActionTarget!}
          />
        </View>
        {!compact &&
        replyBinding?.expanded &&
        replyAuthentication.execution.kind === 'enabled' &&
        replyBinding?.profile &&
        post.content &&
        post.replySurface ? (
          <ReplyComposerSurface
            ref={replyBinding.surfaceRef}
            onPostCreated={replyBinding.onPostCreated}
            onRequestClose={replyBinding.onRequestClose}
            open={replyBinding.expanded}
            parent={post.replySurface}
            profile={replyBinding.profile}
            triggerRef={replyTriggerRef}
          />
        ) : null}
      </View>
    </Surface>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.sm, minWidth: 0 },
  compactRoot: { flexShrink: 1, gap: spacing.xs, minHeight: 0 },
  header: { alignItems: 'flex-start', flexDirection: 'row', gap: spacing.md },
  compactHeader: { alignItems: 'center', gap: spacing.sm },
  headerContent: { flex: 1, minWidth: 0 },
  body: { minWidth: 0 },
  compactBody: { flexShrink: 1, minHeight: 0 },
  compactBodyRegion: { flexShrink: 1, minHeight: 0, position: 'relative' },
  bodyMeasureBoundary: {
    height: 0,
    left: 0,
    overflow: 'hidden',
    position: 'absolute',
    right: 0,
    top: 0,
  },
  bodyMeasurePrivacyBoundary: { minWidth: 0 },
  collapsedBody: { flexShrink: 1, minHeight: 0, overflow: 'hidden' },
  bodyScroll: { flexShrink: 1, minHeight: 0 },
  actionBarFrame: {
    paddingVertical: spacing.sm,
    width: '100%',
  },
  webActionBarFrame: { paddingVertical: spacing.md },
  engagement: { gap: spacing.xs, marginTop: spacing.sm, width: '100%' },
  compactReactionSummary: { display: 'none' },
  moreButton: {
    alignSelf: 'flex-start',
    flexShrink: 0,
    justifyContent: 'center',
    minHeight: 44,
  },
  meta: { marginTop: 6, textAlign: 'right' },
  source: { marginTop: spacing.sm },
});
