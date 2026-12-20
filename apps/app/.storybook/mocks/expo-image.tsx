import { Image as NativeImage } from 'react-native';
import type { ImageLoadEventData, ImageProps } from 'expo-image';

const resizeModes = {
  contain: 'contain',
  cover: 'cover',
  fill: 'stretch',
  none: 'center',
  'scale-down': 'contain',
} as const;

export function Image({ contentFit = 'cover', onLoad, source, style, ...rest }: ImageProps) {
  const handleLoad = () => {
    const uri = (source as { uri?: string } | null | undefined)?.uri ?? '';
    const probe = new window.Image();
    probe.onload = () =>
      onLoad?.({
        cacheType: 'none',
        source: {
          height: probe.naturalHeight,
          mediaType: null,
          url: uri,
          width: probe.naturalWidth,
        },
      } satisfies ImageLoadEventData);
    probe.src = uri;
  };

  return (
    <NativeImage
      {...(rest as object)}
      onLoad={handleLoad}
      resizeMode={resizeModes[contentFit as keyof typeof resizeModes] ?? 'cover'}
      source={source as never}
      style={style as never}
    />
  );
}
