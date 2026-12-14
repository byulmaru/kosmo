import { db, Instances, PostContents, Posts, Profiles } from '@kosmo/core/db';
import { MediaState, PostState, PostVisibility } from '@kosmo/core/enums';
import { encodeGlobalId } from '@kosmo/core/global-id';
import { getPostContentMediaIds } from '@kosmo/core/post-content';
import { postContentDocumentToText } from '@kosmo/core/post-content/server';
import { and, eq, getColumns, inArray } from 'drizzle-orm';
import { builder } from '@/graphql/builder';
import { createObjectRef } from '@/graphql/utils';
import { mediaByIdLoader } from '../media/loader/by-id';
import { Media } from '../media/ref';
import { directPostAccessWhere } from './access';
import { directPostVisibilityAccessWhere } from './access/visibility';
import type { SQL } from 'drizzle-orm';
import type { UserContext } from '@/context';

type PostRow = typeof Posts.$inferSelect;

const cachedHomeTimelinePosts = new WeakSet<PostRow>();

export const markCachedHomeTimelinePost = (post: PostRow) => {
  cachedHomeTimelinePosts.add(post);
};

export const isCachedHomeTimelinePost = (post: PostRow) => cachedHomeTimelinePosts.has(post);

export const Post = createObjectRef(
  'Post',
  (ids, ctx) =>
    db
      .select(getColumns(Posts))
      .from(Posts)
      .innerJoin(Profiles, eq(Posts.profileId, Profiles.id))
      .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
      .where(and(inArray(Posts.id, ids), directPostAccessWhere({ ctx, profileMute: 'ignore' }))),
  { cacheResolved: false },
);

Post.implement({
  fields: (t) => ({
    visibility: t.expose('visibility', { type: PostVisibility }),
    state: t.expose('state', { type: PostState }),
    createdAt: t.expose('createdAt', { type: 'DateTime' }),
    lastEditedAt: t.expose('lastEditedAt', { type: 'DateTime', nullable: true }),
  }),
});

export const PostConnection = builder.connectionObject(
  {
    type: Post,
    name: 'PostConnection',
  },
  {
    name: 'PostConnectionEdge',
  },
);

// node 조회와 수정 이력이 같은 차단 방향을 따르도록 PostContent 접근 조건은 여기서만 만든다.
export const selectAccessiblePostContents = (ctx: UserContext, where: SQL) =>
  db
    .select(getColumns(PostContents))
    .from(PostContents)
    .innerJoin(Posts, eq(Posts.id, PostContents.postId))
    .innerJoin(Profiles, eq(Profiles.id, Posts.profileId))
    .innerJoin(Instances, eq(Instances.id, Profiles.instanceId))
    .where(and(where, directPostVisibilityAccessWhere({ ctx })));

export const PostContent = createObjectRef(
  'PostContent',
  (ids, ctx) => selectAccessiblePostContents(ctx, inArray(PostContents.id, ids)),
  { cacheResolved: false },
);

PostContent.implement({
  fields: (t) => ({
    document: t.field({
      type: 'PostContentDocument',
      resolve: (content) => projectPostContentDocument(content.document),
    }),
    bodyText: t.string({
      resolve: (content) => postContentDocumentToText(content.document),
    }),
    contentWarning: t.string({
      nullable: true,
      resolve: (content) => content.document.summary,
    }),
    media: t.field({
      type: [Media],
      grantScopes: ['readMedia'],
      // 본문에 붙은 Media는 Ready이고 URL이 있어야 한다. 위반을 null로 숨기면 클라이언트가
      // 빈 목록으로 오인해 첨부가 빠진 revision을 저장할 수 있으므로, 해당 Post의 content만
      // 오류로 비운다.
      resolve: async (content, _, ctx) => {
        const mediaIds = getPostContentMediaIds(content.document);
        if (mediaIds.length === 0) {
          return [];
        }

        const mediaRows = await Promise.all(mediaIds.map((id) => mediaByIdLoader(ctx).load(id)));

        return mediaRows.map((media, index) => {
          const mediaId = mediaIds[index];
          if (!media) {
            throw new Error(`PostContent ${content.id} references missing Media ${mediaId}`);
          }
          if (media.state !== MediaState.READY || !media.url) {
            throw new Error(
              `PostContent ${content.id} references Media ${media.id} that is not ready or has no url`,
            );
          }

          return media;
        });
      },
    }),
    createdAt: t.expose('createdAt', { type: 'DateTime' }),
  }),
});

// edge의 node를 nullable로 둔다. 한 revision의 media 오류가 나머지 revision과 Post 전체를
// 비우지 않도록 그 edge의 node만 null이 되게 하기 위함이다.
export const PostContentConnection = builder.connectionObject(
  {
    type: PostContent,
    name: 'PostContentConnection',
    nodeNullable: true,
  },
  {
    name: 'PostContentConnectionEdge',
  },
);

function projectPostContentDocument(
  document: typeof PostContents.$inferSelect.document,
): typeof PostContents.$inferSelect.document {
  return {
    ...document,
    body: {
      ...document.body,
      content: document.body.content.map((block) => {
        if (block.type === 'media') {
          return {
            ...block,
            attrs: {
              ...block.attrs,
              mediaId: encodeGlobalId('Media', block.attrs.mediaId),
            },
          };
        }

        return {
          ...block,
          content: block.content?.map((node) => {
            if (node.type === 'mention') {
              return {
                ...node,
                attrs: {
                  ...node.attrs,
                  profileId: encodeGlobalId('Profile', node.attrs.profileId),
                },
              };
            }
            if (node.type === 'hashtag') {
              return {
                ...node,
                attrs: {
                  ...node.attrs,
                  hashtagId: encodeGlobalId('Hashtag', node.attrs.hashtagId),
                },
              };
            }
            return node;
          }),
        };
      }),
    },
  };
}
