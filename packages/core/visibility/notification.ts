import { and, eq, exists, isNotNull, isNull, not, or, sql } from 'drizzle-orm';
import { alias, unionAll } from 'drizzle-orm/pg-core';
import {
  Accounts,
  Instances,
  Notifications,
  PostContents,
  PostMentions,
  Posts,
  ProfileBlocks,
  ProfileFollowRequests,
  ProfileFollows,
  Profiles,
  Reactions,
} from '../db';
import {
  AccountState,
  InstanceKind,
  InstanceState,
  NotificationKind,
  PostQuoteConsentStatus,
  PostState,
  ProfileState,
} from '../enums';
import { currentPostMentionWhere, visiblePostWhere } from './post';
import { visibleProfileWhere } from './profile';
import { profileBlockVisibilityWhere } from './profile-block';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { DatabaseHandle } from '../db';

const NotificationRecipientProfiles = alias(Profiles, 'notification_availability_recipient');
const NotificationRecipientAccounts = alias(
  Accounts,
  'notification_availability_recipient_account',
);
const NotificationRelatedProfiles = alias(Profiles, 'notification_availability_related_profile');
const NotificationRelatedInstances = alias(Instances, 'notification_availability_related_instance');
const NotificationFollowRequestRecipientInstances = alias(
  Instances,
  'notification_availability_follow_request_recipient_instance',
);
const NotificationReactionRecipientInstances = alias(
  Instances,
  'notification_availability_reaction_recipient_instance',
);
const NotificationSourceReposts = alias(Posts, 'notification_availability_source_repost');
const NotificationRepostRelatedPosts = alias(Posts, 'notification_availability_related_repost');
const NotificationRepostRecipientProfiles = alias(
  Profiles,
  'notification_availability_repost_recipient',
);
const NotificationRepostRecipientInstances = alias(
  Instances,
  'notification_availability_repost_recipient_instance',
);
const NotificationReplyPosts = alias(Posts, 'notification_availability_reply_post');
const NotificationReplyParents = alias(Posts, 'notification_availability_reply_parent');
const NotificationReplyRecipientProfiles = alias(
  Profiles,
  'notification_availability_reply_recipient',
);
const NotificationReplyRecipientInstances = alias(
  Instances,
  'notification_availability_reply_recipient_instance',
);
const NotificationReplyAuthors = alias(Profiles, 'notification_availability_reply_author');
const NotificationReplyAuthorInstances = alias(
  Instances,
  'notification_availability_reply_author_instance',
);
const NotificationQuotePosts = alias(Posts, 'notification_availability_quote_post');
const NotificationQuoteSources = alias(Posts, 'notification_availability_quote_source');
const NotificationQuoteAuthors = alias(Profiles, 'notification_availability_quote_author');
const NotificationQuoteAuthorInstances = alias(
  Instances,
  'notification_availability_quote_author_instance',
);
const NotificationQuoteRecipientProfiles = alias(
  Profiles,
  'notification_availability_quote_recipient',
);
const NotificationQuoteRecipientInstances = alias(
  Instances,
  'notification_availability_quote_recipient_instance',
);
const NotificationMentionPosts = alias(Posts, 'notification_availability_mention_post');
const NotificationMentionAuthors = alias(Profiles, 'notification_availability_mention_author');
const NotificationMentionAuthorInstances = alias(
  Instances,
  'notification_availability_mention_author_instance',
);
const NotificationMentionRecipientProfiles = alias(
  Profiles,
  'notification_availability_mention_recipient',
);
const NotificationMentionRecipientInstances = alias(
  Instances,
  'notification_availability_mention_recipient_instance',
);
const NotificationPostEditedContents = alias(
  PostContents,
  'notification_availability_post_edited_content',
);
const NotificationPostEditedPosts = alias(Posts, 'notification_availability_post_edited_post');
const NotificationPostEditedAuthors = alias(
  Profiles,
  'notification_availability_post_edited_author',
);
const NotificationPostEditedAuthorInstances = alias(
  Instances,
  'notification_availability_post_edited_author_instance',
);
const NotificationPostEditedRecipientProfiles = alias(
  Profiles,
  'notification_availability_post_edited_recipient',
);
const NotificationPostEditedRecipientInstances = alias(
  Instances,
  'notification_availability_post_edited_recipient_instance',
);

