import { Link, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { graphql, useFragment } from 'react-relay';
import { ProfileNameBlock } from '@/components/profile/ProfileNameBlock';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { Avatar } from '@/components/ui/Avatar';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Surface } from '@/components/ui/Surface';
import { TimestampText } from '@/components/ui/TimestampText';
import { formatTimelineTimestamp } from '@/lib/date';
import { spacing, textStyles } from '@/theme/tokens';
import { PostContentRenderer } from './PostContentRenderer';
import { PostDetailBackground } from './PostDetailBackground';
import { PostEditedMarker, withPostEditedLabel } from './PostEditedMarker';
import { PostVisibilityIcon } from './PostVisibilityIcon';
import type { Href } from 'expo-router';
import type { ReactNode } from 'react';
import type { StyleProp } from 'react-native';
import type { ProfileNameBlock_profile$key } from '@/components/profile/__generated__/ProfileNameBlock_profile.graphql';
import type { PressableSurfaceProps } from '@/components/ui/PressableSurface';
import type { LayoutStyle } from '@/theme/layoutStyle';
import type { PostContentMention_profile$key } from './__generated__/PostContentMention_profile.graphql';
import type { PostSourcePresentationView_post$key } from './__generated__/PostSourcePresentationView_post.graphql';
import type { PostSourcePreview_source$key } from './__generated__/PostSourcePreview_source.graphql';
import type { PostLinkPreviewData } from './PostLinkPreview';
import type { PostMediaItem, PostMediaOpenHandler } from './PostMediaImage';

type AuthorProfile = ProfileNameBlock_profile$key & {
  readonly avatar:
    | {
        readonly id: string;
        readonly url: string | null | undefined;
      }
    | null
    | undefined;
  readonly displayName: string | null | undefined;
  readonly relativeHandle: string;
};

type MentionedProfile = PostContentMention_profile$key & {
  readonly id: string;
};

type PresentationContent = {
  readonly bodyText: string;
  readonly contentWarning: string | null | undefined;
  readonly document: unknown;
  readonly linkPreview: PostLinkPreviewData | null | undefined;
  readonly media:
    | ReadonlyArray<{
        readonly aiProhibitFilterApplied: boolean | null | undefined;
        readonly altText: string | null | undefined;
        readonly id: string;
        readonly url: string | null | undefined;
      }>
    | null
    | undefined;
  readonly mentionedProfiles: ReadonlyArray<MentionedProfile>;
};

const PostSourcePreviewFragment = graphql`
  fragment PostSourcePreview_source on Post {
    id
    createdAt
    content {
      bodyText
      contentWarning
      document
      linkPreview {
        description
        imageHeight
        imageUrl
        imageWidth
        title
        url
      }
      mentionedProfiles {
        id
        ...PostContentMention_profile
      }
      media {
        id
        altText
        aiProhibitFilterApplied
        url
      }
    }
    profile {
      avatar {
        id
        url
      }
      displayName
      relativeHandle
      ...ProfileNameBlock_profile
    }
  }
`;

const PostSourcePresentationViewFragment = graphql`
  fragment PostSourcePresentationView_post on Post {
    id
    createdAt
    lastEditedAt
    visibility
    content {
      bodyText
      contentWarning
      document
      linkPreview {
        description
        imageHeight
        imageUrl
        imageWidth
        title
        url
      }
      mentionedProfiles {
        id
        ...PostContentMention_profile
      }
      media {
        id
        altText
        aiProhibitFilterApplied
        url
      }
    }
    profile {
      avatar {
        id
        url
      }
      displayName
      relativeHandle
      ...ProfileNameBlock_profile
    }
    repostSource {
      ...PostSourcePreview_source
    }
  }
`;

type PresentationKind = 'invalid' | 'ordinary' | 'quote';

function presentationKind(post: {
  readonly content: PresentationContent | null | undefined;
  readonly repostSource: PostSourcePreview_source$key | null | undefined;
}): PresentationKind {
  if (!post.repostSource) {
    return post.content ? 'ordinary' : 'invalid';
  }
  return post.content ? 'quote' : 'invalid';
}

