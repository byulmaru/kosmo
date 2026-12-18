import {
  and,
  asc,
  desc,
  eq,
  getColumns,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db, Instances, PostMentions, Posts, ProfileFollows, Profiles } from '../db';
import { homePostListWhere } from '../visibility/home-post-list';
import { currentPostMentionWhere } from '../visibility/post';
import { getCachedHomeTimelinePostIds } from './membership';
import { filterHomeTimelinePosts } from './natural-language-mute';
import type { AnyColumn } from 'drizzle-orm';

type PostRow = typeof Posts.$inferSelect;
const HomeFollowReplyParents = alias(Posts, 'home_timeline_follow_reply_parent');
const HomeFollowRepostSources = alias(Posts, 'home_timeline_follow_repost_source');
const HomeCandidateOwnPosts = alias(Posts, 'home_candidate_own_post');
const HomeCandidateFolloweePosts = alias(Posts, 'home_candidate_followee_post');
const HomeCandidateViewerPosts = alias(Posts, 'home_candidate_viewer_post');
const HomeCandidateReplies = alias(Posts, 'home_candidate_reply');
const homeCandidateBatchSize = 64;
const homeCandidateMaximumBatchSize = 256;
const homeCandidateMaximumBatches = 16;

const homeTimelineFollowCandidateWhere = (
  profileId: string,
  followeeProfileIds: readonly string[],
) => {
  const replyParentAuthorIsFollowee = sql<boolean>`exists (${db
    .select({ id: HomeFollowReplyParents.id })
    .from(HomeFollowReplyParents)
    .where(
      and(
        eq(HomeFollowReplyParents.id, Posts.replyParentId),
        inArray(HomeFollowReplyParents.profileId, followeeProfileIds),
        ne(Posts.profileId, profileId),
      ),
    )} offset 0)`;
  const currentContentMentionsFollowee = sql<boolean>`exists (${db
    .select({ postContentId: PostMentions.postContentId })
    .from(PostMentions)
    .where(
      and(
        currentPostMentionWhere({
          postId: Posts.id,
          postContentId: Posts.currentContentId,
        }),
        inArray(PostMentions.profileId, followeeProfileIds),
        isNotNull(Posts.replyParentId),
        ne(Posts.profileId, profileId),
      ),
    )} offset 0)`;
  const pureRepostSourceAuthorIsFollowee = sql<boolean>`exists (${db
    .select({ id: HomeFollowRepostSources.id })
    .from(HomeFollowRepostSources)
    .where(
      and(
        eq(HomeFollowRepostSources.id, Posts.repostSourceId),
        inArray(HomeFollowRepostSources.profileId, followeeProfileIds),
        isNull(Posts.currentContentId),
        isNull(Posts.replyParentId),
      ),
    )} offset 0)`;

  return or(
    inArray(Posts.profileId, followeeProfileIds),
    replyParentAuthorIsFollowee,
    currentContentMentionsFollowee,
    pureRepostSourceAuthorIsFollowee,
  );
};

export const queryHomeTimeline = async ({
  profileId,
  after,
  before,
  limit,
  inverted = false,
  postIds,
}: {
  readonly profileId: string;
  readonly after?: string;
  readonly before?: string;
  readonly limit: number;
  readonly inverted?: boolean;
  readonly postIds?: readonly string[];
}): Promise<PostRow[]> => {
  if (postIds?.length === 0) {
    return [];
  }

  return db
    .select(getColumns(Posts))
    .from(Posts)
    .innerJoin(Profiles, eq(Profiles.id, Posts.profileId))
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .where(
      and(
        homePostListWhere({ db, viewerProfileId: profileId }),
        postIds === undefined ? undefined : inArray(Posts.id, postIds),
        before ? gt(Posts.id, before) : undefined,
        after ? lt(Posts.id, after) : undefined,
      ),
    )
    .orderBy(inverted ? asc(Posts.id) : desc(Posts.id))
    .limit(limit);
};

export const selectHomeTimelineFollowAffectedPostIds = async ({
  profileId,
  followeeProfileIds,
  postIds,
}: {
  readonly profileId: string;
  readonly followeeProfileIds: readonly string[];
  readonly postIds: readonly string[];
}): Promise<string[]> => {
  if (followeeProfileIds.length === 0 || postIds.length === 0) {
    return [];
  }

  const rows = await db
    .select({ id: Posts.id })
    .from(Posts)
    .where(
      and(
        inArray(Posts.id, postIds),
        homeTimelineFollowCandidateWhere(profileId, followeeProfileIds),
      ),
    )
    .limit(postIds.length);
  return rows.map(({ id }) => id);
};

export const queryHomeTimelineForFollowChanges = async ({
  profileId,
  followeeProfileIds,
  minimumPostId,
  maximumPostId,
  limit,
}: {
  readonly profileId: string;
  readonly followeeProfileIds: readonly string[];
  readonly minimumPostId: string;
  readonly maximumPostId: string;
  readonly limit: number;
}): Promise<PostRow[]> => {
  if (followeeProfileIds.length === 0 || limit <= 0) {
    return [];
  }

  return db
    .select(getColumns(Posts))
    .from(Posts)
    .innerJoin(Profiles, eq(Profiles.id, Posts.profileId))
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .where(
      and(
        homePostListWhere({ db, viewerProfileId: profileId }),
        homeTimelineFollowCandidateWhere(profileId, followeeProfileIds),
        gte(Posts.id, minimumPostId),
        lte(Posts.id, maximumPostId),
      ),
    )
    .orderBy(desc(Posts.id))
    .limit(limit);
};

