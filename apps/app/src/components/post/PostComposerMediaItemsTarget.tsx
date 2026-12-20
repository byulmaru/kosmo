import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FlagIcon,
  PenIcon,
  RefreshCwIcon,
  XIcon,
} from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Badge } from '@/components/ui/Badge';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { LoadingIndicator } from '@/components/ui/LoadingIndicator';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Image } from '@/components/ui/RemoteImage';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';
import { MediaReorderGallery, MediaReorderItem } from './PostComposerMediaReorder';
import type { ScrollView } from 'react-native';
import type { ComposerMediaItem, ComposerUploadMediaItem } from './PostComposerMediaControls';

type PostComposerMediaEditTool = 'alt' | 'sensitive';

type PostComposerMediaItemsTargetBaseProps = {
  readonly compact?: boolean;
  readonly disabled: boolean;
  readonly onRemove: (key: string) => void;
  readonly sensitiveMedia: boolean;
};

export type PostComposerSelectedMediaItem = Omit<ComposerUploadMediaItem, 'state'> & {
  readonly state: 'selected';
};

export type PostComposerUploadedMediaItemsTargetProps = PostComposerMediaItemsTargetBaseProps & {
  readonly media: readonly ComposerMediaItem[];
  readonly onEdit: (key: string, tool: PostComposerMediaEditTool) => void;
  readonly onMove?: (key: string, toIndex: number) => void;
  readonly onRetry: (item: ComposerMediaItem) => void;
};

type SelectedMediaItemsTargetProps = PostComposerMediaItemsTargetBaseProps & {
  readonly media: readonly PostComposerSelectedMediaItem[];
  readonly onEdit?: never;
  readonly onMove?: never;
  readonly onRetry?: never;
  readonly sensitiveMedia: false;
};

export type PostComposerMediaItemsTargetProps =
  | PostComposerUploadedMediaItemsTargetProps
  | SelectedMediaItemsTargetProps;

const itemSize = 156;
const actionVisualSize = 32;
const statusVisualHeight = 28;

