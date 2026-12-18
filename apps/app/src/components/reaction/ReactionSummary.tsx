import { Ellipsis } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { PostDetailBackground } from '@/components/post/PostDetailBackground';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { Emoji } from '@/components/ui/Emoji';
import { Icon } from '@/components/ui/Icon';
import { INTERACTION_TARGET_SIZE } from '@/components/ui/interactionTarget';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { StateView } from '@/components/ui/StateView';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { spacing } from '@/theme/tokens';
import { getReactionSummaryLayout } from './reactionSummaryLayout';
import type { Href } from 'expo-router';
import type React from 'react';
import type { RefObject } from 'react';
import type { LayoutChangeEvent, View as NativeView } from 'react-native';
import type { ReactionToggleIntent } from './ReactionSelector';

export type ReactionSummaryEntry = Readonly<{ count: number; type: string }>;

export type ReactionSummaryProps = {
  disabled?: boolean;
  entries?: ReadonlyArray<ReactionSummaryEntry>;
  error?: boolean;
  errorTypeIds?: ReadonlyArray<string>;
  firstEntryRef?: RefObject<NativeView | null>;
  onFirstEntryLayout?: () => void;
  loading?: boolean;
  onBackgroundPress?: () => void;
  onMore?: () => void;
  onRetry?: () => void;
  onToggle?: (intent: ReactionToggleIntent) => void;
  peopleControlId?: string;
  peopleControlRef?: RefObject<NativeView | null>;
  pendingTypeIds?: ReadonlyArray<string>;
  peopleHref?: Href;
  selectedTypeIds?: ReadonlyArray<string>;
};

const copy = {
  errorDescription: '잠시 후 다시 시도해주세요.',
  errorTitle: '반응을 불러오지 못했어요',
  loadingTitle: '반응 요약을 불러오는 중입니다.',
} as const;

