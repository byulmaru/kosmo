import { requireOptionalNativeModule } from 'expo';
import { Image as NativeImage, Platform } from 'react-native';
import type * as ExpoImage from 'expo-image';
import type { ComponentType } from 'react';

type ExpoImageModule = typeof ExpoImage;

const maxMemoryCost = 32 * 1024 * 1024;
const resizeModes = {
  contain: 'contain',
  cover: 'cover',
  fill: 'stretch',
  none: 'center',
  'scale-down': 'contain',
} as const;

function loadExpoImage(): ExpoImageModule | null {
  if (!requireOptionalNativeModule('ExpoImage')) {
    return null;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const module = require('expo-image') as ExpoImageModule;
  if (Platform.OS === 'ios') {
    module.Image.configureCache({ maxMemoryCost });
  }
  return module;
}

function FallbackImage({ contentFit = 'cover', onLoad, source, ...props }: ExpoImage.ImageProps) {
  const report = (width: number, height: number) =>
    onLoad?.({ cacheType: 'none', source: { height, mediaType: null, url: '', width } });
  const sourceUri =
    typeof source === 'string' ? source : ((source as { uri?: string } | null)?.uri ?? '');
  return (
    <NativeImage
      {...(props as object)}
      fadeDuration={0}
      onLoad={({ nativeEvent }) => {
        const { height = 0, width = 0 } = nativeEvent?.source ?? {};
        if (width > 0 && height > 0) {
          report(width, height);
        } else {
          NativeImage.getSize(sourceUri, report, () => report(0, 0));
        }
      }}
      resizeMode={resizeModes[contentFit as keyof typeof resizeModes] ?? 'cover'}
      source={source as never}
    />
  );
}

export const Image: ComponentType<ExpoImage.ImageProps> = (loadExpoImage()?.Image ??
  FallbackImage) as ComponentType<ExpoImage.ImageProps>;
