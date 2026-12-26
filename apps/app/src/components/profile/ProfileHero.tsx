import { Ban, Link2, VolumeOff } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { graphql, useFragment } from 'react-relay';
import { trackAnalytics } from '@/analytics/client';
import { setStringAsync } from '@/components/post/postClipboard';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { INTERACTION_TARGET_SIZE } from '@/components/ui/interactionTarget';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Skeleton } from '@/components/ui/StateView';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { useToast } from '@/components/ui/ToastProvider';
import { VisuallyHidden } from '@/components/ui/VisuallyHidden';
import { getPublicWebOrigin } from '@/config/origin';
import { Image } from '@/lib/RemoteImage';
import { useRelayEnvironmentGeneration } from '@/relay/RelayEnvironmentBoundary';
import { useSession } from '@/session/SessionProvider';
import { breakpoints, space } from '@/theme/tokens';
import { ProfileBioPrivacyBoundary } from './ProfileBioPrivacyBoundary';
import { ProfileBlockAction } from './ProfileBlockAction';
import { ProfileMoreMenu } from './ProfileMoreMenu';
import { ProfileMuteAction } from './ProfileMuteAction';
import { ProfileNameBlock } from './ProfileNameBlock';
import { ProfileTagChip } from './ProfileTagChip';
import type { Href } from 'expo-router';
import type { ReactNode } from 'react';
import type { ActionMenuItem } from '@/components/ui/ActionMenu';
import type { ProfileHero_profile$key } from './__generated__/ProfileHero_profile.graphql';

type ProfileHeroProps = {
  action?: ReactNode;
  heading?: boolean;
  moreItems?: readonly ActionMenuItem[];
  loading?: boolean;
  profile?: ProfileHero_profile$key | null;
};

const profileHeroFragment = graphql`
  fragment ProfileHero_profile on Profile {
    id
    relativeHandle
    displayName
    bio
    tags {
      id
      name
    }
    avatar {
      id
      url
    }
    header {
      id
      url
    }
    followersCount
    followingCount
    ...ProfileNameBlock_profile
    ...ProfileMuteAction_profile
    ...ProfileBlockAction_profile
    viewerState {
      blockedBy
      isSelf
      profileMute {
        id
      }
      profileBlock {
        ...ProfileBlockAction_profileBlock
      }
    }
  }
`;

const countFormatter = new Intl.NumberFormat('en', {
  maximumFractionDigits: 1,
  notation: 'compact',
});

