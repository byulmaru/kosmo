import { postContentMentionFallbackText } from '@kosmo/core/post-content';
import { graphql, useFragment } from 'react-relay';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { Text } from '@/components/ui/Text';
import type { Href } from 'expo-router';
import type { PostContentMention_profile$key } from './__generated__/PostContentMention_profile.graphql';

export type PostContentMentionProfile = PostContentMention_profile$key & {
  readonly id: string;
};

const postContentMentionProfileFragment = graphql`
  fragment PostContentMention_profile on Profile {
    displayName
    relativeHandle
  }
`;

export function PostContentMention({
  interactive,
  profile,
}: {
  interactive: boolean;
  profile?: PostContentMentionProfile | null;
}) {
  const data = useFragment(postContentMentionProfileFragment, profile);

  if (!data) {
    return <Text>{postContentMentionFallbackText}</Text>;
  }

  if (!interactive) {
    return <Text>{data.relativeHandle}</Text>;
  }

  return (
    <NavigationLink href={`/${data.relativeHandle}` as Href} resetScroll>
      <Text
        accessibilityLabel={
          data.displayName != null
            ? `${data.relativeHandle}, ${data.displayName}, 프로필 보기`
            : `${data.relativeHandle}, 프로필 보기`
        }
        accessibilityRole="link"
        onPress={(event) => event.stopPropagation()}
        tone="link"
      >
        {data.relativeHandle}
      </Text>
    </NavigationLink>
  );
}
