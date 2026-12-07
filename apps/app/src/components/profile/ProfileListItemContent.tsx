import { StyleSheet, View } from 'react-native';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { Avatar } from '@/components/ui/Avatar';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Separator } from '@/components/ui/Separator';
import { Text } from '@/components/ui/Text';
import { borderWidths, layoutRecipes, space } from '@/theme/tokens';
import { ProfileBioPrivacyBoundary } from './ProfileBioPrivacyBoundary';
import type { Href } from 'expo-router';
import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

type Props = {
  avatarUri?: string | null;
  avatarLabel: string;
  bio?: string | null;
  children?: ReactNode;
  displayName: string;
  divider?: 'default' | 'subtle' | 'none';
  href?: Href;
  identity?: ReactNode;
  linkAccessibilityLabel?: string;
  onPress?: () => void;
  onNavigate?: () => void;
  relativeHandle?: string;
  style?: StyleProp<ViewStyle>;
};

/** Shared row presentation. The Relay wrapper and moderation lists own their actions. */
export function ProfileListItemContent({
  avatarUri,
  avatarLabel,
  bio,
  children,
  displayName,
  divider = 'default',
  href,
  identity,
  linkAccessibilityLabel,
  onPress,
  onNavigate,
  relativeHandle,
  style,
}: Props) {
  const content = (
    <>
      <Avatar imageUri={avatarUri} label={avatarLabel} size={40} />
      <View style={styles.copy}>
        {identity ?? (
          <>
            <Text numberOfLines={1} variant="labelM">
              {displayName}
            </Text>
            {relativeHandle ? (
              <Text numberOfLines={1} tone="secondary" variant="copyS">
                {relativeHandle}
              </Text>
            ) : null}
          </>
        )}
        {bio ? (
          <ProfileBioPrivacyBoundary>
            <Text numberOfLines={3} variant="copyS">
              {bio}
            </Text>
          </ProfileBioPrivacyBoundary>
        ) : null}
      </View>
    </>
  );
  return (
    <View
      style={[
        styles.root,
        bio ? styles.withBio : undefined,
        divider === 'none' ? undefined : styles.withDivider,
        style,
      ]}
    >
      {href ? (
        <NavigationLink href={href} onNavigate={onNavigate}>
          <PressableSurface
            accessibilityLabel={linkAccessibilityLabel}
            accessibilityRole="link"
            feedback="none"
            onPress={onPress}
            style={[styles.profile, bio ? styles.profileWithBio : undefined, styles.linkedProfile]}
          >
            {content}
          </PressableSurface>
        </NavigationLink>
      ) : (
        <View style={[styles.profile, bio ? styles.profileWithBio : undefined]}>{content}</View>
      )}
      {children}
      {divider === 'none' ? null : (
        <Separator style={styles.divider} tone={divider === 'subtle' ? 'subtle' : 'default'} />
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  root: {
    ...layoutRecipes.listRow,
    paddingBottom: space[12] - borderWidths[1],
    paddingTop: space[12],
    position: 'relative',
  },
  // 선을 absolute로 겹치므로 예전 테두리가 차지하던 한 줄 높이를 패딩으로 남긴다.
  withDivider: { paddingBottom: space[12] },
  divider: { bottom: 0, left: 0, position: 'absolute', right: 0 },
  withBio: { alignItems: 'flex-start' },
  profile: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: space[12], minWidth: 0 },
  profileWithBio: { alignItems: 'flex-start' },
  linkedProfile: {
    alignSelf: 'stretch',
    marginBottom: -(space[12] - borderWidths[1]),
    marginLeft: -space[16],
    marginTop: -space[12],
    paddingBottom: space[12] - borderWidths[1],
    paddingLeft: space[16],
    paddingTop: space[12],
  },
  copy: { flex: 1, minWidth: 0 },
});
