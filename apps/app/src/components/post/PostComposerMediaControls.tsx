import * as ImagePicker from 'expo-image-picker';
import { ImagePlusIcon, RefreshCwIcon, XIcon } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { graphql, useMutation } from 'react-relay';
import { releaseImagePreview, uploadImage } from '@/components/media/imageUpload';
import {
  asImageUploadError,
  formatImageUploadFailureMessage,
  formatImageUploadRetryLabel,
  ImageUploadGraphQLError,
} from '@/components/media/imageUploadErrors';
import {
  getIconButtonHitSlop,
  getIconButtonOverlayGeometry,
  IconButton,
} from '@/components/ui/IconButton';
import { LoadingIndicator } from '@/components/ui/LoadingIndicator';
import { TextField } from '@/components/ui/TextField';
import { useToast } from '@/components/ui/ToastProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { colors, fontFamilies, layoutRecipes, radii, spacing, typography } from '@/theme/tokens';
import {
  createClipboardMediaAsset,
  getClipboardImageFiles,
  postComposerMediaLimit,
  takeAvailableComposerMedia,
} from './postComposerMedia';
import type { MediaPublicationRights } from '@kosmo/core/media-metadata';
import type { ReactNode, RefObject } from 'react';
import type { TextInput } from 'react-native';
import type { ImageUploadFailure } from '@/components/media/imageUploadErrors';
import type { PostComposerIssueMediaUploadUrlMutation } from './__generated__/PostComposerIssueMediaUploadUrlMutation.graphql';

type ComposerMediaItemFields = {
  readonly key: string;
  readonly mediaId?: string;
  readonly failure?: ImageUploadFailure;
  readonly state: 'uploading' | 'ready' | 'failed';
  readonly altText: string;
  readonly applyAiProhibitFilter?: boolean;
  readonly rights?: MediaPublicationRights;
  readonly requiresReselection?: boolean;
};

export type ComposerUploadMediaItem = ComposerMediaItemFields & {
  readonly kind?: 'upload';
  readonly asset: ImagePicker.ImagePickerAsset;
};

export type ComposerExistingMediaItem = ComposerMediaItemFields & {
  readonly kind: 'existing';
  readonly state: 'ready';
  readonly thumbhash?: string | null;
  readonly url: string;
};

export type ComposerMediaItem = ComposerUploadMediaItem | ComposerExistingMediaItem;

export const getComposerMediaPreviewUri = (item: ComposerMediaItem): string =>
  item.kind === 'existing' ? item.url : item.asset.uri;

export type PostComposerMediaValue = {
  readonly getPostRequestMedia: () => readonly PostRequestMediaItem[];
  readonly hasPendingMedia: boolean;
  readonly items: readonly {
    readonly altText: string | null;
    readonly mediaId: string;
  }[];
  readonly requirePostRequestMediaReselection: (mediaId: string) => void;
  readonly sensitiveMedia: boolean;
};

export type PostRequestMediaItem = Readonly<{
  readonly altText: string | null;
  readonly applyAiProhibitFilter: boolean;
  readonly mediaId: string;
  readonly rights?: MediaPublicationRights;
}>;

const releaseMediaPreview = (item: ComposerMediaItem) => {
  if (Platform.OS === 'web' && item.kind !== 'existing') {
    releaseImagePreview(item.asset.uri);
  }
};

const patchUploadMediaItem = (
  items: readonly ComposerMediaItem[],
  key: string,
  patch: Partial<ComposerUploadMediaItem>,
): ComposerMediaItem[] =>
  items.map((item) =>
    item.key === key && item.kind !== 'existing' ? { ...item, ...patch } : item,
  );

