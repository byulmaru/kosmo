import { readPostContentDocumentV1 } from '@kosmo/core/post-content';
import { useCallback, useRef } from 'react';
import { graphql, useFragment, useMutation } from 'react-relay';
import { trackAnalytics } from '@/analytics/client';
import { resolveAppLink } from '@/lib/appLink';
import { formatTimelineTimestamp } from '@/lib/date';
import { useRelayEnvironmentGeneration } from '@/relay/RelayEnvironmentBoundary';
import { MentionNotificationPost } from './MentionNotificationPost';
import { NotificationListItemView } from './NotificationListItemView';
import { PostEditedNotificationPost } from './PostEditedNotificationPost';
import { QuoteNotificationPost } from './QuoteNotificationPost';
import { ReplyNotificationPost } from './ReplyNotificationPost';
import type { AnalyticsEventProperties } from '@/analytics/events';
import type { PostMediaItem } from '@/components/post/PostMediaImage';
import type { FollowRequestNotificationListItem_notification$key } from './__generated__/FollowRequestNotificationListItem_notification.graphql';
import type { MentionNotificationListItem_notification$key } from './__generated__/MentionNotificationListItem_notification.graphql';
import type { NotificationListItem_notification$key } from './__generated__/NotificationListItem_notification.graphql';
import type { NotificationListItemMarkReadMutation } from './__generated__/NotificationListItemMarkReadMutation.graphql';
import type { OperationalNotificationListItem_notification$key } from './__generated__/OperationalNotificationListItem_notification.graphql';
import type { PostEditedNotificationListItem_notification$key } from './__generated__/PostEditedNotificationListItem_notification.graphql';
import type { QuoteNotificationListItem_notification$key } from './__generated__/QuoteNotificationListItem_notification.graphql';
import type { ReactionNotificationListItem_notification$key } from './__generated__/ReactionNotificationListItem_notification.graphql';
import type { ReplyNotificationListItem_notification$key } from './__generated__/ReplyNotificationListItem_notification.graphql';
import type { RepostNotificationListItem_notification$key } from './__generated__/RepostNotificationListItem_notification.graphql';
import type { SourceUnavailableNotificationKind } from './NotificationListItemView';

type NotificationKind = AnalyticsEventProperties['notification_opened']['kind'];

type NotificationListItemProps = {
  notification: NotificationListItem_notification$key;
};

const notificationFragment = graphql`
  fragment NotificationListItem_notification on FollowNotification {
    id
    createdAt
    readAt
    profile {
      id
      displayName
      relativeHandle
      avatar {
        id
        url
      }
    }
  }
`;

const notificationListItemMarkReadMutation = graphql`
  mutation NotificationListItemMarkReadMutation($ids: [ID!]!) {
    markNotificationRead(input: { ids: $ids }) {
      notifications {
        id
        readAt
      }
      recipientProfiles {
        id
        unreadNotificationCount
      }
    }
  }
`;

function useNotificationRead() {
  const environmentGenerationRef = useRelayEnvironmentGeneration();
  const [commitMarkRead] = useMutation<NotificationListItemMarkReadMutation>(
    notificationListItemMarkReadMutation,
  );
  const countedReadRef = useRef(new Set<string>());
  return useCallback(
    (id: string, readAt: string | null | undefined, kind: NotificationKind) => {
      const requestGeneration = environmentGenerationRef?.current;
      trackAnalytics('notification_opened', { kind });
      commitMarkRead({
        onCompleted: (response) => {
          if (
            readAt === null &&
            !countedReadRef.current.has(id) &&
            environmentGenerationRef?.current === requestGeneration &&
            response.markNotificationRead?.notifications?.some(
              (notification) => notification.id === id && notification.readAt != null,
            )
          ) {
            countedReadRef.current.add(id);
            trackAnalytics('notifications_read', { scope: 'single' });
          }
        },
        onError: () => undefined,
        variables: { ids: [id] },
      });
    },
    [commitMarkRead, environmentGenerationRef],
  );
}

const operationalNotificationFragment = graphql`
  fragment OperationalNotificationListItem_notification on OperationalNotification {
    id
    createdAt
    readAt
    title
    body
    href
  }
`;

export function OperationalNotificationListItem({
  notification,
}: {
  notification: OperationalNotificationListItem_notification$key;
}) {
  const data = useFragment(operationalNotificationFragment, notification);
  const markRead = useNotificationRead();
  const href = resolveAppLink(data.href);

  if (!href) {
    return null;
  }

  return (
    <NotificationListItemView
      body={data.body ?? null}
      href={href}
      kind="operational"
      onNavigate={() => markRead(data.id, data.readAt, 'operational')}
      timestamp={formatTimelineTimestamp(data.createdAt)}
      title={data.title}
      unread={data.readAt === null}
    />
  );
}

