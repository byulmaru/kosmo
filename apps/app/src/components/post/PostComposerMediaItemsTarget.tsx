import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FlagIcon,
  PenIcon,
  RefreshCwIcon,
  XIcon,
} from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { IconButton } from '@/components/ui/IconButton';
import { LoadingIndicator } from '@/components/ui/LoadingIndicator';
import { useTheme } from '@/theme/ThemeProvider';
import { borderWidths, iconSizes, radius, space, textStyles } from '@/theme/tokens';
import type { ComposerMediaItem, ComposerUploadMediaItem } from './PostComposerMediaControls';

type PostComposerMediaEditTool = 'alt' | 'sensitive';

type PostComposerMediaItemsTargetBaseProps = {
  readonly compact?: boolean;
  readonly disabled: boolean;
  readonly onRemove: (key: string) => void;
  readonly readOnly?: boolean;
  readonly sensitiveMedia: boolean;
};

export type PostComposerSelectedMediaItem = Omit<ComposerUploadMediaItem, 'state'> & {
  readonly state: 'selected';
};

export type PostComposerUploadedMediaItemsTargetProps = PostComposerMediaItemsTargetBaseProps & {
  readonly media: readonly ComposerMediaItem[];
  readonly onEdit: (key: string, tool: PostComposerMediaEditTool) => void;
  readonly onRetry: (item: ComposerMediaItem) => void;
};

type SelectedMediaItemsTargetProps = PostComposerMediaItemsTargetBaseProps & {
  readonly media: readonly PostComposerSelectedMediaItem[];
  readonly onEdit?: never;
  readonly onRetry?: never;
  readonly sensitiveMedia: false;
};

export type PostComposerMediaItemsTargetProps =
  | PostComposerUploadedMediaItemsTargetProps
  | SelectedMediaItemsTargetProps;

const itemSize = 156;
const actionVisualSize = 32;
const statusVisualHeight = 28;
const statusTargetHeight = Platform.select({ android: 48, ios: 44, default: statusVisualHeight });