export type PostComposerMediaControlsRenderProps = {
  readonly items: readonly ComposerMediaItem[];
  readonly onAltTextChange: (key: string, altText: string) => void;
  readonly onApplyAiProhibitFilterChange: (key: string, value: boolean) => void;
  readonly onRightsChange: (key: string, rights: MediaPublicationRights | undefined) => void;
  readonly onMediaAction: () => void;
  readonly onMediaRemove: (key: string) => void;
  readonly onMediaRetry: (item: ComposerMediaItem) => void;
  readonly onSensitiveMediaChange: (value: boolean) => void;
  readonly sensitiveMedia: boolean;
};

export const emptyPostComposerMediaValue: PostComposerMediaValue = {
  getPostRequestMedia: () => [],
  hasPendingMedia: false,
  items: [],
  requirePostRequestMediaReselection: () => undefined,
  sensitiveMedia: false,
};

const mediaActionEffectiveTargetSize = 48;
const mediaAddVisualSize = 40;
const mediaRemoveVisualSize = 32;
const mediaRemoveGeometry = getIconButtonOverlayGeometry(
  Platform.OS,
  mediaRemoveVisualSize,
  spacing.xs,
);

export type PostComposerExistingMedia = Readonly<{
  altText?: string | null;
  mediaId: string;
  thumbhash?: string | null;
  url: string;
}>;