const mentionNotificationFragment = graphql`
  fragment MentionNotificationListItem_notification on MentionNotification {
    id
    createdAt
    readAt
    post {
      content {
        id
      }
      ...MentionNotificationPost_post
    }
  }
`;

export function MentionNotificationListItem({
  notification,
}: {
  notification: MentionNotificationListItem_notification$key;
}) {
  const data = useFragment(mentionNotificationFragment, notification);
  const markRead = useNotificationRead();

  if (!data.post || !data.post.content) {
    return (
      <SourceUnavailableNotificationItem
        createdAt={data.createdAt}
        kind="mention"
        readAt={data.readAt}
      />
    );
  }

  return (
    <NotificationListItemView kind="mention" unread={data.readAt === null}>
      <MentionNotificationPost
        onActivate={() => markRead(data.id, data.readAt, 'mention')}
        post={data.post}
      />
    </NotificationListItemView>
  );
}

function actor(profile: {
  avatar?: { url: string | null | undefined } | null;
  displayName: string | null | undefined;
  id: string;
  relativeHandle: string;
}) {
  return {
    avatarUrl: profile.avatar?.url,
    id: profile.id,
    name: profile.displayName || profile.relativeHandle,
    profileHref: `/${profile.relativeHandle}` as const,
  };
}

export function NotificationListItem({ notification }: NotificationListItemProps) {
  const data = useFragment(notificationFragment, notification);
  const markRead = useNotificationRead();

  if (!data.profile) {
    return (
      <SourceUnavailableNotificationItem
        createdAt={data.createdAt}
        kind="follow"
        readAt={data.readAt}
      />
    );
  }

  return (
    <NotificationListItemView
      actors={[actor(data.profile)]}
      href={`/${data.profile.relativeHandle}`}
      kind="follow"
      onNavigate={() => markRead(data.id, data.readAt, 'follow')}
      timestamp={formatTimelineTimestamp(data.createdAt)}
      unread={data.readAt === null}
    />
  );
}

const followRequestNotificationFragment = graphql`
  fragment FollowRequestNotificationListItem_notification on FollowRequestNotification {
    id
    createdAt
    readAt
    followRequest {
      id
    }
    profile {
      id
      displayName
      relativeHandle
      avatar {
        id
        url
      }
    }
  }
`;

export function FollowRequestNotificationListItem({
  notification,
}: {
  notification: FollowRequestNotificationListItem_notification$key;
}) {
  const data = useFragment(followRequestNotificationFragment, notification);
  const markRead = useNotificationRead();

  if (!data.profile || !data.followRequest) {
    return (
      <SourceUnavailableNotificationItem
        createdAt={data.createdAt}
        kind="followRequest"
        readAt={data.readAt}
      />
    );
  }

  return (
    <NotificationListItemView
      actors={[actor(data.profile)]}
      href="/follow-requests"
      kind="followRequest"
      onNavigate={() => markRead(data.id, data.readAt, 'followRequest')}
      timestamp={formatTimelineTimestamp(data.createdAt)}
      unread={data.readAt === null}
    />
  );
}

const reactionNotificationFragment = graphql`
  fragment ReactionNotificationListItem_notification on ReactionNotification {
    id
    createdAt
    readAt
    profile {
      id
      displayName
      relativeHandle
      avatar {
        id
        url
      }
    }
    post {
      id
      profile {
        relativeHandle
      }
      content {
        bodyText
        contentWarning
        document
        media {
          id
          altText
          aiProhibitFilterApplied
          url
        }
      }
    }
  }
`;

export function ReactionNotificationListItem({
  notification,
}: {
  notification: ReactionNotificationListItem_notification$key;
}) {
  const data = useFragment(reactionNotificationFragment, notification);
  const markRead = useNotificationRead();
  const post = data.post;

  if (!data.profile || !post) {
    return (
      <SourceUnavailableNotificationItem
        createdAt={data.createdAt}
        kind="reaction"
        readAt={data.readAt}
      />
    );
  }

  return (
    <NotificationListItemView
      actors={[actor(data.profile)]}
      href={`/${post.profile.relativeHandle}/${post.id}`}
      kind="reaction"
      onNavigate={() => markRead(data.id, data.readAt, 'reaction')}
      preview={toPreview(post)}
      timestamp={formatTimelineTimestamp(data.createdAt)}
      unread={data.readAt === null}
    />
  );
}

const replyNotificationFragment = graphql`
  fragment ReplyNotificationListItem_notification on ReplyNotification {
    id
    createdAt
    readAt
    post {
      content {
        id
      }
      ...ReplyNotificationPost_post
    }
  }
`;

