import { Platform, StyleSheet, View } from 'react-native';
import { Emoji } from '@/components/ui/Emoji';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Surface } from '@/components/ui/Surface';
import { spacing } from '@/theme/tokens';
import { ReactionPendingSpinner } from './ReactionPendingSpinner';
import type React from 'react';

export type ReactionOption = Readonly<{
  emoji: string;
  id: string;
  label: string;
}>;

export type ReactionToggleIntent = Readonly<{
  nextSelected: boolean;
  optionId: string;
}>;

export type ReactionSelectorProps = {
  disabled?: boolean;
  errorOptionIds?: ReadonlyArray<string>;
  onToggle: (intent: ReactionToggleIntent) => void;
  options: ReadonlyArray<ReactionOption>;
  pendingOptionIds?: ReadonlyArray<string>;
  selectedOptionIds?: ReadonlyArray<string>;
};

export function ReactionSelector({
  disabled = false,
  errorOptionIds = [],
  onToggle,
  options,
  pendingOptionIds = [],
  selectedOptionIds = [],
}: ReactionSelectorProps): React.ReactElement | null {
  if (disabled) {
    return null;
  }

  const errorIds = new Set(errorOptionIds);
  const pendingIds = new Set(pendingOptionIds);
  const selectedIds = new Set(selectedOptionIds);

  return (
    <Surface border="default" radius={16} style={styles.root} tone="elevated">
      {options.map((option) => {
        const error = errorIds.has(option.id);
        const pending = pendingIds.has(option.id);
        const selected = selectedIds.has(option.id);
        const optionDisabled = pending;
        const accessibilityLabel = error
          ? `${option.label} 반응, 오류, 다시 시도`
          : pending
            ? `${option.label} 반응, 처리 중`
            : `${option.label} 반응`;

        return (
          <PressableSurface
            accessibilityLabel={accessibilityLabel}
            accessibilityRole="button"
            accessibilityState={{
              busy: pending,
              disabled: optionDisabled,
              selected,
            }}
            aria-busy={pending}
            aria-pressed={selected}
            background={selected ? 'selected' : undefined}
            disabled={optionDisabled}
            disabledAppearance="none"
            key={option.id}
            onPress={() => onToggle({ nextSelected: !selected, optionId: option.id })}
            radius={12}
            style={styles.option}
          >
            <Emoji size={Platform.OS === 'web' ? 20 : 24} testID="reaction-emoji">
              {option.emoji}
            </Emoji>
            {pending ? (
              <View accessibilityElementsHidden aria-hidden style={styles.pendingOverlay}>
                <ReactionPendingSpinner />
              </View>
            ) : null}
          </PressableSurface>
        );
      })}
    </Surface>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: spacing.xs,
    padding: spacing.xs,
  },
  option: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 32,
    width: 32,
  },
  pendingOverlay: {
    alignItems: 'center',
    bottom: 0,
    justifyContent: 'center',
    left: 0,
    pointerEvents: 'none',
    position: 'absolute',
    right: 0,
    top: 0,
  },
});
