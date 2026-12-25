import { graphql, useFragment } from 'react-relay';
import { PostContentRenderer } from './PostContentRenderer';
import type { PostBody_post$key } from './__generated__/PostBody_post.graphql';
import type { PostContentWarningPresentation } from './PostContentRenderer';
import type { PostMediaOpenHandler } from './PostMediaImage';

const PostBodyFragment = graphql`
  fragment PostBody_post on Post {
    id
    content {
      document
      bodyText
      contentWarning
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
        thumbhash
        url
      }
    }
  }
`;

export function PostBody({
  contentWarningPresentation = 'default',
  interactive = true,
  mediaLayout = 'grid',
  mediaPresentation = 'default',
  numberOfLines,
  post: postKey,
  onBodyPress,
  onMediaOpen,
  size = 'md',
}: {
  contentWarningPresentation?: PostContentWarningPresentation;
  interactive?: boolean;
  mediaLayout?: 'grid' | 'stacked';
  mediaPresentation?: 'default' | 'hidden';
  numberOfLines?: number;
  post: PostBody_post$key;
  onBodyPress?: () => void;
  onMediaOpen?: PostMediaOpenHandler;
  size?: 'md' | 'lg';
}) {
  const post = useFragment(PostBodyFragment, postKey);
  const content = post.content;

  if (!content) {
    return null;
  }

  return (
    <PostContentRenderer
      bodyText={content.bodyText}
      contentWarning={content.contentWarning}
      contentWarningPresentation={contentWarningPresentation}
      document={content.document}
      interactive={interactive}
      linkPreview={content.linkPreview}
      media={
        mediaPresentation === 'hidden'
          ? null
          : content.media.map(({ aiProhibitFilterApplied, altText, id, thumbhash, url }) => ({
              altText: altText ?? null,
              aiProhibitFilterApplied,
              id,
              thumbhash: thumbhash ?? null,
              url: url ?? null,
            }))
      }
      mediaLayout={mediaLayout}
      mediaPresentation={mediaPresentation}
      mentionedProfiles={content.mentionedProfiles}
      numberOfLines={numberOfLines}
      onBodyPress={onBodyPress}
      onMediaOpen={mediaPresentation === 'hidden' ? undefined : onMediaOpen}
      postId={post.id}
      size={size}
    />
  );
}
