import { useId, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useFeatureFlag } from '@/components/FeatureFlagsContext';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { MenuItem } from '@/components/ui/MenuItem';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';
import { findPostComposerMentionQuery } from './postComposerState';
import type { ReactNode, RefObject } from 'react';
import type { TextInput, TextInputProps, ViewProps } from 'react-native';
import type {
  PostComposerMentionCandidate,
  PostComposerMentionCandidateResults,
  PostComposerMentionQuery,
  PostComposerMentionSearchState,
  PostComposerTextSelection,
} from './postComposerState';

type InputWebProps = {
  'aria-activedescendant'?: string;
  'aria-autocomplete'?: 'list';
  'aria-controls'?: string;
};

type MentionInputRenderProps = Readonly<{
  onChangeText: (value: string) => void;
  onKeyPress: NonNullable<TextInputProps['onKeyPress']>;
  onSelectionChange: NonNullable<TextInputProps['onSelectionChange']>;
  selection?: PostComposerTextSelection;
  webProps: InputWebProps;
}>;

type Props = Readonly<{
  authorProfileId: string;
  body: string;
  disabled?: boolean;
  grow?: boolean;
  inputRef: RefObject<TextInput | null>;
  mentionCandidates?: PostComposerMentionCandidateResults;
  mentionSearchState?: PostComposerMentionSearchState;
  onBodyChange: (value: string) => void;
  onRetryMentionSearch?: () => void;
  onSelectionChange: (selection: PostComposerTextSelection) => void;
  selection: PostComposerTextSelection;
  selectionToApply?: PostComposerTextSelection;
  onSelectMention: (
    candidate: PostComposerMentionCandidate,
    query: PostComposerMentionQuery,
  ) => void;
  renderInput: (props: MentionInputRenderProps) => ReactNode;
}>;

