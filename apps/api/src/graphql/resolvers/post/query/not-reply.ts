import { ActivityPubPosts, db, Posts } from '@kosmo/core/db';
import { and, eq, isNull, notExists } from 'drizzle-orm';

export const notReplyWhere = () =>
  and(
    isNull(Posts.replyParentId),
    notExists(
      db
        .select({ id: ActivityPubPosts.id })
        .from(ActivityPubPosts)
        .where(and(eq(ActivityPubPosts.postId, Posts.id), eq(ActivityPubPosts.isReply, true))),
    ),
  );
