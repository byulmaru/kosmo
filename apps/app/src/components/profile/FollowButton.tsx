import { StyleSheet, View } from 'react-native';
import { graphql, useFragment, useMutation, useRelayEnvironment } from 'react-relay';
import { ConnectionHandler, ROOT_ID } from 'relay-runtime';
import { trackAnalytics } from '@/analytics/client';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/ToastProvider';
import { useRelayEnvironmentGeneration } from '@/relay/RelayEnvironmentBoundary';
import { useSession } from '@/session/SessionProvider';
import { ProfileBlockAction } from './ProfileBlockAction';
import type { StyleProp, ViewStyle } from 'react-native';
import type { RecordProxy, RecordSourceSelectorProxy } from 'relay-runtime';
import type { FollowButton_profile$key } from './__generated__/FollowButton_profile.graphql';
import type { FollowButtonCancelProfileFollowRequestMutation } from './__generated__/FollowButtonCancelProfileFollowRequestMutation.graphql';
import type { FollowButtonFollowProfileMutation } from './__generated__/FollowButtonFollowProfileMutation.graphql';
import type { FollowButtonUnfollowProfileMutation } from './__generated__/FollowButtonUnfollowProfileMutation.graphql';

type FollowButtonProps = {
  profile: FollowButton_profile$key;
  style?: StyleProp<ViewStyle>;
};

const followButtonProfileFragment = graphql`
  fragment FollowButton_profile on Profile {
    id
    displayName
    handle
    relativeHandle
    followPolicy
    followersCount
    viewerState {
      isSelf
      # Relay adds id for normalization; optimistic follows omit the scalar, so we do not select it here.
      follow {
        follower {
          id
          followingCount
        }
      }
      followRequest {
        id
      }
      profileBlock {
        ...ProfileBlockAction_profileBlock
      }
    }
  }
`;

const followProfileMutation = graphql`
  mutation FollowButtonFollowProfileMutation($id: ID!) {
    followProfile(input: { id: $id }) {
      result {
        __typename
        ... on ProfileFollow {
          id
        }
        ... on ProfileFollowRequest {
          id
        }
      }
      followerProfile {
        id
        followingCount
      }
      followeeProfile {
        ...FollowButton_profile
      }
    }
  }
`;

const cancelProfileFollowRequestMutation = graphql`
  mutation FollowButtonCancelProfileFollowRequestMutation($id: ID!) {
    cancelProfileFollowRequest(input: { id: $id }) {
      profileFollowRequestId @deleteRecord
    }
  }
`;

const unfollowProfileMutation = graphql`
  mutation FollowButtonUnfollowProfileMutation($id: ID!) {
    unfollowProfile(input: { id: $id }) {
      profileFollowId
      followerProfile {
        id
        followingCount
      }
      followeeProfile {
        ...FollowButton_profile
      }
    }
  }
`;

const followFailureMessage = '팔로우 상태를 변경하지 못했습니다.';

const updateProfileCount = (
  profile: RecordProxy | null | undefined,
  field: 'followersCount' | 'followingCount',
  delta: -1 | 1,
) => {
  const count = profile?.getValue(field);
  if (typeof count === 'number') {
    profile?.setValue(Math.max(count + delta, 0), field);
  }
};

const getSelectedProfile = (store: RecordSourceSelectorProxy) =>
  store.getRoot().getLinkedRecord('currentSession')?.getLinkedRecord('selectedProfile');