export function PostComposerMediaControls({
  actions,
  allowMediaAdd = true,
  disabled,
  dropTargetRef,
  editorRef,
  initialExistingMedia,
  initialSensitiveMedia,
  profileId,
  onValueChange,
  render,
}: {
  readonly actions: ReactNode;
  readonly allowMediaAdd?: boolean;
  readonly disabled: boolean;
  readonly dropTargetRef?: RefObject<View | null>;
  readonly editorRef: RefObject<TextInput | null>;
  readonly initialExistingMedia?: readonly PostComposerExistingMedia[];
  readonly initialSensitiveMedia?: boolean;
  readonly profileId: string;
  readonly onValueChange: (value: PostComposerMediaValue) => void;
  readonly render?: (props: PostComposerMediaControlsRenderProps) => ReactNode;
}) {
  const theme = useTheme();
  const { showToast } = useToast();
  const [media, setMedia] = useState<ComposerMediaItem[]>(() =>
    (initialExistingMedia ?? []).map((item) => ({
      altText: item.altText ?? '',
      key: `existing-media-${item.mediaId}`,
      kind: 'existing' as const,
      mediaId: item.mediaId,
      state: 'ready' as const,
      thumbhash: item.thumbhash,
      url: item.url,
    })),
  );
  const mediaRef = useRef<readonly ComposerMediaItem[]>(media);
  const [sensitiveMedia, setSensitiveMedia] = useState(initialSensitiveMedia ?? false);
  const mounted = useRef(true);
  const removedMediaKeys = useRef(new Set<string>());
  const selectingMedia = useRef(false);
  const nextMediaKey = useRef(0);
  const [commitIssueMediaUploadUrl] = useMutation<PostComposerIssueMediaUploadUrlMutation>(graphql`
    mutation PostComposerIssueMediaUploadUrlMutation($input: IssueMediaUploadUrlInput) {
      issueMediaUploadUrl(input: $input) {
        media {
          id
        }
        uploadUrl
      }
    }
  `);
  const updateMedia = (
    update: (items: readonly ComposerMediaItem[]) => readonly ComposerMediaItem[],
  ) => {
    const next = [...update(mediaRef.current)];
    mediaRef.current = next;
    setMedia(next);
  };

  const uploadMedia = async (key: string, asset: ImagePicker.ImagePickerAsset) => {
    updateMedia((items) =>
      patchUploadMediaItem(items, key, {
        asset,
        failure: undefined,
        mediaId: undefined,
        requiresReselection: undefined,
        state: 'uploading',
      }),
    );

    try {
      const mediaId = await uploadImage({
        asset,
        isActive: () => mounted.current && !removedMediaKeys.current.has(key),
        issue: () =>
          new Promise((resolve, reject) => {
            commitIssueMediaUploadUrl({
              variables: { input: { actorProfileId: profileId } },
              onCompleted: (response, errors) => {
                if (errors?.length) {
                  reject(
                    new ImageUploadGraphQLError('이미지 업로드를 시작하지 못했습니다.', errors),
                  );
                  return;
                }
                resolve({
                  mediaId: response.issueMediaUploadUrl.media.id,
                  uploadUrl: response.issueMediaUploadUrl.uploadUrl,
                });
              },
              onError: reject,
            });
          }),
      });
      if (mediaId === null) {
        return;
      }
      updateMedia((items) => patchUploadMediaItem(items, key, { mediaId, state: 'ready' }));
    } catch (error) {
      if (!mounted.current || removedMediaKeys.current.has(key)) {
        return;
      }
      const failure = asImageUploadError(error, 'transfer').failure;
      const itemNumber = mediaRef.current.findIndex((item) => item.key === key) + 1;
      updateMedia((items) => patchUploadMediaItem(items, key, { failure, state: 'failed' }));
      showToast(formatImageUploadFailureMessage(`${itemNumber}번째 이미지`, failure), {
        tone: 'danger',
      });
    }
  };

  const addMediaAssets = (assets: readonly ImagePicker.ImagePickerAsset[]) => {
    if (!mounted.current || disabled || !allowMediaAdd) {
      return;
    }

    const selected = takeAvailableComposerMedia(assets, mediaRef.current.length).map((asset) => ({
      applyAiProhibitFilter: false,
      altText: '',
      asset,
      key: `composer-media-${++nextMediaKey.current}`,
      state: 'uploading' as const,
    }));
    if (selected.length === 0) {
      return;
    }

    updateMedia((items) => [...items, ...selected]);
    for (const item of selected) {
      void uploadMedia(item.key, item.asset);
    }
  };

  const addClipboardMediaFiles = (files: readonly File[]) => {
    if (!mounted.current || disabled || !allowMediaAdd) {
      return;
    }

    const selected = takeAvailableComposerMedia(files, mediaRef.current.length);
    if (selected.length === 0) {
      return;
    }

    addMediaAssets(selected.map((file) => createClipboardMediaAsset(file)));
  };

  const addClipboardMediaFilesRef = useRef(addClipboardMediaFiles);
  addClipboardMediaFilesRef.current = addClipboardMediaFiles;

  useEffect(() => {
    if (Platform.OS !== 'web' || !allowMediaAdd) {
      return;
    }

    const editor = editorRef.current as unknown as HTMLElement | null;
    const dropTarget = (dropTargetRef
      ? dropTargetRef.current
      : editorRef.current) as unknown as HTMLElement | null;
    if (!editor && !dropTarget) {
      return;
    }

    const onPaste = (event: ClipboardEvent) => {
      const files = getClipboardImageFiles(
        event.clipboardData ? Array.from(event.clipboardData.items) : null,
      );
      if (files.length === 0) {
        return;
      }

      event.preventDefault();
      addClipboardMediaFilesRef.current(files);
    };

    const onDragOver = (event: DragEvent) => {
      const hasImageFile = Array.from(event.dataTransfer?.items ?? []).some(
        (item) => item.kind === 'file' && item.type.toLowerCase().startsWith('image/'),
      );
      if (!hasImageFile) {
        return;
      }

      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'copy';
      }
    };

    const onDrop = (event: DragEvent) => {
      const files = getClipboardImageFiles(
        event.dataTransfer ? Array.from(event.dataTransfer.items) : null,
      );
      if (files.length === 0) {
        return;
      }

      event.preventDefault();
      addClipboardMediaFilesRef.current(files);
    };

    // Browser drag events are outside React Native's View event props, so bind them to its Web DOM node.
    editor?.addEventListener('paste', onPaste);
    dropTarget?.addEventListener('dragover', onDragOver);
    dropTarget?.addEventListener('drop', onDrop);
    return () => {
      editor?.removeEventListener('paste', onPaste);
      dropTarget?.removeEventListener('dragover', onDragOver);
      dropTarget?.removeEventListener('drop', onDrop);
    };
  });

  const selectMedia = async () => {
    const availableAtOpen = postComposerMediaLimit - mediaRef.current.length;
    if (availableAtOpen <= 0 || !allowMediaAdd || disabled || selectingMedia.current) {
      return;
    }
    selectingMedia.current = true;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        allowsMultipleSelection: true,
        mediaTypes: ['images'],
        orderedSelection: true,
        selectionLimit: availableAtOpen,
      });
      if (!mounted.current || result.canceled) {
        return;
      }

      addMediaAssets(takeAvailableComposerMedia(result.assets, mediaRef.current.length));
    } catch {
      if (mounted.current) {
        showToast('이미지를 선택하지 못했습니다.', { tone: 'danger' });
      }
    } finally {
      selectingMedia.current = false;
    }
  };

  const reselectMedia = async (key: string) => {
    const item = mediaRef.current.find((current) => current.key === key);
    if (!item?.requiresReselection || disabled || selectingMedia.current) {
      return;
    }

    selectingMedia.current = true;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        allowsMultipleSelection: false,
        mediaTypes: ['images'],
        orderedSelection: true,
        selectionLimit: 1,
      });
      if (!mounted.current || result.canceled) {
        return;
      }

      const asset = result.assets[0];
      if (!asset) {
        return;
      }

      releaseMediaPreview(item);
      void uploadMedia(key, asset);
    } catch {
      if (mounted.current) {
        showToast('이미지를 선택하지 못했습니다.', { tone: 'danger' });
      }
    } finally {
      selectingMedia.current = false;
    }
  };

  const removeMedia = (key: string) => {
    removedMediaKeys.current.add(key);
    const removed = mediaRef.current.find((item) => item.key === key);
    if (removed) {
      releaseMediaPreview(removed);
    }
    updateMedia((items) => items.filter((item) => item.key !== key));
    if (mediaRef.current.length === 0) {
      setSensitiveMedia(false);
    }
  };

  const retryMedia = (item: ComposerMediaItem) => {
    if (item.kind === 'existing') {
      return;
    }
    if (item.requiresReselection) {
      void reselectMedia(item.key);
      return;
    }
    void uploadMedia(item.key, item.asset);
  };

  useEffect(() => {
    const items = media.flatMap((item) =>
      item.state === 'ready' && item.mediaId
        ? [{ altText: item.altText.trim() || null, mediaId: item.mediaId }]
        : [],
    );

    const getPostRequestMedia = (): readonly PostRequestMediaItem[] => {
      if (
        !mounted.current ||
        mediaRef.current !== media ||
        media.some((item) => item.state !== 'ready' || !item.mediaId || item.requiresReselection)
      ) {
        throw new Error('Composer media is not ready for submission');
      }

      return Object.freeze(
        media.map((item) =>
          Object.freeze({
            altText: item.altText.trim() || null,
            applyAiProhibitFilter: item.applyAiProhibitFilter ?? false,
            mediaId: item.mediaId!,
            ...(item.rights ? { rights: Object.freeze({ ...item.rights }) } : {}),
          }),
        ),
      );
    };

    const requirePostRequestMediaReselection = (mediaId: string) => {
      if (!mounted.current) {
        return;
      }

      updateMedia((items) =>
        items.map((item) =>
          item.mediaId === mediaId && item.kind !== 'existing'
            ? { ...item, requiresReselection: true, state: 'failed' }
            : item,
        ),
      );
    };

    onValueChange({
      getPostRequestMedia,
      hasPendingMedia: media.some((item) => item.state !== 'ready'),
      items,
      requirePostRequestMediaReselection,
      sensitiveMedia: media.length > 0 ? sensitiveMedia : false,
    });
  }, [media, onValueChange, sensitiveMedia]);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      for (const item of mediaRef.current) {
        removedMediaKeys.current.add(item.key);
        releaseMediaPreview(item);
      }
    };
  }, []);

  if (render) {
    return render({
      items: media,
      onAltTextChange: (key, altText) =>
        updateMedia((items) => patchUploadMediaItem(items, key, { altText })),
      onApplyAiProhibitFilterChange: (key, value) => {
        const item = mediaRef.current.find((current) => current.key === key);
        if (!item || (item.applyAiProhibitFilter ?? false) === value) {
          return;
        }

        updateMedia((items) => patchUploadMediaItem(items, key, { applyAiProhibitFilter: value }));
      },
      onRightsChange: (key, rights) =>
        updateMedia((items) =>
          patchUploadMediaItem(items, key, { rights: rights ? { ...rights } : undefined }),
        ),
      onMediaAction: () => void selectMedia(),
      onMediaRemove: removeMedia,
      onMediaRetry: retryMedia,
      onSensitiveMediaChange: setSensitiveMedia,
      sensitiveMedia,
    });
  }

  return (
    <>
      <PostComposerMediaItems
        disabled={disabled}
        media={media}
        onAltTextChange={(key, altText) =>
          updateMedia((items) => patchUploadMediaItem(items, key, { altText }))
        }
        onRemove={removeMedia}
        onRetry={retryMedia}
        onSensitiveMediaChange={setSensitiveMedia}
        sensitiveMedia={sensitiveMedia}
      />
      <View style={styles.footer}>
        {allowMediaAdd ? (
          <IconButton
            accessibilityLabel={`이미지 추가, ${postComposerMediaLimit - media.length}개 더 선택 가능`}
            disabled={disabled || media.length >= postComposerMediaLimit}
            hitSlop={getIconButtonHitSlop(mediaAddVisualSize, mediaActionEffectiveTargetSize)}
            onPress={() => void selectMedia()}
            style={styles.addMediaTarget}
            visualSize={mediaAddVisualSize}
            visualStyle={styles.addMediaVisual}
          >
            <ImagePlusIcon color={theme.primary} size={24} />
          </IconButton>
        ) : null}
        {actions}
      </View>
    </>
  );
}

