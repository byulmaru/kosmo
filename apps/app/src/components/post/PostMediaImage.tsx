import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Skeleton } from '@/components/ui/StateView';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { radii, spacing } from '@/theme/tokens';
import { MediaProtectionBadge } from './MediaProtectionBadge';
import type { RefObject } from 'react';
import type { GestureResponderEvent, ImageLoadEvent, View as NativeView } from 'react-native';

export type PostMediaItem = {
  readonly aiProhibitFilterApplied?: boolean | null;
  readonly altText: string | null;
  readonly id: string;
  readonly licenseUrl?: string | null;
  readonly url: string | null;
};

export type PostMediaOpenHandler = (
  index: number,
  originControl: RefObject<NativeView | null>,
) => void;

type PostMediaImageProps = {
  readonly fill?: boolean;
  readonly index: number;
  readonly interactive?: boolean;
  readonly item: PostMediaItem;
  readonly onOpen?: PostMediaOpenHandler;
};

export function PostMediaImage(props: PostMediaImageProps) {
  const triggerRef = useRef<NativeView>(null);

  return (
    <PostMediaImageSource
      {...props}
      key={`${props.item.id}:${props.item.url ?? ''}`}
      triggerRef={triggerRef}
    />
  );
}

function PostMediaImageSource({
  fill = false,
  index,
  interactive = true,
  item,
  onOpen,
  triggerRef,
}: PostMediaImageProps & {
  readonly triggerRef: RefObject<NativeView | null>;
}) {
  const [aspectRatio, setAspectRatio] = useState<number | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const accessibilityLabel = item.altText?.trim() || `${index + 1}번째 첨부 이미지`;
  const imageAccessibilityLabel =
    item.aiProhibitFilterApplied === true
      ? `${accessibilityLabel}, 학습방지 필터 적용됨`
      : accessibilityLabel;
  const canRetry = Boolean(item.url) && interactive;
  const updateAspectRatio = useCallback((width: number, height: number) => {
    if (height > 0 && width > 0) {
      setAspectRatio(Math.max(width / height, 1));
    }
  }, []);
  const handleLoad = (event?: ImageLoadEvent) => {
    setStatus('ready');
    if (fill || !item.url || aspectRatio !== null) {
      return;
    }

    const source = event?.nativeEvent?.source;
    if (source) {
      updateAspectRatio(source.width, source.height);
      return;
    }

    Image.getSize(item.url, updateAspectRatio, () => undefined);
  };

  useEffect(() => {
    if (fill || !item.url) {
      return;
    }

    Image.getSize(item.url, updateAspectRatio, () => undefined);
  }, [fill, item.url, updateAspectRatio]);

  if (!item.url || status === 'error') {
    return (
      <Surface
        accessibilityLiveRegion="polite"
        border="default"
        padding={fill ? 4 : 16}
        radius={12}
        style={[styles.fallback, fill ? styles.fillFallback : null]}
        testID={`post-media-error-${item.id}`}
        tone="surface"
      >
        {canRetry ? (
          <Button
            accessibilityLabel={`${accessibilityLabel} 다시 시도`}
            onPress={() => setStatus('loading')}
            shape="pill"
            size="large"
            style={fill ? styles.fillRetryButton : undefined}
            tone="secondary"
          >
            다시 시도
          </Button>
        ) : (
          <Text style={styles.fallbackText} tone="secondary" variant="copyM">
            {accessibilityLabel}을 불러오지 못했습니다.
          </Text>
        )}
      </Surface>
    );
  }

  const imageFrame = (
    <Surface
      radius={12}
      style={[styles.imageFrame, fill ? styles.fillFrame : { aspectRatio: aspectRatio ?? 1 }]}
      testID={`post-media-frame-${item.id}`}
      tone="surface"
    >
      <Image
        accessible={!onOpen || !interactive}
        accessibilityLabel={imageAccessibilityLabel}
        accessibilityState={{ busy: status === 'loading' }}
        fadeDuration={0}
        onError={() => setStatus('error')}
        onLoad={handleLoad}
        resizeMode="cover"
        source={{ uri: item.url }}
        style={styles.image}
        testID={`post-media-image-${item.id}`}
      />
      {status === 'loading' ? (
        <Skeleton
          borderRadius={radii.md}
          height="100%"
          style={StyleSheet.absoluteFill}
          width="100%"
        />
      ) : null}
      {item.aiProhibitFilterApplied === true ? (
        <View pointerEvents="box-none" style={styles.protectionBadgePosition}>
          <MediaProtectionBadge />
        </View>
      ) : null}
    </Surface>
  );

  if (!interactive || !onOpen) {
    return imageFrame;
  }

  const handleOpen = (event: GestureResponderEvent) => {
    event.stopPropagation();
    onOpen(index, triggerRef);
  };

  return (
    <PressableSurface
      accessibilityLabel={`${imageAccessibilityLabel} 크게 보기`}
      accessibilityRole="button"
      feedback="none"
      onPress={handleOpen}
      radius={12}
      ref={triggerRef}
      style={fill ? styles.fillOpenTarget : styles.openTarget}
      testID={`post-media-open-${item.id}`}
    >
      {imageFrame}
    </PressableSurface>
  );
}

const styles = StyleSheet.create({
  imageFrame: { overflow: 'hidden', width: '100%' },
  image: { height: '100%', width: '100%' },
  openTarget: { width: '100%' },
  fillOpenTarget: { height: '100%', width: '100%' },
  fallback: {
    alignItems: 'center',
    gap: spacing.sm,
    justifyContent: 'center',
    minHeight: 144,
  },
  fillFallback: { height: '100%', minHeight: 0, width: '100%' },
  fallbackText: { textAlign: 'center' },
  fillFrame: { height: '100%', minHeight: 0, width: '100%' },
  protectionBadgePosition: { position: 'absolute', right: spacing.sm, top: spacing.sm, zIndex: 1 },
  fillRetryButton: { minWidth: 0, paddingHorizontal: spacing.xs, width: '100%' },
});
