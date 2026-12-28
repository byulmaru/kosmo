import {
  AtSign,
  Megaphone,
  MessageCircle,
  Pencil,
  Quote,
  Repeat2,
  Smile,
  UserRoundPlus,
} from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { graphql, useLazyLoadQuery, useMutation } from 'react-relay';
import { ProfileListItemRow } from '@/components/profile/ProfileListItemRow';
import { RouteBoundary, useRouteBoundary } from '@/components/RouteBoundary';
import { useShellChrome } from '@/components/shell/ShellChromeContext';
import { Icon } from '@/components/ui/Icon';
import { ListItem } from '@/components/ui/ListItem';
import { ModalSheet } from '@/components/ui/ModalSheet';
import { StateView } from '@/components/ui/StateView';
import { Switch } from '@/components/ui/Switch';
import { Text } from '@/components/ui/Text';
import { useToast } from '@/components/ui/ToastProvider';
import { useTranslation } from '@/i18n';
import { space } from '@/theme/tokens';
import type { LucideIcon } from 'lucide-react-native';
import type { RecordSourceSelectorProxy } from 'relay-runtime';
import type {
  NotificationKind,
  SettingsNotificationPreferencesQuery,
} from './__generated__/SettingsNotificationPreferencesQuery.graphql';
import type { SettingsNotificationPreferencesUpdateMutation } from './__generated__/SettingsNotificationPreferencesUpdateMutation.graphql';

const query = graphql`
  query SettingsNotificationPreferencesQuery {
    currentSession {
      account {
        id
        notificationPreferences {
          enabled
          kind
          pushEnabled
        }
      }
      selectedProfile {
        id
        instance {
          kind
        }
        notificationPreferences {
          enabled
          kind
          pushEnabled
        }
        ...ProfileListItemRow_profile
      }
    }
  }
`;

const updateMutation = graphql`
  mutation SettingsNotificationPreferencesUpdateMutation(
    $input: UpdateNotificationPreferenceInput!
  ) {
    updateNotificationPreference(input: $input) {
      notificationPreference {
        enabled
        kind
        pushEnabled
      }
    }
  }
`;

type Preference = {
  readonly enabled: boolean;
  readonly kind: NotificationKind;
  readonly pushEnabled: boolean | null | undefined;
};

const profileKinds = [
  'MENTION',
  'REPLY',
  'QUOTE',
  'REACTION',
  'REPOST',
  'FOLLOW',
  'FOLLOW_REQUEST',
  'POST_EDITED',
] as const satisfies readonly NotificationKind[];

const kindIcons: Record<(typeof profileKinds)[number] | 'OPERATIONAL', LucideIcon> = {
  FOLLOW: UserRoundPlus,
  FOLLOW_REQUEST: UserRoundPlus,
  MENTION: AtSign,
  OPERATIONAL: Megaphone,
  POST_EDITED: Pencil,
  QUOTE: Quote,
  REACTION: Smile,
  REPLY: MessageCircle,
  REPOST: Repeat2,
};

export function SettingsNotificationPreferences() {
  const { t } = useTranslation('settings');
  return (
    <RouteBoundary
      loading={<StateView loading title={t('notification.preference.loading')} />}
      title={t('notification.preference.loadFailed')}
    >
      <SettingsNotificationPreferencesContent />
    </RouteBoundary>
  );
}

function SettingsNotificationPreferencesContent() {
  const { fetchKey } = useRouteBoundary();
  const shellChrome = useShellChrome();
  const { t } = useTranslation('settings');
  const data = useLazyLoadQuery<SettingsNotificationPreferencesQuery>(
    query,
    {},
    { fetchKey, fetchPolicy: 'store-and-network' },
  );
  const account = data.currentSession?.account;
  const profile = data.currentSession?.selectedProfile;
  const profilePreferences = profile?.notificationPreferences;

  if (!account || !profile || !profilePreferences || profile.instance?.kind !== 'LOCAL') {
    return (
      <StateView
        actionLabel={shellChrome ? t('navigation.profilePicker.select') : undefined}
        onAction={shellChrome?.openProfileSwitcher}
        title={t('notification.preference.profileRequired')}
      />
    );
  }

  return (
    <View key={profile.id}>
      <ProfileListItemRow divider="subtle" profile={profile} />
      {profileKinds.map((kind) => {
        const preference = profilePreferences.find((candidate) => candidate.kind === kind);
        return preference ? (
          <PreferenceRow
            icon={kindIcons[kind]}
            key={kind}
            ownerId={profile.id}
            preference={preference}
            profileId={profile.id}
          />
        ) : null;
      })}
      <View style={styles.groupHeading}>
        <Text accessibilityRole="header" tone="secondary" variant="labelS">
          {t('notification.preference.allProfiles')}
        </Text>
      </View>
      {account.notificationPreferences.map((preference) => (
        <PreferenceRow
          icon={kindIcons.OPERATIONAL}
          key={preference.kind}
          ownerId={account.id}
          preference={preference}
        />
      ))}
    </View>
  );
}