export function PostComposerMediaItemsTarget({
  compact = false,
  disabled,
  media,
  onEdit,
  onMove,
  onRemove,
  onRetry,
  sensitiveMedia,
}: PostComposerMediaItemsTargetProps) {
  const theme = useTheme();
  const galleryRef = useRef<ScrollView>(null);
  const [galleryWidth, setGalleryWidth] = useState(0);
  const [scrollOffset, setScrollOffset] = useState(0);

  if (media.length === 0) {
    return null;
  }

  const resolvedItemSize = compact ? 112 : itemSize;
  const contentWidth = media.length * resolvedItemSize + Math.max(0, media.length - 1) * space[8];
  const maxScrollOffset = Math.max(0, contentWidth - galleryWidth);
  const showNavigation =
    Platform.OS === 'web' && media.length > 2 && (galleryWidth === 0 || maxScrollOffset > 0);
  const scrollGallery = (direction: -1 | 1) => {
    const step = resolvedItemSize + space[8];
    const nextOffset = Math.max(0, Math.min(maxScrollOffset, scrollOffset + direction * step));

    galleryRef.current?.scrollTo({ animated: false, x: nextOffset });
    setScrollOffset(nextOffset);
  };

  return (
    <View style={[styles.galleryShell, { height: resolvedItemSize }]}>
      <MediaReorderGallery
        accessibilityLabel={`첨부 이미지 갤러리, ${media.length}개`}
        contentContainerStyle={styles.galleryContent}
        horizontal
        onLayout={({ nativeEvent }) => setGalleryWidth(nativeEvent.layout.width)}
        onScroll={({ nativeEvent }) => setScrollOffset(nativeEvent.contentOffset.x)}
        ref={galleryRef}
        scrollEventThrottle={16}
        showsHorizontalScrollIndicator={false}
        style={[styles.gallery, { height: resolvedItemSize }]}
      >
        {media.map((item, index) => {
          const itemNumber = index + 1;
          const ready = item.state === 'ready';
          const failed = item.state === 'failed';
          const canEdit = ready || item.requiresReselection;
          // 기존 이미지는 민감도만 바꿀 수 있어서 미리보기와 편집 버튼이 민감도 편집으로 들어간다.
          const primaryEditTool = item.kind === 'existing' ? 'sensitive' : 'alt';
          const statusEditable = canEdit && onEdit ? onEdit : undefined;
          const preview = (
            <Image
              accessibilityIgnoresInvertColors
              accessibilityLabel={`첨부 이미지 ${itemNumber} 미리보기`}
              aria-label={`첨부 이미지 ${itemNumber} 미리보기`}
              accessibilityRole="image"
              cachePolicy={item.kind === 'existing' ? 'disk' : 'none'}
              source={{ uri: item.kind === 'existing' ? item.url : item.asset.uri }}
              style={styles.preview}
            />
          );

          return (
            <MediaReorderItem
              accessibilityLabel={`첨부 이미지 ${itemNumber}, ${
                item.requiresReselection
                  ? '원본 다시 선택 필요'
                  : item.state === 'uploading'
                    ? '업로드 중'
                    : ready
                      ? '업로드 완료'
                      : failed
                        ? '업로드 실패'
                        : '선택됨'
              }`}
              count={media.length}
              disabled={disabled}
              index={index}
              itemKey={item.key}
              key={item.key}
              onMove={onMove}
              step={resolvedItemSize + space[8]}
              style={{ height: resolvedItemSize, width: resolvedItemSize }}
            >
              <Surface
                border={failed ? 'danger' : 'subtle'}
                radius={12}
                style={[styles.item, styles.fillItem]}
                tone={failed ? 'dangerSubtle' : 'elevated'}
              >
                {canEdit && onEdit && item.kind !== 'existing' ? (
                  <PressableSurface
                    accessibilityLabel={`첨부 이미지 ${itemNumber} 대체 텍스트 편집`}
                    accessibilityRole="button"
                    accessibilityState={{ disabled }}
                    disabled={disabled}
                    disabledAppearance="none"
                    onPress={() => onEdit(item.key, 'alt')}
                    style={styles.previewTarget}
                  >
                    {preview}
                  </PressableSurface>
                ) : (
                  preview
                )}

                {item.state === 'uploading' ? (
                  <Surface pointerEvents="none" style={styles.fill} tone="scrim" />
                ) : null}

                <IconButton
                  accessibilityLabel={`첨부 이미지 ${itemNumber} 제거`}
                  disabled={disabled}
                  onPress={() => onRemove(item.key)}
                  background="surface"
                  border="subtle"
                  size={actionVisualSize}
                  style={styles.removeAction}
                >
                  <Icon icon={XIcon} size={20} />
                </IconButton>

                {canEdit && onEdit ? (
                  <IconButton
                    accessibilityLabel={`첨부 이미지 ${itemNumber} 편집`}
                    disabled={disabled}
                    onPress={() => onEdit(item.key, primaryEditTool)}
                    background="surface"
                    border="subtle"
                    size={actionVisualSize}
                    style={styles.editAction}
                  >
                    <Icon icon={PenIcon} size={20} />
                  </IconButton>
                ) : item.state === 'uploading' ? (
                  <Surface radius="full" style={styles.uploadingIndicator} tone="surface">
                    <LoadingIndicator
                      accessibilityLabel={`첨부 이미지 ${itemNumber} 업로드 중`}
                      color={theme.foregroundPrimary}
                    />
                  </Surface>
                ) : null}

                {failed && onRetry ? (
                  <IconButton
                    accessibilityLabel={
                      item.requiresReselection
                        ? `첨부 이미지 ${itemNumber} 다시 선택`
                        : `${itemNumber}번째 이미지 업로드 다시 시도`
                    }
                    disabled={disabled}
                    onPress={() => onRetry(item)}
                    background="surface"
                    border="subtle"
                    size={actionVisualSize}
                    style={styles.retryAction}
                  >
                    <Icon icon={RefreshCwIcon} size={20} />
                  </IconButton>
                ) : null}

                {canEdit && (item.altText.trim() || sensitiveMedia) ? (
                  <View style={styles.statuses}>
                    {item.altText.trim() ? (
                      <StatusButton
                        accessibilityLabel={`첨부 이미지 ${itemNumber} ALT 편집`}
                        disabled={disabled}
                        onPress={statusEditable ? () => statusEditable(item.key, 'alt') : undefined}
                      >
                        <Text variant="copyM">ALT</Text>
                      </StatusButton>
                    ) : null}
                    {sensitiveMedia ? (
                      <StatusButton
                        accessibilityLabel={`첨부 이미지 ${itemNumber} 민감한 이미지 설정 편집`}
                        disabled={disabled}
                        onPress={
                          statusEditable ? () => statusEditable(item.key, 'sensitive') : undefined
                        }
                      >
                        <Icon icon={FlagIcon} size={16} />
                        <Text variant="copyM">민감</Text>
                      </StatusButton>
                    ) : null}
                  </View>
                ) : null}

                {failed ? (
                  <View style={styles.failureBadge}>
                    <Badge
                      label={item.requiresReselection ? '원본 다시 선택 필요' : '업로드 실패'}
                      tone="danger"
                    />
                  </View>
                ) : null}
              </Surface>
            </MediaReorderItem>
          );
        })}
      </MediaReorderGallery>
      {showNavigation ? (
        <>
          <IconButton
            accessibilityLabel="첨부 이미지 갤러리 이전"
            disabled={disabled || scrollOffset <= 0}
            onPress={() => scrollGallery(-1)}
            background="surface"
            border="subtle"
            size={actionVisualSize}
            style={styles.previousAction}
          >
            <Icon icon={ChevronLeftIcon} size={20} />
          </IconButton>
          <IconButton
            accessibilityLabel="첨부 이미지 갤러리 다음"
            disabled={disabled || (galleryWidth > 0 && scrollOffset >= maxScrollOffset)}
            onPress={() => scrollGallery(1)}
            background="surface"
            border="subtle"
            size={actionVisualSize}
            style={styles.nextAction}
          >
            <Icon icon={ChevronRightIcon} size={20} />
          </IconButton>
        </>
      ) : null}
    </View>
  );
}

