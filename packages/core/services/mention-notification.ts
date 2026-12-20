import { and, eq, inArray, isNotNull, ne } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  getDatabaseConnection,
  Instances,
  Notifications,
  PostContents,
  PostMentions,
  Posts,
  ProfileFollows,
  Profiles,
} from '../db';
import { InstanceKind, InstanceState, NotificationKind, ProfileState } from '../enums';
import { currentPostMentionWhere, postVisibilityCondition } from '../visibility/post';
import { materializeNotification } from './notification-policy';
import { materializeReplyNotificationIfEligible } from './quote-notification-coordination';
import type { Database, Transaction } from '../db';
import type { NotificationEventCollector } from '../notification/events';

const MentionAuthors = alias(Profiles, 'mention_notification_author');
const MentionAuthorInstances = alias(Instances, 'mention_notification_author_instance');
const MentionRecipients = alias(Profiles, 'mention_notification_recipient');
const MentionRecipientInstances = alias(Instances, 'mention_notification_recipient_instance');

type EligibleMentionCandidate = {
  readonly actorAccountId: string | null;
  readonly recipientProfileId: string;
  readonly relatedProfileId: string;
};

const findEligibleMentionCandidates = async (
  database: Transaction,
  postId: string,
  recipientProfileId?: string,
): Promise<EligibleMentionCandidate[]> =>
  database
    .select({
      actorAccountId: Posts.actorAccountId,
      recipientProfileId: PostMentions.profileId,
      relatedProfileId: Posts.profileId,
    })
    .from(Posts)
    .innerJoin(
      PostContents,
      and(eq(PostContents.id, Posts.currentContentId), eq(PostContents.postId, Posts.id)),
    )
    .innerJoin(
      PostMentions,
      currentPostMentionWhere({
        postId: Posts.id,
        postContentId: Posts.currentContentId,
      }),
    )
    .innerJoin(MentionAuthors, eq(MentionAuthors.id, Posts.profileId))
    .innerJoin(MentionAuthorInstances, eq(MentionAuthorInstances.id, MentionAuthors.instanceId))
    .innerJoin(MentionRecipients, eq(MentionRecipients.id, PostMentions.profileId))
    .innerJoin(
      MentionRecipientInstances,
      eq(MentionRecipientInstances.id, MentionRecipients.instanceId),
    )
    .leftJoin(
      ProfileFollows,
      and(
        eq(ProfileFollows.followerProfileId, MentionRecipients.id),
        eq(ProfileFollows.followeeProfileId, Posts.profileId),
      ),
    )
    .where(
      and(
        eq(Posts.id, postId),
        recipientProfileId === undefined ? undefined : eq(MentionRecipients.id, recipientProfileId),
        eq(MentionRecipients.state, ProfileState.ACTIVE),
        eq(MentionRecipientInstances.kind, InstanceKind.LOCAL),
        eq(MentionRecipientInstances.state, InstanceState.ACTIVE),
        postVisibilityCondition({
          columns: {
            authorProfileId: Posts.profileId,
            authorVisible: and(
              eq(MentionAuthors.state, ProfileState.ACTIVE),
              ne(MentionAuthorInstances.state, InstanceState.SUSPENDED),
            )!,
            postContentId: Posts.currentContentId,
            postId: Posts.id,
            postState: Posts.state,
            postVisibility: Posts.visibility,
          },
          viewerFollowsAuthor: isNotNull(ProfileFollows.id),
          viewerProfileId: MentionRecipients.id,
        }),
      ),
    );

const materializeMentionCandidateIfEligible = async (
  database: Transaction,
  postId: string,
  { actorAccountId, recipientProfileId, relatedProfileId }: EligibleMentionCandidate,
  eventCollector?: NotificationEventCollector,
): Promise<string[]> => {
  const existingRepresentative = await database
    .select({ id: Notifications.id })
    .from(Notifications)
    .where(
      and(
        eq(Notifications.sourceId, postId),
        eq(Notifications.recipientProfileId, recipientProfileId),
        inArray(Notifications.kind, [NotificationKind.REPLY, NotificationKind.QUOTE]),
      ),
    )
    .limit(1)
    .then((rows) => rows[0]);

  if (existingRepresentative) {
    return [];
  }

  return materializeNotification(
    database,
    {
      actorAccountId,
      kind: NotificationKind.MENTION,
      recipientProfileId,
      relatedProfileId,
      sourceId: postId,
    },
    eventCollector,
  );
};

export const materializeMentionNotificationIfEligible = async (
  database: Transaction,
  postId: string,
  recipientProfileId: string,
  eventCollector?: NotificationEventCollector,
): Promise<string[]> => {
  const [candidate] = await findEligibleMentionCandidates(database, postId, recipientProfileId);
  return candidate
    ? materializeMentionCandidateIfEligible(database, postId, candidate, eventCollector)
    : [];
};

export const createMentionNotification = async (
  postId: string,
  handle?: Database,
  eventCollector?: NotificationEventCollector,
): Promise<string[]> =>
  getDatabaseConnection(handle).transaction(async (tx) => {
    const candidates = await findEligibleMentionCandidates(tx, postId);

    if (candidates.length === 0) {
      return [];
    }

    await materializeReplyNotificationIfEligible(tx, postId, eventCollector);

    const notificationIds: string[] = [];
    for (const candidate of candidates) {
      notificationIds.push(
        ...(await materializeMentionCandidateIfEligible(tx, postId, candidate, eventCollector)),
      );
    }

    return notificationIds;
  });
