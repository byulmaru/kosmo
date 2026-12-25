import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { spacing } from '@/theme/tokens';
import { PostMediaImage } from './PostMediaImage';
import type { ReactNode } from 'react';
import type { PostMediaItem, PostMediaOpenHandler } from './PostMediaImage';

export type { PostMediaItem } from './PostMediaImage';

export function PostMediaGallery({
  interactive = true,
  layout = 'grid',
  media,
  onMediaOpen,
  sensitive,
}: {
  readonly interactive?: boolean;
  readonly layout?: 'grid' | 'stacked';
  readonly media: ReadonlyArray<PostMediaItem>;
  readonly onMediaOpen?: PostMediaOpenHandler;
  readonly sensitive: boolean;
}) {
  const [revealed, setRevealed] = useState(false);

  const items = media.slice(0, 4);
  if (items.length === 0) {
    return null;
  }

  const stacked = layout === 'stacked';
  const multi = !stacked && items.length > 1;
  const isRevealed = interactive && revealed;
  const gallery = (
    <Surface
      radius={multi ? 12 : undefined}
      style={multi ? [styles.surface, surfaceGeometry(items.length)] : styles.root}
      testID="post-media-gallery"
    >
      {multi
        ? renderMediaSurface(items, (item, index) => (
            <View
              key={item.id}
              style={tileStyle(items.length)}
              testID={`post-media-tile-${items.length}-${index}`}
            >
              <PostMediaImage
                fill
                index={index}
                interactive={interactive}
                item={item}
                onOpen={interactive ? onMediaOpen : undefined}
              />
            </View>
          ))
        : items.map((item, index) => (
            <PostMediaImage
              index={index}
              interactive={interactive}
              item={item}
              key={item.id}
              onOpen={interactive ? onMediaOpen : undefined}
              uncropped={stacked}
            />
          ))}
    </Surface>
  );

  if (!sensitive) {
    return gallery;
  }

  return (
    <View style={styles.root}>
      {interactive ? (
        <MediaVisibilityButton
          expanded={isRevealed}
          key="media-visibility"
          onPress={() => setRevealed((current) => !current)}
        />
      ) : null}
      {isRevealed ? (
        gallery
      ) : (
        <Surface
          border={multi ? undefined : 'default'}
          padding={multi ? undefined : 16}
          radius={12}
          style={[
            multi ? styles.sensitiveSurface : styles.sensitive,
            multi ? surfaceGeometry(items.length) : styles.singleSensitive,
          ]}
          testID="post-media-sensitive"
          tone="surface"
        >
          {multi && items.length === 2 ? (
            <View
              style={styles.twoItemSensitiveSizer}
              testID="post-media-sensitive-two-item-sizer"
            />
          ) : null}
          <View style={styles.sensitiveContent}>
            <Text variant="labelL">민감한 이미지</Text>
            <Text style={styles.sensitiveDescription} tone="secondary" variant="copyM">
              작성자가 민감한 내용으로 표시했습니다.
            </Text>
          </View>
        </Surface>
      )}
    </View>
  );
}

function renderMediaSurface(
  items: ReadonlyArray<PostMediaItem>,
  renderTile: (item: PostMediaItem, index: number) => ReactNode,
): ReactNode {
  if (items.length === 1) {
    return renderTile(items[0]!, 0);
  }

  if (items.length === 2) {
    return (
      <View style={styles.twoTileRow} testID="post-media-row-2-0">
        {items.map((item, index) => renderTile(item, index))}
      </View>
    );
  }

  if (items.length === 3) {
    return (
      <View style={styles.surfaceRow} testID="post-media-row-3-0">
        {renderTile(items[0]!, 0)}
        <View style={styles.surfaceColumn} testID="post-media-row-3-1">
          {renderTile(items[1]!, 1)}
          {renderTile(items[2]!, 2)}
        </View>
      </View>
    );
  }

  return (
    <>
      <View style={styles.surfaceRow} testID="post-media-row-4-0">
        {renderTile(items[0]!, 0)}
        {renderTile(items[1]!, 1)}
      </View>
      <View style={styles.surfaceRow} testID="post-media-row-4-1">
        {renderTile(items[2]!, 2)}
        {renderTile(items[3]!, 3)}
      </View>
    </>
  );
}

function surfaceGeometry(count: number) {
  return count === 2 ? null : { aspectRatio: count === 3 ? 16 / 9 : 1 };
}

function tileStyle(count: number) {
  return count === 2 ? styles.squareTile : styles.tile;
}

function MediaVisibilityButton({
  expanded,
  onPress,
}: {
  readonly expanded: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Button
      aria-expanded={expanded}
      accessibilityLabel={expanded ? '민감한 이미지 다시 가리기' : '민감한 이미지 표시'}
      accessibilityState={{ expanded }}
      onPress={onPress}
      style={styles.visibilityButton}
    >
      {expanded ? '다시 가리기' : '이미지 표시'}
    </Button>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.sm },
  sensitive: { alignItems: 'center', gap: spacing.xs },
  sensitiveContent: {
    alignItems: 'center',
    bottom: 0,
    gap: spacing.xs,
    justifyContent: 'center',
    left: 0,
    padding: spacing.lg,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  sensitiveDescription: { textAlign: 'center' },
  singleSensitive: { aspectRatio: 1, width: '100%' },
  sensitiveSurface: { overflow: 'hidden', width: '100%' },
  surface: {
    gap: spacing.sm,
    overflow: 'hidden',
    width: '100%',
  },
  surfaceColumn: { flex: 1, gap: spacing.sm, minHeight: 0 },
  surfaceRow: { flex: 1, flexDirection: 'row', gap: spacing.sm, minHeight: 0 },
  squareTile: { aspectRatio: 1, flex: 1, minWidth: 0, overflow: 'hidden' },
  tile: { flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden' },
  twoItemSensitiveSizer: { aspectRatio: 1, marginBottom: -spacing.sm / 2, width: '50%' },
  twoTileRow: { flexDirection: 'row', gap: spacing.sm, width: '100%' },
  visibilityButton: {
    marginTop: spacing.xs,
    minHeight: 48,
    minWidth: 120,
  },
});
