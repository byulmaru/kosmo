import { db, Posts } from '@kosmo/core/db';
import { AccountProfileRole, PostState } from '@kosmo/core/enums';
import {
  cacheHomeTimelinePage,
  readHomeTimelineCache,
  touchHomeTimeline,
} from '@kosmo/core/home-timeline/cache';
import { queryHomeTimelineForInsertion } from '@kosmo/core/home-timeline/query';
import { directPostViewerAccessWhere, homePostProfileStateWhere } from '@kosmo/core/visibility';
import { resolveCursorConnection } from '@pothos/plugin-relay';
import * as Sentry from '@sentry/node';
import { and, eq, exists, getColumns, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { builder } from '@/graphql/builder';
import { markCachedHomeTimelinePost, Post, PostConnection } from '../ref';
import type { HomeTimelineEntry } from '@kosmo/core/home-timeline/cache';

type PostRow = typeof Posts.$inferSelect;

const postIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CachedHomeRepostSources = alias(Posts, 'cached_home_timeline_repost_source');

type HomeCursor =
  | { readonly kind: 'db'; readonly postId: string }
  | { readonly kind: 'redis'; readonly score: number };

const parseHomeCursor = (cursor: string | undefined): HomeCursor | null | undefined => {
  if (cursor == null || cursor === '') {
    return undefined;
  }

  if (cursor.startsWith('redis:')) {
    const score = Number(cursor.slice('redis:'.length));
    return Number.isSafeInteger(score) && score >= 0 ? { kind: 'redis', score } : null;
  }

  const postId = cursor.startsWith('db:') ? cursor.slice('db:'.length) : cursor;
  return postIdPattern.test(postId) ? { kind: 'db', postId } : null;
};

const activeCachedPosts = async (
  entries: readonly HomeTimelineEntry[],
  scoresByRow: WeakMap<PostRow, number>,
  profileId: string,
): Promise<PostRow[]> => {
  if (entries.length === 0) {
    return [];
  }

  const sourceExistsForContentlessRepost = exists(
    db
      .select({ id: CachedHomeRepostSources.id })
      .from(CachedHomeRepostSources)
      .where(
        and(
          eq(CachedHomeRepostSources.id, Posts.repostSourceId),
          eq(CachedHomeRepostSources.state, PostState.ACTIVE),
          isNotNull(CachedHomeRepostSources.currentContentId),
        ),
      ),
  );
  const rows = await db
    .select(getColumns(Posts))
    .from(Posts)
    .where(
      and(
        homePostProfileStateWhere({ db }),
        inArray(
          Posts.id,
          entries.map(({ postId }) => postId),
        ),
        eq(Posts.state, PostState.ACTIVE),
        or(
          isNotNull(Posts.currentContentId),
          isNull(Posts.repostSourceId),
          sourceExistsForContentlessRepost,
        ),
        directPostViewerAccessWhere({ post: Posts, viewerProfileId: profileId }),
      ),
    );
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  const orderedRows: PostRow[] = [];

  for (const entry of entries) {
    const row = rowsById.get(entry.postId);
    if (row) {
      markCachedHomeTimelinePost(row);
      scoresByRow.set(row, entry.score);
      orderedRows.push(row);
    }
  }

  return orderedRows;
};

const readCachedHomeTimeline = async ({
  after,
  before,
  inverted,
  limit,
  profileId,
}: {
  readonly after?: number;
  readonly before?: number;
  readonly inverted: boolean;
  readonly limit: number;
  readonly profileId: string;
}): Promise<
  | { readonly failure: 'miss' | 'error' }
  | {
      readonly rows: PostRow[];
      readonly includedPostIds: Set<string>;
      readonly scoresByRow: WeakMap<PostRow, number>;
      readonly result: 'hit' | 'partial' | 'miss';
      readonly entries: number;
    }
> => {
  const scoresByRow = new WeakMap<PostRow, number>();
  const rows: PostRow[] = [];
  const includedPostIds = new Set<string>();
  let readLimit = limit;
  let entriesRead = 0;
  let read = await readHomeTimelineCacheSafely({
    profileId,
    after,
    before,
    limit: readLimit,
    inverted,
  });

  if (read === null || read === 'error') {
    return { failure: read === 'error' ? 'error' : 'miss' };
  }

  let databaseBoundaryPostId = read.anchorPostId ?? read.oldestPostId;

  while (true) {
    const entries = read.entries;
    entriesRead += entries.length;
    const cachedRows = await activeCachedPosts(entries, scoresByRow, profileId);
    rows.push(...cachedRows);
    for (const { id } of cachedRows) {
      includedPostIds.add(id);
    }

    const remaining = limit - rows.length;
    if (remaining <= 0) {
      break;
    }

    const lastEntry = entries.at(-1);
    if (lastEntry) {
      databaseBoundaryPostId = lastEntry.postId;
    }

    if (entries.length < readLimit || lastEntry === undefined) {
      break;
    }

    readLimit = remaining;
    read = await readHomeTimelineCacheSafely({
      profileId,
      after: inverted ? after : lastEntry.score,
      before: inverted ? lastEntry.score : before,
      limit: readLimit,
      inverted,
    });

    if (read === null || read === 'error') {
      break;
    }

    databaseBoundaryPostId = read.anchorPostId ?? databaseBoundaryPostId ?? read.oldestPostId;
  }

  const remaining = limit - rows.length;
  const supplemented = remaining > 0 && Boolean(databaseBoundaryPostId);
  if (remaining > 0 && databaseBoundaryPostId) {
    const boundary = await queryHomeTimelineForInsertion({
      profileId,
      ...(inverted ? { before: databaseBoundaryPostId } : { after: databaseBoundaryPostId }),
      limit: remaining,
      inverted,
    });
    rows.push(...boundary.candidates);
    for (const { id } of boundary.includedPosts) {
      includedPostIds.add(id);
    }
    if (!inverted) {
      void cacheHomeTimelinePage({
        profileId,
        postIds: boundary.includedPosts.map(({ id }) => id),
        after: databaseBoundaryPostId,
      }).catch(() => {});
    }
  }

  return {
    rows,
    includedPostIds,
    scoresByRow,
    result: !supplemented ? 'hit' : entriesRead > 0 ? 'partial' : 'miss',
    entries: entriesRead,
  };
};

const readHomeTimelineCacheSafely = async (options: {
  readonly after?: number;
  readonly before?: number;
  readonly inverted: boolean;
  readonly limit: number;
  readonly profileId: string;
}): Promise<Awaited<ReturnType<typeof readHomeTimelineCache>> | 'error'> => {
  try {
    return await readHomeTimelineCache({ ...options, throwWhenUnavailable: true });
  } catch {
    return 'error';
  }
};

const recordHomeCache = (result: string, entries: number) =>
  Sentry.getActiveSpan()?.setAttributes({
    'home.cache.result': result,
    'home.cache.entries': entries,
  });

builder.queryField('homeTimeline', (t) =>
  t.withAuth({ profileRole: AccountProfileRole.MEMBER }).connection(
    {
      type: Post,
      nullable: true,
      unauthorizedResolver: () => null,
      resolve: async (_, args, ctx) => {
        let scoresByRow = new WeakMap<PostRow, number>();
        let includedPostIds = new Set<string>();

        const connection = await resolveCursorConnection<Promise<PostRow[]>>(
          {
            args,
            toCursor: (post) => {
              const score = scoresByRow.get(post);
              return score === undefined ? `db:${post.id}` : `redis:${score}`;
            },
          },
          async ({ after: rawAfter, before: rawBefore, inverted, limit }) => {
            const after = parseHomeCursor(rawAfter);
            const before = parseHomeCursor(rawBefore);
            const compatibleCursors =
              after !== null &&
              before !== null &&
              (after === undefined || before === undefined || after.kind === before.kind);
            const cursorKind = after?.kind ?? before?.kind;
            const databaseAfter =
              compatibleCursors && after?.kind === 'db' && cursorKind === 'db'
                ? after.postId
                : undefined;
            const databaseBefore =
              compatibleCursors && before?.kind === 'db' && cursorKind === 'db'
                ? before.postId
                : undefined;
            const profileId = ctx.session.profile.id;
            let cacheFailure: 'miss' | 'error' | undefined;

            if (
              compatibleCursors &&
              (cursorKind === undefined || cursorKind === 'redis') &&
              process.env.REDIS_URL?.trim()
            ) {
              const cached = await readCachedHomeTimeline({
                profileId,
                after: after?.kind === 'redis' ? after.score : undefined,
                before: before?.kind === 'redis' ? before.score : undefined,
                limit,
                inverted,
              });
              if ('failure' in cached) {
                cacheFailure = cached.failure;
              } else {
                scoresByRow = cached.scoresByRow;
                includedPostIds = cached.includedPostIds;
                recordHomeCache(cached.result, cached.entries);
                return cached.rows;
              }
            }

            if (cacheFailure === undefined) {
              await touchHomeTimeline({ profileId });
            }

            recordHomeCache(cacheFailure ?? 'db_cursor', 0);
            const page = await queryHomeTimelineForInsertion({
              profileId,
              after: databaseAfter,
              before: databaseBefore,
              limit,
              inverted,
            });
            includedPostIds = new Set(page.includedPosts.map(({ id }) => id));
            if (
              !inverted &&
              before === undefined &&
              (after?.kind === 'db' || (cacheFailure !== undefined && after === undefined))
            ) {
              void cacheHomeTimelinePage({
                profileId,
                postIds: page.includedPosts.map(({ id }) => id),
                after: after?.kind === 'db' ? after.postId : undefined,
              }).catch(() => {});
            }
            return page.candidates;
          },
        );
        // Keep candidate cursors so fully filtered pages can still advance.
        return {
          ...connection,
          edges: connection.edges.filter(({ node }) => includedPostIds.has(node.id)),
        };
      },
    },
    PostConnection as never,
  ),
);
