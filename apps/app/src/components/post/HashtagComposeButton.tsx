import { PencilIcon } from 'lucide-react-native';
import { useShellChrome } from '@/components/shell/ShellChromeContext';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { useTranslation } from '@/i18n';

export function HashtagComposeButton({ hashtagName }: { hashtagName: string }) {
  const { t } = useTranslation('common');
  const openComposer = useShellChrome()?.openComposer;
  if (!openComposer) {
    return null;
  }

  return (
    <IconButton
      accessibilityLabel={t('hashtag.compose.a11yLabel', { tag: `#${hashtagName}` })}
      onPress={() => openComposer({ hashtag: hashtagName })}
      size={40}
    >
      <Icon icon={PencilIcon} size={20} />
    </IconButton>
  );
}
