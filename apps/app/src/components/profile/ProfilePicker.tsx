import { CheckIcon } from 'lucide-react-native';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { ProfileSwitcherUnreadBadge } from '@/components/profile/ProfileSwitcherUnread';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Separator } from '@/components/ui/Separator';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';
import type { ReactNode, Ref } from 'react';
import type { LayoutStyle } from '@/theme/layoutStyle';

export type ProfilePickerSurface = 'compact' | 'drawer' | 'full';

export type ProfilePickerProfile = Readonly<{
  avatar?: Readonly<{ url: string | null | undefined }> | null;
  displayName: string | null | undefined;
  id: string;
  relativeHandle: string;
  unreadNotificationCount?: number | null;
}>;

type Props = Readonly<{
  busy?: boolean;
  footer?: ReactNode;
  menuFooter?: ReactNode;
  maxHeight?: number;
  onSelect: (id: string) => void;
  pickerRef?: Ref<View>;
  profiles: readonly ProfilePickerProfile[];
  selectedProfileId?: string | null;
  showDivider?: boolean;
  surface: ProfilePickerSurface;
}>;

const webCompactPickerBounds = {
  maxHeight: 'min(430px, calc(100vh - 32px))',
} as unknown as LayoutStyle;
const webFullPickerBounds = {
  maxHeight: 'min(430px, calc(100vh - 276px))',
} as unknown as LayoutStyle;
const webDrawerPickerBounds = {
  maxHeight: 'min(430px, calc(100vh - 206px))',
} as unknown as LayoutStyle;
const webScrollContainment = { overscrollBehavior: 'contain' } as unknown as LayoutStyle;
const nativePickerBounds: LayoutStyle = { maxHeight: '100%' };

export function ProfilePicker({
  busy = false,
  footer,
  menuFooter,
  maxHeight,
  onSelect,
  pickerRef,
  profiles,
  selectedProfileId,
  showDivider = true,
  surface,
}: Props) {
  const desktopWebSurface = Platform.OS === 'web' && surface !== 'drawer';
  const drawerWeb = Platform.OS === 'web' && surface === 'drawer';
  const scrollableWebPicker = Platform.OS === 'web';
  const surfaceBounds = !scrollableWebPicker
    ? nativePickerBounds
    : surface === 'compact'
      ? webCompactPickerBounds
      : surface === 'drawer'
        ? webDrawerPickerBounds
        : webFullPickerBounds;
  const profileOptions = profiles.map((profile) => {
    const selected = selectedProfileId === profile.id;
    const hasUnread = (profile.unreadNotificationCount ?? 0) > 0;
    const displayName = profile.displayName ?? profile.relativeHandle;

    return (
      <PressableSurface
        aria-current={drawerWeb && selected ? true : undefined}
        aria-pressed={desktopWebSurface ? selected : undefined}
        accessibilityLabel={`${displayName}, ${profile.relativeHandle}${hasUnread ? ', 읽지 않은 알림 있음' : ''}`}
        accessibilityRole={Platform.OS === 'web' ? 'button' : 'radio'}
        accessibilityState={
          Platform.OS === 'web' ? { disabled: busy } : { checked: selected, disabled: busy }
        }
        background={selected ? 'surface' : undefined}
        disabled={busy}
        disabledAppearance="dim"
        key={profile.id}
        onPress={() => onSelect(profile.id)}
        radius={8}
        style={[styles.profile, !selected ? styles.unselectedProfile : undefined]}
      >
        <Avatar imageUri={profile.avatar?.url} label={displayName} size={selected ? 48 : 32} />
        <View style={styles.profileLabel}>
          <Text numberOfLines={1} variant="labelL">
            {displayName}
          </Text>
          <Text numberOfLines={1} tone="secondary" variant="copyM">
            {profile.relativeHandle}
          </Text>
        </View>
        {selected ? (
          <Icon icon={CheckIcon} size={16} />
        ) : (
          <ProfileSwitcherUnreadBadge count={profile.unreadNotificationCount} />
        )}
      </PressableSurface>
    );
  });

  return (
    <Surface
      border="default"
      elevation={Platform.OS === 'web' ? 'floating' : 'overlay'}
      padding={8}
      radius={16}
      ref={pickerRef}
      style={[
        styles.menu,
        scrollableWebPicker ? styles.redesignedMenu : undefined,
        maxHeight === undefined ? surfaceBounds : { maxHeight },
      ]}
      tone="elevated"
    >
      <View
        accessibilityLabel="프로필 전환"
        accessibilityRole={Platform.OS === 'web' ? undefined : 'menu'}
        style={scrollableWebPicker ? styles.redesignedMenuRegion : styles.menuItems}
      >
        <ScrollView
          accessibilityLabel={scrollableWebPicker ? '전환할 프로필 목록' : undefined}
          contentContainerStyle={styles.profileListContent}
          keyboardShouldPersistTaps={maxHeight === undefined ? undefined : 'handled'}
          nestedScrollEnabled={maxHeight !== undefined}
          role={scrollableWebPicker ? 'group' : undefined}
          style={[
            styles.profileList,
            Platform.OS === 'web' && maxHeight !== undefined ? webScrollContainment : undefined,
          ]}
        >
          {profileOptions}
        </ScrollView>
        {showDivider ? <Separator style={styles.divider} tone="default" /> : null}
        {menuFooter}
      </View>
      {footer ? <View style={styles.pickerFooter}>{footer}</View> : null}
    </Surface>
  );
}

const styles = StyleSheet.create({
  menu: { flexShrink: 1, width: 280 },
  redesignedMenu: { overflow: 'hidden' },
  menuItems: { flexShrink: 1, gap: space[0], minHeight: 0 },
  redesignedMenuRegion: { flexShrink: 1, minHeight: 0 },
  pickerFooter: { flexShrink: 0 },
  profileList: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  profileListContent: { gap: space[0] },
  profile: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space[12],
    padding: space[8],
  },
  unselectedProfile: { paddingVertical: space[8] },
  profileLabel: { flex: 1, minWidth: 0 },
  divider: { marginVertical: space[4] },
});
