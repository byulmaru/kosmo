import { Link } from 'expo-router';
import { ChevronRightIcon } from 'lucide-react-native';
import { Platform, StyleSheet, View } from 'react-native';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { Icon } from '@/components/ui/Icon';
import { ListItem } from '@/components/ui/ListItem';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';
import type { Href, WebAnchorProps } from 'expo-router';

export type SettingsLinkRowProps = {
  accessibilityLabel: string;
  currentPage?: boolean;
  density?: 'default' | 'compact';
  description?: string;
  external?: boolean;
  href: Href;
  label: string;
  onNavigate?: () => void;
  primary?: boolean;
  selected?: boolean;
  target?: WebAnchorProps['target'];
  testID?: string;
};

export function SettingsLinkRow({
  accessibilityLabel,
  currentPage = false,
  density = 'default',
  description,
  external = false,
  href,
  label,
  onNavigate,
  primary = false,
  selected = false,
  target,
  testID,
}: SettingsLinkRowProps) {
  const web = Platform.OS === 'web';
  const externalRel = target === '_blank' ? 'noopener noreferrer' : undefined;
  const inlineDescription = density === 'compact' && description ? description : undefined;

  const row = (
    <ListItem
      {...(web && external && target ? { hrefAttrs: { rel: externalRel, target } } : {})}
      accessibilityLabel={accessibilityLabel}
      aria-current={currentPage ? 'page' : undefined}
      density={density}
      description={inlineDescription ? undefined : description}
      divider={!selected}
      itemRole="link"
      onPress={external ? onNavigate : undefined}
      selected={selected}
      testID={testID}
      title={label}
      trailing={
        <View style={inlineDescription ? styles.inlineTrailing : undefined}>
          {inlineDescription ? (
            <Text
              numberOfLines={1}
              style={styles.inlineDescription}
              tone="secondary"
              variant="copyM"
            >
              {inlineDescription}
            </Text>
          ) : null}
          <Icon icon={ChevronRightIcon} size={20} tone="secondary" />
        </View>
      }
      variant="link"
    />
  );

  if (external) {
    return (
      <Link asChild href={href} rel={externalRel} target={target}>
        {row}
      </Link>
    );
  }

  return (
    <NavigationLink href={href} onNavigate={onNavigate} primary={primary} push>
      {row}
    </NavigationLink>
  );
}

const styles = StyleSheet.create({
  inlineTrailing: { alignItems: 'center', flexDirection: 'row', gap: space[8] },
  inlineDescription: { flexShrink: 1 },
});
