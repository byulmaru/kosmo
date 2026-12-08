import { StyleSheet } from 'react-native';
import { space } from '@/theme/tokens';
import { RouteScrollContainer } from '../ui/RouteScrollContainer';
import { Surface } from '../ui/Surface';
import { Text } from '../ui/Text';
import { ProfileEditForm } from './ProfileEditForm';
import { ProfileEditHeader } from './ProfileEditHeader';
import { canSubmitProfileEdit, validateProfileEditDraft } from './profileEditState';
import type { RefObject } from 'react';
import type { Text as NativeText } from 'react-native';
import type { ProfileEditFormProps } from './ProfileEditForm';
import type {
  ProfileEditDraft,
  ProfileEditFieldErrors,
  ProfileEditSubmitState,
} from './profileEditState';

export type ProfileEditScreenProps = ProfileEditFormProps & {
  headingRef?: RefObject<NativeText | null>;
  initialValue: ProfileEditDraft;
  onBack?: () => void;
  onSubmit?: (draft: ProfileEditDraft) => void;
  submitState?: ProfileEditSubmitState;
};

function mergeFieldErrors(
  local: ProfileEditFieldErrors,
  server?: ProfileEditFieldErrors,
): ProfileEditFieldErrors {
  return {
    avatar: server?.avatar,
    bio: server?.bio ?? local.bio,
    displayName: server?.displayName ?? local.displayName,
    header: server?.header,
    tags: server?.tags,
  };
}

function SubmitStatus({ state }: { state: ProfileEditSubmitState }) {
  if (state.kind !== 'error') {
    return null;
  }

  return (
    <Text accessibilityRole="alert" style={styles.submitStatus} tone="danger" variant="copyM">
      {state.message}
    </Text>
  );
}

export function ProfileEditScreen({
  disabled = false,
  headingRef,
  initialValue,
  onAvatarEdit,
  onAvatarRemove,
  onAvatarRetry,
  onBack,
  onChange,
  onHeaderEdit,
  onHeaderRemove,
  onHeaderRetry,
  onSubmit,
  serverErrors,
  submitState = { kind: 'idle' },
  value,
}: ProfileEditScreenProps) {
  const errors = mergeFieldErrors(validateProfileEditDraft(value, initialValue), serverErrors);
  const saving = submitState.kind === 'saving';
  const canSubmit =
    !disabled &&
    canSubmitProfileEdit({
      errors,
      initialValue,
      onSubmit,
      submitState,
      value,
    });
  const content = (
    <>
      <ProfileEditForm
        disabled={disabled || saving}
        initialValue={initialValue}
        onAvatarEdit={onAvatarEdit}
        onAvatarRemove={onAvatarRemove}
        onAvatarRetry={onAvatarRetry}
        onChange={onChange}
        onHeaderEdit={onHeaderEdit}
        onHeaderRemove={onHeaderRemove}
        onHeaderRetry={onHeaderRetry}
        serverErrors={serverErrors}
        value={value}
      />

      <SubmitStatus state={submitState} />
    </>
  );
  return (
    <Surface style={styles.root} testID="profile-edit-screen" tone="canvas">
      <ProfileEditHeader
        headingRef={headingRef}
        onBack={onBack}
        onSubmit={() => onSubmit?.(value)}
        saveDisabled={!canSubmit}
        saving={saving}
      />

      <RouteScrollContainer
        nativeScrollProps={{
          automaticallyAdjustKeyboardInsets: true,
          contentContainerStyle: styles.nativeContent,
          keyboardShouldPersistTaps: 'handled',
          style: styles.nativeScroll,
        }}
        webStyle={styles.content}
      >
        {content}
      </RouteScrollContainer>
    </Surface>
  );
}

const styles = StyleSheet.create({
  root: {
    alignSelf: 'center',
    maxWidth: 600,
    minHeight: '100%',
    width: '100%',
  },
  content: { width: '100%' },
  nativeContent: { flexGrow: 1 },
  nativeScroll: { flex: 1 },
  submitStatus: {
    marginBottom: space[24],
    paddingHorizontal: space[16],
  },
});