export function PostSourcePresentationView({
  authorTopInset = 0,
  onBackgroundPress,
  onMediaOpen,
  post: postKey,
  showPostAvatar = true,
  sourcePreviewStyle,
}: {
  authorTopInset?: number;
  onBackgroundPress?: () => void;
  onMediaOpen?: PostMediaOpenHandler;
  post: PostSourcePresentationView_post$key;
  showPostAvatar?: boolean;
  sourcePreviewStyle?: StyleProp<LayoutStyle>;
}): ReactNode {
  const router = useRouter();
  const post = useFragment(PostSourcePresentationViewFragment, postKey);
  const kind = presentationKind(post);

  const postProfileHref = `/${post.profile.relativeHandle}` as Href;
  const postDetailHref = `/${post.profile.relativeHandle}/${post.id}` as Href;
  const openPost = useCallback(() => router.push(postDetailHref), [postDetailHref, router]);
  const postDetailLabel = `${post.profile.displayName ?? post.profile.relativeHandle}의 게시글 보기`;
  if (kind === 'invalid') {
    return null;
  }
  const postHeader = (
    <PostDetailBackground onBackgroundPress={openPost} style={styles.authorHeader}>
      <View pointerEvents="box-none" style={styles.authorSlot}>
        <PresentationLink
          accessibilityLabel={`${post.profile.displayName ?? post.profile.relativeHandle} 프로필 보기`}
          href={postProfileHref}
          resetScroll
          style={{ paddingTop: authorTopInset }}
        >
          <Author profile={post.profile} showAvatar={showPostAvatar} />
        </PresentationLink>
      </View>
      <View pointerEvents="box-none" style={[styles.timeMetadata, { paddingTop: authorTopInset }]}>
        <PresentationLink
          accessibilityLabel={
            post.lastEditedAt ? withPostEditedLabel(postDetailLabel) : postDetailLabel
          }
          href={postDetailHref}
          radius={8}
          style={styles.timestampLink}
        >
          <TimestampText testID="post-timestamp">
            {formatTimelineTimestamp(post.createdAt)}
            {post.lastEditedAt ? <PostEditedMarker /> : null}
          </TimestampText>
        </PresentationLink>
        <View pointerEvents="none" style={styles.visibilityIconAlignment}>
          <PostVisibilityIcon visibility={post.visibility} />
        </View>
      </View>
    </PostDetailBackground>
  );

  if (kind === 'ordinary') {
    if (!post.content) {
      return null;
    }

    return (
      <View role="article" style={styles.root} testID="post-source-presentation">
        {postHeader}
        <PostBodyPressTarget
          content={post.content}
          href={postDetailHref}
          onMediaOpen={onMediaOpen}
          postId={post.id}
          testID="post-body"
        />
      </View>
    );
  }

  const source = post.repostSource;
  if (!source || !post.content) {
    return null;
  }

  return (
    <PostDetailBackground
      onBackgroundPress={onBackgroundPress}
      role="article"
      style={styles.root}
      testID="post-source-presentation"
    >
      {postHeader}
      <PostBodyPressTarget
        content={post.content}
        href={postDetailHref}
        onMediaOpen={onMediaOpen}
        postId={post.id}
        testID="post-body"
      />
      <PostSourcePreview source={source} style={sourcePreviewStyle} />
    </PostDetailBackground>
  );
}

export function PostSourcePreview({
  interactive = true,
  source: sourceKey,
  style,
}: {
  interactive?: boolean;
  source: PostSourcePreview_source$key;
  style?: StyleProp<LayoutStyle>;
}): ReactNode {
  const [pointerHovered, setPointerHovered] = useState(false);
  const router = useRouter();
  const source = useFragment(PostSourcePreviewFragment, sourceKey);
  const sourceProfileHref = `/${source.profile.relativeHandle}` as Href;
  const sourcePostHref = `/${source.profile.relativeHandle}/${source.id}` as Href;
  const previewStyle = [styles.preview, style];
  const authorTopInset = interactive ? spacing.md : 0;
  const openSource = useCallback(() => router.push(sourcePostHref), [router, sourcePostHref]);
  if (!interactive && pointerHovered) {
    setPointerHovered(false);
  }
  const content = (
    <>
      <PostDetailBackground
        onBackgroundPress={interactive ? openSource : undefined}
        style={[styles.authorHeader, { marginTop: -authorTopInset }]}
      >
        <View pointerEvents="box-none" style={styles.authorSlot}>
          {interactive ? (
            <PresentationLink
              accessibilityLabel={`${source.profile.displayName ?? source.profile.relativeHandle} 프로필 보기`}
              href={sourceProfileHref}
              resetScroll
              style={{ paddingTop: authorTopInset }}
            >
              <Author profile={source.profile} showAvatar />
            </PresentationLink>
          ) : (
            <Author profile={source.profile} showAvatar />
          )}
        </View>
        {interactive ? (
          <View pointerEvents="box-none" style={{ paddingTop: authorTopInset }}>
            <PresentationLink
              accessibilityLabel="원문 게시글 보기"
              href={sourcePostHref}
              radius={8}
              style={styles.timestampLink}
            >
              <TimestampText>{formatTimelineTimestamp(source.createdAt)}</TimestampText>
            </PresentationLink>
          </View>
        ) : (
          <View style={styles.timestampLink}>
            <TimestampText>{formatTimelineTimestamp(source.createdAt)}</TimestampText>
          </View>
        )}
      </PostDetailBackground>
      {source.content && interactive ? (
        <PostBodyPressTarget
          content={source.content}
          href={sourcePostHref}
          postId={source.id}
          style={styles.sourceBody}
          testID="source-post-body"
        />
      ) : source.content ? (
        <View style={styles.sourceBody} testID="source-post-body">
          <PostContentRenderer
            bodyText={source.content.bodyText}
            contentWarning={source.content.contentWarning}
            document={source.content.document}
            interactive={false}
            linkPreview={source.content.linkPreview}
            media={presentationMedia(source.content.media)}
            mentionedProfiles={source.content.mentionedProfiles}
            postId={source.id}
            size="md"
          />
        </View>
      ) : null}
    </>
  );

  if (!interactive || Platform.OS !== 'web') {
    return (
      <Surface border="default" radius={16} style={previewStyle} testID="source-post-preview">
        {content}
      </Surface>
    );
  }

  // RNW suppresses an ancestor Pressable's hovered state under a nested Pressable.
  return (
    <PressableSurface
      accessible={false}
      background={pointerHovered ? 'hover' : undefined}
      border="default"
      feedback="none"
      focusable={false}
      onPointerEnter={(event) => {
        if (event.nativeEvent.pointerType !== 'touch') {
          setPointerHovered(true);
        }
      }}
      onPointerLeave={(event) => {
        if (event.nativeEvent.pointerType !== 'touch') {
          setPointerHovered(false);
        }
      }}
      radius={16}
      style={[...previewStyle, { cursor: 'auto' }]}
      tabIndex={-1}
      testID="source-post-preview"
    >
      {content}
    </PressableSurface>
  );
}

