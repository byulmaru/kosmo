import { PencilIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { useShellChrome } from '@/components/shell/ShellChromeContext';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { useTranslation } from '@/i18n';
import { spacing } from '@/theme/tokens';

export function HashtagComposeButton({ hashtagName }: { hashtagName: string }) {
  const { t } = useTranslation('common');
  const openComposer = useShellChrome()?.openComposer;
  if (!openComposer) {
    return null;
  }

  return (
    <Button
      accessibilityLabel={t('hashtag.compose.a11yLabel', { tag: `#${hashtagName}` })}
      onPress={() => openComposer({ hashtag: hashtagName })}
      size="compact"
      tone="secondary"
    >
      <View style={styles.content}>
        <Icon icon={PencilIcon} size={16} />
        <Text variant="labelM">{t('hashtag.compose.label')}</Text>
      </View>
    </Button>
  );
}

const styles = StyleSheet.create({
  content: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
  },
});