export function PostComposerMediaItemsTarget({
  compact = false,
  disabled,
  media,
  onEdit,
  onRemove,
  onRetry,
  readOnly = false,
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
      <ScrollView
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
          const canEdit =
            !readOnly && item.kind !== 'existing' && (ready || item.requiresReselection);
          const statusEditable = canEdit && onEdit ? onEdit : undefined;
          const statusesVisible = readOnly ? ready : canEdit;
          const previewStyle = [
            styles.preview,
            item.state === 'uploading' ? styles.pendingPreview : null,
          ];
          const preview = (
            <Image
              accessibilityIgnoresInvertColors
              accessibilityLabel={`첨부 이미지 ${itemNumber} 미리보기`}
              accessibilityRole="image"
              fadeDuration={0}
              source={{ uri: item.kind === 'existing' ? item.url : item.asset.uri }}
              style={previewStyle}
            />
          );

          return (
            <View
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
              key={item.key}
              style={[
                styles.item,
                { height: resolvedItemSize, width: resolvedItemSize },
                {
                  backgroundColor: failed ? theme.feedbackDangerSubtle : theme.backgroundElevated,
                  borderColor: failed ? theme.feedbackDangerBorder : theme.borderSubtle,
                },
              ]}
            >
              {canEdit && onEdit ? (
                <Pressable
                  accessibilityLabel={`첨부 이미지 ${itemNumber} 대체 텍스트 편집`}
                  accessibilityRole="button"
                  accessibilityState={{ disabled }}
                  disabled={disabled}
                  onPress={() => onEdit(item.key, 'alt')}
                  style={({ pressed }) => [styles.previewTarget, pressed && styles.pressed]}
                >
                  {preview}
                </Pressable>
              ) : (
                preview
              )}

              {readOnly ? null : (
                <IconButton
                  accessibilityLabel={`첨부 이미지 ${itemNumber} 제거`}
                  disabled={disabled}
                  onPress={() => onRemove(item.key)}
                  style={styles.removeAction}
                  visualSize={actionVisualSize}
                  visualStyle={[
                    styles.actionVisual,
                    { backgroundColor: theme.backgroundSurface, borderColor: theme.borderSubtle },
                  ]}
                >
                  <XIcon color={theme.foregroundPrimary} size={iconSizes[20]} />
                </IconButton>
              )}

              {canEdit && onEdit ? (
                <IconButton
                  accessibilityLabel={`첨부 이미지 ${itemNumber} 편집`}
                  disabled={disabled}
                  onPress={() => onEdit(item.key, 'alt')}
                  style={styles.editAction}
                  visualSize={actionVisualSize}
                  visualStyle={[
                    styles.actionVisual,
                    { backgroundColor: theme.backgroundSurface, borderColor: theme.borderSubtle },
                  ]}
                >
                  <PenIcon color={theme.foregroundPrimary} size={iconSizes[20]} />
                </IconButton>
              ) : item.state === 'uploading' ? (
                <View
                  style={[styles.uploadingIndicator, { backgroundColor: theme.backgroundSurface }]}
                >
                  <LoadingIndicator
                    accessibilityLabel={`첨부 이미지 ${itemNumber} 업로드 중`}
                    color={theme.foregroundPrimary}
                  />
                </View>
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
                  style={styles.retryAction}
                  visualSize={actionVisualSize}
                  visualStyle={[
                    styles.actionVisual,
                    { backgroundColor: theme.backgroundSurface, borderColor: theme.borderSubtle },
                  ]}
                >
                  <RefreshCwIcon color={theme.foregroundPrimary} size={iconSizes[20]} />
                </IconButton>
              ) : null}

              {statusesVisible && (item.altText.trim() || sensitiveMedia) ? (
                <View style={styles.statuses}>
                  {item.altText.trim() ? (
                    <StatusButton
                      accessibilityLabel={`첨부 이미지 ${itemNumber} ALT 편집`}
                      disabled={disabled}
                      onPress={statusEditable ? () => statusEditable(item.key, 'alt') : undefined}
                    >
                      <Text style={[styles.statusText, { color: theme.foregroundPrimary }]}>
                        ALT
                      </Text>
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
                      <FlagIcon color={theme.foregroundPrimary} size={iconSizes[16]} />
                      <Text style={[styles.statusText, { color: theme.foregroundPrimary }]}>
                        민감
                      </Text>
                    </StatusButton>
                  ) : null}
                </View>
              ) : null}

              {failed ? (
                <View
                  style={[
                    styles.failureBadge,
                    {
                      backgroundColor: theme.feedbackDangerSubtle,
                      borderColor: theme.feedbackDangerBorder,
                    },
                  ]}
                >
                  <Text style={[styles.statusText, { color: theme.feedbackDangerOnSubtle }]}>
                    {item.requiresReselection ? '원본 다시 선택 필요' : '업로드 실패'}
                  </Text>
                </View>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
      {showNavigation ? (
        <>
          <IconButton
            accessibilityLabel="첨부 이미지 갤러리 이전"
            disabled={disabled || scrollOffset <= 0}
            onPress={() => scrollGallery(-1)}
            style={styles.previousAction}
            visualSize={actionVisualSize}
            visualStyle={[
              styles.navigationVisual,
              { backgroundColor: theme.backgroundSurface, borderColor: theme.borderSubtle },
            ]}
          >
            <ChevronLeftIcon color={theme.foregroundPrimary} size={iconSizes[20]} />
          </IconButton>
          <IconButton
            accessibilityLabel="첨부 이미지 갤러리 다음"
            disabled={disabled || (galleryWidth > 0 && scrollOffset >= maxScrollOffset)}
            onPress={() => scrollGallery(1)}
            style={styles.nextAction}
            visualSize={actionVisualSize}
            visualStyle={[
              styles.navigationVisual,
              { backgroundColor: theme.backgroundSurface, borderColor: theme.borderSubtle },
            ]}
          >
            <ChevronRightIcon color={theme.foregroundPrimary} size={iconSizes[20]} />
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
  const theme = useTheme();
  const visual = (
    <View
      style={[
        styles.statusVisual,
        { backgroundColor: theme.backgroundSurface, borderColor: theme.borderSubtle },
      ]}
    >
      {children}
    </View>
  );

  if (!onPress) {
    return <View style={styles.statusTarget}>{visual}</View>;
  }

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.statusTarget,
        { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 },
      ]}
    >
      {visual}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  galleryShell: { position: 'relative', width: '100%' },
  gallery: { width: '100%' },
  galleryContent: { gap: space[8] },
  item: {
    borderRadius: radius[12],
    borderWidth: borderWidths[1],
    overflow: 'hidden',
    position: 'relative',
  },
  previewTarget: { height: '100%', width: '100%' },
  preview: { height: '100%', width: '100%' },
  pendingPreview: { opacity: 0.18 },
  pressed: { opacity: 0.84 },
  actionVisual: {
    borderRadius: radius.full,
    borderWidth: borderWidths[1],
  },
  navigationVisual: {
    borderRadius: radius.full,
    borderWidth: borderWidths[1],
  },
  removeAction: { left: space[4], position: 'absolute', top: space[4], zIndex: 2 },
  editAction: { position: 'absolute', right: space[4], top: space[4], zIndex: 2 },
  previousAction: {
    left: space[4],
    marginTop: -actionVisualSize / 2,
    position: 'absolute',
    top: '50%',
    zIndex: 3,
  },
  nextAction: {
    marginTop: -actionVisualSize / 2,
    position: 'absolute',
    right: space[4],
    top: '50%',
    zIndex: 3,
  },
  uploadingIndicator: {
    alignItems: 'center',
    borderRadius: radius.full,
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
    left: '50%',
    marginLeft: -actionVisualSize / 2,
    marginTop: -actionVisualSize / 2,
    position: 'absolute',
    top: '50%',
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
    height: statusTargetHeight,
    justifyContent: 'center',
  },
  statusVisual: {
    alignItems: 'center',
    borderRadius: radius.full,
    borderWidth: borderWidths[1],
    flexDirection: 'row',
    gap: space[4],
    height: statusVisualHeight,
    justifyContent: 'center',
    paddingHorizontal: space[8],
  },
  statusText: textStyles.uiCopyM,
  failureBadge: {
    borderRadius: radius.full,
    borderWidth: borderWidths[1],
    bottom: space[4],
    height: statusVisualHeight,
    justifyContent: 'center',
    left: space[4],
    paddingHorizontal: space[8],
    position: 'absolute',
  },
});
