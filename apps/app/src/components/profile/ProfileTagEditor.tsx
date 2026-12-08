import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { space } from '@/theme/tokens';
import { Button } from '../ui/Button';
import { Text } from '../ui/Text';
import { TextField } from '../ui/TextField';
import { validateProfileTagDraftInput } from './profileEditState';
import { ProfileTagChip } from './ProfileTagChip';

export type ProfileTagEditorProps = {
  disabled?: boolean;
  description?: string;
  addLabel?: string;
  placeholder?: string;
  draftInput?: { value: string; onChange: (value: string) => void; onAdd: (tag: string) => void };
  onChange: (next: ReadonlyArray<string>) => void;
  tags: ReadonlyArray<string>;
};

export function ProfileTagEditor({
  disabled = false,
  description,
  addLabel = '태그 추가',
  placeholder = '태그 입력',
  draftInput,
  onChange,
  tags,
}: ProfileTagEditorProps) {
  const [localInput, setLocalInput] = useState('');
  const input = draftInput?.value ?? localInput;
  const setInput = draftInput?.onChange ?? setLocalInput;
  const [error, setError] = useState<string>();

  const addTag = () => {
    const result = validateProfileTagDraftInput(input, tags);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    if (draftInput) {
      draftInput.onAdd(result.value);
    } else {
      onChange([...tags, result.value]);
      setInput('');
    }
    setError(undefined);
  };

  return (
    <View style={styles.root}>
      <Text variant="labelL">프로필 태그</Text>

      {description ? (
        <Text tone="secondary" variant="copyM">
          {description}
        </Text>
      ) : null}

      {tags.length > 0 ? (
        <View style={styles.chips}>
          {tags.map((tag, index) => (
            <ProfileTagChip
              disabled={disabled}
              key={tag}
              name={tag}
              onRemove={() => onChange(tags.filter((_, tagIndex) => tagIndex !== index))}
              removable
            />
          ))}
        </View>
      ) : null}

      <View style={styles.inputRow}>
        <View style={styles.input}>
          <TextField
            aria-disabled={disabled}
            accessibilityLabel="프로필 태그"
            accessibilityState={{ disabled }}
            editable={!disabled}
            error={error}
            onChangeText={(next) => {
              setInput(next);
              setError(undefined);
            }}
            onSubmitEditing={addTag}
            placeholder={placeholder}
            value={input}
          />
        </View>
        <Button
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={addTag}
          style={styles.addButton}
          tone="secondary"
        >
          {addLabel}
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: space[12],
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space[8],
  },
  inputRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space[8],
  },
  input: {
    flex: 1,
  },
  addButton: {
    minWidth: 88,
  },
});