export type NotificationSourceAvailabilityOptions = {
  /**
   * API reads keep the Recipient's current visibility checks. Cleanup passes
   * false so a recoverable Recipient state never becomes a deletion reason.
   */
  readonly includeRecipientAvailability?: boolean;
};

const isRecipientAvailable = ({
  includeRecipientAvailability,
  profile,
  instance,
  requireLocalInstance = false,
}: {
  readonly includeRecipientAvailability: boolean;
  readonly profile: {
    readonly state: AnyPgColumn;
  };
  readonly instance: {
    readonly kind: AnyPgColumn;
    readonly state: AnyPgColumn;
  };
  readonly requireLocalInstance?: boolean;
}) => {
  if (!includeRecipientAvailability) {
    return undefined;
  }

  return and(
    eq(profile.state, ProfileState.ACTIVE),
    requireLocalInstance ? eq(instance.kind, InstanceKind.LOCAL) : undefined,
    eq(instance.state, InstanceState.ACTIVE),
  );
};

const relatedProfileAvailability = ({
  database,
  includeRecipientAvailability,
  profile,
  instance,
  recipientProfileId,
}: {
  readonly includeRecipientAvailability: boolean;
  readonly database: DatabaseHandle;
  readonly profile: {
    readonly id: AnyPgColumn;
    readonly state: AnyPgColumn;
  };
  readonly instance: {
    readonly state: AnyPgColumn;
  };
  readonly recipientProfileId: AnyPgColumn;
}) => {
  const visible = visibleProfileWhere({ instance, profile });

  // A malformed historical row may use the Recipient as its Related Profile.
  // Cleanup must still preserve it when the only unavailable fact is the
  // Recipient's own recoverable state.
  return includeRecipientAvailability
    ? and(
        visible,
        profileBlockVisibilityWhere({
          database,
          ownerProfileId: recipientProfileId,
          targetProfileId: profile.id,
        }),
        profileBlockVisibilityWhere({
          database,
          ownerProfileId: profile.id,
          targetProfileId: recipientProfileId,
        }),
      )!
    : or(eq(profile.id, Notifications.recipientProfileId), visible)!;
};

/**
 * Notification kinds whose source/related-object contract is represented by
 * this predicate. Operational notifications are intentionally excluded: they
 * are Account notifications and do not have a source relationship to sweep.
 */
export const notificationSourceAvailabilityKinds = [
  NotificationKind.FOLLOW,
  NotificationKind.FOLLOW_REQUEST,
  NotificationKind.REACTION,
  NotificationKind.REPOST,
  NotificationKind.REPLY,
  NotificationKind.QUOTE,
  NotificationKind.MENTION,
  NotificationKind.POST_EDITED,
] as const;

/**
 * Builds the canonical viewer-independent Notification source/related-object
 * availability predicate. API callers add Account-Profile membership around
 * this predicate. Cleanup callers pass `includeRecipientAvailability: false`
 * to keep Recipient inactivity/suspension out of physical-delete eligibility.
 */
