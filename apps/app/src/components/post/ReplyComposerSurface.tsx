import { useRouter } from 'expo-router';
import { forwardRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { graphql, useFragment } from 'react-relay';
import { getDataIDsFromFragment, getFragment } from 'relay-runtime';
import { ProfileNameBlock } from '@/components/profile/ProfileNameBlock';
import { Avatar } from '@/components/ui/Avatar';
import { formatTimelineTimestamp } from '@/lib/date';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamilies, spacing, typography } from '@/theme/tokens';
import { ComposerSurfaceShell } from './ComposerSurfaceShell';
import { PostBody } from './PostBody';
import { PostComposerController } from './PostComposerController';
import { PostSourcePreview } from './PostSourcePresentationView';
import { PostThreadConnector } from './PostThreadConnector';
import type { Href } from 'expo-router';
import type { RefObject } from 'react';
import type { View as NativeView } from 'react-native';
import type { ReplyComposerSurface_parent$key } from './__generated__/ReplyComposerSurface_parent.graphql';
import type { ReplyComposerSurface_profile$key } from './__generated__/ReplyComposerSurface_profile.graphql';
import type { ComposerSurfaceControls, ComposerSurfaceHandle } from './ComposerSurfaceShell';
import type { PostComposerCreatedPost } from './PostComposerController';

const ReplyComposerSurfaceParentFragment = graphql`
  fragment ReplyComposerSurface_parent on Post {
    ...PostSourcePreview_source
    id
    visibility
    createdAt
    content {
      bodyText
      contentWarning
      mentionedProfiles {
        id
        relativeHandle
      }
    }
    profile {
      id
      displayName
      relativeHandle
      avatar {
        id
        url
      }
      ...ProfileNameBlock_profile
    }
    repostSource {
      ...PostSourcePreview_source
    }
    ...PostBody_post
  }
`;

export const ReplyComposerSurfaceProfileFragment = graphql`
  fragment ReplyComposerSurface_profile on Profile {
    id
    relativeHandle
    ...PostComposer_profile @alias(as: "composer")
  }
`;

const ReplyComposerSurfaceParentFragmentNode = getFragment(ReplyComposerSurfaceParentFragment);
const ReplyComposerSurfaceProfileFragmentNode = getFragment(ReplyComposerSurfaceProfileFragment);

type ReplyComposerSurfaceProps = {
  mode?: 'quote' | 'reply';
  onPostCreated?: (post: PostComposerCreatedPost) => void;
  onRequestClose: (willContinue?: boolean) => void;
  open: boolean;
  parent: ReplyComposerSurface_parent$key;
  profile: ReplyComposerSurface_profile$key;
  triggerRef?: RefObject<NativeView | null>;
};

export type ReplyComposerSurfaceHandle = ComposerSurfaceHandle;

export const ReplyComposerSurface = forwardRef<
  ReplyComposerSurfaceHandle,
  ReplyComposerSurfaceProps
>(function ReplyComposerSurface(
  { mode = 'reply', onPostCreated, onRequestClose, open, parent, profile, triggerRef },
  ref,
) {
  const quoteMode = mode === 'quote';
  const composerName = quoteMode ? '인용 게시글' : '답글';
  const identity = `${String(getDataIDsFromFragment(ReplyComposerSurfaceParentFragmentNode, parent))}:${String(
    getDataIDsFromFragment(ReplyComposerSurfaceProfileFragmentNode, profile),
  )}:${mode}:${open ? 'open' : 'closed'}`;

  return (
    <ComposerSurfaceShell
      backdropTestID="reply-composer-backdrop"
      dialogLabel={`${composerName} 쓰기`}
      dialogTestID={`${quoteMode ? 'quote' : 'reply'}-composer-dialog-surface`}
      discardDescription="작성 중인 내용은 저장되지 않습니다."
      discardTitle={`${composerName} 작성을 취소할까요?`}
      identity={identity}
      onRequestClose={onRequestClose}
      open={open}
      ref={ref}
      title="글쓰기"
      triggerRef={triggerRef}
    >
      {(controls) => (
        <ReplyComposerBody
          controls={controls}
          mode={mode}
          onPostCreated={onPostCreated}
          parent={parent}
          profile={profile}
        />
      )}
    </ComposerSurfaceShell>
  );
});

type ReplyComposerBodyProps = {
  controls: ComposerSurfaceControls;
  mode: 'quote' | 'reply';
  onPostCreated?: (post: PostComposerCreatedPost) => void;
  parent: ReplyComposerSurface_parent$key;
  profile: ReplyComposerSurface_profile$key;
};

