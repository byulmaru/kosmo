import { Pressable, StyleSheet, Text, View } from 'react-native';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { Avatar } from '@/components/ui/Avatar';
import { useTheme } from '@/theme/ThemeProvider';
import { borderWidths, layoutRecipes, space, textStyles } from '@/theme/tokens';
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
  const theme = useTheme();
  const content = (
    <>
      <Avatar imageUri={avatarUri} label={avatarLabel} size={40} />
      <View style={styles.copy}>
        {identity ?? (
          <>
            <Text numberOfLines={1} style={[styles.name, { color: theme.foregroundPrimary }]}>
              {displayName}
            </Text>
            {relativeHandle ? (
              <Text numberOfLines={1} style={[styles.handle, { color: theme.foregroundSecondary }]}>
                {relativeHandle}
              </Text>
            ) : null}
          </>
        )}
        {bio ? (
          <ProfileBioPrivacyBoundary>
            <Text numberOfLines={3} style={[styles.bio, { color: theme.foregroundPrimary }]}>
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
        {
          borderBottomWidth: divider === 'none' ? 0 : borderWidths[1],
          borderColor: divider === 'subtle' ? theme.borderSubtle : theme.borderDefault,
        },
        style,
      ]}
    >
      {href ? (
        <NavigationLink href={href} onNavigate={onNavigate}>
          <Pressable
            accessibilityLabel={linkAccessibilityLabel}
            accessibilityRole="link"
            onPress={onPress}
            style={StyleSheet.flatten([
              styles.profile,
              bio ? styles.profileWithBio : undefined,
              styles.linkedProfile,
            ])}
          >
            {content}
          </Pressable>
        </NavigationLink>
      ) : (
        <View style={[styles.profile, bio ? styles.profileWithBio : undefined]}>{content}</View>
      )}
      {children}
    </View>
  );
}
const styles = StyleSheet.create({
  root: {
    ...layoutRecipes.listRow,
    paddingBottom: space[12] - borderWidths[1],
    paddingTop: space[12],
  },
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
  name: textStyles.uiLabelM,
  handle: textStyles.uiCopyS,
  bio: textStyles.uiCopyS,
});
