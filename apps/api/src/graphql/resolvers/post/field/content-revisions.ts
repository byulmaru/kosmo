import { PostContents } from '@kosmo/core/db';
import { ValidationError } from '@kosmo/core/error';
import { resolveCursorConnection } from '@pothos/plugin-relay';
import { and, asc, desc, eq, gt, lt, or } from 'drizzle-orm';
import { z } from 'zod';
import { builder } from '@/graphql/builder';
import { Post, PostContent, PostContentConnection, selectAccessiblePostContents } from '../ref';
import type { UserContext } from '@/context';

type PostContentRow = typeof PostContents.$inferSelect;
type ContentRevisionPosition = Pick<PostContentRow, 'createdAt' | 'id'>;

const encodeContentRevisionCursor = ({ id }: PostContentRow) =>
  Buffer.from(id).toString('base64url');

const loadContentRevisionPosition = async (
  ctx: UserContext,
  postId: string,
  cursor: string,
): Promise<ContentRevisionPosition> => {
  const id = Buffer.from(cursor, 'base64url').toString();
  if (!z.uuid().safeParse(id).success || Buffer.from(id).toString('base64url') !== cursor) {
    throw new ValidationError('Invalid Post Content Revision cursor');
  }

  const [position] = await selectAccessiblePostContents(
    ctx,
    and(eq(PostContents.id, id), eq(PostContents.postId, postId))!,
  );
  if (!position) {
    throw new ValidationError('Invalid Post Content Revision cursor');
  }

  return position;
};

const olderThan = ({ createdAt, id }: ContentRevisionPosition) =>
  or(
    lt(PostContents.createdAt, createdAt),
    and(eq(PostContents.createdAt, createdAt), lt(PostContents.id, id)),
  );

const newerThan = ({ createdAt, id }: ContentRevisionPosition) =>
  or(
    gt(PostContents.createdAt, createdAt),
    and(eq(PostContents.createdAt, createdAt), gt(PostContents.id, id)),
  );

builder.objectFields(Post, (t) => ({
  contentRevisions: t.connection(
    {
      type: PostContent,
      nodeNullable: true,
      resolve: (post, args, ctx) =>
        resolveCursorConnection<Promise<PostContentRow[]>>(
          {
            args,
            toCursor: encodeContentRevisionCursor,
          },
          async ({ before, after, limit, inverted }) => {
            const [afterPosition, beforePosition] = await Promise.all([
              after ? loadContentRevisionPosition(ctx, post.id, after) : undefined,
              before ? loadContentRevisionPosition(ctx, post.id, before) : undefined,
            ]);
            const where = and(
              eq(PostContents.postId, post.id),
              afterPosition ? olderThan(afterPosition) : undefined,
              beforePosition ? newerThan(beforePosition) : undefined,
            );

            return selectAccessiblePostContents(ctx, where!)
              .orderBy(
                ...(inverted
                  ? [asc(PostContents.createdAt), asc(PostContents.id)]
                  : [desc(PostContents.createdAt), desc(PostContents.id)]),
              )
              .limit(limit);
          },
        ),
    },
    PostContentConnection,
  ),
}));
