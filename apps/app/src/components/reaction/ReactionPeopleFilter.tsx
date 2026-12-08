import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { INTERACTION_TARGET_SIZE } from '@/components/ui/interactionTarget';
import { Tab, TabList } from '@/components/ui/Tabs';
import { space } from '@/theme/tokens';
import type React from 'react';
import type { ReactionSummaryEntry } from './ReactionSummary';

export type ReactionPeopleFilterProps = {
  entries: ReadonlyArray<ReactionSummaryEntry>;
  onValueChange: (value: string) => void;
  value: string;
};

const collapsedEntryCount = 6;

export function ReactionPeopleFilter({
  entries,
  onValueChange,
  value,
}: ReactionPeopleFilterProps): React.ReactElement | null {
  const [expanded, setExpanded] = useState(false);
  const positiveEntries = entries.filter((entry) => entry.count > 0);

  if (positiveEntries.length === 0) {
    return null;
  }

  const selectedIndex = positiveEntries.findIndex((entry) => entry.type === value);
  const collapsedEntries =
    selectedIndex >= collapsedEntryCount
      ? [...positiveEntries.slice(0, collapsedEntryCount - 1), positiveEntries[selectedIndex]!]
      : positiveEntries.slice(0, collapsedEntryCount);
  const visibleEntries = expanded ? positiveEntries : collapsedEntries;
  const hiddenCount = positiveEntries.length - collapsedEntries.length;
  const hasOverflow = hiddenCount > 0;
  return (
    <View style={styles.root}>
      <View style={styles.filterRow}>
        <View style={styles.tabs}>
          <TabList
            accessibilityLabel="반응 유형"
            onValueChange={onValueChange}
            pillInset={false}
            pillWrap={expanded}
            value={value}
            variant="pill"
          >
            {visibleEntries.map((entry) => (
              <Tab
                key={entry.type}
                option={{
                  accessibilityLabel: `${entry.type} 반응 ${entry.count}개`,
                  label: `${entry.type} ${entry.count}`,
                  value: entry.type,
                }}
              />
            ))}
          </TabList>
        </View>
        {hasOverflow ? (
          <Button
            accessibilityLabel={
              expanded ? '반응 목록 접기' : `나머지 반응 ${hiddenCount}개 모두 보기`
            }
            accessibilityState={{ expanded }}
            aria-expanded={expanded}
            onPress={() => setExpanded((current) => !current)}
            size="compact"
            style={styles.toggle}
            tone="secondary"
          >
            {expanded ? '−' : `+${hiddenCount}`}
          </Button>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { width: '100%' },
  filterRow: { alignItems: 'flex-start', flexDirection: 'row', gap: space[4], width: '100%' },
  tabs: { flex: 1, minWidth: 0 },
  toggle: { flexShrink: 0, minWidth: INTERACTION_TARGET_SIZE },
});