export function ReplyNotificationListItem({
  notification,
}: {
  notification: ReplyNotificationListItem_notification$key;
}) {
  const data = useFragment(replyNotificationFragment, notification);
  const markRead = useNotificationRead();

  if (!data.post || !data.post.content) {
    return (
      <SourceUnavailableNotificationItem
        createdAt={data.createdAt}
        kind="reply"
        readAt={data.readAt}
      />
    );
  }

  return (
    <NotificationListItemView kind="reply" unread={data.readAt === null}>
      <ReplyNotificationPost
        onActivate={() => markRead(data.id, data.readAt, 'reply')}
        post={data.post}
      />
    </NotificationListItemView>
  );
}

const quoteNotificationFragment = graphql`
  fragment QuoteNotificationListItem_notification on QuoteNotification {
    id
    createdAt
    readAt
    post {
      content {
        id
      }
      ...QuoteNotificationPost_post
    }
  }
`;

export function QuoteNotificationListItem({
  notification,
}: {
  notification: QuoteNotificationListItem_notification$key;
}) {
  const data = useFragment(quoteNotificationFragment, notification);
  const markRead = useNotificationRead();

  if (!data.post || !data.post.content) {
    return (
      <SourceUnavailableNotificationItem
        createdAt={data.createdAt}
        kind="quote"
        readAt={data.readAt}
      />
    );
  }

  return (
    <NotificationListItemView kind="quote" unread={data.readAt === null}>
      <QuoteNotificationPost
        onActivate={() => markRead(data.id, data.readAt, 'quote')}
        post={data.post}
      />
    </NotificationListItemView>
  );
}

const postEditedNotificationFragment = graphql`
  fragment PostEditedNotificationListItem_notification on PostEditedNotification {
    id
    createdAt
    readAt
    post {
      content {
        id
      }
      ...PostEditedNotificationPost_post
    }
  }
`;

export function PostEditedNotificationListItem({
  notification,
}: {
  notification: PostEditedNotificationListItem_notification$key;
}) {
  const data = useFragment(postEditedNotificationFragment, notification);
  const markRead = useNotificationRead();

  if (!data.post || !data.post.content) {
    return (
      <SourceUnavailableNotificationItem
        createdAt={data.createdAt}
        kind="postEdited"
        readAt={data.readAt}
      />
    );
  }

  return (
    <NotificationListItemView kind="postEdited" unread={data.readAt === null}>
      <PostEditedNotificationPost
        onActivate={() => markRead(data.id, data.readAt, 'postEdited')}
        post={data.post}
      />
    </NotificationListItemView>
  );
}

const repostNotificationFragment = graphql`
  fragment RepostNotificationListItem_notification on RepostNotification {
    id
    createdAt
    readAt
    profile {
      id
      displayName
      relativeHandle
      avatar {
        id
        url
      }
    }
    post {
      id
      profile {
        relativeHandle
      }
      content {
        bodyText
        contentWarning
        document
        media {
          id
          altText
          aiProhibitFilterApplied
          url
        }
      }
    }
  }
`;

export function RepostNotificationListItem({
  notification,
}: {
  notification: RepostNotificationListItem_notification$key;
}) {
  const data = useFragment(repostNotificationFragment, notification);
  const markRead = useNotificationRead();
  const post = data.post;

  if (!data.profile || !post) {
    return (
      <SourceUnavailableNotificationItem
        createdAt={data.createdAt}
        kind="repost"
        readAt={data.readAt}
      />
    );
  }

  return (
    <NotificationListItemView
      actors={[actor(data.profile)]}
      href={`/${post.profile.relativeHandle}/${post.id}`}
      kind="repost"
      onNavigate={() => markRead(data.id, data.readAt, 'repost')}
      preview={toPreview(post)}
      timestamp={formatTimelineTimestamp(data.createdAt)}
      unread={data.readAt === null}
    />
  );
}

function SourceUnavailableNotificationItem({
  createdAt,
  kind,
  readAt,
}: {
  createdAt: string;
  kind: SourceUnavailableNotificationKind;
  readAt: string | null | undefined;
}) {
  return (
    <NotificationListItemView
      kind={kind}
      sourceUnavailable
      timestamp={formatTimelineTimestamp(createdAt)}
      unread={readAt === null}
    />
  );
}

function toPreview(post: {
  content:
    | {
        bodyText: string;
        contentWarning: string | null | undefined;
        document: unknown;
        media: ReadonlyArray<{
          aiProhibitFilterApplied: boolean | null | undefined;
          altText: string | null | undefined;
          id: string;
          url: string | null | undefined;
        }>;
      }
    | null
    | undefined;
}) {
  const content = post.content;
  if (!content) {
    return null;
  }

  const document = readPostContentDocumentV1(content.document);

  return {
    bodyText: content.bodyText,
    contentWarning: content.contentWarning ?? null,
    media: content.media.map<PostMediaItem>(({ aiProhibitFilterApplied, altText, id, url }) => ({
      altText: altText ?? null,
      aiProhibitFilterApplied,
      id,
      url: url ?? null,
    })),
    sensitiveMedia: document?.body.attrs?.sensitiveMedia === true,
  };
}
