import { StyleSheet, View } from 'react-native';
import { graphql, useFragment } from 'react-relay';
import { PostComposerHost } from '@/components/post/PostComposerHost';
import { SupportAcknowledgement } from '@/components/SupportAcknowledgement';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Text } from '@/components/ui/Text';
import { spacing } from '@/theme/tokens';
import { NavigationLink } from './NavigationLink';
import type { RefObject } from 'react';
import type { PostComposerHostCloseReason } from '@/components/post/PostComposerHost';
import type { RightRail_profile$key } from './__generated__/RightRail_profile.graphql';
import type { RightRail_query$key } from './__generated__/RightRail_query.graphql';

type RightRailProps = {
  fallbackFocusRef?: RefObject<HTMLElement | null>;
  onRequestClose: (reason: PostComposerHostCloseReason) => void;
  open?: boolean;
  profile: RightRail_profile$key;
  query: RightRail_query$key;
  triggerFocusRef?: RefObject<HTMLElement | null>;
} & ({ mode: 'rail'; onExpand: () => void } | { mode: 'mobile' | 'overlay'; onExpand?: never });

const RightRailFragment = graphql`
  fragment RightRail_profile on Profile {
    ...PostComposer_profile
    ...PostComposerProfileSwitcher_profiles
  }
`;

const RightRailQueryFragment = graphql`
  fragment RightRail_query on Query {
    me {
      profiles {
        ...PostComposer_profile
        ...PostComposerProfileSwitcher_profiles
      }
    }
  }
`;

export function RightRail({
  fallbackFocusRef,
  mode,
  onExpand,
  onRequestClose,
  open = true,
  profile: profileKey,
  query: queryKey,
  triggerFocusRef,
}: RightRailProps) {
  const profile = useFragment(RightRailFragment, profileKey);
  const query = useFragment(RightRailQueryFragment, queryKey);
  return (
    <PostComposerHost
      fallbackFocusRef={fallbackFocusRef}
      onRequestClose={onRequestClose}
      open={open}
      profile={profile}
      profiles={query.me?.profiles ?? []}
      triggerFocusRef={triggerFocusRef}
      {...(mode === 'rail' ? { mode, onExpand } : { mode })}
    />
  );
}

export function RightRailFooter() {
  return (
    <View style={styles.footer}>
      <View style={styles.footerLinks}>
        <NavigationLink href="/privacy">
          <PressableSurface
            accessibilityLabel="개인정보 처리방침"
            accessibilityRole="link"
            feedback="none"
            style={styles.privacyLink}
          >
            <Text tone="secondary" variant="labelS">
              개인정보 처리방침
            </Text>
          </PressableSurface>
        </NavigationLink>
        {/* PROD-764: 표시 tag 공급 방식을 결정할 때 버전 표시를 복원한다. */}
        {/* <Text aria-hidden tone="secondary" variant="labelS"> */}
        {/*   · */}
        {/* </Text> */}
        {/* <Text tone="secondary" variant="copyS"> */}
        {/*   버전: {getBuildVersionLabel(process.env.EXPO_PUBLIC_RELEASE_TAG)} */}
        {/* </Text> */}
      </View>
      <SupportAcknowledgement breakBeforeInstitute />
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    gap: spacing.xs,
    marginBottom: spacing.sm,
    marginTop: 'auto',
    minHeight: 32,
    paddingHorizontal: spacing.lg,
  },
  footerLinks: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  privacyLink: {
    justifyContent: 'center',
    minHeight: 32,
  },
});