export function ProfileHero({
  action,
  heading = true,
  moreItems = [],
  loading = false,
  profile = null,
}: ProfileHeroProps) {
  const followingRef = useRef<View>(null);
  const [unmuteFocusRevision, setUnmuteFocusRevision] = useState(0);
  useEffect(() => {
    if (unmuteFocusRevision > 0) {
      followingRef.current?.focus();
    }
  }, [unmuteFocusRevision]);
  const { accountId } = useSession();
  const environmentGenerationRef = useRelayEnvironmentGeneration();
  const { showToast } = useToast();
  const { width } = useWindowDimensions();
  const data = useFragment(profileHeroFragment, profile);
  const compact = Platform.OS !== 'web' || width < breakpoints.compact;
  const avatarSize = compact ? 88 : 120;
  const avatarFrameSize = compact ? 96 : 128;
  const avatarOverlap = avatarFrameSize / 2;
  const avatarRowHeight = compact ? 64 : 80;
  const actionGeometry = {
    minHeight: 40,
    marginTop: compact ? space[12] : space[16] + space[4],
  };

  if (loading) {
    return (
      <View style={styles.root}>
        <Skeleton borderRadius={0} height="auto" style={styles.cover} />
        <View
          style={[styles.avatarRow, { minHeight: avatarRowHeight, paddingHorizontal: space[16] }]}
        >
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Surface
              padding={4}
              radius="full"
              style={[styles.avatarBorder, { marginTop: -avatarOverlap }]}
              tone="canvas"
            >
              <Skeleton circular height={avatarSize} width={avatarSize} />
            </Surface>
          </View>
          {action ? <View style={[styles.action, actionGeometry]}>{action}</View> : null}
        </View>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.skeletonCopy}
        >
          <Skeleton height={20} width="50%" />
          <Skeleton height={16} width="30%" />
          <Skeleton height={16} width="70%" />
        </View>
        <VisuallyHidden accessibilityLiveRegion="polite">
          프로필을 불러오는 중입니다.
        </VisuallyHidden>
      </View>
    );
  }

  if (!data) {
    return null;
  }

  const profileBlock = data.viewerState?.profileBlock;
  const blocking = Boolean(profileBlock);
  const blockedBy = Boolean(data.viewerState?.blockedBy);
  const canManageRelationship = data.viewerState != null && !data.viewerState.isSelf;
  const blockAction = canManageRelationship
    ? blocking && profileBlock
      ? ({ nextBlocked: false as const, profileBlock } as const)
      : !blockedBy
        ? ({ nextBlocked: true as const, profile: data } as const)
        : undefined
    : undefined;
  const showMuteAction = canManageRelationship && !blocking && !blockedBy;

  const followingHref = `/${data.relativeHandle}/following` as Href;
  const followersHref = `/${data.relativeHandle}/followers` as Href;
  const copyProfileLinkItem: ActionMenuItem = {
    key: 'copy-profile-link',
    icon: Link2,
    label: '프로필 링크 복사',
    onSelect: () => {
      const requestGeneration = environmentGenerationRef?.current;
      void (async () => {
        try {
          const copied = await setStringAsync(
            new URL(`/${data.relativeHandle}`, getPublicWebOrigin()).toString(),
          );
          if (!copied) {
            throw new Error('Clipboard did not confirm the copy.');
          }
          if (environmentGenerationRef?.current === requestGeneration) {
            trackAnalytics('link_copied', { target: 'profile' });
          }
          showToast('링크를 복사했어요', { tone: 'success' });
        } catch {
          showToast('링크를 복사하지 못했습니다. 잠시 후 다시 시도해 주세요.', {
            tone: 'danger',
          });
        }
      })();
    },
  };
  const moreMenu = showMuteAction ? (
    <ProfileMuteAction
      profile={data}
      renderMenuItem={({
        disabled: muteDisabled,
        focusTriggerRef: muteFocusRef,
        item: muteItem,
      }) =>
        blockAction ? (
          <ProfileBlockAction
            {...blockAction}
            icon={Ban}
            renderMenuItem={({
              disabled: blockDisabled,
              focusTriggerRef: blockFocusRef,
              item: blockItem,
            }) => (
              <ProfileMoreMenu
                disabled={muteDisabled || blockDisabled}
                items={[copyProfileLinkItem, muteItem, blockItem, ...moreItems]}
                onTriggerReady={(focusTrigger) => {
                  muteFocusRef.current = focusTrigger;
                  blockFocusRef.current = focusTrigger;
                }}
              />
            )}
            surface="menu"
          />
        ) : (
          <ProfileMoreMenu
            disabled={muteDisabled}
            focusTriggerRef={muteFocusRef}
            items={[copyProfileLinkItem, muteItem, ...moreItems]}
          />
        )
      }
    />
  ) : blockAction ? (
    <ProfileBlockAction
      {...blockAction}
      icon={Ban}
      renderMenuItem={({ disabled, focusTriggerRef, item }) => (
        <ProfileMoreMenu
          disabled={disabled}
          focusTriggerRef={focusTriggerRef}
          items={[copyProfileLinkItem, item, ...moreItems]}
        />
      )}
      surface="menu"
    />
  ) : moreItems.length > 0 ? (
    <ProfileMoreMenu items={[copyProfileLinkItem, ...moreItems]} />
  ) : null;

  return (
    <View style={styles.root}>
      <Surface style={styles.cover} tone="primary">
        {data.header?.url ? (
          <Image
            accessibilityLabel=""
            accessible={false}
            contentFit="cover"
            source={{ uri: data.header.url }}
            style={styles.coverImage}
          />
        ) : null}
      </Surface>
      <View
        style={[styles.avatarRow, { minHeight: avatarRowHeight, paddingHorizontal: space[16] }]}
      >
        <Surface
          padding={4}
          radius="full"
          style={[styles.avatarBorder, { marginTop: -avatarOverlap }]}
          tone="canvas"
        >
          <Avatar
            imageUri={data.avatar?.url}
            label={data.displayName || data.relativeHandle}
            size={avatarSize}
          />
        </Surface>
        {action || showMuteAction || blockAction || moreItems.length > 0 ? (
          <View
            style={[
              actionGeometry,
              {
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: space[16],
              },
            ]}
          >
            {moreMenu}
            {action ? <View style={styles.action}>{action}</View> : null}
          </View>
        ) : null}
      </View>
      <View style={styles.body}>
        <ProfileNameBlock heading={heading} profile={data} style={styles.identity} variant="hero" />
        {data.bio ? (
          <ProfileBioPrivacyBoundary>
            <Text style={styles.bio} variant="copyL">
              {data.bio}
            </Text>
          </ProfileBioPrivacyBoundary>
        ) : null}
        {data.tags?.length ? (
          <View style={styles.tags} testID="profile-tag-list">
            {data.tags.map((tag) => (
              <ProfileTagLink accountId={accountId} id={tag.id} key={tag.id} name={tag.name} />
            ))}
          </View>
        ) : null}
        {data.followingCount != null && data.followersCount != null ? (
          <View style={styles.counts}>
            <NavigationLink href={followingHref}>
              <PressableSurface
                ref={followingRef}
                accessibilityRole="link"
                feedback="none"
                radius={4}
                style={styles.countLink}
              >
                <Text variant="labelM">
                  {countFormatter.format(data.followingCount).toLowerCase()}
                </Text>
                <Text tone="secondary" variant="copyM">
                  팔로잉
                </Text>
              </PressableSurface>
            </NavigationLink>
            <NavigationLink href={followersHref}>
              <PressableSurface
                accessibilityRole="link"
                feedback="none"
                radius={4}
                style={styles.countLink}
              >
                <Text variant="labelM">
                  {countFormatter.format(data.followersCount).toLowerCase()}
                </Text>
                <Text tone="secondary" variant="copyM">
                  팔로워
                </Text>
              </PressableSurface>
            </NavigationLink>
          </View>
        ) : null}
        {data.viewerState?.profileMute ? (
          <View style={[styles.muteRow, compact ? styles.mobileMuteRow : undefined]}>
            <Icon icon={VolumeOff} size={16} tone="secondary" />
            <Text
              style={[styles.muteMessage, compact ? styles.mobileMuteMessage : undefined]}
              tone="secondary"
              variant="copyS"
            >
              이 사용자의 게시글은 뮤트되어 있습니다.
            </Text>
            <ProfileMuteAction
              onFeedback={(feedback) => {
                if (feedback.status === 'success') {
                  setUnmuteFocusRevision((revision) => revision + 1);
                }
              }}
              profile={data}
              surface="compact"
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function ProfileTagLink({
  accountId,
  id,
  name,
}: {
  accountId: string | null;
  id: string;
  name: string;
}) {
  const href = {
    params: { hashtagId: id },
    pathname: '/hashtags/[hashtagId]/profiles',
  } as const;
  const recordClick = () => {
    if (accountId) {
      trackAnalytics('profile_hashtag_clicked', { hashtag_id: id });
    }
  };

  return (
    <NavigationLink href={href} onExternalNavigate={recordClick} onNavigate={recordClick}>
      <PressableSurface
        accessibilityLabel={`#${name} 관련 프로필 보기`}
        accessibilityRole="link"
        feedback="none"
        radius="full"
        style={[
          styles.tagTarget,
          { minHeight: INTERACTION_TARGET_SIZE, minWidth: INTERACTION_TARGET_SIZE },
        ]}
      >
        <ProfileTagChip name={name} removable={false} />
      </PressableSurface>
    </NavigationLink>
  );
}

const styles = StyleSheet.create({
  muteRow: { alignItems: 'center', flexDirection: 'row', gap: space[8], marginTop: space[8] },
  mobileMuteRow: { width: '100%' },
  muteMessage: { flexShrink: 1 },
  mobileMuteMessage: { flex: 1 },
  root: { marginBottom: space[24] },
  cover: { aspectRatio: 3, width: '100%' },
  coverImage: { height: '100%', width: '100%' },
  body: { paddingBottom: space[4], paddingHorizontal: space[16] },
  avatarRow: { alignItems: 'flex-start', flexDirection: 'row', justifyContent: 'space-between' },
  avatarBorder: { overflow: 'hidden' },
  action: { alignItems: 'flex-end', justifyContent: 'center' },
  identity: { flex: -1 },
  bio: { marginTop: space[12] },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8], marginTop: space[12] },
  tagTarget: {
    alignItems: 'center',
    flexShrink: 1,
    justifyContent: 'center',
    maxWidth: '100%',
    minWidth: 0,
  },
  counts: { flexDirection: 'row', gap: space[16], marginTop: space[12] },
  countLink: { flexDirection: 'row', gap: space[4] },
  skeletonCopy: { gap: space[8], paddingHorizontal: space[16], paddingTop: space[8] },
});
