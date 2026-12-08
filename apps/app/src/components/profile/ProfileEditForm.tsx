import { StyleSheet, View } from 'react-native';
import { layoutRecipes, space } from '@/theme/tokens';
import { Text } from '../ui/Text';
import { TextArea, TextField } from '../ui/TextField';
import { ProfileEditImageFields } from './ProfileEditImageFields';
import { validateProfileEditDraft } from './profileEditState';
import { ProfileTagEditor } from './ProfileTagEditor';
import type { ProfileEditDraft, ProfileEditFieldErrors } from './profileEditState';

export type ProfileEditFormProps = {
  disabled?: boolean;
  initialValue: ProfileEditDraft;
  onAvatarEdit?: () => void;
  onAvatarRemove?: () => void;
  onAvatarRetry?: () => void;
  onChange: (next: ProfileEditDraft) => void;
  onHeaderEdit?: () => void;
  onHeaderRemove?: () => void;
  onHeaderRetry?: () => void;
  serverErrors?: ProfileEditFieldErrors;
  value: ProfileEditDraft;
};

function countCodePoints(value: string): number {
  return [...value].length;
}

function resolveFieldError(local?: string, server?: string): string | undefined {
  return server ?? local;
}

function FieldError({ message }: { message?: string }) {
  if (!message) {
    return null;
  }

  return (
    <Text accessibilityRole="alert" tone="danger" variant="copyS">
      {message}
    </Text>
  );
}

export function ProfileEditForm({
  disabled = false,
  initialValue,
  onAvatarEdit,
  onAvatarRemove,
  onAvatarRetry,
  onChange,
  onHeaderEdit,
  onHeaderRemove,
  onHeaderRetry,
  serverErrors,
  value,
}: ProfileEditFormProps) {
  const localErrors = validateProfileEditDraft(value, initialValue);
  const displayNameError = resolveFieldError(localErrors.displayName, serverErrors?.displayName);
  const bioError = resolveFieldError(localErrors.bio, serverErrors?.bio);

  return (
    <View style={styles.root}>
      <ProfileEditImageFields
        avatar={value.avatar}
        disabled={disabled}
        header={value.header}
        onAvatarEdit={onAvatarEdit}
        onAvatarRemove={onAvatarRemove}
        onAvatarRetry={onAvatarRetry}
        onHeaderEdit={onHeaderEdit}
        onHeaderRemove={onHeaderRemove}
        onHeaderRetry={onHeaderRetry}
      />

      <View style={styles.imageErrors}>
        <FieldError message={serverErrors?.header} />
        <FieldError message={serverErrors?.avatar} />
      </View>

      <View style={styles.fields}>
        <View style={styles.field}>
          <Text variant="labelL">표시 이름</Text>
          <View style={styles.fieldControlSupport}>
            <TextField
              accessibilityLabel="표시 이름"
              editable={!disabled}
              error={displayNameError}
              onChangeText={(displayName) => onChange({ ...value, displayName })}
              tone="muted"
              variant="copyL"
              value={value.displayName}
            />
            <Text style={styles.counter} tone="secondary" variant="copyS">
              {countCodePoints(value.displayName.trim())}/40
            </Text>
          </View>
        </View>

        <View style={styles.field}>
          <Text variant="labelL">소개</Text>
          <View style={styles.fieldControlSupport}>
            <TextArea
              accessibilityLabel="소개"
              editable={!disabled}
              error={bioError}
              onChangeText={(bio) => onChange({ ...value, bio })}
              tone="muted"
              variant="copyL"
              value={value.bio}
            />
            <Text style={styles.counter} tone="secondary" variant="copyS">
              {countCodePoints(value.bio.trim())}/500
            </Text>
          </View>
        </View>

        <View style={styles.controlSupport}>
          <ProfileTagEditor
            disabled={disabled}
            onChange={(tags) => onChange({ ...value, tags })}
            tags={value.tags}
          />
          <FieldError message={serverErrors?.tags} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: '100%',
  },
  imageErrors: {
    gap: space[4],
    paddingHorizontal: space[16],
  },
  fields: {
    ...layoutRecipes.formStack,
    ...layoutRecipes.formPageInset,
    paddingBottom: space[48],
    paddingTop: space[8],
  },
  field: { gap: space[8] },
  fieldControlSupport: {
    flexDirection: 'column',
    gap: space[8],
  },
  controlSupport: { ...layoutRecipes.labelSupportStack },
  counter: { alignSelf: 'flex-end' },
});