export const notificationSourceAvailabilityWhere = (
  database: DatabaseHandle,
  { includeRecipientAvailability = true }: NotificationSourceAvailabilityOptions = {},
) => {
  // Follow visibility historically checks only the Recipient Profile state;
  // keep that API contract and avoid introducing an unjoined Instance alias.
  const recipientAvailability = includeRecipientAvailability
    ? eq(NotificationRecipientProfiles.state, ProfileState.ACTIVE)
    : undefined;
  const followRequestRecipientAvailability = isRecipientAvailable({
    includeRecipientAvailability,
    profile: NotificationRecipientProfiles,
    instance: NotificationFollowRequestRecipientInstances,
    requireLocalInstance: true,
  });
  const reactionRecipientAvailability = isRecipientAvailable({
    includeRecipientAvailability,
    profile: NotificationRecipientProfiles,
    instance: NotificationReactionRecipientInstances,
    requireLocalInstance: true,
  });
  const repostRecipientAvailability = isRecipientAvailable({
    includeRecipientAvailability,
    profile: NotificationRepostRecipientProfiles,
    instance: NotificationRepostRecipientInstances,
    requireLocalInstance: true,
  });
  const replyRecipientAvailability = isRecipientAvailable({
    includeRecipientAvailability,
    profile: NotificationReplyRecipientProfiles,
    instance: NotificationReplyRecipientInstances,
    requireLocalInstance: true,
  });
  const quoteRecipientAvailability = isRecipientAvailable({
    includeRecipientAvailability,
    profile: NotificationQuoteRecipientProfiles,
    instance: NotificationQuoteRecipientInstances,
    requireLocalInstance: true,
  });

  const profileSourceAvailability = exists(
    unionAll(
      database
        .select({ id: ProfileFollows.id })
        .from(ProfileFollows)
        .innerJoin(
          NotificationRecipientProfiles,
          eq(NotificationRecipientProfiles.id, ProfileFollows.followeeProfileId),
        )
        .innerJoin(
          NotificationRelatedProfiles,
          eq(NotificationRelatedProfiles.id, ProfileFollows.followerProfileId),
        )
        .innerJoin(
          NotificationRelatedInstances,
          eq(NotificationRelatedInstances.id, NotificationRelatedProfiles.instanceId),
        )
        .where(
          and(
            eq(Notifications.kind, NotificationKind.FOLLOW),
            eq(ProfileFollows.id, Notifications.sourceId),
            eq(ProfileFollows.followeeProfileId, Notifications.recipientProfileId),
            recipientAvailability,
            relatedProfileAvailability({
              database,
              includeRecipientAvailability,
              instance: NotificationRelatedInstances,
              profile: NotificationRelatedProfiles,
              recipientProfileId: Notifications.recipientProfileId,
            }),
          ),
        ),
      database
        .select({ id: ProfileFollowRequests.id })
        .from(ProfileFollowRequests)
        .innerJoin(
          NotificationRecipientProfiles,
          eq(NotificationRecipientProfiles.id, ProfileFollowRequests.followeeProfileId),
        )
        .innerJoin(
          NotificationFollowRequestRecipientInstances,
          eq(
            NotificationFollowRequestRecipientInstances.id,
            NotificationRecipientProfiles.instanceId,
          ),
        )
        .innerJoin(
          NotificationRelatedProfiles,
          eq(NotificationRelatedProfiles.id, ProfileFollowRequests.followerProfileId),
        )
        .innerJoin(
          NotificationRelatedInstances,
          eq(NotificationRelatedInstances.id, NotificationRelatedProfiles.instanceId),
        )
        .where(
          and(
            eq(Notifications.kind, NotificationKind.FOLLOW_REQUEST),
            eq(ProfileFollowRequests.id, Notifications.sourceId),
            eq(ProfileFollowRequests.followeeProfileId, Notifications.recipientProfileId),
            followRequestRecipientAvailability,
            relatedProfileAvailability({
              database,
              includeRecipientAvailability,
              instance: NotificationRelatedInstances,
              profile: NotificationRelatedProfiles,
              recipientProfileId: Notifications.recipientProfileId,
            }),
          ),
        ),
      database
        .select({ id: Reactions.id })
        .from(Reactions)
        .innerJoin(Posts, eq(Posts.id, Reactions.postId))
        .innerJoin(
          NotificationRelatedProfiles,
          eq(NotificationRelatedProfiles.id, Reactions.profileId),
        )
        .innerJoin(
          NotificationRelatedInstances,
          eq(NotificationRelatedInstances.id, NotificationRelatedProfiles.instanceId),
        )
        .innerJoin(
          NotificationRecipientProfiles,
          eq(NotificationRecipientProfiles.id, Posts.profileId),
        )
        .innerJoin(
          NotificationReactionRecipientInstances,
          eq(NotificationReactionRecipientInstances.id, NotificationRecipientProfiles.instanceId),
        )
        .where(
          and(
            eq(Notifications.kind, NotificationKind.REACTION),
            eq(Reactions.id, Notifications.sourceId),
            eq(Posts.profileId, Notifications.recipientProfileId),
            eq(Posts.state, PostState.ACTIVE),
            reactionRecipientAvailability,
            relatedProfileAvailability({
              database,
              includeRecipientAvailability,
              instance: NotificationRelatedInstances,
              profile: NotificationRelatedProfiles,
              recipientProfileId: Notifications.recipientProfileId,
            }),
          ),
        ),
      database
        .select({ id: NotificationSourceReposts.id })
        .from(NotificationSourceReposts)
        .where(
          and(
            eq(Notifications.kind, NotificationKind.REPOST),
            eq(NotificationSourceReposts.id, Notifications.sourceId),
            eq(NotificationSourceReposts.state, PostState.ACTIVE),
            isNull(NotificationSourceReposts.currentContentId),
            isNull(NotificationSourceReposts.replyParentId),
            exists(
              database
                .select({ id: NotificationRelatedProfiles.id })
                .from(NotificationRelatedProfiles)
                .innerJoin(
                  NotificationRelatedInstances,
                  eq(NotificationRelatedInstances.id, NotificationRelatedProfiles.instanceId),
                )
                .where(
                  and(
                    eq(NotificationRelatedProfiles.id, NotificationSourceReposts.profileId),
                    relatedProfileAvailability({
                      database,
                      includeRecipientAvailability,
                      instance: NotificationRelatedInstances,
                      profile: NotificationRelatedProfiles,
                      recipientProfileId: Notifications.recipientProfileId,
                    }),
                  ),
                ),
            ),
            exists(
              database
                .select({ id: NotificationRepostRelatedPosts.id })
                .from(NotificationRepostRelatedPosts)
                .innerJoin(
                  NotificationRepostRecipientProfiles,
                  eq(
                    NotificationRepostRecipientProfiles.id,
                    NotificationRepostRelatedPosts.profileId,
                  ),
                )
                .innerJoin(
                  NotificationRepostRecipientInstances,
                  eq(
                    NotificationRepostRecipientInstances.id,
                    NotificationRepostRecipientProfiles.instanceId,
                  ),
                )
                .where(
                  and(
                    eq(NotificationRepostRelatedPosts.id, NotificationSourceReposts.repostSourceId),
                    eq(NotificationRepostRelatedPosts.profileId, Notifications.recipientProfileId),
                    isNotNull(NotificationRepostRelatedPosts.currentContentId),
                    repostRecipientAvailability,
                    visiblePostWhere({
                      post: NotificationRepostRelatedPosts,
                      profileVisible: includeRecipientAvailability
                        ? sql<boolean>`${visibleProfileWhere({
                            instance: NotificationRepostRecipientInstances,
                            profile: NotificationRepostRecipientProfiles,
                          })}`
                        : sql<boolean>`true`,
                      viewerProfileId: Notifications.recipientProfileId,
                      db: database,
                      includeProfileBlock: includeRecipientAvailability,
                    }),
                  ),
                ),
            ),
          ),
        ),
      database
        .select({ id: NotificationReplyPosts.id })
        .from(NotificationReplyPosts)
        .where(
          and(
            eq(Notifications.kind, NotificationKind.REPLY),
            eq(NotificationReplyPosts.id, Notifications.sourceId),
            exists(
              database
                .select({ id: NotificationReplyParents.id })
                .from(NotificationReplyParents)
                .innerJoin(
                  NotificationReplyRecipientProfiles,
                  eq(NotificationReplyRecipientProfiles.id, NotificationReplyParents.profileId),
                )
                .innerJoin(
                  NotificationReplyRecipientInstances,
                  eq(
                    NotificationReplyRecipientInstances.id,
                    NotificationReplyRecipientProfiles.instanceId,
                  ),
                )
                .where(
                  and(
                    eq(NotificationReplyParents.id, NotificationReplyPosts.replyParentId),
                    eq(NotificationReplyParents.profileId, Notifications.recipientProfileId),
                    replyRecipientAvailability,
                  ),
                ),
            ),
            exists(
              database
                .select({ id: NotificationReplyAuthors.id })
                .from(NotificationReplyAuthors)
                .innerJoin(
                  NotificationReplyAuthorInstances,
                  eq(NotificationReplyAuthorInstances.id, NotificationReplyAuthors.instanceId),
                )
                .where(
                  and(
                    eq(NotificationReplyAuthors.id, NotificationReplyPosts.profileId),
                    visiblePostWhere({
                      post: NotificationReplyPosts,
                      profileVisible: sql<boolean>`${relatedProfileAvailability({
                        database,
                        includeRecipientAvailability,
                        instance: NotificationReplyAuthorInstances,
                        profile: NotificationReplyAuthors,
                        recipientProfileId: Notifications.recipientProfileId,
                      })}`,
                      viewerProfileId: Notifications.recipientProfileId,
                      db: database,
                      includeProfileBlock: includeRecipientAvailability,
                    }),
                  ),
                ),
            ),
          ),
        ),
      database
        .select({ id: NotificationMentionPosts.id })
        .from(NotificationMentionPosts)
        .innerJoin(
          NotificationMentionAuthors,
          eq(NotificationMentionAuthors.id, NotificationMentionPosts.profileId),
        )
        .innerJoin(
          NotificationMentionAuthorInstances,
          eq(NotificationMentionAuthorInstances.id, NotificationMentionAuthors.instanceId),
        )
        .innerJoin(
          NotificationMentionRecipientProfiles,
          eq(NotificationMentionRecipientProfiles.id, Notifications.recipientProfileId),
        )
        .innerJoin(
          NotificationMentionRecipientInstances,
          eq(
            NotificationMentionRecipientInstances.id,
            NotificationMentionRecipientProfiles.instanceId,
          ),
        )
        .where(
          and(
            eq(Notifications.kind, NotificationKind.MENTION),
            eq(NotificationMentionPosts.id, Notifications.sourceId),
            isRecipientAvailable({
              includeRecipientAvailability,
              profile: NotificationMentionRecipientProfiles,
              instance: NotificationMentionRecipientInstances,
              requireLocalInstance: true,
            }),
            exists(
              database
                .select({ postContentId: PostMentions.postContentId })
                .from(PostContents)
                .innerJoin(
                  PostMentions,
                  and(
                    currentPostMentionWhere({
                      postId: NotificationMentionPosts.id,
                      postContentId: NotificationMentionPosts.currentContentId,
                    }),
                    eq(PostMentions.profileId, Notifications.recipientProfileId),
                  ),
                )
                .where(
                  and(
                    eq(PostContents.id, NotificationMentionPosts.currentContentId),
                    eq(PostContents.postId, NotificationMentionPosts.id),
                  ),
                ),
            ),
            // The author-to-recipient direction is in visiblePostWhere; cleanup
            // still checks the inverse without deleting for Recipient downtime.
            includeRecipientAvailability
              ? undefined
              : profileBlockVisibilityWhere({
                  database,
                  ownerProfileId: Notifications.recipientProfileId,
                  targetProfileId: NotificationMentionAuthors.id,
                }),
            visiblePostWhere({
              post: NotificationMentionPosts,
              profileVisible: sql<boolean>`${relatedProfileAvailability({
                database,
                includeRecipientAvailability,
                instance: NotificationMentionAuthorInstances,
                profile: NotificationMentionAuthors,
                recipientProfileId: Notifications.recipientProfileId,
              })}`,
              viewerProfileId: Notifications.recipientProfileId,
              db: database,
            }),
          ),
        ),
      database
        .select({ id: NotificationQuotePosts.id })
        .from(NotificationQuotePosts)
        .innerJoin(
          NotificationQuoteSources,
          eq(NotificationQuoteSources.id, NotificationQuotePosts.repostSourceId),
        )
        .innerJoin(
          NotificationQuoteRecipientProfiles,
          eq(NotificationQuoteRecipientProfiles.id, NotificationQuoteSources.profileId),
        )
        .innerJoin(
          NotificationQuoteRecipientInstances,
          eq(NotificationQuoteRecipientInstances.id, NotificationQuoteRecipientProfiles.instanceId),
        )
        .innerJoin(
          NotificationQuoteAuthors,
          eq(NotificationQuoteAuthors.id, NotificationQuotePosts.profileId),
        )
        .innerJoin(
          NotificationQuoteAuthorInstances,
          eq(NotificationQuoteAuthorInstances.id, NotificationQuoteAuthors.instanceId),
        )
        .where(
          and(
            eq(Notifications.kind, NotificationKind.QUOTE),
            eq(NotificationQuotePosts.id, Notifications.sourceId),
            eq(NotificationQuoteSources.profileId, Notifications.recipientProfileId),
            eq(NotificationQuotePosts.state, PostState.ACTIVE),
            isNotNull(NotificationQuotePosts.currentContentId),
            eq(NotificationQuoteSources.state, PostState.ACTIVE),
            isNotNull(NotificationQuoteSources.currentContentId),
            or(
              isNull(NotificationQuotePosts.quoteConsentStatus),
              eq(NotificationQuotePosts.quoteConsentStatus, PostQuoteConsentStatus.APPROVED),
            ),
            quoteRecipientAvailability,
            not(
              exists(
                database
                  .select({ id: ProfileBlocks.id })
                  .from(ProfileBlocks)
                  .where(
                    or(
                      and(
                        eq(ProfileBlocks.ownerProfileId, Notifications.recipientProfileId),
                        eq(ProfileBlocks.targetProfileId, NotificationQuotePosts.profileId),
                      ),
                      and(
                        eq(ProfileBlocks.ownerProfileId, NotificationQuotePosts.profileId),
                        eq(ProfileBlocks.targetProfileId, Notifications.recipientProfileId),
                      ),
                    ),
                  ),
              ),
            ),
            visiblePostWhere({
              post: NotificationQuotePosts,
              profileVisible: sql<boolean>`${relatedProfileAvailability({
                database,
                includeRecipientAvailability,
                instance: NotificationQuoteAuthorInstances,
                profile: NotificationQuoteAuthors,
                recipientProfileId: Notifications.recipientProfileId,
              })}`,
              viewerProfileId: Notifications.recipientProfileId,
              db: database,
            }),
            visiblePostWhere({
              post: NotificationQuoteSources,
              profileVisible: includeRecipientAvailability
                ? sql<boolean>`${visibleProfileWhere({
                    instance: NotificationQuoteRecipientInstances,
                    profile: NotificationQuoteRecipientProfiles,
                  })}`
                : sql<boolean>`true`,
              viewerProfileId: Notifications.recipientProfileId,
              db: database,
            }),
          ),
        ),
      database
        .select({ id: NotificationPostEditedContents.id })
        .from(NotificationPostEditedContents)
        .innerJoin(
          NotificationPostEditedPosts,
          eq(NotificationPostEditedPosts.id, NotificationPostEditedContents.postId),
        )
        .innerJoin(
          NotificationPostEditedAuthors,
          eq(NotificationPostEditedAuthors.id, NotificationPostEditedPosts.profileId),
        )
        .innerJoin(
          NotificationPostEditedAuthorInstances,
          eq(NotificationPostEditedAuthorInstances.id, NotificationPostEditedAuthors.instanceId),
        )
        .innerJoin(
          NotificationPostEditedRecipientProfiles,
          eq(NotificationPostEditedRecipientProfiles.id, Notifications.recipientProfileId),
        )
        .innerJoin(
          NotificationPostEditedRecipientInstances,
          eq(
            NotificationPostEditedRecipientInstances.id,
            NotificationPostEditedRecipientProfiles.instanceId,
          ),
        )
        .where(
          and(
            eq(Notifications.kind, NotificationKind.POST_EDITED),
            eq(NotificationPostEditedContents.id, Notifications.sourceId),
            isRecipientAvailable({
              includeRecipientAvailability,
              profile: NotificationPostEditedRecipientProfiles,
              instance: NotificationPostEditedRecipientInstances,
              requireLocalInstance: true,
            }),
            includeRecipientAvailability
              ? undefined
              : profileBlockVisibilityWhere({
                  database,
                  ownerProfileId: Notifications.recipientProfileId,
                  targetProfileId: NotificationPostEditedAuthors.id,
                }),
            visiblePostWhere({
              post: NotificationPostEditedPosts,
              profileVisible: sql<boolean>`${relatedProfileAvailability({
                database,
                includeRecipientAvailability,
                instance: NotificationPostEditedAuthorInstances,
                profile: NotificationPostEditedAuthors,
                recipientProfileId: Notifications.recipientProfileId,
              })}`,
              viewerProfileId: Notifications.recipientProfileId,
              db: database,
            }),
          ),
        ),
    ),
  );

  return or(
    profileSourceAvailability,
    and(
      eq(Notifications.kind, NotificationKind.OPERATIONAL),
      includeRecipientAvailability
        ? exists(
            database
              .select({ id: NotificationRecipientAccounts.id })
              .from(NotificationRecipientAccounts)
              .where(
                and(
                  eq(NotificationRecipientAccounts.id, Notifications.recipientAccountId),
                  eq(NotificationRecipientAccounts.state, AccountState.ACTIVE),
                ),
              ),
          )
        : undefined,
    ),
  )!;
};
