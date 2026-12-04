import { useIsFocused, useLocalSearchParams } from 'expo-router';
import { graphql, useLazyLoadQuery } from 'react-relay';
import {
  ProfileConnectionList,
  ProfileConnectionListState,
} from '@/components/profile/ProfileConnectionList';
import { ProfileRouteFrame } from '@/components/profile/ProfileRouteFrame';
import { ProfileRouteContainer, useProfileRoute } from '@/components/profile/ProfileRouteShell';
import { normalizeProfileHandle } from '@/components/profile/route';
import { RouteBoundary, useRouteBoundary } from '@/components/RouteBoundary';
import { withActorRoute } from '@/relay/ActorRouteBoundary';
import type { ProfileFollowersPageQuery as ProfileFollowersPageQueryType } from './__generated__/ProfileFollowersPageQuery.graphql';

const ProfileFollowersPageQuery = graphql`
  query ProfileFollowersPageQuery($handle: String!) {
    profileByHandle(handle: $handle) {
      id
      ...ProfileConnectionList_followersProfile
    }
  }
`;

function ProfileFollowersPage() {
  const active = useIsFocused();
  const { profileHandle } = useLocalSearchParams<{
    profileHandle?: string | string[];
  }>();
  const handle = normalizeProfileHandle(profileHandle);

  return (
    <ProfileRouteFrame handle={handle} kind="followers">
      <ProfileFollowersPageRoute active={active} handle={handle} />
    </ProfileRouteFrame>
  );
}

function ProfileFollowersPageRoute({ active, handle }: { active: boolean; handle: string }) {
  const { chrome, scrollKey } = useProfileRoute();

  return (
    <ProfileRouteContainer scrollKey={scrollKey}>
      {chrome}
      <RouteBoundary
        error={(retry) => (
          <ProfileConnectionListState kind="followers" onRetry={retry} state="error" />
        )}
        key={handle}
        loading={<ProfileConnectionListState kind="followers" state="loading" />}
        title="팔로워 목록을 불러오지 못했어요"
      >
        <ProfileFollowersPageContent active={active} handle={handle} />
      </RouteBoundary>
    </ProfileRouteContainer>
  );
}

function ProfileFollowersPageContent({ active, handle }: { active: boolean; handle: string }) {
  const { fetchKey } = useRouteBoundary();
  const data = useLazyLoadQuery<ProfileFollowersPageQueryType>(
    ProfileFollowersPageQuery,
    { handle },
    { fetchKey, fetchPolicy: 'store-and-network' },
  );

  return data.profileByHandle ? (
    <ProfileConnectionList active={active} kind="followers" profile={data.profileByHandle} />
  ) : null;
}

export default withActorRoute(ProfileFollowersPage);
