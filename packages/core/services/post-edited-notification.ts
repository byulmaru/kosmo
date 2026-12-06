import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  getDatabaseConnection,
  Instances,
  PostContents,
  PostMentions,
  Posts,
  Profiles,
  Reactions,
} from '../db';
import {
  InstanceKind,
  InstanceState,
  NotificationKind,
  PostQuoteConsentStatus,
  PostState,
  ProfileState,
} from '../enums';
import { currentPostMentionWhere, visiblePostWhere } from '../visibility/post';
import { materializeNotification } from './notification-policy';
import type { Database, Transaction } from '../db';
import type { NotificationEventCollector } from '../notification/events';

const PostEditedAuthors = alias(Profiles, 'post_edited_author');
const PostEditedAuthorInstances = alias(Instances, 'post_edited_author_instance');
const PostEditedRecipients = alias(Profiles, 'post_edited_recipient');
const PostEditedRecipientInstances = alias(Instances, 'post_edited_recipient_instance');

const collectCandidateProfileIds = async (
  database: Transaction,
  postId: string,
  contentId: string,
): Promise<string[]> => {
  const [mentioned, reposters, reactors, quoters] = await Promise.all([
    database
      .select({ profileId: PostMentions.profileId })
      .from(PostMentions)
      .where(currentPostMentionWhere({ postId, postContentId: contentId })),
    database
      .select({ profileId: Posts.profileId })
      .from(Posts)
      .where(
        and(
          eq(Posts.repostSourceId, postId),
          isNull(Posts.currentContentId),
          isNull(Posts.replyParentId),
          eq(Posts.state, PostState.ACTIVE),
        ),
      ),
    database
      .select({ profileId: Reactions.profileId })
      .from(Reactions)
      .where(eq(Reactions.postId, postId)),
    database
      .select({ profileId: Posts.profileId })
      .from(Posts)
      .where(
        and(
          eq(Posts.repostSourceId, postId),
          isNotNull(Posts.currentContentId),
          eq(Posts.state, PostState.ACTIVE),
          or(
            isNull(Posts.quoteConsentStatus),
            eq(Posts.quoteConsentStatus, PostQuoteConsentStatus.APPROVED),
          ),
        ),
      ),
  ]);

  return [
    ...new Set([...mentioned, ...reposters, ...reactors, ...quoters].map((row) => row.profileId)),
  ];
};

export const createPostEditedNotification = async (
  contentId: string,
  actorAccountId: string | null,
  handle?: Database,
  eventCollector?: NotificationEventCollector,
): Promise<string[]> =>
  getDatabaseConnection(handle).transaction(async (tx) => {
    const post = await tx
      .select({
        authorProfileId: Posts.profileId,
        postId: Posts.id,
      })
      .from(PostContents)
      .innerJoin(
        Posts,
        and(eq(Posts.id, PostContents.postId), eq(Posts.currentContentId, PostContents.id)),
      )
      .where(and(eq(PostContents.id, contentId), eq(Posts.state, PostState.ACTIVE)))
      .limit(1)
      .then((rows) => rows[0]);

    if (!post) {
      return [];
    }

    const candidateProfileIds = await collectCandidateProfileIds(tx, post.postId, contentId);

    if (candidateProfileIds.length === 0) {
      return [];
    }

    const recipients = await tx
      .select({ profileId: PostEditedRecipients.id })
      .from(PostEditedRecipients)
      .innerJoin(
        PostEditedRecipientInstances,
        eq(PostEditedRecipientInstances.id, PostEditedRecipients.instanceId),
      )
      .innerJoin(Posts, and(eq(Posts.id, post.postId), eq(Posts.currentContentId, contentId)))
      .innerJoin(PostEditedAuthors, eq(PostEditedAuthors.id, Posts.profileId))
      .innerJoin(
        PostEditedAuthorInstances,
        eq(PostEditedAuthorInstances.id, PostEditedAuthors.instanceId),
      )
      .where(
        and(
          inArray(PostEditedRecipients.id, candidateProfileIds),
          ne(PostEditedRecipients.id, Posts.profileId),
          eq(PostEditedRecipients.state, ProfileState.ACTIVE),
          eq(PostEditedRecipientInstances.kind, InstanceKind.LOCAL),
          eq(PostEditedRecipientInstances.state, InstanceState.ACTIVE),
          visiblePostWhere({
            post: {
              currentContentId: Posts.currentContentId,
              id: Posts.id,
              profileId: Posts.profileId,
              state: Posts.state,
              visibility: Posts.visibility,
            },
            profileVisible: sql<boolean>`${and(
              eq(PostEditedAuthors.state, ProfileState.ACTIVE),
              ne(PostEditedAuthorInstances.state, InstanceState.SUSPENDED),
            )!}`,
            viewerProfileId: PostEditedRecipients.id,
            db: tx,
          }),
        ),
      );

    const notificationIds: string[] = [];
    for (const recipient of recipients) {
      notificationIds.push(
        ...(await materializeNotification(
          tx,
          {
            actorAccountId,
            kind: NotificationKind.POST_EDITED,
            recipientProfileId: recipient.profileId,
            relatedProfileId: post.authorProfileId,
            sourceId: contentId,
          },
          eventCollector,
        )),
      );
    }

    return notificationIds;
  });