const homeCandidateRangeWhere = (
  id: AnyColumn,
  after: string | undefined,
  before: string | undefined,
) =>
  sql`${after ? sql`and ${id} < ${after}` : sql``} ${before ? sql`and ${id} > ${before}` : sql``}`;

const selectHomeTimelineCandidateIds = async ({
  profileId,
  after,
  before,
  limit,
  inverted,
}: {
  readonly profileId: string;
  readonly after: string | undefined;
  readonly before: string | undefined;
  readonly limit: number;
  readonly inverted: boolean;
}): Promise<string[]> => {
  const order = inverted ? sql`asc nulls first` : sql`desc nulls last`;
  const rows = await db
    .select({ id: sql<string>`"home_candidate"."id"` })
    .from(
      sql`((select ${HomeCandidateOwnPosts.id} from ${Posts} as ${HomeCandidateOwnPosts} where ${HomeCandidateOwnPosts.profileId} = ${profileId} ${homeCandidateRangeWhere(HomeCandidateOwnPosts.id, after, before)} order by ${HomeCandidateOwnPosts.id} ${order} limit ${limit}) union (select "home_candidate_followee_page"."id" from ${ProfileFollows} cross join lateral (select ${HomeCandidateFolloweePosts.id} from ${Posts} as ${HomeCandidateFolloweePosts} where ${HomeCandidateFolloweePosts.profileId} = ${ProfileFollows.followeeProfileId} ${homeCandidateRangeWhere(HomeCandidateFolloweePosts.id, after, before)} order by ${HomeCandidateFolloweePosts.id} ${order} limit ${limit}) as "home_candidate_followee_page" where ${ProfileFollows.followerProfileId} = ${profileId}) union (select "home_candidate_reply_page"."id" from ${Posts} as ${HomeCandidateViewerPosts} cross join lateral (select ${HomeCandidateReplies.id} from ${Posts} as ${HomeCandidateReplies} where ${HomeCandidateReplies.replyParentId} = ${HomeCandidateViewerPosts.id} ${homeCandidateRangeWhere(HomeCandidateReplies.id, after, before)} order by ${HomeCandidateReplies.id} ${order} limit ${limit}) as "home_candidate_reply_page" where ${HomeCandidateViewerPosts.profileId} = ${profileId})) as "home_candidate"`,
    )
    .orderBy(sql`"home_candidate"."id" ${order}`)
    .limit(limit);
  return rows.map(({ id }) => id);
};

export const queryHomeTimelineByCandidates = async ({
  profileId,
  after,
  before,
  limit,
  inverted,
}: {
  readonly profileId: string;
  readonly after: string | undefined;
  readonly before: string | undefined;
  readonly limit: number;
  readonly inverted: boolean;
}): Promise<PostRow[]> => {
  const rows: PostRow[] = [];
  let upperBound = after;
  let lowerBound = before;
  let batchSize = limit;

  for (let batch = 0; batch < homeCandidateMaximumBatches; batch += 1) {
    const candidateIds = await selectHomeTimelineCandidateIds({
      profileId,
      after: upperBound,
      before: lowerBound,
      limit: batchSize,
      inverted,
    });
    if (candidateIds.length === 0) {
      return rows;
    }

    rows.push(
      ...(await queryHomeTimeline({
        profileId,
        postIds: candidateIds,
        limit: limit - rows.length,
        inverted,
      })),
    );
    if (rows.length >= limit || candidateIds.length < batchSize) {
      return rows;
    }

    const boundary = candidateIds.at(-1);
    if (inverted) {
      lowerBound = boundary;
    } else {
      upperBound = boundary;
    }
    batchSize = Math.min(
      Math.max(batchSize * 4, homeCandidateBatchSize),
      homeCandidateMaximumBatchSize,
    );
  }

  return [
    ...rows,
    ...(await queryHomeTimeline({
      profileId,
      after: upperBound,
      before: lowerBound,
      limit: limit - rows.length,
      inverted,
    })),
  ];
};

export const queryHomeTimelineForInsertion = async ({
  profileId,
  after,
  before,
  limit,
  inverted = false,
  postIds,
}: {
  readonly profileId: string;
  readonly after?: string;
  readonly before?: string;
  readonly limit: number;
  readonly inverted?: boolean;
  readonly postIds?: readonly string[];
}): Promise<{ readonly candidates: PostRow[]; readonly includedPosts: PostRow[] }> => {
  if (limit <= 0) {
    return { candidates: [], includedPosts: [] };
  }

  const candidates =
    postIds === undefined
      ? await queryHomeTimelineByCandidates({ profileId, after, before, limit, inverted })
      : await queryHomeTimeline({ profileId, after, before, limit, inverted, postIds });
  if (candidates.length === 0) {
    return { candidates, includedPosts: [] };
  }
  const cachedPostIds = await getCachedHomeTimelinePostIds(
    profileId,
    candidates.map(({ id }) => id),
  );
  const newCandidates = candidates.filter(({ id }) => !cachedPostIds.has(id));
  const includedNewPosts = await filterHomeTimelinePosts({ profileId, posts: newCandidates });
  const includedPostIds = new Set([...cachedPostIds, ...includedNewPosts.map(({ id }) => id)]);

  return {
    candidates,
    includedPosts: candidates.filter(({ id }) => includedPostIds.has(id)),
  };
};
