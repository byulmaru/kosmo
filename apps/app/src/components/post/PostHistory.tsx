import { StyleSheet, View } from 'react-native';
import { graphql, useFragment, usePaginationFragment } from 'react-relay';
import { usePaginationScrollRegistration } from '@/components/pagination/PaginationScrollView';
import { PaginationSurface } from '@/components/pagination/PaginationSurface';
import { useAutomaticPagination } from '@/components/pagination/useAutomaticPagination';
import { Separator } from '@/components/ui/Separator';
import { Text } from '@/components/ui/Text';
import { formatPostEditedDate } from '@/lib/date';
import { spacing } from '@/theme/tokens';
import { PostContentRenderer } from './PostContentRenderer';
import type { PostHistory_post$key } from './__generated__/PostHistory_post.graphql';
import type { PostHistoryNextPageQuery } from './__generated__/PostHistoryNextPageQuery.graphql';
import type { PostHistoryRevision_content$key } from './__generated__/PostHistoryRevision_content.graphql';

const postHistoryFragment = graphql`
  fragment PostHistory_post on Post
  @argumentDefinitions(count: { type: "Int", defaultValue: 20 }, cursor: { type: "String" })
  @refetchable(queryName: "PostHistoryNextPageQuery") {
    contentRevisions(first: $count, after: $cursor)
      @connection(key: "PostHistory_contentRevisions") {
      edges {
        cursor
        node {
          id
          ...PostHistoryRevision_content
        }
      }
    }
  }
`;

const postHistoryRevisionFragment = graphql`
  fragment PostHistoryRevision_content on PostContent {
    id
    createdAt
    bodyText
    document
    contentWarning
    mentionedProfiles {
      id
      ...PostContentMention_profile
    }
    media {
      id
      altText
      aiProhibitFilterApplied
      thumbhash
      url
    }
  }
`;

type PostHistoryProps = {
  active?: boolean;
  post: PostHistory_post$key;
};

export function PostHistory({ active = true, post }: PostHistoryProps) {
  const pagination = usePaginationFragment<PostHistoryNextPageQuery, PostHistory_post$key>(
    postHistoryFragment,
    post,
  );
  const edges = pagination.data.contentRevisions.edges;
  const { endRef, loadError, loadNextPage, nativeScrollProps } = useAutomaticPagination({
    hasNext: pagination.hasNext,
    isLoadingNext: pagination.isLoadingNext,
    itemCount: edges.length,
    loadNext: pagination.loadNext,
    pageSize: 20,
    webDocumentActive: active,
  });
  usePaginationScrollRegistration(nativeScrollProps);

  return (
    <View style={styles.root}>
      {edges.map(({ cursor, node }, index) => (
        <View key={cursor}>
          {index > 0 ? <Separator tone="default" /> : null}
          {node ? (
            <PostHistoryRevision
              oldest={index === edges.length - 1 && !pagination.hasNext}
              revision={node}
            />
          ) : (
            <Text tone="secondary" variant="copyM">
              이 버전을 불러오지 못했어요
            </Text>
          )}
        </View>
      ))}
      <PaginationSurface
        endRef={endRef}
        error={Boolean(loadError)}
        errorMessage="수정 이력을 더 불러오지 못했어요"
        hasNext={pagination.hasNext}
        isLoading={pagination.isLoadingNext}
        loadingLabel="수정 이력을 더 불러오는 중"
        onRetry={loadNextPage}
        style={styles.pagination}
      />
    </View>
  );
}

function PostHistoryRevision({
  oldest,
  revision: revisionKey,
}: {
  oldest: boolean;
  revision: PostHistoryRevision_content$key;
}) {
  const revision = useFragment(postHistoryRevisionFragment, revisionKey);

  return (
    <View style={styles.revision}>
      <View style={styles.header}>
        <Text tone="secondary" variant="copyS">
          {formatPostEditedDate(revision.createdAt)}
        </Text>
        {oldest ? (
          <Text tone="secondary" variant="labelM">
            최초 작성
          </Text>
        ) : null}
      </View>
      <PostContentRenderer
        bodyText={revision.bodyText}
        contentWarning={revision.contentWarning}
        document={revision.document}
        media={revision.media.map(({ aiProhibitFilterApplied, altText, id, thumbhash, url }) => ({
          altText: altText ?? null,
          aiProhibitFilterApplied,
          id,
          thumbhash: thumbhash ?? null,
          url: url ?? null,
        }))}
        mediaLayout="grid"
        mentionedProfiles={revision.mentionedProfiles}
        postId={revision.id}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.md },
  revision: { gap: spacing.sm, paddingVertical: spacing.md },
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  pagination: { gap: spacing.sm, paddingTop: spacing.md },
});
