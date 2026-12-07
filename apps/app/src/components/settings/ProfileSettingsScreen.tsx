import { ArrowLeft, ChevronRight } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { graphql, useFragment } from 'react-relay';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Field } from '@/components/ui/Field';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { ListItem } from '@/components/ui/ListItem';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';
import { ProfileListItemRow } from '../profile/ProfileListItemRow';
import type { ReactNode, Ref } from 'react';
import type {
  ProfileSettingsScreen_profile$data,
  ProfileSettingsScreen_profile$key,
} from './__generated__/ProfileSettingsScreen_profile.graphql';

type ProfileSettingsDeletion = {
  phase: 'entry' | 'idle' | 'pending' | 'error';
  onStart: () => void;
  onCancel: () => void;
  onConfirm: () => void;
};

type Props = {
  embedded?: boolean;
  profile: ProfileSettingsScreen_profile$key;
  children: ReactNode;
  identityAction?: ReactNode;
  deletion?: ProfileSettingsDeletion;
};

const profileSettingsScreenFragment = graphql`
  fragment ProfileSettingsScreen_profile on Profile {
    id
    ...ProfileListItemRow_profile
  }
`;

/** Reads Profile identity from Relay; the caller owns actions, authentication and navigation. */
export function ProfileSettingsScreen(props: Props) {
  const profile = useFragment(profileSettingsScreenFragment, props.profile);
  return <ProfileSettingsSurface key={profile.id} {...props} profile={profile} />;
}

type SurfaceProps = Omit<Props, 'profile'> & { profile: ProfileSettingsScreen_profile$data };

function ProfileSettingsSurface({
  embedded = false,
  identityAction,
  profile,
  children,
  deletion,
}: SurfaceProps) {
  const phase = deletion?.phase ?? 'entry';
  const confirming = deletion !== undefined && phase !== 'entry';
  const pending = phase === 'pending';
  const headingRef = useRef<View>(null);
  const deleteRef = useRef<View>(null);
  const previouslyConfirming = useRef(false);
  useEffect(() => {
    if (confirming && !previouslyConfirming.current) {
      headingRef.current?.focus();
    }
    if (!confirming && previouslyConfirming.current) {
      deleteRef.current?.focus();
    }
    previouslyConfirming.current = confirming;
  }, [confirming]);
  const cancel = () => {
    if (confirming && !pending) {
      deletion?.onCancel();
    }
  };
  const confirm = () => {
    if (confirming && !pending) {
      deletion?.onConfirm();
    }
  };
  const start = () => {
    if (deletion && !confirming) {
      deletion.onStart();
    }
  };

  const content = confirming ? (
    <ProfileDeleteConfirmation
      embedded={embedded}
      onCancel={cancel}
      onConfirm={confirm}
      phase={phase}
      profile={profile}
      headingRef={embedded ? headingRef : undefined}
    />
  ) : (
    <>
      <ProfileListItemRow divider="subtle" profile={profile} style={styles.profileRow}>
        {identityAction}
      </ProfileListItemRow>
      {children}
      {deletion ? (
        <>
          <Text tone="secondary" variant="labelM">
            프로필 관리
          </Text>
          <ListItem
            divider
            onPress={start}
            ref={deleteRef}
            title="프로필 삭제"
            tone="danger"
            trailing={<Icon icon={ChevronRight} size={24} tone="secondary" />}
          />
        </>
      ) : null}
    </>
  );

  return (
    <Surface style={styles.root} tone="canvas">
      {embedded ? null : (
        <View ref={headingRef} tabIndex={-1}>
          <PageHeader
            leading={
              confirming ? (
                <IconButton
                  accessibilityLabel="취소하고 프로필 설정으로 돌아가기"
                  disabled={pending}
                  onPress={cancel}
                  size={44}
                  touchTarget={48}
                >
                  <Icon icon={ArrowLeft} size={24} />
                </IconButton>
              ) : undefined
            }
            title={confirming ? '프로필 삭제' : '프로필 설정'}
          />
        </View>
      )}
      {embedded ? (
        <View style={styles.body}>{content}</View>
      ) : (
        <ScrollView contentContainerStyle={styles.body}>{content}</ScrollView>
      )}
    </Surface>
  );
}

function ProfileDeleteConfirmation({
  embedded,
  headingRef,
  profile,
  phase,
  onConfirm,
  onCancel,
}: Pick<SurfaceProps, 'profile'> & {
  embedded: boolean;
  headingRef?: Ref<View>;
  phase: ProfileSettingsDeletion['phase'];
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [acknowledged, setAcknowledged] = useState(phase === 'pending' || phase === 'error');
  const pending = phase === 'pending';
  const heading = <Text variant="headingS">프로필을 삭제할까요?</Text>;
  return (
    <View style={styles.confirmation}>
      {embedded ? (
        <View ref={headingRef} tabIndex={-1}>
          {heading}
        </View>
      ) : (
        heading
      )}
      <ProfileListItemRow divider="subtle" profile={profile} style={styles.profileRow} />
      <Text tone="secondary" variant="copyM">
        삭제한 프로필은 복구할 수 없습니다.
      </Text>
      {phase === 'error' ? (
        <Text accessibilityRole="alert" tone="danger" variant="copyM">
          프로필을 삭제하지 못했어요. 다시 시도해주세요.
        </Text>
      ) : null}
      <ProfileDeleteAcknowledgement
        acknowledged={pending || acknowledged}
        disabled={pending}
        onAcknowledgementChange={setAcknowledged}
      />
      <View style={styles.actionButtons}>
        <Button disabled={pending} onPress={onCancel} style={styles.deleteAction} tone="secondary">
          취소
        </Button>
        <Button
          aria-busy={pending || undefined}
          disabled={pending ? undefined : !acknowledged}
          loading={pending}
          onPress={() => {
            if (acknowledged && !pending) {
              onConfirm();
            }
          }}
          style={styles.deleteAction}
          tone="danger"
        >
          {phase === 'error' ? '다시 시도' : '프로필 삭제'}
        </Button>
      </View>
    </View>
  );
}

function ProfileDeleteAcknowledgement({
  acknowledged,
  disabled,
  onAcknowledgementChange,
}: {
  acknowledged: boolean;
  disabled: boolean;
  onAcknowledgementChange: (checked: boolean) => void;
}) {
  return (
    <Field
      controlPosition="start"
      disabled={disabled}
      label="프로필을 복구할 수 없음을 확인했습니다."
      labelVariant="body"
    >
      <Checkbox
        checked={acknowledged}
        disabled={disabled}
        onCheckedChange={onAcknowledgementChange}
      />
    </Field>
  );
}

const styles = StyleSheet.create({
  actionButtons: { flexDirection: 'row', gap: space[8] },
  body: { flexGrow: 1, gap: space[8], padding: space[16] },
  confirmation: { gap: space[12] },
  deleteAction: { flex: 1, height: 48, minWidth: 0 },
  profileRow: { minHeight: 72 },
  root: { flex: 1, minHeight: 580, width: '100%' },
});