export function FollowButton({ profile, style }: FollowButtonProps) {
  const environment = useRelayEnvironment();
  const [commitFollow, following] =
    useMutation<FollowButtonFollowProfileMutation>(followProfileMutation);
  const [commitCancel, cancelling] = useMutation<FollowButtonCancelProfileFollowRequestMutation>(
    cancelProfileFollowRequestMutation,
  );
  const [commitUnfollow, unfollowing] =
    useMutation<FollowButtonUnfollowProfileMutation>(unfollowProfileMutation);
  const loading = following || cancelling || unfollowing;
  const { selectedProfileId } = useSession();
  const { showToast } = useToast();
  const environmentGenerationRef = useRelayEnvironmentGeneration();
  const data = useFragment(followButtonProfileFragment, profile);
  const viewerState = data.viewerState;
  const isFollowing = Boolean(viewerState?.follow);
  const isPending = Boolean(viewerState?.followRequest);
  const showFailureToast = () => {
    showToast(followFailureMessage, { tone: 'danger' });
  };
  const invalidateHome = () =>
    environment.commitUpdate((store) => {
      store
        .get(ConnectionHandler.getConnectionID(ROOT_ID, 'PostList_homeTimeline'))
        ?.invalidateRecord();
    });

  if (!viewerState || viewerState.isSelf !== false || !data.followPolicy) {
    return null;
  }

  if (viewerState.profileBlock) {
    return (
      <ProfileBlockAction
        nextBlocked={false}
        profileBlock={viewerState.profileBlock}
        surface="button"
      />
    );
  }

  const toggleFollow = () => {
    if (loading) {
      return;
    }

    const requestGeneration = environmentGenerationRef?.current;

    if (isFollowing) {
      const follower = viewerState.follow?.follower;
      const followerCount = data.followersCount;
      const followingCount = follower?.followingCount;
      const canOptimisticallyUnfollow =
        typeof followerCount === 'number' && typeof followingCount === 'number';

      commitUnfollow({
        onError: showFailureToast,
        onCompleted: (response, errors) => {
          if (errors?.length) {
            if (response?.unfollowProfile?.profileFollowId != null) {
              invalidateHome();
            }
            showFailureToast();
            return;
          }
          invalidateHome();
          if (
            response?.unfollowProfile?.profileFollowId != null &&
            environmentGenerationRef?.current === requestGeneration
          ) {
            trackAnalytics('follow_removed', { result: 'unfollow' });
          }
        },
        optimisticResponse:
          follower && canOptimisticallyUnfollow
            ? {
                unfollowProfile: {
                  profileFollowId: null,
                  followeeProfile: {
                    displayName: data.displayName,
                    followPolicy: data.followPolicy,
                    followersCount: Math.max(followerCount - 1, 0),
                    handle: data.handle,
                    id: data.id,
                    relativeHandle: data.relativeHandle,
                    viewerState: {
                      follow: null,
                      followRequest: null,
                      isSelf: viewerState.isSelf,
                      profileBlock: null,
                    },
                  },
                  followerProfile: {
                    followingCount: Math.max(followingCount - 1, 0),
                    id: follower.id,
                  },
                },
              }
            : undefined,
        variables: { id: data.id },
      });
    } else if (viewerState.followRequest) {
      if (viewerState.followRequest.id.startsWith('client:')) {
        return;
      }
      const followRequestId = viewerState.followRequest.id;
      commitCancel({
        onCompleted: (response, errors) => {
          if (errors?.length) {
            showFailureToast();
            return;
          }
          if (
            response.cancelProfileFollowRequest?.profileFollowRequestId === followRequestId &&
            environmentGenerationRef?.current === requestGeneration
          ) {
            trackAnalytics('follow_removed', { result: 'request_cancelled' });
          }
        },
        onError: showFailureToast,
        optimisticResponse: {
          cancelProfileFollowRequest: {
            profileFollowRequestId: followRequestId,
          },
        },
        variables: { id: followRequestId },
      });
    } else {
      commitFollow({
        onCompleted: (response, errors) => {
          const result = response?.followProfile?.result;
          if (result?.__typename === 'ProfileFollow') {
            invalidateHome();
          }
          const failed = Boolean(errors?.length);
          if (failed) {
            showFailureToast();
            return;
          }
          if (!selectedProfileId) {
            return;
          }

          trackAnalytics('follow_succeeded', {
            result:
              response.followProfile.result.__typename === 'ProfileFollowRequest'
                ? 'request'
                : 'follow',
            selected_profile_id: selectedProfileId,
          });
        },
        onError: showFailureToast,
        optimisticUpdater: (store) => {
          const followee = store.get(data.id);
          const follower = getSelectedProfile(store);
          const state = followee?.getLinkedRecord('viewerState');

          if (data.followPolicy === 'APPROVAL_REQUIRED') {
            const requestId = `client:ProfileFollowRequest:${follower?.getDataID() ?? 'viewer'}:${data.id}`;
            const request = store.create(requestId, 'ProfileFollowRequest');
            request.setValue(requestId, 'id');
            state?.setValue(null, 'follow');
            state?.setLinkedRecord(request, 'followRequest');
            return;
          }

          const follow = store.create(
            `client:ProfileFollow:${follower?.getDataID() ?? 'viewer'}:${data.id}`,
            'ProfileFollow',
          );

          if (follower) {
            follow.setLinkedRecord(follower, 'follower');
          }
          state?.setLinkedRecord(follow, 'follow');
          state?.setValue(null, 'followRequest');
          updateProfileCount(followee, 'followersCount', 1);
          updateProfileCount(follower, 'followingCount', 1);
        },
        variables: { id: data.id },
      });
    }
  };

  return (
    <View style={[styles.root, style]}>
      <Button
        aria-pressed={isFollowing || isPending}
        accessibilityState={{
          busy: loading,
          disabled: loading,
          selected: isFollowing || isPending,
        }}
        disabled={loading}
        onPress={toggleFollow}
        style={styles.relationButton}
        tone={isFollowing || isPending ? 'secondary' : 'primary'}
      >
        {isFollowing ? '팔로잉' : isPending ? '요청됨' : '팔로우'}
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'flex-end' },
  relationButton: { minWidth: 96, width: 96 },
});