export function ReactionSummary({
  disabled = false,
  entries,
  error,
  errorTypeIds = [],
  firstEntryRef,
  onFirstEntryLayout,
  loading,
  onBackgroundPress,
  onMore,
  onRetry,
  onToggle,
  peopleControlId,
  peopleControlRef,
  pendingTypeIds = [],
  peopleHref,
  selectedTypeIds = [],
}: ReactionSummaryProps): React.ReactElement | null {
  const [containerWidth, setContainerWidth] = useState<number | null>(null);
  const [entryWidths, setEntryWidths] = useState<Record<string, number>>({});
  const [ellipsisWidth, setEllipsisWidth] = useState<number | null>(null);
  const [overflowWidths, setOverflowWidths] = useState<Record<number, number>>({});
  const errorTypes = new Set(errorTypeIds);
  const pendingTypes = new Set(pendingTypeIds);
  const selectedTypes = new Set(selectedTypeIds);
  const peopleEnabled = Boolean(onMore || peopleHref);
  const currentEntries = entries?.filter((entry) => entry.count > 0) ?? [];
  const entryKeys = currentEntries.map((entry, index) => `${entry.type}-${index}`);
  const measurementsReady =
    peopleEnabled &&
    containerWidth !== null &&
    ellipsisWidth !== null &&
    entryKeys.every((key) => entryWidths[key] !== undefined) &&
    Array.from({ length: currentEntries.length }, (_, index) => index + 1).every(
      (count) => overflowWidths[count] !== undefined,
    );
  const layout = measurementsReady
    ? getReactionSummaryLayout({
        availableWidth: containerWidth,
        entryWidths: entryKeys.map((key) => entryWidths[key]!),
        ellipsisWidth: ellipsisWidth!,
        gap: spacing.xs,
        overflowWidths,
      })
    : null;

  const recordWidth = (width: number, setWidth: (value: number) => void) => {
    if (width > 0) {
      setWidth(width);
    }
  };
  const onContainerLayout = (event: LayoutChangeEvent) => {
    recordWidth(event.nativeEvent.layout.width, setContainerWidth);
  };
  const onEntryLayout = (key: string) => (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    if (width > 0) {
      setEntryWidths((current) =>
        current[key] === width ? current : { ...current, [key]: width },
      );
    }
  };
  const onOverflowLayout = (count: number) => (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    if (width > 0) {
      setOverflowWidths((current) =>
        current[count] === width ? current : { ...current, [count]: width },
      );
    }
  };

  if (entries !== undefined && currentEntries.length === 0) {
    return null;
  }

  if (entries === undefined) {
    return error ? (
      <StateView
        actionLabel="다시 시도"
        alert
        description={copy.errorDescription}
        onAction={onRetry}
        title={copy.errorTitle}
      />
    ) : loading ? (
      <StateView loading title={copy.loadingTitle} />
    ) : null;
  }

  const renderPeopleControl = (hiddenCount: number) => {
    const overflow = hiddenCount > 0;
    const accessibilityLabel = overflow
      ? `숨겨진 반응 유형 ${hiddenCount}개, 반응한 프로필 보기`
      : '반응한 프로필 보기';
    const control = (
      <PressableSurface
        accessibilityLabel={accessibilityLabel}
        accessibilityRole={peopleHref ? 'link' : 'button'}
        background="surface"
        border="default"
        nativeID={peopleControlId}
        onPress={peopleHref ? undefined : onMore}
        radius={12}
        ref={peopleControlRef}
        style={[styles.moreControl, overflow ? undefined : styles.ellipsisControl]}
      >
        {overflow ? (
          <Text variant="labelM">+{hiddenCount}</Text>
        ) : (
          <Icon icon={Ellipsis} size={20} />
        )}
      </PressableSurface>
    );

    if (!peopleHref) {
      return control;
    }

    return (
      <NavigationLink href={peopleHref} onNavigate={onMore}>
        {control}
      </NavigationLink>
    );
  };

  const visibleEntries = peopleEnabled
    ? layout
      ? currentEntries.slice(0, layout.visibleCount)
      : []
    : currentEntries;

  return (
    <View onLayout={onContainerLayout} style={styles.root}>
      <View style={styles.entries} testID="reaction-summary-row">
        <View style={styles.controls}>
          {visibleEntries.map((entry, index) => {
            const entryError = errorTypes.has(entry.type);
            const pending = pendingTypes.has(entry.type);
            const selected = selectedTypes.has(entry.type);
            const entryDisabled = disabled || pending || onToggle === undefined;
            const accessibilityLabel = entryError
              ? `${entry.type} 반응 ${entry.count}개, 오류, 다시 시도`
              : pending
                ? `${entry.type} 반응 ${entry.count}개, 처리 중`
                : `${entry.type} 반응 ${entry.count}개`;

            return (
              <PressableSurface
                accessibilityLabel={accessibilityLabel}
                accessibilityRole="button"
                accessibilityState={{ busy: pending, disabled: entryDisabled, selected }}
                aria-busy={pending}
                aria-pressed={selected}
                background={selected ? 'selected' : 'surface'}
                border={selected ? 'selected' : 'default'}
                disabled={entryDisabled}
                disabledAppearance={selected ? 'none' : 'dim'}
                key={`${entry.type}-${index}`}
                onLayout={index === 0 ? onFirstEntryLayout : undefined}
                onPress={() => onToggle?.({ nextSelected: !selected, optionId: entry.type })}
                radius={12}
                ref={index === 0 && !entryDisabled ? firstEntryRef : undefined}
                style={styles.entry}
              >
                <Emoji size={20}>{entry.type}</Emoji>
                <Text variant="labelM">{entry.count}</Text>
              </PressableSurface>
            );
          })}
          {peopleEnabled ? renderPeopleControl(layout?.hiddenCount ?? 0) : null}
        </View>
        {onBackgroundPress && layout ? (
          <View style={styles.trailingSpace}>
            <PostDetailBackground
              onBackgroundPress={onBackgroundPress}
              style={styles.detailBackground}
              testID="reaction-summary-detail-background"
            />
          </View>
        ) : null}
      </View>

      {peopleEnabled ? (
        <View
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.measurementLayer}
        >
          {currentEntries.map((entry, index) => (
            <Surface
              border="default"
              key={`measure-${entry.type}-${index}`}
              onLayout={onEntryLayout(entryKeys[index]!)}
              radius={12}
              style={styles.entry}
            >
              <Emoji size={20}>{entry.type}</Emoji>
              <Text variant="labelM">{entry.count}</Text>
            </Surface>
          ))}
          <Surface
            border="default"
            onLayout={(event) => recordWidth(event.nativeEvent.layout.width, setEllipsisWidth)}
            radius={12}
            style={[styles.moreControl, styles.ellipsisControl]}
          >
            <Icon icon={Ellipsis} size={20} />
          </Surface>
          {currentEntries.map((_, index) => (
            <Surface
              border="default"
              key={`measure-overflow-${index + 1}`}
              onLayout={onOverflowLayout(index + 1)}
              radius={12}
              style={styles.moreControl}
            >
              <Text variant="labelM">+{index + 1}</Text>
            </Surface>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { maxWidth: '100%', position: 'relative', width: '100%' },
  entries: {
    alignItems: 'center',
    flexDirection: 'row',
    maxWidth: '100%',
  },
  controls: { alignItems: 'center', flexDirection: 'row', flexShrink: 0, gap: spacing.xs },
  // Clip the gap when the controls leave less than 4px; never reserve width from them.
  trailingSpace: { alignSelf: 'stretch', flex: 1, minWidth: 0, overflow: 'hidden' },
  detailBackground: { flex: 1, marginLeft: spacing.xs },
  entry: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 0,
    gap: spacing.xs,
    height: INTERACTION_TARGET_SIZE,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  ellipsisControl: { width: INTERACTION_TARGET_SIZE },
  // opacity는 시각 키라 쓸 수 없어서 높이 0인 잘리는 상자로 가린다. 자식 너비는 그대로 측정된다.
  measurementLayer: {
    flexDirection: 'row',
    height: 0,
    left: 0,
    overflow: 'hidden',
    pointerEvents: 'none',
    position: 'absolute',
    right: 0,
    top: 0,
  },
  moreControl: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 0,
    height: INTERACTION_TARGET_SIZE,
    justifyContent: 'center',
    minWidth: INTERACTION_TARGET_SIZE,
    paddingHorizontal: spacing.sm,
  },
});
