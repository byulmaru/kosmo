import { StyleSheet, View } from 'react-native';
import { Image } from '@/lib/RemoteImage';
import { useTheme } from '@/theme/ThemeProvider';
import { borderWidths, radius } from '@/theme/tokens';
import defaultAvatar from '../../../assets/avatar/default-avatar.png';
import type { ImageSourcePropType, StyleProp, ViewStyle } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';

type AvatarSize = 24 | 28 | 32 | 40 | 48 | 64 | 88 | 96 | 120;

type AvatarProps = {
  elevation?: 'none' | 'hero';
  imageUri?: string | null;
  label: string;
  size?: AvatarSize;
  style?: StyleProp<LayoutStyle>;
};

const heroShadow = { boxShadow: '1px 1px 2px rgba(0, 0, 0, 0.25)' } as ViewStyle;

export function Avatar({
  elevation = 'none',
  imageUri = null,
  label,
  size = 40,
  style,
}: AvatarProps) {
  const theme = useTheme();

  return (
    <View
      accessibilityLabel={`${label} 프로필 이미지`}
      accessibilityRole="image"
      style={[
        styles.root,
        {
          backgroundColor: theme.backgroundSurface,
          borderColor: theme.borderDefault,
          height: size,
          width: size,
        },
        elevation === 'hero' ? heroShadow : undefined,
        style,
      ]}
    >
      <Image
        accessibilityLabel=""
        accessible={false}
        contentFit="cover"
        recyclingKey={imageUri ?? undefined}
        source={resolveAvatarSource(imageUri)}
        style={styles.image}
      />
    </View>
  );
}

function resolveAvatarSource(imageUri: string | null): ImageSourcePropType {
  if (imageUri) {
    return { uri: imageUri };
  }
  return typeof defaultAvatar === 'string' ? { uri: defaultAvatar } : defaultAvatar;
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    borderRadius: radius.full,
    borderWidth: borderWidths[1],
    justifyContent: 'center',
    overflow: 'hidden',
  },
  image: { height: '100%', width: '100%' },
});