function StatusButton({
  accessibilityLabel,
  children,
  disabled,
  onPress,
}: {
  readonly accessibilityLabel: string;
  readonly children: React.ReactNode;
  readonly disabled: boolean;
  readonly onPress?: () => void;
}) {
  const visual = (
    <Surface border="subtle" radius="full" style={styles.statusVisual} tone="surface">
      {children}
    </Surface>
  );

  if (!onPress) {
    return <View style={styles.statusTarget}>{visual}</View>;
  }

  return (
    <PressableSurface
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      disabledAppearance="dim"
      onPress={onPress}
      radius="full"
      style={styles.statusTarget}
    >
      {visual}
    </PressableSurface>
  );
}

const styles = StyleSheet.create({
  fill: { bottom: 0, left: 0, position: 'absolute', right: 0, top: 0 },
  galleryShell: { position: 'relative', width: '100%' },
  gallery: { width: '100%' },
  galleryContent: { gap: space[8] },
  item: { overflow: 'hidden', position: 'relative' },
  fillItem: { height: '100%', width: '100%' },
  previewTarget: { height: '100%', width: '100%' },
  preview: { height: '100%', width: '100%' },
  removeAction: {
    height: actionVisualSize,
    left: space[4],
    position: 'absolute',
    top: space[4],
    width: actionVisualSize,
    zIndex: 2,
  },
  editAction: {
    height: actionVisualSize,
    position: 'absolute',
    right: space[4],
    top: space[4],
    width: actionVisualSize,
    zIndex: 2,
  },
  previousAction: {
    height: actionVisualSize,
    left: space[4],
    marginTop: -actionVisualSize / 2,
    position: 'absolute',
    top: '50%',
    width: actionVisualSize,
    zIndex: 3,
  },
  nextAction: {
    height: actionVisualSize,
    marginTop: -actionVisualSize / 2,
    position: 'absolute',
    right: space[4],
    top: '50%',
    width: actionVisualSize,
    zIndex: 3,
  },
  uploadingIndicator: {
    alignItems: 'center',
    height: space[48],
    justifyContent: 'center',
    left: '50%',
    marginLeft: -space[24],
    marginTop: -space[24],
    position: 'absolute',
    top: '50%',
    width: space[48],
  },
  retryAction: {
    height: actionVisualSize,
    left: '50%',
    marginLeft: -actionVisualSize / 2,
    marginTop: -actionVisualSize / 2,
    position: 'absolute',
    top: '50%',
    width: actionVisualSize,
  },
  statuses: {
    alignItems: 'center',
    bottom: space[4],
    flexDirection: 'row',
    gap: space[4],
    left: space[4],
    position: 'absolute',
  },
  statusTarget: {
    alignItems: 'center',
    height: statusVisualHeight,
    justifyContent: 'center',
  },
  statusVisual: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space[4],
    height: statusVisualHeight,
    justifyContent: 'center',
    paddingHorizontal: space[8],
  },
  failureBadge: {
    bottom: space[4],
    left: space[4],
    position: 'absolute',
  },
});
