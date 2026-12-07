import { StyleSheet, View } from 'react-native';
import { graphql, usePaginationFragment } from 'react-relay';
import { usePaginationScrollRegistration } from '@/components/pagination/PaginationScrollView';
import { PaginationSurface } from '@/components/pagination/PaginationSurface';
import { useAutomaticPagination } from '@/components/pagination/useAutomaticPagination';
import { Separator } from '@/components/ui/Separator';
import { Skeleton, StateView } from '@/components/ui/StateView';
import { Surface } from '@/components/ui/Surface';
import { VisuallyHidden } from '@/components/ui/VisuallyHidden';
import { layoutRecipes, spacing } from '@/theme/tokens';
import { ProfileListItem } from './ProfileListItem';
import type { ProfileConnectionList_followersProfile$key } from './__generated__/ProfileConnectionList_followersProfile.graphql';
import type { ProfileConnectionList_followingProfile$key } from './__generated__/ProfileConnectionList_followingProfile.graphql';
import type { ProfileFollowersNextPageQuery } from './__generated__/ProfileFollowersNextPageQuery.graphql';
import type { ProfileFollowingNextPageQuery } from './__generated__/ProfileFollowingNextPageQuery.graphql';

type ConnectionKind = 'followers' | 'following';

type ProfileConnectionListProps =
  | { active?: boolean; kind: 'followers'; profile: ProfileConnectionList_followersProfile$key }
  | { active?: boolean; kind: 'following'; profile: ProfileConnectionList_followingProfile$key };

const followersFragment = graphql`
  fragment ProfileConnectionList_followersProfile on Profile
  @argumentDefinitions(count: { type: "Int", defaultValue: 20 }, cursor: { type: "String" })
  @refetchable(queryName: "ProfileFollowersNextPageQuery") {
    followers(first: $count, after: $cursor) @connection(key: "ProfileConnectionList_followers") {
      edges {
        cursor
        node {
          id
          follower {
            id
            ...ProfileListItem_profile
          }
        }
      }
    }
  }
`;

const followingFragment = graphql`
  fragment ProfileConnectionList_followingProfile on Profile
  @argumentDefinitions(count: { type: "Int", defaultValue: 20 }, cursor: { type: "String" })
  @refetchable(queryName: "ProfileFollowingNextPageQuery") {
    following(first: $count, after: $cursor) @connection(key: "ProfileConnectionList_following") {
      edges {
        cursor
        node {
          id
          followee {
            id
            ...ProfileListItem_profile
          }
        }
      }
    }
  }
`;

const copy = {
  followers: {
    emptyDescription: '이 프로필을 팔로우하는 사람이 생기면 여기에 표시돼요.',
    emptyTitle: '아직 팔로워가 없어요',
    errorTitle: '팔로워 목록을 불러오지 못했어요',
    loadError: '팔로워를 더 불러오지 못했어요',
    loadingLabel: '팔로워 목록을 불러오는 중입니다.',
    loadingNextLabel: '팔로워를 더 불러오는 중입니다.',
  },
  following: {
    emptyDescription: '이 프로필이 팔로우하는 사람이 생기면 여기에 표시돼요.',
    emptyTitle: '아직 팔로잉이 없어요',
    errorTitle: '팔로잉 목록을 불러오지 못했어요',
    loadError: '팔로잉을 더 불러오지 못했어요',
    loadingLabel: '팔로잉 목록을 불러오는 중입니다.',
    loadingNextLabel: '팔로잉을 더 불러오는 중입니다.',
  },
} as const;

export function ProfileConnectionList(props: ProfileConnectionListProps) {
  return props.kind === 'followers' ? (
    <FollowersList active={props.active ?? true} profile={props.profile} />
  ) : (
    <FollowingList active={props.active ?? true} profile={props.profile} />
  );
}

export function ProfileConnectionListState({
  kind,
  onRetry,
  state,
}: {
  kind: ConnectionKind;
  onRetry?: () => void;
  state: 'error' | 'loading';
}) {
  const text = copy[kind];

  return (
    <View>
      {state === 'loading' ? (
        <>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {[0, 1, 2].map((item) => (
              <View key={item} style={styles.skeletonItem}>
                <Surface border="default" radius="full" style={styles.avatarSkeleton}>
                  <Skeleton circular height={38} width={38} />
                </Surface>
                <View style={styles.skeletonCopy}>
                  <Skeleton height={12} width={160} />
                  <Skeleton height={12} width={80} />
                </View>
                <Separator style={styles.skeletonDivider} tone="default" />
              </View>
            ))}
          </View>
          <VisuallyHidden accessibilityLiveRegion="polite">{text.loadingLabel}</VisuallyHidden>
        </>
      ) : (
        <StateView
          actionLabel={onRetry ? '다시 시도' : undefined}
          alert
          description="잠시 후 다시 시도해주세요."
          onAction={onRetry}
          style={styles.state}
          title={text.errorTitle}
        />
      )}
    </View>
  );
}

