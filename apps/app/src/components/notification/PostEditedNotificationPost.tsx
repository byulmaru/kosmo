import { graphql, useFragment } from 'react-relay';
import { PostNotificationPost } from './PostNotificationPost';
import type { PostEditedNotificationPost_post$key } from './__generated__/PostEditedNotificationPost_post.graphql';

const PostEditedNotificationPostFragment = graphql`
  fragment PostEditedNotificationPost_post on Post {
    ...PostNotificationPost_post
  }
`;

export function PostEditedNotificationPost({
  onActivate,
  post: postKey,
}: {
  onActivate?: () => void;
  post: PostEditedNotificationPost_post$key;
}) {
  const post = useFragment(PostEditedNotificationPostFragment, postKey);
  return <PostNotificationPost kind="postEdited" onActivate={onActivate} post={post} />;
}
