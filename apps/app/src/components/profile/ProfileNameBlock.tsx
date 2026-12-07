import { StyleSheet, View } from 'react-native';
import { graphql, useFragment } from 'react-relay';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';
import type { Href } from 'expo-router';
import type { StyleProp } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';
import type { ProfileNameBlock_profile$key } from './__generated__/ProfileNameBlock_profile.graphql';

type ProfileNameBlockProps = {
  profile: ProfileNameBlock_profile$key;
  style?: StyleProp<LayoutStyle>;
} & (
  | { heading?: never; href?: Href; variant?: 'default' | 'compact' | 'inline' }
  | { heading?: boolean; href?: never; variant: 'hero' }
);

const profileNameBlockFragment = graphql`
  fragment ProfileNameBlock_profile on Profile {
    displayName
    relativeHandle
  }
`;

export function ProfileNameBlock({
  href,
  heading = true,
  profile,
  style,
  variant = 'default',
}: ProfileNameBlockProps) {
  const data = useFragment(profileNameBlockFragment, profile);
  const hero = variant === 'hero';
  const inline = variant === 'inline';
  const displayNameVariant = variant === 'compact' ? 'labelM' : hero ? 'headingM' : 'labelL';
  const handleVariant = variant === 'compact' ? 'copyS' : 'copyM';
  const content = (
    <>
      <Text
        numberOfLines={hero ? undefined : 1}
        // 제목 역할을 끈 hero는 headingM이 기본으로 붙이는 header 역할을 덮어야 한다.
        role={hero && !heading ? 'presentation' : undefined}
        style={inline && styles.inlineName}
        variant={displayNameVariant}
      >
        {data.displayName ?? data.relativeHandle}
      </Text>
      {data.displayName != null ? (
        <Text
          numberOfLines={hero ? undefined : 1}
          style={inline && styles.inlineHandle}
          tone="secondary"
          variant={handleVariant}
        >
          {data.relativeHandle}
        </Text>
      ) : null}
    </>
  );

  if (!hero && href) {
    return (
      <NavigationLink href={href} resetScroll>
        <PressableSurface
          accessibilityRole="link"
          feedback="none"
          radius={12}
          style={[styles.root, inline && styles.inline, style]}
        >
          {content}
        </PressableSurface>
      </NavigationLink>
    );
  }

  return <View style={[styles.root, inline && styles.inline, style]}>{content}</View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, minWidth: 0 },
  inline: {
    alignItems: 'baseline',
    flexDirection: 'row',
    gap: space[4],
    overflow: 'hidden',
  },
  inlineName: { flexShrink: 1 },
  inlineHandle: { flex: 1, minWidth: 0 },
});
