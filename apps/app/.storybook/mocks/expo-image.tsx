import { Image as NativeImage } from 'react-native';
import type { ImageLoadEventData, ImageProps } from 'expo-image';
import type { ImageLoadEventData as NativeLoadData } from 'react-native';

const resizeModes = {
  contain: 'contain',
  cover: 'cover',
  fill: 'stretch',
  none: 'center',
  'scale-down': 'contain',
} as const;

type ImageEvent = {
  nativeEvent?: { source?: { height: number; uri?: string; width: number } };
  target?: { naturalHeight?: number; naturalWidth?: number; currentSrc?: string };
};

export function Image({ contentFit = 'cover', onLoad, source, style, ...rest }: ImageProps) {
  const handleLoad = (event: ImageEvent) => {
    const loaded = event.nativeEvent?.source;
    onLoad?.({
      cacheType: 'none',
      source: {
        height: loaded?.height ?? event.target?.naturalHeight ?? 0,
        mediaType: null,
        url: loaded?.uri ?? event.target?.currentSrc ?? '',
        width: loaded?.width ?? event.target?.naturalWidth ?? 0,
      },
    } satisfies ImageLoadEventData);
  };

  return (
    <NativeImage
      {...(rest as object)}
      onLoad={handleLoad as unknown as (event: NativeLoadData) => void}
      resizeMode={resizeModes[contentFit as keyof typeof resizeModes] ?? 'cover'}
      source={source as never}
      style={style as never}
    />
  );
}
