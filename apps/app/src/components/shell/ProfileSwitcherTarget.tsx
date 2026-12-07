import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import {
  ProfileSwitcherUnreadBadge,
  ProfileSwitcherUnreadIndicator,
} from '@/components/profile/ProfileSwitcherUnread';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { INTERACTION_TARGET_SIZE } from '@/components/ui/interactionTarget';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { iconSizes, space } from '@/theme/tokens';
import type {
  ProfilePickerProfile,
  ProfilePickerSurface,
} from '@/components/profile/ProfilePicker';
import type { LayoutStyle } from '@/theme/layoutStyle';

export type ProfileSwitcherTargetProps = Readonly<{
  disabled?: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectProfile: (id: string) => void;
  open: boolean;
  profiles: readonly ProfilePickerProfile[];
  selectedProfileId?: string | null;
  surface: ProfilePickerSurface;
}>;

export function ProfileSwitcherTarget({
  disabled = false,
  onOpenChange,
  onSelectProfile,
  open,
  profiles,
  selectedProfileId,
  surface,
}: ProfileSwitcherTargetProps) {
  const menuRef = useRef<View>(null);
  const triggerRef = useRef<View>(null);
  const compact = surface === 'compact';
  const triggerTargetSize = compact ? 44 : INTERACTION_TARGET_SIZE;
  const selectedProfile = profiles.find((profile) => profile.id === selectedProfileId);
  const otherHasUnread = profiles.some(
    (profile) => profile.id !== selectedProfileId && (profile.unreadNotificationCount ?? 0) > 0,
  );
  const triggerLabel = !open && otherHasUnread ? '프로필 목록, 읽지 않은 알림 있음' : '프로필 목록';
  const webMenuBounds =
    Platform.OS === 'web'
      ? ({
          maxHeight: `min(430px, calc(100vh - ${compact ? 32 : surface === 'drawer' ? 206 : 276}px))`,
        } as unknown as LayoutStyle)
      : undefined;
  const ProfileList = Platform.OS === 'web' ? ScrollView : View;

  useEffect(() => {
    if (Platform.OS !== 'web' || !open || surface === 'drawer') {
      return;
    }

    const menu = menuRef.current as unknown as HTMLElement | null;
    const trigger = triggerRef.current as unknown as HTMLElement | null;
    const eventComesFromModal = (event: Event) =>
      event
        .composedPath()
        .some(
          (target) => target instanceof Element && target.getAttribute('aria-modal') === 'true',
        );
    const modalIsPresent = () => document.querySelector('[aria-modal="true"]') !== null;
    const onPointerDown = (event: PointerEvent) => {
      if (eventComesFromModal(event)) {
        return;
      }
      if (!menu?.contains(event.target as Node) && !trigger?.contains(event.target as Node)) {
        onOpenChange(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (modalIsPresent()) {
          return;
        }
        event.preventDefault();
        onOpenChange(false);
        trigger?.focus();
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onOpenChange, open, surface]);

  return (
    <View
      style={[
        styles.root,
        compact ? styles.compactRoot : styles.wideRoot,
        compact ? { height: triggerTargetSize, width: triggerTargetSize } : undefined,
      ]}
    >
      <PressableSurface
        ref={triggerRef}
        aria-expanded={open}
        accessibilityLabel={triggerLabel}
        accessibilityRole="button"
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        disabledAppearance="dim"
        focusIndicator="background"
        onPress={() => onOpenChange(!open)}
        radius={compact ? 'full' : 8}
        style={[
          styles.trigger,
          compact ? styles.compactTrigger : styles.wideTrigger,
          { height: triggerTargetSize },
        ]}
      >
        {compact ? (
          <View style={styles.compactAvatar}>
            <Avatar
              imageUri={selectedProfile?.avatar?.url}
              label={selectedProfile?.displayName ?? selectedProfile?.relativeHandle ?? '프로필'}
              size={40}
            />
            <ProfileSwitcherUnreadIndicator compact visible={!open && otherHasUnread} />
          </View>
        ) : (
          <>
            <Text
              numberOfLines={1}
              style={styles.triggerName}
              tone={disabled ? 'disabled' : 'default'}
              variant="labelL"
            >
              {selectedProfile?.displayName ??
                selectedProfile?.relativeHandle ??
                (profiles.length ? '프로필 선택' : '프로필')}
            </Text>
            <View style={styles.chevron}>
              <ProfileSwitcherUnreadIndicator compact={false} visible={!open && otherHasUnread} />
              <Icon icon={open ? ChevronUpIcon : ChevronDownIcon} size={20} tone="secondary" />
            </View>
          </>
        )}
      </PressableSurface>

      {open ? (
        <Surface
          border="default"
          elevation="floating"
          padding={8}
          radius={16}
          ref={menuRef}
          style={[
            styles.menu,
            compact ? styles.compactMenu : styles.wideMenu,
            Platform.OS === 'web' ? styles.webMenu : undefined,
            webMenuBounds,
          ]}
          tone="elevated"
        >
          <ProfileList
            accessibilityLabel="프로필 전환"
            role={Platform.OS === 'web' ? 'group' : undefined}
            style={Platform.OS === 'web' ? styles.profileList : undefined}
          >
            {profiles.length === 0 ? (
              <Text style={styles.empty} tone="secondary" variant="copyM">
                프로필이 없습니다.
              </Text>
            ) : (
              profiles.map((profile) => {
                const selected = profile.id === selectedProfileId;
                const hasUnread = (profile.unreadNotificationCount ?? 0) > 0;
                const displayName = profile.displayName ?? profile.relativeHandle;

                return (
                  <PressableSurface
                    aria-pressed={selected}
                    accessibilityLabel={`${displayName}, ${profile.relativeHandle}${hasUnread ? ', 읽지 않은 알림 있음' : ''}`}
                    accessibilityRole="button"
                    accessibilityState={
                      Platform.OS === 'web' ? { disabled } : { disabled, selected }
                    }
                    background={selected ? 'selected' : undefined}
                    disabled={disabled}
                    disabledAppearance="dim"
                    key={profile.id}
                    onPress={() => onSelectProfile(profile.id)}
                    radius={12}
                    style={styles.option}
                  >
                    <View
                      accessible={false}
                      accessibilityElementsHidden
                      aria-hidden
                      importantForAccessibility="no-hide-descendants"
                    >
                      <Avatar imageUri={profile.avatar?.url} label={displayName} size={40} />
                    </View>
                    <View style={styles.optionCopy}>
                      <Text numberOfLines={1} variant="labelM">
                        {displayName}
                      </Text>
                      <Text numberOfLines={1} tone="secondary" variant="copyS">
                        {profile.relativeHandle}
                      </Text>
                    </View>
                    <View style={styles.trailing}>
                      {selected ? (
                        <Icon icon={CheckIcon} size={20} />
                      ) : (
                        <ProfileSwitcherUnreadBadge count={profile.unreadNotificationCount} />
                      )}
                    </View>
                  </PressableSurface>
                );
              })
            )}
          </ProfileList>
        </Surface>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { position: 'relative', zIndex: 20 },
  compactRoot: {},
  wideRoot: { width: 240 },
  trigger: { alignItems: 'center', flexDirection: 'row' },
  compactTrigger: { justifyContent: 'center', width: '100%' },
  wideTrigger: { gap: space[8], position: 'relative', width: 240 },
  compactAvatar: { position: 'relative' },
  triggerName: { flex: 1, minWidth: 0 },
  chevron: { position: 'relative', height: iconSizes[20], width: iconSizes[20] },
  menu: { position: 'absolute', width: 280, zIndex: 30 },
  webMenu: { overflow: 'hidden' },
  profileList: { flexShrink: 1, minHeight: 0 },
  compactMenu: { left: 56, top: 0 },
  wideMenu: { left: 0, top: 40 },
  option: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space[12],
    minHeight: 60,
    paddingHorizontal: space[12],
    paddingVertical: space[8],
  },
  optionCopy: { flex: 1, minWidth: 0 },
  trailing: { alignItems: 'center', height: 24, justifyContent: 'center', width: 24 },
  empty: { padding: space[16], textAlign: 'center' },
});