function FollowersList({
  active,
  profile,
}: {
  active: boolean;
  profile: ProfileConnectionList_followersProfile$key;
}) {
  const pagination = usePaginationFragment<
    ProfileFollowersNextPageQuery,
    ProfileConnectionList_followersProfile$key
  >(followersFragment, profile);
  const followers = pagination.data.followers;
  const profiles =
    followers?.edges.flatMap((edge) =>
      edge.node.follower ? [{ cursor: edge.cursor, profile: edge.node.follower }] : [],
    ) ?? [];

  return (
    <ConnectionList
      hasNext={followers != null && pagination.hasNext}
      active={active}
      isLoadingNext={followers != null && pagination.isLoadingNext}
      kind="followers"
      loadNext={pagination.loadNext}
      profiles={profiles}
    />
  );
}

function FollowingList({
  active,
  profile,
}: {
  active: boolean;
  profile: ProfileConnectionList_followingProfile$key;
}) {
  const pagination = usePaginationFragment<
    ProfileFollowingNextPageQuery,
    ProfileConnectionList_followingProfile$key
  >(followingFragment, profile);
  const following = pagination.data.following;
  const profiles =
    following?.edges.flatMap((edge) =>
      edge.node.followee ? [{ cursor: edge.cursor, profile: edge.node.followee }] : [],
    ) ?? [];

  return (
    <ConnectionList
      hasNext={following != null && pagination.hasNext}
      active={active}
      isLoadingNext={following != null && pagination.isLoadingNext}
      kind="following"
      loadNext={pagination.loadNext}
      profiles={profiles}
    />
  );
}

type ConnectionListProps = {
  active: boolean;
  hasNext: boolean;
  isLoadingNext: boolean;
  kind: keyof typeof copy;
  loadNext: (count: number, options?: { onComplete?: (error: Error | null) => void }) => void;
  profiles: ReadonlyArray<{
    cursor: string;
    profile: Parameters<typeof ProfileListItem>[0]['profile'];
  }>;
};

function ConnectionList({
  active,
  hasNext,
  isLoadingNext,
  kind,
  loadNext,
  profiles,
}: ConnectionListProps) {
  const text = copy[kind];
  const { endRef, loadError, loadNextPage, nativeScrollProps } = useAutomaticPagination({
    hasNext,
    isLoadingNext,
    itemCount: profiles.length,
    loadNext,
    pageSize: 20,
    webDocumentActive: active,
  });
  usePaginationScrollRegistration(nativeScrollProps);

  return (
    <View>
      {profiles.length ? (
        profiles.map((item) => (
          <ProfileListItem key={item.cursor} linked profile={item.profile} showBio />
        ))
      ) : (
        <StateView
          description={text.emptyDescription}
          style={styles.state}
          title={text.emptyTitle}
        />
      )}
      {hasNext && isLoadingNext ? <Separator tone="default" /> : null}
      <PaginationSurface
        endRef={endRef}
        error={loadError}
        errorMessage={text.loadError}
        hasNext={hasNext}
        isLoading={isLoadingNext}
        loadingLabel={text.loadingNextLabel}
        onRetry={loadNextPage}
        style={styles.pagination}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  state: {
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xxxl,
  },
  pagination: { alignItems: 'center', padding: spacing.lg },
  skeletonItem: {
    ...layoutRecipes.listRow,
    position: 'relative',
    // 아래 구분선이 절대 위치라 행 높이에서 빠지므로 1px을 더해 원래 높이를 지킨다.
    paddingBottom: (layoutRecipes.listRow.paddingVertical ?? 0) + 1,
  },
  skeletonDivider: { bottom: 0, left: 0, position: 'absolute', right: 0 },
  avatarSkeleton: { height: 40, overflow: 'hidden', width: 40 },
  skeletonCopy: { flex: 1, gap: spacing.sm, minWidth: 0 },
});