export function PostComposerMentionInput({
  authorProfileId,
  body,
  disabled = false,
  grow = false,
  inputRef,
  mentionCandidates,
  mentionSearchState,
  onBodyChange,
  onRetryMentionSearch,
  onSelectionChange: updateSelection,
  onSelectMention,
  renderInput,
  selection,
  selectionToApply,
}: Props) {
  const mentionSearchEnabled = useFeatureFlag('post-composer-mention-search');
  const rawListboxId = useId();
  const listboxId = `post-composer-mention-list-${rawListboxId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [activeCandidateId, setActiveCandidateId] = useState<string | null>(null);
  const [dismissedQueryKey, setDismissedQueryKey] = useState<string | null>(null);
  const activeQuery = mentionSearchEnabled
    ? findPostComposerMentionQuery(body, selection.start, selection.end)
    : null;
  const queryKey = activeQuery
    ? `${body}\u0000${activeQuery.start}\u0000${activeQuery.end}\u0000${activeQuery.query}`
    : null;
  const isCandidateResultCurrent = Boolean(
    activeQuery?.query.trim() &&
    mentionCandidates?.authorProfileId === authorProfileId &&
    mentionCandidates.query === activeQuery.query,
  );
  const candidates = isCandidateResultCurrent ? (mentionCandidates?.profiles ?? []) : [];
  const visible = activeQuery !== null && queryKey !== dismissedQueryKey;
  const selectedCandidateIndex = candidates.findIndex(
    (candidate) => candidate.id === activeCandidateId,
  );
  const activeCandidateIndex =
    candidates.length === 0 ? -1 : selectedCandidateIndex >= 0 ? selectedCandidateIndex : 0;
  const activeCandidate = candidates[activeCandidateIndex];
  const activeDescendant =
    visible && activeCandidate ? `${listboxId}-option-${activeCandidateIndex}` : undefined;

  const selectCandidate = (candidate: PostComposerMentionCandidate) => {
    if (!activeQuery || !isCandidateResultCurrent || disabled) {
      return;
    }
    onSelectMention(candidate, activeQuery);
    setActiveCandidateId(null);
    setDismissedQueryKey(null);
    inputRef.current?.focus();
  };

  const onSelectionChange: MentionInputRenderProps['onSelectionChange'] = (event) => {
    const nextSelection = event.nativeEvent.selection;
    updateSelection({ start: nextSelection.start, end: nextSelection.end });
    setDismissedQueryKey(null);
  };

  const onChangeText = (nextBody: string) => {
    setActiveCandidateId(null);
    setDismissedQueryKey(null);
    onBodyChange(nextBody);
  };

  const onKeyPress: MentionInputRenderProps['onKeyPress'] = (event) => {
    const nativeEvent = event.nativeEvent as unknown as {
      ctrlKey?: boolean;
      isComposing?: boolean;
      key?: string;
      keyCode?: number;
      metaKey?: boolean;
    };
    const key = nativeEvent.key;
    if (nativeEvent.isComposing || nativeEvent.keyCode === 229) {
      return;
    }
    if (key === 'Escape' && activeQuery) {
      event.preventDefault();
      setDismissedQueryKey(queryKey);
      return;
    }
    if (!visible || candidates.length === 0 || disabled || !key) {
      return;
    }
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      const direction = key === 'ArrowDown' ? 1 : -1;
      const nextIndex = (activeCandidateIndex + direction + candidates.length) % candidates.length;
      setActiveCandidateId(candidates[nextIndex]?.id ?? null);
      return;
    }
    if (key === 'Enter' && !nativeEvent.ctrlKey && !nativeEvent.metaKey) {
      event.preventDefault();
      if (activeCandidate) {
        selectCandidate(activeCandidate);
      }
    }
  };

  const webProps: InputWebProps = mentionSearchEnabled
    ? {
        'aria-activedescendant': activeDescendant,
        'aria-autocomplete': 'list',
        'aria-controls': visible && candidates.length > 0 ? listboxId : undefined,
      }
    : {};

  return (
    <View style={[styles.root, grow ? styles.grow : null]}>
      {renderInput({
        onChangeText,
        onKeyPress,
        onSelectionChange,
        ...(selectionToApply ? { selection: selectionToApply } : {}),
        webProps,
      })}
      {visible ? (
        <Surface
          border="default"
          padding={8}
          radius={12}
          style={styles.suggestions}
          tone="elevated"
        >
          {activeQuery?.query.length === 0 ? (
            <Text style={styles.message} tone="secondary" variant="copyM">
              검색어를 입력하세요.
            </Text>
          ) : mentionSearchState === 'loading' ? (
            <Text
              accessibilityLiveRegion="polite"
              style={styles.message}
              tone="secondary"
              variant="copyM"
            >
              프로필을 검색하고 있어요.
            </Text>
          ) : mentionSearchState === 'error' ? (
            <View>
              <Text
                accessibilityLiveRegion="polite"
                accessibilityRole="alert"
                style={styles.message}
                tone="secondary"
                variant="copyM"
              >
                프로필을 검색하지 못했어요.
              </Text>
              {onRetryMentionSearch ? (
                <Button
                  disabled={disabled}
                  onPress={() => onRetryMentionSearch()}
                  size="large"
                  style={styles.retry}
                  tone="ghost"
                >
                  다시 시도
                </Button>
              ) : null}
            </View>
          ) : candidates.length === 0 ? (
            <Text style={styles.message} tone="secondary" variant="copyM">
              검색 결과가 없어요.
            </Text>
          ) : null}
          {candidates.length > 0 ? (
            <ScrollView
              accessibilityLabel="멘션할 프로필 결과"
              keyboardShouldPersistTaps="handled"
              nativeID={listboxId}
              style={styles.candidateList}
              {...(Platform.OS === 'web'
                ? ({ role: 'listbox' } as unknown as Pick<ViewProps, 'role'>)
                : undefined)}
            >
              {candidates.map((candidate, index) => {
                const active = index === activeCandidateIndex;
                const avatarLabel = candidate.displayName || candidate.relativeHandle;
                const domain = candidate.domain?.trim();
                const handleLabel =
                  domain && !candidate.relativeHandle.toLowerCase().includes(domain.toLowerCase())
                    ? `${candidate.relativeHandle} · ${domain}`
                    : candidate.relativeHandle;
                return (
                  <MenuItem
                    aria-selected={active}
                    accessibilityLabel={`${avatarLabel}, ${handleLabel}`}
                    description={handleLabel}
                    disabled={disabled}
                    highlighted={active}
                    key={candidate.id}
                    leading={
                      <Avatar
                        imageUri={candidate.avatar?.url}
                        label={avatarLabel}
                        size={32}
                        style={styles.optionAvatar}
                      />
                    }
                    nativeID={`${listboxId}-option-${index}`}
                    onPress={() => selectCandidate(candidate)}
                    presentation="popover"
                    radius={12}
                    role="option"
                    title={avatarLabel}
                    truncate
                  />
                );
              })}
            </ScrollView>
          ) : null}
        </Surface>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  candidateList: { maxHeight: 240 },
  message: { padding: space[12] },
  optionAvatar: { marginRight: space[12] },
  retry: { alignSelf: 'flex-start' },
  // 후보 글자 길이가 글쓰기 상자의 내재 너비를 밀어내지 않도록 상자 너비에 맞춘다.
  suggestions: { minWidth: '100%', width: 0 },
  grow: { flex: 1 },
  root: { gap: space[8], position: 'relative', width: '100%' },
});
