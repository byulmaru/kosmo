import { and, eq, exists, isNotNull, isNull, not, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  Instances,
  PostContents,
  PostMentions,
  Posts,
  ProfileFollows,
  ProfileMutes,
  Profiles,
} from '../db';
import { ProfileState } from '../enums';
import { currentPostMentionWhere, visiblePostWhere } from './post';
import { activeViewerProfileWhere, visibleProfileWhere } from './profile';
import { profileBlockVisibilityWhere } from './profile-block';
import type { SQL } from 'drizzle-orm';
import type { DatabaseHandle } from '../db';
import type { ProfileIdExpression } from './profile-block';

const HomeDirectRepostSources = alias(Posts, 'home_post_list_direct_repost_source');
const HomeDirectRepostSourceProfiles = alias(Profiles, 'home_post_list_direct_repost_profile');
const HomeDirectRepostSourceInstances = alias(Instances, 'home_post_list_direct_repost_instance');
const HomePostAuthorProfiles = alias(Profiles, 'home_post_profile_state_author');

const firstVisibleInlinePath = String.raw`$.body.content[*].content[*] ? (!(@.type == "hard_break") && !(@.type == "text" && @.text like_regex "^[\\s\u0085\u00a0\u1680\u2000-\u200f\u2028-\u202f\u205f-\u206f\u3000\ufeff]*$"))`;

export const homePostProfileStateWhere = ({
  db,
}: {
  readonly db: DatabaseHandle;
}): SQL<boolean> => {
  const outerAuthorIsActive = exists(
    db
      .select({ id: HomePostAuthorProfiles.id })
      .from(HomePostAuthorProfiles)
      .where(
        and(
          eq(HomePostAuthorProfiles.id, Posts.profileId),
          eq(HomePostAuthorProfiles.state, ProfileState.ACTIVE),
        ),
      ),
  );
  const directSourceAuthorIsActive = or(
    isNull(Posts.repostSourceId),

    sql<boolean>`exists (${db
      .select({ id: HomeDirectRepostSources.id })
      .from(HomeDirectRepostSources)
      .innerJoin(
        HomeDirectRepostSourceProfiles,
        eq(HomeDirectRepostSourceProfiles.id, HomeDirectRepostSources.profileId),
      )
      .where(
        and(
          eq(HomeDirectRepostSources.id, Posts.repostSourceId),
          eq(HomeDirectRepostSourceProfiles.state, ProfileState.ACTIVE),
        ),
      )} offset 0)`,
  );

  return sql<boolean>`${and(outerAuthorIsActive, directSourceAuthorIsActive)!}`;
};

