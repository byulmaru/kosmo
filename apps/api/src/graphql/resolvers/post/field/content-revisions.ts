import { PostContents } from '@kosmo/core/db';
import { ValidationError } from '@kosmo/core/error';
import { foldVisiblyEqualPostContentRevisions } from '@kosmo/core/post-content/server';
import { resolveCursorConnection } from '@pothos/plugin-relay';
import { asc, eq } from 'drizzle-orm';
import { builder } from '@/graphql/builder';
import { Post, PostContent, PostContentConnection, selectAccessiblePostContents } from '../ref';
import type { UserContext } from '@/context';

type PostContentRow = typeof PostContents.$inferSelect;

// 커서는 revision ID만 담는다. offset 커서는 새 편집이 앞에 붙을 때 페이지가 밀리므로 쓰지 않는다.
const encodeContentRevisionCursor = ({ id }: PostContentRow) =>
  Buffer.from(id).toString('base64url');

// 접기는 인접 비교라 오래된 순으로 접은 뒤 뒤집는다.
const loadNewestFirstContentRevisions = async (
  postId: string,
  ctx: UserContext,
): Promise<PostContentRow[]> => {
  const rows = await selectAccessiblePostContents(ctx, eq(PostContents.postId, postId)).orderBy(
    asc(PostContents.createdAt),
    asc(PostContents.id),
  );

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
