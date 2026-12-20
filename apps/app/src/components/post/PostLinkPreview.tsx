import { Linking, StyleSheet, View } from 'react-native';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Image } from '@/components/ui/RemoteImage';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { resolveAppLink } from '@/lib/appLink';
import { space } from '@/theme/tokens';

export type PostLinkPreviewData = Readonly<{
  description: string | null | undefined;
  imageHeight?: number | null;
  imageUrl: string | null | undefined;
  imageWidth?: number | null;
  title: string;
  url: string;
}>;

export function PostLinkPreviewCard({
  interactive = true,
  preview,
}: {
  interactive?: boolean;
  preview: PostLinkPreviewData;
}) {
  const hostname = new URL(preview.url).hostname;
  const imageWidth = preview.imageWidth;
  const imageHeight = preview.imageHeight;
  const largeImage = Boolean(
    preview.imageUrl &&
    typeof imageWidth === 'number' &&
    Number.isInteger(imageWidth) &&
    imageWidth >= 600 &&
    typeof imageHeight === 'number' &&
    Number.isInteger(imageHeight) &&
    imageHeight > 0 &&
    imageWidth / imageHeight >= 1.5,
  );
  const copy = (
    <View style={[styles.copy, largeImage ? styles.largeCopy : undefined]}>
      <Text numberOfLines={1} tone="secondary" variant="copyS">
        {hostname}
      </Text>
      <Text numberOfLines={2} variant="labelM">
        {preview.title}
      </Text>
      {preview.description ? (
        <Text numberOfLines={2} tone="secondary" variant="copyM">
          {preview.description}
        </Text>
      ) : null}
    </View>
  );
  const image = preview.imageUrl ? (
    <Surface radius={8} style={largeImage ? styles.largeImage : styles.image} tone="elevated">
      <Image
        accessibilityLabel=""
        contentFit="cover"
        source={{ uri: preview.imageUrl }}
        style={styles.imageFill}
      />
    </Surface>
  ) : null;
  const content = largeImage ? (
    <>
      {image}
      {copy}
    </>
  ) : (
    <>
      {copy}
      {image}
    </>
  );
  const style = [styles.card, largeImage ? styles.largeCard : undefined];

  const target = interactive ? resolveAppLink(preview.url) : null;
  if (!target) {
    return (
      <Surface
        border="default"
        padding={12}
        radius={12}
        style={style}
        testID="post-link-preview-card"
        tone="surface"
      >
        {content}
      </Surface>
    );
  }

  const card = (
    <PressableSurface
      accessibilityLabel={`${preview.title}, ${hostname}`}
      accessibilityRole="link"
      background="surface"
      border="default"
      feedback="none"
      onPress={(event) => {
        event.stopPropagation();
        if (target.kind === 'external') {
          event.preventDefault();
          void Linking.openURL(target.href);
        }
      }}
      radius={12}
      style={[styles.card, styles.interactivePadding, largeImage ? styles.largeCard : undefined]}
      testID="post-link-preview-card"
    >
      {content}
    </PressableSurface>
  );

  return target.kind === 'internal' ? (
    <NavigationLink href={target.href}>{card}</NavigationLink>
  ) : (
    card
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space[12],
    minWidth: 0,
    width: '100%',
  },
  interactivePadding: { padding: space[12] },
  copy: { flex: 1, gap: space[4], minWidth: 0 },
  image: { flexShrink: 0, height: 96, overflow: 'hidden', width: 96 },
  imageFill: { height: '100%', width: '100%' },
  largeCard: { alignItems: 'stretch', flexDirection: 'column' },
  largeCopy: { flex: 0 },
  largeImage: { aspectRatio: 16 / 9, overflow: 'hidden', width: '100%' },
});