function PreferenceRow({
  icon,
  ownerId,
  preference,
  profileId,
}: {
  icon: LucideIcon;
  ownerId: string;
  preference: Preference;
  profileId?: string;
}) {
  const { t } = useTranslation('settings');
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [commit, pending] =
    useMutation<SettingsNotificationPreferencesUpdateMutation>(updateMutation);
  const { enabled, kind, pushEnabled } = preference;
  const label = {
    '%future added value': '',
    FOLLOW: t('notification.preference.kind.follow'),
    FOLLOW_REQUEST: t('notification.preference.kind.followRequest'),
    MENTION: t('notification.preference.kind.mention'),
    OPERATIONAL: t('notification.preference.kind.operational'),
    POST_EDITED: t('notification.preference.kind.postEdited'),
    QUOTE: t('notification.preference.kind.quote'),
    REACTION: t('notification.preference.kind.reaction'),
    REPLY: t('notification.preference.kind.reply'),
    REPOST: t('notification.preference.kind.repost'),
  }[kind];
  const summary = !enabled
    ? t('notification.preference.value.off')
    : pushEnabled
      ? t('notification.preference.value.onWithPush')
      : t('notification.preference.value.on');

  const update = (change: { enabled: boolean } | { pushEnabled: boolean }) => {
    const showFailure = () => {
      showToast(t('notification.preference.saveFailed'), { tone: 'danger' });
    };
    const applyToOwner = (store: RecordSourceSelectorProxy) => {
      const saved = store
        .getRootField('updateNotificationPreference')
        ?.getLinkedRecord('notificationPreference');
      const current = store
        .get(ownerId)
        ?.getLinkedRecords('notificationPreferences')
        ?.find((record) => record?.getValue('kind') === kind);
      if (saved && current) {
        current.setValue(saved.getValue('enabled'), 'enabled');
        current.setValue(saved.getValue('pushEnabled'), 'pushEnabled');
      }
    };
    commit({
      onCompleted: (_response, errors) => {
        if (errors?.length) {
          showFailure();
        }
      },
      onError: showFailure,
      optimisticResponse: {
        updateNotificationPreference: { notificationPreference: { ...preference, ...change } },
      },
      optimisticUpdater: applyToOwner,
      updater: applyToOwner,
      variables: { input: { kind, profileId, ...change } },
    });
  };

  return (
    <>
      <ListItem
        accessibilityLabel={`${label}, ${summary}`}
        description={summary}
        divider
        leading={<Icon icon={icon} size={20} tone="secondary" />}
        onPress={() => setOpen(true)}
        title={label}
      />
      <ModalSheet onClose={() => setOpen(false)} title={label} visible={open}>
        <View>
          <ListItem
            style={styles.sheetRow}
            title={t('notification.preference.toggle.notification')}
            trailing={
              kind === 'OPERATIONAL' ? (
                <Text tone="secondary" variant="copyM">
                  {t('notification.preference.value.always')}
                </Text>
              ) : (
                <Switch
                  accessibilityLabel={t('notification.preference.toggle.notificationA11yLabel', {
                    kind: label,
                  })}
                  disabled={pending}
                  onValueChange={(value) => update({ enabled: value })}
                  value={enabled}
                />
              )
            }
          />
          {pushEnabled == null ? null : (
            <ListItem
              style={styles.sheetRow}
              title={t('notification.preference.toggle.push')}
              trailing={
                <Switch
                  accessibilityLabel={t('notification.preference.toggle.pushA11yLabel', {
                    kind: label,
                  })}
                  disabled={pending || !enabled}
                  onValueChange={(value) => update({ pushEnabled: value })}
                  value={enabled && pushEnabled}
                />
              }
            />
          )}
        </View>
      </ModalSheet>
    </>
  );
}

const styles = StyleSheet.create({
  groupHeading: {
    paddingBottom: space[8],
    paddingHorizontal: space[16],
    paddingTop: space[16],
  },
  sheetRow: { paddingHorizontal: space[0] },
});
