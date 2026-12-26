import { useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { graphql, useFragment, useMutation } from 'react-relay';
import { trackAnalytics } from '@/analytics/client';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { TextField } from '@/components/ui/TextField';
import { useRelayEnvironmentGeneration } from '@/relay/RelayEnvironmentBoundary';
import { breakpoints, space } from '@/theme/tokens';
import type {
  ProfileMigrationSourceControl_profile$data,
  ProfileMigrationSourceControl_profile$key,
} from './__generated__/ProfileMigrationSourceControl_profile.graphql';
import type { ProfileMigrationSourceControlMutation } from './__generated__/ProfileMigrationSourceControlMutation.graphql';
import type { ProfileMigrationSourceControlUnregisterMutation } from './__generated__/ProfileMigrationSourceControlUnregisterMutation.graphql';

const ProfileFragment = graphql`
  fragment ProfileMigrationSourceControl_profile on Profile {
    id
    hasMigrationSource
    displayName
    handle
    relativeHandle
    instance {
      canonicalOrigin
    }
    migrationSource {
      id
      displayName
      relativeHandle
    }
  }
`;

const RegisterMutation = graphql`
  mutation ProfileMigrationSourceControlMutation($input: RegisterProfileMigrationSourceInput!) {
    registerProfileMigrationSource(input: $input) {
      profile {
        id
        ...ProfileMigrationSourceControl_profile
      }
    }
  }
`;

const UnregisterMutation = graphql`
  mutation ProfileMigrationSourceControlUnregisterMutation {
    unregisterProfileMigrationSource {
      profile {
        id
        ...ProfileMigrationSourceControl_profile
      }
    }
  }
`;

type RegisterState = 'idle' | 'success' | 'error';
type UnregisterState = 'idle' | 'error';

export type ProfileMigrationSourceControlProps = {
  editable: boolean;
  profile: ProfileMigrationSourceControl_profile$key;
};

export function ProfileMigrationSourceControl({
  editable,
  profile: profileKey,
}: ProfileMigrationSourceControlProps) {
  const profile = useFragment(ProfileFragment, profileKey);
  const { width } = useWindowDimensions();
  const wideWeb = Platform.OS === 'web' && width >= breakpoints.compact;
  const [sourceHandle, setSourceHandle] = useState('');
  const [registerState, setRegisterState] = useState<RegisterState>('idle');
  const [unregisterState, setUnregisterState] = useState<UnregisterState>('idle');
  const [validationError, setValidationError] = useState<string | undefined>();
  const [registerCommit, registering] =
    useMutation<ProfileMigrationSourceControlMutation>(RegisterMutation);
  const [unregisterCommit, unregistering] =
    useMutation<ProfileMigrationSourceControlUnregisterMutation>(UnregisterMutation);
  const environmentGenerationRef = useRelayEnvironmentGeneration();
  const busy = registering || unregistering;
  if (profile.displayName == null || profile.instance == null) {
    return null;
  }

  const displayName = profile.displayName;
  const controlLabel = `Kosmo 프로필 이전 원본 ${displayName} ${profile.relativeHandle}`;
  if (editable && typeof profile.hasMigrationSource !== 'boolean') {
    return (
      <View
        accessibilityLabel={controlLabel}
        style={styles.root}
        testID="profile-migration-source-control"
      >
        <Text accessibilityRole="alert" tone="danger" variant="copyM">
          이전 설정을 확인하지 못했어요.
        </Text>
      </View>
    );
  }

  const destinationHandle = getQualifiedDestinationHandle(profile);
  const hasRegisteredSource = editable
    ? profile.hasMigrationSource === true
    : profile.migrationSource != null;
  const canRegister = editable && profile.hasMigrationSource === false;
  const canUnregister = editable && profile.hasMigrationSource === true;
  const preparedSource =
    hasRegisteredSource && profile.migrationSource != null ? profile.migrationSource : null;

  const register = () => {
    if (!canRegister || busy) {
      return;
    }

    const normalizedInput = sourceHandle.trim();
    if (!normalizedInput) {
      setValidationError('기존 계정 주소를 입력해주세요.');
      setRegisterState('idle');
      return;
    }

    setValidationError(undefined);
    const requestGeneration = environmentGenerationRef?.current;
    registerCommit({
      variables: { input: { sourceHandle: normalizedInput } },
      onCompleted: (response) => {
        const nextProfile = response.registerProfileMigrationSource?.profile;
        if (!nextProfile || nextProfile.id !== profile.id) {
          setRegisterState('error');
          return;
        }

        if (environmentGenerationRef?.current === requestGeneration) {
          trackAnalytics('profile_migration_requested', { action: 'source_registered' });
        }
        setRegisterState('success');
      },
      onError: () => setRegisterState('error'),
    });
  };

  const unregister = () => {
    if (!canUnregister || busy) {
      return;
    }

    const requestGeneration = environmentGenerationRef?.current;
    unregisterCommit({
      variables: {},
      onCompleted: (response) => {
        const nextProfile = response.unregisterProfileMigrationSource?.profile;
        if (!nextProfile || nextProfile.id !== profile.id) {
          setUnregisterState('error');
          return;
        }

        if (environmentGenerationRef?.current === requestGeneration) {
          trackAnalytics('profile_migration_requested', { action: 'source_unregistered' });
        }
        setSourceHandle('');
        setValidationError(undefined);
        setRegisterState('idle');
        setUnregisterState('idle');
      },
      onError: () => setUnregisterState('error'),
    });
  };

  const registerButtonLabel = '기존 계정 등록';
  const unregisterButtonLabel = '기존 계정 등록 해제';

  return (
    <View
      accessibilityLabel={controlLabel}
      style={styles.root}
      testID="profile-migration-source-control"
    >
      {canRegister || (!editable && !hasRegisteredSource) ? (
        <>
          <Text tone="secondary" variant="copyM">
            먼저 기존 연합우주 계정을 등록한 뒤, 기존 계정에서 이전을 시작하세요.
          </Text>
          <View style={[styles.form, wideWeb ? styles.wideForm : undefined]}>
            <View style={wideWeb ? styles.field : undefined}>
              <TextField
                accessibilityLabel="기존 계정 주소"
                autoCapitalize="none"
                autoCorrect={false}
                editable={canRegister && !busy}
                error={validationError}
                label="기존 계정 주소"
                onChangeText={(value) => {
                  setSourceHandle(value);
                  setValidationError(undefined);
                  setRegisterState('idle');
                }}
                placeholder="@handle@example.com"
                value={sourceHandle}
              />
            </View>
            {canRegister ? (
              <Button
                accessibilityLabel={registerButtonLabel}
                accessibilityState={{ busy: registering, disabled: !sourceHandle.trim() || busy }}
                disabled={!sourceHandle.trim() || busy}
                loading={registering}
                loadingText="등록 중"
                onPress={register}
                style={wideWeb ? styles.wideRegister : styles.register}
              >
                {registerButtonLabel}
              </Button>
            ) : null}
          </View>
        </>
      ) : preparedSource ? (
        <>
          <View
            accessibilityLabel={`등록한 계정 ${preparedSource.relativeHandle}`}
            role="group"
            style={styles.accountGroup}
          >
            <Text tone="secondary" variant="copyM">
              등록한 계정
            </Text>
            <Text variant="labelM">{preparedSource.relativeHandle}</Text>
          </View>
          <View
            accessibilityLabel={`이전할 Kosmo 프로필 ${destinationHandle ?? '주소를 확인할 수 없어요.'}`}
            role="group"
            style={styles.nextTask}
          >
            <Text tone="secondary" variant="copyM">
              이제 기존 서비스에서 아래 주소로 이전을 시작하세요.
            </Text>
            <Text variant="labelM">{destinationHandle ?? '주소를 확인할 수 없어요.'}</Text>
          </View>
        </>
      ) : null}
      {canUnregister ? (
        <View style={styles.footer}>
          <Text tone="secondary" variant="copyM">
            등록을 해제하면 남은 팔로워 이전이 중단될 수 있어요. 이미 옮겨온 팔로워는 유지돼요.
          </Text>
          <Button
            accessibilityLabel={unregisterButtonLabel}
            accessibilityState={{ busy: unregistering, disabled: busy }}
            disabled={busy}
            loading={unregistering}
            loadingText="해제 중"
            onPress={unregister}
            style={styles.unregister}
            tone="secondary"
          >
            {unregisterButtonLabel}
          </Button>
        </View>
      ) : !editable ? (
        <Text tone="secondary" variant="copyM">
          프로필 소유자만 원본을 변경할 수 있어요.
        </Text>
      ) : null}
      {registerState === 'error' && canRegister ? (
        <Text accessibilityRole="alert" tone="danger" variant="copyM">
          이전 원본을 등록하지 못했어요.
        </Text>
      ) : null}
      {registerState === 'success' && preparedSource ? (
        <View accessibilityLiveRegion="polite" role="status">
          <Text tone="secondary" variant="copyM">
            기존 계정을 등록했어요.
          </Text>
        </View>
      ) : null}
      {unregisterState === 'error' ? (
        <Text accessibilityRole="alert" tone="danger" variant="copyM">
          기존 계정 등록을 해제하지 못했어요.
        </Text>
      ) : null}
    </View>
  );
}

function getQualifiedDestinationHandle(
  profile: ProfileMigrationSourceControl_profile$data,
): string | null {
  const canonicalOrigin = profile.instance?.canonicalOrigin;
  if (!canonicalOrigin) {
    return null;
  }

  return `@${profile.handle}@${new URL(canonicalOrigin).host}`;
}

const styles = StyleSheet.create({
  root: { gap: space[24] },
  accountGroup: { gap: space[4] },
  footer: {
    gap: space[12],
    paddingTop: space[16],
  },
  field: { flex: 1, minWidth: 0 },
  form: { gap: space[16] },
  wideForm: { flexDirection: 'row', alignItems: 'flex-start', gap: space[12] },
  nextTask: { gap: space[8] },
  register: { width: '100%' },
  wideRegister: { marginTop: space[24] },
  unregister: { alignSelf: 'flex-start' },
});