export const homePostListWhere = ({
  db,
  viewerProfileId,
}: {
  readonly db: DatabaseHandle;
  readonly viewerProfileId: ProfileIdExpression;
}): SQL<boolean> => {
  const followeeWhere = exists(
    db
      .select({ id: ProfileFollows.id })
      .from(ProfileFollows)
      .where(
        and(
          eq(ProfileFollows.followerProfileId, viewerProfileId),
          eq(ProfileFollows.followeeProfileId, Posts.profileId),
          profileBlockVisibilityWhere({
            database: db,
            ownerProfileId: viewerProfileId,
            targetProfileId: Posts.profileId,
          }),
          profileBlockVisibilityWhere({
            database: db,
            ownerProfileId: Posts.profileId,
            targetProfileId: viewerProfileId,
          }),
        ),
      ),
  );
  const startsWithMention = exists(
    db
      .select({ id: PostContents.id })
      .from(PostContents)
      .where(
        and(
          eq(PostContents.id, Posts.currentContentId),
          sql`jsonb_path_query_first(${PostContents.document}, ${firstVisibleInlinePath}::jsonpath) ->> 'type' = 'mention'`,
        ),
      ),
  );
  const mentionsViewerOrFollowee = exists(
    db
      .select({ postContentId: PostMentions.postContentId })
      .from(PostMentions)
      .where(
        and(
          currentPostMentionWhere({
            postId: Posts.id,
            postContentId: Posts.currentContentId,
          }),
          or(
            eq(PostMentions.profileId, viewerProfileId),
            exists(
              db
                .select({ id: ProfileFollows.id })
                .from(ProfileFollows)
                .where(
                  and(
                    eq(ProfileFollows.followerProfileId, viewerProfileId),
                    eq(ProfileFollows.followeeProfileId, PostMentions.profileId),
                  ),
                ),
            ),
          ),
        ),
      ),
  );
  const homeCandidateWhere = or(
    eq(Posts.profileId, viewerProfileId),
    and(followeeWhere, or(not(startsWithMention), mentionsViewerOrFollowee)),
  );

  const postVisibilityWhere = visiblePostWhere({
    post: Posts,
    profileVisible: sql<boolean>`${visibleProfileWhere({ profile: Profiles, instance: Instances })}`,
    viewerProfileId,
    db,
  });
  const directRepostSourceVisibilityWhere = visiblePostWhere({
    post: HomeDirectRepostSources,
    profileVisible: sql<boolean>`${visibleProfileWhere({
      profile: HomeDirectRepostSourceProfiles,
      instance: HomeDirectRepostSourceInstances,
    })}`,
    viewerProfileId,
    db,
  });
  const repostSourceWhere = sql<boolean>`${or(
    isNotNull(Posts.currentContentId),
    isNull(Posts.repostSourceId),
    and(
      isNull(Posts.currentContentId),

      sql<boolean>`exists (${db
        .select({ id: HomeDirectRepostSources.id })
        .from(HomeDirectRepostSources)
        .innerJoin(
          HomeDirectRepostSourceProfiles,
          eq(HomeDirectRepostSourceProfiles.id, HomeDirectRepostSources.profileId),
        )
        .innerJoin(
          HomeDirectRepostSourceInstances,
          eq(HomeDirectRepostSourceInstances.id, HomeDirectRepostSourceProfiles.instanceId),
        )
        .where(
          and(
            eq(HomeDirectRepostSources.id, Posts.repostSourceId),
            isNotNull(HomeDirectRepostSources.currentContentId),
            directRepostSourceVisibilityWhere,
            profileBlockVisibilityWhere({
              database: db,
              ownerProfileId: viewerProfileId,
              targetProfileId: HomeDirectRepostSources.profileId,
            }),
          ),
        )} offset 0)`,
    ),
  )!}`;
  const profileMuteWhere = and(
    not(
      exists(
        db
          .select({ id: ProfileMutes.id })
          .from(ProfileMutes)
          .where(
            and(
              eq(ProfileMutes.ownerProfileId, viewerProfileId),
              eq(ProfileMutes.targetProfileId, Posts.profileId),
              isNull(ProfileMutes.expiresAt),
            ),
          ),
      ),
    ),
    not(
      exists(
        db
          .select({ id: HomeDirectRepostSources.id })
          .from(HomeDirectRepostSources)
          .innerJoin(
            ProfileMutes,
            and(
              eq(ProfileMutes.ownerProfileId, viewerProfileId),
              eq(ProfileMutes.targetProfileId, HomeDirectRepostSources.profileId),
              isNull(ProfileMutes.expiresAt),
            ),
          )
          .where(eq(HomeDirectRepostSources.id, Posts.repostSourceId)),
      ),
    ),
  );

  return sql<boolean>`${and(
    homeCandidateWhere,
    postVisibilityWhere,
    activeViewerProfileWhere({ db, viewerProfileId }),
    homePostProfileStateWhere({ db }),
    profileBlockVisibilityWhere({
      database: db,
      ownerProfileId: viewerProfileId,
      targetProfileId: Posts.profileId,
    }),
    repostSourceWhere,
    profileMuteWhere,
  )!}`;
};
