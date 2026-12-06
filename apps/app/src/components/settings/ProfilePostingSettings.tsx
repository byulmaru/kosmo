import { StyleSheet, Text, View } from 'react-native';
import { Switch } from '@/components/ui/Switch';
import { useTheme } from '@/theme/ThemeProvider';
import { space, textStyles } from '@/theme/tokens';
import { ProfileVisibilitySelect } from './ProfileVisibilitySelect';
import { SettingsItem } from './SettingsItem';

export type ProfilePostingSettingsValue = {
  defaultPostVisibility: 'PUBLIC' | 'UNLISTED' | 'FOLLOWERS';
  followPolicy: 'OPEN' | 'APPROVAL_REQUIRED';
};

/** Field presentation only; the caller owns the draft and its persistence. */
export function ProfilePostingSettings({
  disabled = false,
  editable = true,
  value,
  onChange,
}: {
  editable?: boolean;
  disabled?: boolean;
  value: ProfilePostingSettingsValue;
  onChange: (value: ProfilePostingSettingsValue) => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.root}>
      <Text style={[textStyles.uiLabelM, { color: theme.foregroundSecondary }]}>게시 설정</Text>
      <SettingsItem
        label="게시물 기본 공개 범위"
        description="새 게시물에 기본으로 적용됩니다."
        trailing={
          <ProfileVisibilitySelect
            disabled={disabled || !editable}
            value={value.defaultPostVisibility}
            onChange={(defaultPostVisibility) => onChange({ ...value, defaultPostVisibility })}
          />
        }
      />
      <SettingsItem
        label="팔로우 요청 자동 승인"
        description="새 팔로우 요청을 자동으로 수락합니다."
        trailing={
          <Switch
            accessibilityLabel="팔로우 요청 자동 승인"
            disabled={disabled || !editable}
            value={value.followPolicy === 'OPEN'}
            onValueChange={(automaticApproval) =>
              onChange({ ...value, followPolicy: automaticApproval ? 'OPEN' : 'APPROVAL_REQUIRED' })
            }
          />
        }
      />
      {!editable ? (
        <Text style={[textStyles.uiCopyM, { color: theme.foregroundSecondary }]}>
          Profile Member는 조회만 할 수 있어요.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ root: { gap: space[8] } });
