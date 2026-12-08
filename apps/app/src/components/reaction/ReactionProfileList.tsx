import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';
import { PaginationSurface } from '@/components/pagination/PaginationSurface';
import { ProfileListItem } from '@/components/profile/ProfileListItem';
import { Emoji } from '@/components/ui/Emoji';
import { Separator } from '@/components/ui/Separator';
import { StateView } from '@/components/ui/StateView';
import { VisuallyHidden } from '@/components/ui/VisuallyHidden';
import { spacing } from '@/theme/tokens';
import type React from 'react';
import type { UseAutomaticPaginationResult } from '@/components/pagination/useAutomaticPagination';

export type ReactionProfileListEntry = Readonly<{
  id: string;
  profile: Parameters<typeof ProfileListItem>[0]['profile'];
}>;

export type ReactionProfileListProps = {
  error?: boolean;
  hasNext?: boolean;
  isLoadingMore?: boolean;
  items?: ReadonlyArray<ReactionProfileListEntry>;
  loadMoreError?: boolean;
  loading?: boolean;
  onLoadMore?: () => void;
  onRetry?: () => void;
  paginationEndRef?: UseAutomaticPaginationResult['endRef'];
  reactionType: string;
};

const copy = {
  emptyDescription: '이 반응을 남긴 프로필이 생기면 여기에 표시돼요.',
  emptyTitle: '아직 이 반응을 남긴 프로필이 없어요',
  errorDescription: '잠시 후 다시 시도해주세요.',
  errorTitle: '반응한 프로필을 불러오지 못했어요',
  loadErrorTitle: '반응한 프로필을 더 불러오지 못했어요',
  loadingTitle: '반응한 프로필을 불러오는 중입니다.',
} as const;

export function ReactionProfileList({
  error,
  hasNext,
  isLoadingMore,
  items,
  loadMoreError,
  loading,
  onLoadMore,
  onRetry,
  paginationEndRef,
  reactionType,
}: ReactionProfileListProps): React.ReactElement {
  const [announcement, setAnnouncement] = useState('');
  const status =
    items !== undefined
      ? `${reactionType} 반응을 남긴 프로필 ${items.length}명을 표시합니다.`
      : loading
        ? `${reactionType} ${copy.loadingTitle}`
        : '';
  // Update text after the live region mounts, including when a new Type resolves from cache.
  useEffect(() => {
    setAnnouncement(status);
    if (Platform.OS === 'ios' && status) {
      AccessibilityInfo.announceForAccessibilityWithOptions(status, { queue: true });
    }
  }, [status]);

  const showsLoadingMore = Boolean(hasNext && isLoadingMore);

  return (
    <View style={styles.root}>
      <VisuallyHidden
        accessibilityLiveRegion="polite"
        role={Platform.OS === 'web' ? 'status' : undefined}
      >
        {announcement}
      </VisuallyHidden>
      {items !== undefined ? (
        items.length ? (
          <>
            {items.map((item, index) => (
              <View key={item.id}>
                <View style={styles.item}>
                  <Emoji
                    accessibilityLabel={`${reactionType} 반응`}
                    size={20}
                    style={styles.itemReaction}
                  >
                    {reactionType}
                  </Emoji>
                  <ProfileListItem
                    divider="none"
                    linked
                    profile={item.profile}
                    showBio={false}
                    style={styles.profileItem}
                  />
                </View>
                {index < items.length - 1 || showsLoadingMore ? <Separator tone="default" /> : null}
              </View>
            ))}
            <PaginationSurface
              endRef={paginationEndRef}
              error={Boolean(loadMoreError)}
              errorMessage={copy.loadErrorTitle}
              hasNext={Boolean(hasNext)}
              isLoading={Boolean(isLoadingMore)}
              loadingLabel="반응한 프로필을 더 불러오는 중"
              onRetry={onLoadMore}
              style={styles.pagination}
            />
          </>
        ) : (
          <StateView description={copy.emptyDescription} title={copy.emptyTitle} />
        )
      ) : error ? (
        <StateView
          actionLabel="다시 시도"
          alert
          description={copy.errorDescription}
          onAction={onRetry}
          title={copy.errorTitle}
        />
      ) : loading ? (
        <StateView loading title={copy.loadingTitle} />
      ) : (
        <StateView description={copy.emptyDescription} title={copy.emptyTitle} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.md },
  item: { alignItems: 'center', flexDirection: 'row' },
  itemReaction: { marginLeft: spacing.lg },
  profileItem: { flex: 1, minWidth: 0 },
  pagination: { gap: spacing.sm, paddingTop: spacing.md },
});
