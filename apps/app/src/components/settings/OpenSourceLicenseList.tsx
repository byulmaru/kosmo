import { Link } from 'expo-router';
import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon } from '@/components/ui/Icon';
import { ListItem } from '@/components/ui/ListItem';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Text } from '@/components/ui/Text';
import { layoutRecipes, space } from '@/theme/tokens';
import type { Href } from 'expo-router';

export type OpenSourceLicenseNotice = {
  license: string;
  name: string;
  sourceUrl: string;
  text: string;
  version: string;
};

export type OpenSourceLicenseListProps = {
  notices: readonly OpenSourceLicenseNotice[];
};

export function OpenSourceLicenseList({ notices }: OpenSourceLicenseListProps) {
  const [expandedEntry, setExpandedEntry] = useState<string | null>(null);

  return (
    <View style={[layoutRecipes.listStack, styles.root]}>
      {notices
        .filter((entry) => entry.text.length > 0)
        .map((entry) => {
          const entryKey = `${entry.name}@${entry.version}`;
          const expanded = expandedEntry === entryKey;

          return (
            <View key={entryKey}>
              <ListItem
                accessibilityLabel={`${entry.name}${entry.version ? `, 버전 ${entry.version}` : ''}, ${entry.license}`}
                description={`${entry.version ? `버전 ${entry.version}, ` : ''}${entry.license}`}
                divider
                expanded={expanded}
                onPress={() => setExpandedEntry(expanded ? null : entryKey)}
                title={entry.name}
                trailing={
                  <Icon
                    icon={expanded ? ChevronDownIcon : ChevronRightIcon}
                    size={20}
                    tone="secondary"
                  />
                }
              />
              {expanded ? (
                <View style={[layoutRecipes.formStack, styles.expandedContent]}>
                  <Text selectable variant="contentM">
                    {entry.text}
                  </Text>
                  <Link asChild href={entry.sourceUrl as Href}>
                    <PressableSurface
                      accessibilityLabel={`${entry.name} 출처 보기`}
                      accessibilityRole="link"
                      style={styles.sourceLink}
                    >
                      <Text tone="link" variant="labelM">
                        출처 보기
                      </Text>
                    </PressableSurface>
                  </Link>
                </View>
              ) : null}
            </View>
          );
        })}
    </View>
  );
}

const styles = StyleSheet.create({
  expandedContent: {
    paddingHorizontal: space[16],
    paddingVertical: space[16],
  },
  root: { width: '100%' },
  sourceLink: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 48 },
});