function PresentationLink({
  accessibilityLabel,
  children,
  href,
  radius,
  resetScroll = false,
  style,
}: {
  accessibilityLabel: string;
  children: ReactNode;
  href: Href;
  radius?: PressableSurfaceProps['radius'];
  resetScroll?: boolean;
  style?: StyleProp<LayoutStyle>;
}) {
  // Link asChild(Slot)는 자식 style을 객체로 펼쳐 합치므로 배열을 넘기면 "0", "1" 키가 생겨 웹에서 깨진다.
  const trigger = (
    <PressableSurface
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="link"
      feedback="none"
      radius={radius}
      style={StyleSheet.flatten([styles.presentationLink, style])}
    >
      {children}
    </PressableSurface>
  );

  return resetScroll ? (
    <NavigationLink resetScroll href={href}>
      {trigger}
    </NavigationLink>
  ) : (
    <Link asChild href={href} push={Platform.OS !== 'web'}>
      {trigger}
    </Link>
  );
}

function PostBodyPressTarget({
  content,
  href,
  onMediaOpen,
  postId,
  style,
  testID,
}: {
  content: PresentationContent;
  href: Href;
  onMediaOpen?: PostMediaOpenHandler;
  postId: string;
  style?: StyleProp<LayoutStyle>;
  testID: string;
}) {
  const router = useRouter();

  return (
    <PressableSurface
      accessible={false}
      feedback="none"
      focusable={false}
      onPress={() => router.push(href)}
      style={style}
      tabIndex={-1}
      testID={testID}
    >
      <PostContentRenderer
        bodyText={content.bodyText}
        contentWarning={content.contentWarning}
        document={content.document}
        linkPreview={content.linkPreview}
        media={presentationMedia(content.media)}
        mentionedProfiles={content.mentionedProfiles}
        onMediaOpen={onMediaOpen}
        postId={postId}
        size="md"
      />
    </PressableSurface>
  );
}

function presentationMedia(
  media: PresentationContent['media'],
): ReadonlyArray<PostMediaItem> | null {
  return (
    media?.map(({ aiProhibitFilterApplied, altText, id, url }) => ({
      altText: altText ?? null,
      aiProhibitFilterApplied,
      id,
      url: url ?? null,
    })) ?? null
  );
}

function Author({ profile, showAvatar }: { profile: AuthorProfile; showAvatar: boolean }) {
  return (
    <View style={styles.author}>
      {showAvatar ? (
        <Avatar
          imageUri={profile.avatar?.url}
          label={profile.displayName || profile.relativeHandle}
          size={40}
          style={styles.authorAvatar}
        />
      ) : null}
      <ProfileNameBlock profile={profile} style={styles.authorText} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.sm, minWidth: 0 },
  author: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.sm,
    maxWidth: '100%',
    minHeight: 44,
    minWidth: 0,
  },
  authorAvatar: { alignSelf: 'center' },
  authorText: { flex: -1, minWidth: 0 },
  authorHeader: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm, minWidth: 0 },
  authorSlot: { alignItems: 'flex-start', flex: 1, minWidth: 0 },
  timeMetadata: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    flexShrink: 0,
    gap: spacing.xs,
  },
  timestampLink: {
    alignItems: 'flex-end',
    flexShrink: 0,
    justifyContent: 'flex-start',
    minHeight: 44,
    minWidth: 44,
  },
  visibilityIconAlignment: { height: textStyles.uiCopyM.lineHeight, justifyContent: 'center' },
  sourceBody: { justifyContent: 'center', minHeight: 44, minWidth: 0 },
  preview: { gap: spacing.sm, padding: spacing.md },
  presentationLink: { maxWidth: '100%', minWidth: 0 },
});