export function PostComposerMediaItems({
  disabled,
  media,
  onAltTextChange,
  onRemove,
  onRetry,
  onSensitiveMediaChange,
  sensitiveMedia,
}: {
  readonly disabled: boolean;
  readonly media: readonly ComposerMediaItem[];
  readonly onAltTextChange: (key: string, altText: string) => void;
  readonly onRemove: (key: string) => void;
  readonly onRetry: (item: ComposerMediaItem) => void;
  readonly onSensitiveMediaChange: (value: boolean) => void;
  readonly sensitiveMedia: boolean;
}) {
  const theme = useTheme();

  return (
    <View style={styles.mediaSection}>
      {media.map((item, index) => {
        const status = item.requiresReselection
          ? '원본 다시 선택 필요'
          : item.state === 'uploading'
            ? '업로드 중'
            : item.state === 'ready'
              ? '업로드 완료'
              : '업로드 실패';
        return (
          <View
            accessibilityLabel={`첨부 이미지 ${index + 1}, ${status}`}
            accessibilityLiveRegion={item.state === 'failed' ? undefined : 'polite'}
            key={item.key}
            style={styles.mediaItem}
          >
            <View style={styles.mediaPreviewContainer}>
              <Image
                accessibilityIgnoresInvertColors
                accessibilityLabel={`첨부 이미지 ${index + 1} 미리보기`}
                accessibilityRole="image"
                fadeDuration={0}
                source={{ uri: getComposerMediaPreviewUri(item) }}
                style={styles.mediaPreview}
              />
              {item.state !== 'ready' ? (
                <>
                  <View style={[StyleSheet.absoluteFill, styles.mediaOverlayBackdrop]} />
                  {item.state === 'uploading' ? (
                    <View style={[StyleSheet.absoluteFill, styles.mediaOverlay]}>
                      <LoadingIndicator
                        accessibilityLabel={`첨부 이미지 ${index + 1} 업로드 중`}
                        color={colors.light.fixedWhite}
                      />
                    </View>
                  ) : (
                    <Pressable
                      accessibilityLabel={
                        item.requiresReselection
                          ? `첨부 이미지 ${index + 1} 다시 선택`
                          : formatImageUploadRetryLabel(`${index + 1}번째 이미지`)
                      }
                      accessibilityRole="button"
                      onPress={() => onRetry(item)}
                      style={[StyleSheet.absoluteFill, styles.mediaOverlay]}
                    >
                      <RefreshCwIcon color={colors.light.fixedWhite} size={24} />
                    </Pressable>
                  )}
                </>
              ) : null}
              <IconButton
                accessibilityLabel={`첨부 이미지 ${index + 1} 제거`}
                disabled={disabled}
                feedbackTone="inverse"
                onPress={() => onRemove(item.key)}
                style={styles.mediaRemoveTarget}
                targetSize={mediaRemoveGeometry.targetSize}
                visualSize={mediaRemoveVisualSize}
                visualStyle={styles.mediaRemoveVisual}
              >
                <XIcon color={colors.light.fixedWhite} size={18} />
              </IconButton>
            </View>
            {item.kind !== 'existing' && (item.state === 'ready' || item.requiresReselection) ? (
              <View style={styles.mediaItemBody}>
                <TextField
                  accessibilityLabel={`첨부 이미지 ${index + 1} 대체 텍스트`}
                  editable={!disabled}
                  label="대체 텍스트 (선택)"
                  onChangeText={(altText) => onAltTextChange(item.key, altText)}
                  value={item.altText}
                />
              </View>
            ) : null}
          </View>
        );
      })}
      {media.length > 0 ? (
        <View style={styles.sensitiveMedia}>
          <View style={styles.sensitiveMediaCopy}>
            <Text style={[styles.sensitiveMediaLabel, { color: theme.text }]}>민감한 이미지</Text>
            <Text style={[styles.sensitiveMediaDescription, { color: theme.textSecondary }]}>
              이미지를 기본적으로 가려서 표시합니다.
            </Text>
          </View>
          <Switch
            accessibilityLabel="민감한 이미지로 표시"
            accessibilityState={{ checked: sensitiveMedia, disabled }}
            disabled={disabled}
            onValueChange={onSensitiveMediaChange}
            value={sensitiveMedia}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  mediaSection: { gap: spacing.md },
  footer: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
  },
  addMediaTarget: { height: mediaAddVisualSize, width: mediaAddVisualSize },
  addMediaVisual: { borderRadius: radii.sm },
  mediaItem: { alignItems: 'flex-start', flexDirection: 'row', gap: spacing.md },
  mediaPreviewContainer: {
    borderRadius: radii.sm,
    height: 96,
    overflow: 'hidden',
    position: 'relative',
    width: 96,
  },
  mediaPreview: { height: 96, width: 96 },
  mediaOverlayBackdrop: { backgroundColor: colors.light.fixedBlack, opacity: 0.58 },
  mediaOverlay: { alignItems: 'center', justifyContent: 'center' },
  mediaRemoveTarget: {
    height: mediaRemoveGeometry.targetSize,
    position: 'absolute',
    right: mediaRemoveGeometry.targetInset,
    top: mediaRemoveGeometry.targetInset,
    width: mediaRemoveGeometry.targetSize,
    zIndex: 1,
  },
  mediaRemoveVisual: {
    backgroundColor: colors.light.fixedBlack,
    borderRadius: radii.full,
    position: 'absolute',
    right: mediaRemoveGeometry.visualInset,
    top: mediaRemoveGeometry.visualInset,
  },
  mediaItemBody: { flex: 1 },
  sensitiveMedia: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
  },
  sensitiveMediaCopy: { ...layoutRecipes.labelSupportStack, flex: 1 },
  sensitiveMediaLabel: { fontFamily: fontFamilies.ui, fontWeight: '700', ...typography.sm },
  sensitiveMediaDescription: { fontFamily: fontFamilies.ui, ...typography.xsm },
});
