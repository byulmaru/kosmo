import { db, Instances, PostContents, Posts, Profiles } from '@kosmo/core/db';
import { ValidationError } from '@kosmo/core/error';
import { foldVisiblyEqualPostContentRevisions } from '@kosmo/core/post-content/server';
import { resolveCursorConnection } from '@pothos/plugin-relay';
import { and, asc, eq, getColumns } from 'drizzle-orm';
import { parse as parseUuid } from 'uuid';
import { builder } from '@/graphql/builder';
import { postVisibilityAccessWhere } from '../access/visibility';
import { Post, PostContent, PostContentConnection } from '../ref';
import type { UserContext } from '@/context';

type PostContentRow = typeof PostContents.$inferSelect;

const base64UrlPattern = /^[A-Za-z0-9_-]+$/;

// 커서는 revision ID만 담는다. offset 커서는 새 편집이 앞에 붙을 때 페이지가 밀리므로 쓰지 않는다.
const encodeContentRevisionCursor = ({ id }: PostContentRow) =>
  Buffer.from(id).toString('base64url');

const assertContentRevisionCursor = (cursor: string) => {
  try {
    if (!base64UrlPattern.test(cursor)) {
      throw new Error('Invalid base64url');
    }

    const id = Buffer.from(cursor, 'base64url').toString('utf8');
    if (Buffer.from(id).toString('base64url') !== cursor) {
      throw new Error('Non-canonical base64url');
    }
    parseUuid(id);
  } catch {
    throw new ValidationError('Invalid Post Content Revision cursor');
  }
};

// 오래된 순으로 읽은 뒤 접고, 최신 순으로 뒤집는다. 접기는 인접 비교라 순서가 중요하다.
const loadNewestFirstContentRevisions = async (
  postId: string,
  ctx: UserContext,
): Promise<PostContentRow[]> => {
  const rows = await db
    .select(getColumns(PostContents))
    .from(PostContents)
    .innerJoin(Posts, eq(Posts.id, PostContents.postId))
    .innerJoin(Profiles, eq(Profiles.id, Posts.profileId))
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .where(and(eq(PostContents.postId, postId), postVisibilityAccessWhere({ ctx })))
    .orderBy(asc(PostContents.createdAt), asc(PostContents.id));

  return foldVisiblyEqualPostContentRevisions(rows, (row) => row.document).reverse();
};

builder.objectFields(Post, (t) => ({
  contentRevisions: t.connection(
    {
      type: PostContent,
      nodeNullable: true,
      resolve: async (post, args, ctx) => {
        const revisions = await loadNewestFirstContentRevisions(post.id, ctx);

        const indexOfCursor = (cursor: string) => {
          assertContentRevisionCursor(cursor);
          const index = revisions.findIndex(
            (revision) => encodeContentRevisionCursor(revision) === cursor,
          );
          if (index === -1) {
            throw new ValidationError('Invalid Post Content Revision cursor');
          }
          return index;
        };

        return resolveCursorConnection<PostContentRow[]>(
          {
            args,
            toCursor: encodeContentRevisionCursor,
          },
          ({ before, after, limit, inverted }) => {
            const start = after ? indexOfCursor(after) + 1 : 0;
            const end = before ? indexOfCursor(before) : revisions.length;
            const window = revisions.slice(start, Math.max(start, end));

            // 플러그인은 inverted일 때 결과를 뒤집으므로, 여기서는 오래된 순으로 돌려준다.
            return inverted
              ? window.slice(Math.max(0, window.length - limit)).reverse()
              : window.slice(0, limit);
          },
        );
      },
    },
    PostContentConnection,
  ),
}));
