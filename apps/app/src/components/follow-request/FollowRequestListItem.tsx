import { CheckIcon, XIcon } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { graphql, useFragment, useMutation } from 'react-relay';
import { trackAnalytics } from '@/analytics/client';
import { ProfileListItemContent } from '@/components/profile/ProfileListItemContent';
import { ProfileListItemRow } from '@/components/profile/ProfileListItemRow';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { LoadingIndicator } from '@/components/ui/LoadingIndicator';
import { useToast } from '@/components/ui/ToastProvider';
import { useRelayEnvironmentGeneration } from '@/relay/RelayEnvironmentBoundary';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSizes, space } from '@/theme/tokens';
import type { Href } from 'expo-router';
import type { FollowRequestListItem_request$key } from './__generated__/FollowRequestListItem_request.graphql';
import type { FollowRequestListItemApproveMutation } from './__generated__/FollowRequestListItemApproveMutation.graphql';
import type { FollowRequestListItemRejectMutation } from './__generated__/FollowRequestListItemRejectMutation.graphql';

type FollowRequestAction = 'approve' | 'reject';

type FollowRequestListItemProps = {
  connectionId: string;
  request: FollowRequestListItem_request$key;
};

const followRequestListItemFragment = graphql`
  fragment FollowRequestListItem_request on ProfileFollowRequest {
    id
    follower {
      id
      displayName
      handle
      relativeHandle
      ...ProfileListItemRow_profile
    }
  }
`;

const approveFollowRequestMutation = graphql`
  mutation FollowRequestListItemApproveMutation($connections: [ID!]!, $id: ID!) {
    approveProfileFollowRequest(input: { id: $id }) {
      profileFollowRequestId @deleteEdge(connections: $connections)
      profileFollowRequestId @deleteRecord
      followerProfile {
        id
        followingCount
      }
      followeeProfile {
        followersCount
        id
      }
      profileFollow {
        id
        follower {
          id
        }
        followee {
          id
        }
      }
    }
  }
`;

const rejectFollowRequestMutation = graphql`
  mutation FollowRequestListItemRejectMutation($connections: [ID!]!, $id: ID!) {
    rejectProfileFollowRequest(input: { id: $id }) {
      profileFollowRequestId @deleteEdge(connections: $connections)
      profileFollowRequestId @deleteRecord
      followeeProfile {
        id
      }
    }
  }
`;

export function FollowRequestListItem({ connectionId, request }: FollowRequestListItemProps) {
  const { showToast } = useToast();
  const data = useFragment(followRequestListItemFragment, request);
  const [commitApprove] = useMutation<FollowRequestListItemApproveMutation>(
    approveFollowRequestMutation,
  );
  const [commitReject] = useMutation<FollowRequestListItemRejectMutation>(
    rejectFollowRequestMutation,
  );
  const environmentGenerationRef = useRelayEnvironmentGeneration();
  const [pendingAction, setPendingAction] = useState<FollowRequestAction | null>(null);
  const follower = data.follower;
  const name = follower ? follower.displayName || follower.handle : '확인할 수 없는 프로필';
  const busy = pendingAction !== null;

  const handleFailure = (action: FollowRequestAction) => {
    setPendingAction(null);
    showToast(
      `팔로우 요청을 ${action === 'approve' ? '승인' : '거절'}하지 못했어요. 다시 시도해주세요.`,
      { tone: 'danger' },
    );
  };

  const commit = (action: FollowRequestAction) => {
    if (busy) {
      return;
    }

    setPendingAction(action);
    const requestGeneration = environmentGenerationRef?.current;
    const complete = (
      result: 'accepted' | 'rejected',
      requestId: string | null | undefined,
      errors: ReadonlyArray<unknown> | null | undefined,
    ) => {
      if (errors?.length) {
        handleFailure(action);
        return;
      }
      setPendingAction(null);
      if (requestId === data.id && environmentGenerationRef?.current === requestGeneration) {
        trackAnalytics('follow_request_responded', { result });
      }
    };
    const onError = () => handleFailure(action);

    if (action === 'approve') {
      commitApprove({
        onCompleted: (response, errors) =>
          complete(
            'accepted',
            response.approveProfileFollowRequest?.profileFollowRequestId,
            errors,
          ),
        onError,
        variables: { connections: [connectionId], id: data.id },
      });
      return;
    }

    commitReject({
      onCompleted: (response, errors) =>
        complete('rejected', response.rejectProfileFollowRequest?.profileFollowRequestId, errors),
      onError,
      variables: { connections: [connectionId], id: data.id },
    });
  };

  const actions = (
    <View style={styles.actions}>
      {follower ? (
        <FollowRequestActionButton
          action="approve"
          busy={busy}
          name={name}
          onPress={() => commit('approve')}
          pending={pendingAction === 'approve'}
        />
      ) : null}
      <FollowRequestActionButton
        action="reject"
        busy={busy}
        name={name}
        onPress={() => commit('reject')}
        pending={pendingAction === 'reject'}
      />
    </View>
  );

  return follower ? (
    <ProfileListItemRow
      href={`/${follower.relativeHandle}` as Href}
      linkAccessibilityLabel={`${name} 프로필로 이동`}
      profile={follower}
    >
      {actions}
    </ProfileListItemRow>
  ) : (
    <ProfileListItemContent avatarLabel={name} displayName={name}>
      {actions}
    </ProfileListItemContent>
  );
}

function FollowRequestActionButton({
  action,
  busy,
  name,
  onPress,
  pending,
}: {
  action: FollowRequestAction;
  busy: boolean;
  name: string;
  onPress: () => void;
  pending: boolean;
}) {
  const theme = useTheme();
  const label = action === 'approve' ? '승인' : '거절';
  const iconTone = busy ? 'disabled' : 'default';

  return (
    <IconButton
      accessibilityLabel={`${name} 팔로우 요청 ${label}`}
      accessibilityState={{ busy: pending, disabled: busy }}
      disabled={busy}
      onPress={onPress}
    >
      {pending ? (
        <LoadingIndicator
          accessibilityLabel={`${name} 팔로우 요청 ${label} 처리 중`}
          accessible={false}
          aria-hidden
          color={theme.foregroundPrimary}
          size="small"
          style={styles.spinner}
        />
      ) : action === 'approve' ? (
        <Icon icon={CheckIcon} size={20} tone={iconTone} />
      ) : (
        <Icon icon={XIcon} size={20} tone={iconTone} />
      )}
    </IconButton>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexShrink: 0, gap: space[8] },
  spinner: { height: iconSizes[16], width: iconSizes[16] },
});