function ReplyComposerBody({
  controls,
  mode,
  onPostCreated,
  parent: parentKey,
  profile: profileKey,
}: ReplyComposerBodyProps) {
  const theme = useTheme();
  const router = useRouter();
  const parent = useFragment(ReplyComposerSurfaceParentFragment, parentKey);
  const profile = useFragment(ReplyComposerSurfaceProfileFragment, profileKey);
  const quoteMode = mode === 'quote';
  const composerName = quoteMode ? '인용 게시글' : '답글';
  const { presentation } = controls;
  const initialBodyText = quoteMode
    ? undefined
    : [
        ...new Map(
          [parent.profile, ...(parent.content?.mentionedProfiles ?? [])]
            .filter(({ id }) => id !== profile.id)
            .map(({ id, relativeHandle }) => [id, relativeHandle] as const),
        ).values(),
      ]
        .map((relativeHandle) => `${relativeHandle} `)
        .join('');

  const handlePostCreated = (post: PostComposerCreatedPost) => {
    controls.handlePostCreated(post, (createdPost) => {
      controls.close();
      controls.showToast(`${composerName}을 게시했어요`, {
        action: {
          label: '보기',
          onPress: () => router.push(`/${profile.relativeHandle}/${createdPost.id}` as Href),
        },
        tone: 'success',
      });
      requestAnimationFrame(() => onPostCreated?.(createdPost));
    });
  };

  const handlePostRequestAccepted = () => {
    controls.close();
    controls.showToast('게시 요청을 접수했어요', { tone: 'success' });
  };

  return (
    <PostComposerController
      beforeEditor={
        quoteMode ? undefined : (
          <View
            style={[styles.parent, presentation === 'modal' ? styles.modalParent : null]}
            testID="reply-parent"
          >
            <View style={styles.parentAvatarColumn}>
              <Avatar
                imageUri={parent.profile.avatar?.url}
                label={parent.profile.displayName || parent.profile.relativeHandle}
                size={40}
              />
              <PostThreadConnector
                style={[
                  styles.parentConnector,
                  presentation === 'modal' ? styles.modalParentConnector : null,
                  presentation === 'fullscreen' ? styles.fullscreenParentConnector : null,
                ]}
                testID="reply-parent-thread-connector"
              />
            </View>
            <View style={styles.parentContent}>
              <View style={styles.parentIdentity}>
                <ProfileNameBlock profile={parent.profile} />
                <Text style={[styles.timestamp, { color: theme.foregroundSecondary }]}>
                  {formatTimelineTimestamp(parent.createdAt)}
                </Text>
              </View>
              <PostBody interactive={false} post={parent} />
              {parent.repostSource ? (
                <PostSourcePreview
                  interactive={false}
                  source={parent.repostSource}
                  style={styles.source}
                />
              ) : null}
            </View>
          </View>
        )
      }
      replyContext={
        quoteMode ? undefined : (
          <Text style={[styles.replyContext, { color: theme.textSecondary }]}>
            {parent.profile.relativeHandle}님에게 답글
          </Text>
        )
      }
      contextGuard={controls.contextGuard}
      editorRef={controls.editorRef}
      focusOnMount
      onRequestClose={() => controls.requestClose()}
      initialBodyText={initialBodyText}
      initialContentWarning={quoteMode ? undefined : parent.content?.contentWarning}
      presentation={presentation === 'fullscreen' ? 'mobile' : 'overlay'}
      onPostCreated={handlePostCreated}
      onPostRequestAccepted={handlePostRequestAccepted}
      onSubmittingChange={controls.setSubmitting}
      profile={profile.composer}
      registerNativeBackHandler={controls.registerNativeBackHandler}
      renderSurface={controls.renderSurface}
      {...(quoteMode
        ? { repostSourceId: parent.id }
        : { replyParentId: parent.id, replyParentVisibility: parent.visibility })}
    >
      {quoteMode ? (
        <PostSourcePreview interactive={false} source={parent} style={styles.quoteSource} />
      ) : null}
    </PostComposerController>
  );
}

const styles = StyleSheet.create({
  parent: {
    alignItems: 'stretch',
    flexDirection: 'row',
    gap: spacing.md,
    paddingBottom: spacing.lg,
  },
  modalParent: { zIndex: 1 },
  parentAvatarColumn: { position: 'relative', width: 40 },
  parentConnector: {
    bottom: -spacing.md,
    left: '50%',
    top: 40 + spacing.xs,
    transform: [{ translateX: -1 }],
  },
  modalParentConnector: { bottom: -(spacing.md + spacing.xxl - spacing.xs) },
  fullscreenParentConnector: { bottom: -spacing.lg },
  parentContent: { flex: 1, gap: spacing.md, minWidth: 0 },
  parentIdentity: { flex: 1, minWidth: 0 },
  timestamp: { fontFamily: fontFamilies.ui, marginTop: spacing.xs, ...typography.xsm },
  quoteSource: { marginBottom: spacing.sm },
  replyContext: { fontFamily: fontFamilies.ui, ...typography.sm },
  source: { marginTop: spacing.sm },
});
