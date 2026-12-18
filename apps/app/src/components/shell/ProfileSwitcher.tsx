import { localProfileHandleSchema, profileHandlePolicyErrorMessage } from '@kosmo/core/validation';
import { usePathname } from 'expo-router';
import { ChevronDownIcon, ChevronUpIcon, PlusIcon } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { graphql, useFragment, useMutation } from 'react-relay';
import { trackAnalytics } from '@/analytics/client';
import { writeSelectedProfile } from '@/auth/selectedProfileStorage';
import { ProfilePicker } from '@/components/profile/ProfilePicker';
import { ProfileSwitcherUnreadIndicator } from '@/components/profile/ProfileSwitcherUnread';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { ModalSheetHost } from '@/components/ui/ModalSheetHost';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { TextField } from '@/components/ui/TextField';
import { useToast } from '@/components/ui/ToastProvider';
import { useSafeAreaPadding } from '@/components/ui/useSafeAreaPadding';
import { useRelayActor } from '@/relay/RelayActorProvider';
import { iconSizes, layoutRecipes, space, spacing } from '@/theme/tokens';
import profileCoverFallback from '../../../assets/profile/profile-cover-fallback.png';
import { useNavigationGuard } from './NavigationGuardContext';
import { NavigationLink } from './NavigationLink';
import { getProfileEditActionCurrentState } from './shellLayout';
import type { RefObject } from 'react';
import type { ImageSourcePropType } from 'react-native';
import type { ProfileSwitcher_query$key } from './__generated__/ProfileSwitcher_query.graphql';
import type { ProfileSwitcherCreateProfileMutation } from './__generated__/ProfileSwitcherCreateProfileMutation.graphql';
import type { ProfileSwitcherSelectProfileMutation } from './__generated__/ProfileSwitcherSelectProfileMutation.graphql';

type ProfileSelectionCause = 'auto' | 'direct';

const ProfileSwitcherFragment = graphql`
  fragment ProfileSwitcher_query on Query {
    currentSession {
      selectedProfile {
        id
        relativeHandle
        displayName
        followingCount
        followersCount
        instance {
          kind
        }
        viewerState {
          membership {
            role
          }
        }
        avatar {
          id
          url
        }
        header {
          id
          url
        }
      }
    }
    me {
      id
      profiles {
        id
        relativeHandle
        displayName
        unreadNotificationCount
        avatar {
          id
          url
        }
      }
    }
  }
`;

const SelectProfileMutation = graphql`
  mutation ProfileSwitcherSelectProfileMutation($id: ID!) {
    selectProfile(input: { id: $id }) {
      profile {
        id
      }
    }
  }
`;

const CreateProfileMutation = graphql`
  mutation ProfileSwitcherCreateProfileMutation($handle: String!) {
    createProfile(input: { handle: $handle }) {
      account {
        id
        profiles {
          id
          handle
          relativeHandle
          displayName
        }
      }
      profile {
        id
        handle
        relativeHandle
        displayName
      }
    }
  }
`;

export type ProfileSwitcherSurface = 'compact' | 'drawer' | 'full';

// 번들러에 따라 정적 이미지가 URL 문자열이나 source 객체로 들어온다.
const coverFallbackSource: ImageSourcePropType =
  typeof profileCoverFallback === 'string' ? { uri: profileCoverFallback } : profileCoverFallback;
const countFormatter = new Intl.NumberFormat('en', {
  maximumFractionDigits: 1,
  notation: 'compact',
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isProfileHandlePolicyError = (error: unknown) => {
  if (!isRecord(error) || !isRecord(error.extensions)) {
    return false;
  }

  return (
    error.extensions.code === 'VALIDATION' &&
    error.extensions.field === 'handle' &&
    error.message === profileHandlePolicyErrorMessage
  );
};

const isProfileLimitExceededError = (error: unknown) =>
  isRecord(error) &&
  isRecord(error.extensions) &&
  error.extensions.code === 'PROFILE_LIMIT_EXCEEDED';

const profileCreationFieldError = (errors: ReadonlyArray<unknown> | null | undefined) =>
  errors?.some(isProfileHandlePolicyError)
    ? profileHandlePolicyErrorMessage
    : errors?.some(isProfileLimitExceededError)
      ? '프로필은 최대 10개까지 만들 수 있어요.'
      : null;

type Props = {
  onNavigate?: () => void;
  onOpenChange?: (open: boolean) => void;
  open?: boolean;
  query: ProfileSwitcher_query$key | null;
  surface: ProfileSwitcherSurface;
  triggerRef?: RefObject<View | null>;
};

type OperationErrorHandler = (message: string) => void;

export function ProfileSwitcher({
  onNavigate,
  onOpenChange,
  open: controlledOpen,
  query,
  surface,
  triggerRef: forwardedTriggerRef,
}: Props) {
  const safeAreaStyle = useSafeAreaPadding(spacing.lg);
  const pathname = usePathname();
  const data = useFragment(ProfileSwitcherFragment, query);
  const { resetActor } = useRelayActor();
  const { request: requestNavigation } = useNavigationGuard();
  const { showToast } = useToast();
  const [internalOpen, setInternalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [handle, setHandle] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const pickerRef = useRef<View>(null);
  const fallbackTriggerRef = useRef<View>(null);
  const triggerRef = forwardedTriggerRef ?? fallbackTriggerRef;
  const [commitSelect, selecting] =
    useMutation<ProfileSwitcherSelectProfileMutation>(SelectProfileMutation);
  const [commitCreate, creatingProfile] =
    useMutation<ProfileSwitcherCreateProfileMutation>(CreateProfileMutation);
  // A null query means the shell is still loading the current actor; the switcher stays inert until then.
  const loading = data === null;
  const active = data?.currentSession?.selectedProfile ?? null;
  const canEditSelectedProfile =
    active?.instance?.kind === 'LOCAL' && active.viewerState?.membership?.role === 'OWNER';
  const profiles = data?.me?.profiles ?? [];
  const otherHasUnread = profiles.some(
    (profile) => profile.id !== active?.id && (profile.unreadNotificationCount ?? 0) > 0,
  );
  const busy = selecting || creatingProfile;
  const compact = surface === 'compact';
  const fullWeb = Platform.OS === 'web' && surface === 'full';
  const mobileWebDrawer = Platform.OS === 'web' && surface === 'drawer';
  const nativeDrawerSurface = Platform.OS !== 'web' && surface === 'drawer';
  const desktopWebSurface = Platform.OS === 'web' && surface !== 'drawer';
  const open = controlledOpen ?? internalOpen;
  const webExpandedChevron = Platform.OS === 'web' && open;
  const setOpen = (nextOpen: boolean) => {
    if (controlledOpen === undefined) {
      setInternalOpen(nextOpen);
    }
    onOpenChange?.(nextOpen);
  };
  const dismissPicker = () => {
    setOpen(false);
  };
  const showDrawerOperationError: OperationErrorHandler = (message) => {
    showToast(message, { tone: 'danger' });
  };

  useEffect(() => {
    if (!open) {
      setCreating(false);
      setFieldError(null);
      setOperationError(null);
      if (desktopWebSurface) {
        setHandle('');
      }
    }
  }, [open, desktopWebSurface]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !open) {
      return;
    }

    const picker = pickerRef.current as unknown as HTMLElement | null;
    const trigger = triggerRef.current as unknown as HTMLElement | null;
    const ownerModal = surface === 'drawer' ? trigger?.closest('[aria-modal="true"]') : null;
    const eventComesFromModal = (event: Event) =>
      event
        .composedPath()
        .some(
          (target) =>
            target instanceof Element &&
            target.getAttribute('aria-modal') === 'true' &&
            target !== ownerModal,
        );
    const modalIsPresent = () => document.querySelector('[aria-modal="true"]') !== null;
    const onPointerDown = (event: PointerEvent) => {
      if (eventComesFromModal(event)) {
        return;
      }
      if (!picker?.contains(event.target as Node) && !trigger?.contains(event.target as Node)) {
        dismissPicker();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (surface === 'drawer' || modalIsPresent()) {
          return;
        }
        event.preventDefault();
        dismissPicker();
        trigger?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, surface]);

  const commitProfileSelection = (
    id: string,
    onError?: OperationErrorHandler,
    cause: ProfileSelectionCause = 'direct',
  ) => {
    const reportError = onError ?? setOperationError;
    setFieldError(null);
    setOperationError(null);
    const previousProfileId = active?.id ?? null;
    commitSelect({
      variables: { id },
      onCompleted: (response, errors) => {
        if (errors?.length) {
          reportError('프로필을 전환하지 못했습니다.');
          return;
        }

        const selectedProfileId = response.selectProfile.profile.id;
        trackAnalytics('profile_selected', {
          selected_profile_id: selectedProfileId,
          selection_cause: cause,
          ...(previousProfileId ? { previous_profile_id: previousProfileId } : {}),
        });
        void writeSelectedProfile(selectedProfileId);
        setOpen(false);
        resetActor(selectedProfileId);
      },
      onError: (cause) => {
        reportError(cause.message || '프로필을 전환하지 못했습니다.');
      },
    });
  };

  const selectProfile = (id: string) => {
    const action = () => commitProfileSelection(id);
    const deferredAction = mobileWebDrawer
      ? () => commitProfileSelection(id, showDrawerOperationError)
      : action;
    const navigationResult = requestNavigation(deferredAction);
    if (navigationResult) {
      if (mobileWebDrawer && navigationResult === 'deferred') {
        dismissPicker();
        onNavigate?.();
      }
      return;
    }

    action();
  };

  const commitProfileCreation = (normalized: string, onError?: OperationErrorHandler) => {
    const reportError = onError ?? setOperationError;
    setFieldError(null);
    setOperationError(null);
    commitCreate({
      variables: { handle: normalized },
      onCompleted: (response, errors) => {
        if (errors?.length) {
          const error = profileCreationFieldError(errors);
          if (error) {
            if (onError) {
              onError(error);
            } else {
              setFieldError(error);
            }
          } else {
            reportError('프로필을 생성하지 못했습니다.');
          }
          return;
        }

        trackAnalytics('profile_created', {
          selected_profile_id: response.createProfile.profile.id,
        });
        setHandle('');
        setCreating(false);
        commitProfileSelection(response.createProfile.profile.id, onError, 'auto');
      },
      onError: (cause) => {
        const source = isRecord(cause) ? cause.source : undefined;
        const error = profileCreationFieldError(
          isRecord(source) && Array.isArray(source.errors) ? source.errors : undefined,
        );
        if (error) {
          if (onError) {
            onError(error);
          } else {
            setFieldError(error);
          }
          return;
        }

        reportError('프로필을 생성하지 못했습니다.');
      },
    });
  };

  const createProfile = () => {
    setFieldError(null);
    setOperationError(null);
    const normalized = handle.trim();
    if (!normalized) {
      setFieldError('프로필 핸들을 입력해주세요.');
      return;
    }

    const result = localProfileHandleSchema.safeParse(normalized);

    if (!result.success) {
      setFieldError(result.error.issues[0]?.message ?? '프로필 핸들 형식을 확인해주세요.');
      return;
    }

    const action = () => commitProfileCreation(normalized);
    const deferredAction = mobileWebDrawer
      ? () => commitProfileCreation(normalized, showDrawerOperationError)
      : action;
    const navigationResult = requestNavigation(deferredAction);
    if (navigationResult) {
      if (mobileWebDrawer && navigationResult === 'deferred') {
        dismissPicker();
        onNavigate?.();
      }
      return;
    }

    action();
  };

  const pickerContent = (
    <ProfilePicker
      busy={busy}
      footer={
        <>
          {creating ? (
            <View
              accessibilityLabel="새 프로필 만들기"
              role={Platform.OS === 'web' ? 'form' : undefined}
              style={styles.createForm}
            >
              <View style={styles.createRow}>
                <View style={styles.inputField}>
                  <TextField
                    accessibilityLabel="프로필 핸들"
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!busy}
                    error={fieldError ?? undefined}
                    onChangeText={setHandle}
                    onSubmitEditing={createProfile}
                    placeholder="새 프로필 핸들"
                    style={styles.input}
                    value={handle}
                  />
                </View>
                <Button
                  disabled={busy}
                  loading={busy}
                  onPress={createProfile}
                  style={styles.createButton}
                >
                  만들기
                </Button>
              </View>
              <Text style={styles.help} tone="secondary" variant="copyS">
                영문, 숫자, 밑줄(_)만 사용할 수 있어요.
              </Text>
            </View>
          ) : null}
          {operationError ? (
            <Text accessibilityRole="alert" style={styles.error} tone="danger" variant="copyS">
              {operationError}
            </Text>
          ) : null}
        </>
      }
      menuFooter={
        !creating && !loading && profiles.length === 0 ? (
          <NavigationLink
            href="/first-profile/handle"
            onNavigate={() => {
              dismissPicker();
              onNavigate?.();
            }}
          >
            <PressableSurface
              accessibilityLabel="첫 프로필 만들기"
              accessibilityRole="link"
              disabled={busy}
              feedback="none"
              radius={8}
              style={styles.addProfile}
            >
              <View style={styles.addIcon}>
                <Icon icon={PlusIcon} size={18} />
              </View>
              <Text variant="labelM">프로필 만들기</Text>
            </PressableSurface>
          </NavigationLink>
        ) : !creating ? (
          <PressableSurface
            accessibilityLabel="새 프로필 추가"
            accessibilityRole="button"
            disabled={busy}
            disabledAppearance="dim"
            onPress={() => {
              setCreating(true);
              setFieldError(null);
              setOperationError(null);
            }}
            radius={8}
            style={styles.addProfile}
          >
            <View style={styles.addIcon}>
              <Icon icon={PlusIcon} size={18} />
            </View>
            <Text variant="labelM">새 프로필 추가</Text>
          </PressableSurface>
        ) : null
      }
      onSelect={selectProfile}
      pickerRef={pickerRef}
      profiles={profiles}
      selectedProfileId={active?.id}
      surface={surface}
    />
  );

  const triggerCopy = !compact ? (
    <>
      {/* 버튼 안의 이름이라 제목 구조에 넣지 않는다. */}
      <Text numberOfLines={1} role="presentation" style={styles.triggerName} variant="headingM">
        {active?.displayName ??
          active?.relativeHandle ??
          (loading ? '프로필 불러오는 중' : profiles.length ? '프로필 선택' : '프로필')}
      </Text>
      <View style={styles.chevron}>
        <ProfileSwitcherUnreadIndicator compact={false} visible={!open && otherHasUnread} />
        <Icon
          icon={webExpandedChevron ? ChevronUpIcon : ChevronDownIcon}
          size={20}
          tone="secondary"
        />
      </View>
    </>
  ) : null;
  const trigger = (
    <PressableSurface
      ref={triggerRef}
      aria-expanded={open}
      accessibilityLabel={
        !open && otherHasUnread ? '프로필 목록, 읽지 않은 알림 있음' : '프로필 목록'
      }
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      disabled={loading}
      disabledAppearance="none"
      focusIndicator="background"
      onPress={() => (open ? dismissPicker() : setOpen(true))}
      radius={compact ? 'full' : 8}
      style={[
        styles.trigger,
        compact ? styles.compactTrigger : styles.fullTrigger,
        (fullWeb || mobileWebDrawer) && styles.webProfileTrigger,
      ]}
    >
      {compact ? (
        <View style={styles.compactAvatar}>
          <Avatar
            imageUri={active?.avatar?.url}
            label={active?.displayName ?? active?.relativeHandle ?? '?'}
            size={40}
          />
          <ProfileSwitcherUnreadIndicator compact visible={!open && otherHasUnread} />
        </View>
      ) : null}
      {fullWeb || mobileWebDrawer ? (
        <View style={styles.webTriggerContent}>{triggerCopy}</View>
      ) : (
        triggerCopy
      )}
    </PressableSurface>
  );
  const profileSummaryOnNavigate = onNavigate ?? (fullWeb && open ? dismissPicker : undefined);
  const profileEditCurrentState = getProfileEditActionCurrentState(pathname);
  const profileDetails = active ? (
    <>
      <Text
        accessibilityLabel={Platform.OS === 'web' ? undefined : '활성 프로필 핸들'}
        numberOfLines={1}
        tone="secondary"
        variant="copyM"
      >
        {active.relativeHandle}
      </Text>
      {active.followingCount != null && active.followersCount != null ? (
        <View style={styles.counts}>
          <NavigationLink
            href={`/${active.relativeHandle}/following`}
            onNavigate={profileSummaryOnNavigate}
          >
            <PressableSurface
              accessibilityRole="link"
              feedback="none"
              onFocus={(fullWeb || mobileWebDrawer) && open ? dismissPicker : undefined}
              style={styles.countLink}
            >
              <Text variant="copyM">
                {countFormatter.format(active.followingCount).toLowerCase()}
              </Text>
              <Text variant="copyM">팔로잉</Text>
            </PressableSurface>
          </NavigationLink>
          <NavigationLink
            href={`/${active.relativeHandle}/followers`}
            onNavigate={profileSummaryOnNavigate}
          >
            <PressableSurface
              accessibilityRole="link"
              feedback="none"
              onFocus={(fullWeb || mobileWebDrawer) && open ? dismissPicker : undefined}
              style={styles.countLink}
            >
              <Text variant="copyM">
                {countFormatter.format(active.followersCount).toLowerCase()}
              </Text>
              <Text variant="copyM">팔로워</Text>
            </PressableSurface>
          </NavigationLink>
        </View>
      ) : null}
    </>
  ) : (
    <Text style={styles.emptyProfile} tone="secondary" variant="copyM">
      {loading
        ? '프로필을 불러오는 중입니다.'
        : profiles.length
          ? '사용할 프로필을 선택해주세요.'
          : '새 프로필을 만들어 시작하세요.'}
    </Text>
  );
  const fullWebPicker =
    fullWeb && open ? (
      <View style={[styles.webMenu, styles.fullOverlayPosition]}>{pickerContent}</View>
    ) : null;
  const drawerWebPicker =
    mobileWebDrawer && open ? (
      <View style={[styles.webMenu, styles.fullOverlayPosition]}>{pickerContent}</View>
    ) : null;
  const triggerSurface = !compact ? (
    <View
      accessibilityLabel="활성 프로필"
      role={Platform.OS === 'web' ? 'group' : undefined}
      style={[
        styles.profileHeader,
        (fullWeb || nativeDrawerSurface) && styles.stretchedProfileHeader,
      ]}
    >
      <Surface style={styles.cover} tone="primary">
        <Image
          accessible={false}
          fadeDuration={0}
          resizeMode="cover"
          source={active?.header?.url ? { uri: active.header.url } : coverFallbackSource}
          style={styles.coverImage}
        />
      </Surface>
      <View style={styles.largeAvatar}>
        <Avatar
          imageUri={active?.avatar?.url}
          label={active?.displayName || active?.relativeHandle || '?'}
          elevation="hero"
          size={96}
        />
      </View>
      <View
        style={[
          styles.profileCopy,
          canEditSelectedProfile ? styles.profileCopyWithEditAction : undefined,
          nativeDrawerSurface
            ? canEditSelectedProfile
              ? styles.nativeDrawerProfileCopyWithEditAction
              : styles.nativeDrawerProfileCopy
            : undefined,
        ]}
      >
        {trigger}
        {fullWebPicker}
        {drawerWebPicker}
        {profileDetails}
      </View>
      {canEditSelectedProfile ? (
        <NavigationLink href="/profile-edit" onNavigate={profileSummaryOnNavigate} primary>
          <Button
            aria-current={profileEditCurrentState.ariaCurrent}
            accessibilityLabel="프로필 편집"
            accessibilityRole="link"
            accessibilityState={profileEditCurrentState.accessibilityState}
            onFocus={fullWeb && open ? dismissPicker : undefined}
            size="compact"
            style={styles.profileEditAction}
            testID="profile-edit-action"
            tone="primary"
          >
            편집
          </Button>
        </NavigationLink>
      ) : null}
    </View>
  ) : (
    trigger
  );

  return (
    <View
      style={[
        styles.root,
        compact ? styles.compactRoot : styles.fullRoot,
        { zIndex: open ? 30 : 0 },
      ]}
    >
      {triggerSurface}

      {Platform.OS === 'web' ? (
        open && !fullWeb && !mobileWebDrawer ? (
          <View
            style={[
              styles.webMenu,
              surface === 'compact' ? styles.compactMenuPosition : styles.drawerMenuPosition,
            ]}
          >
            {pickerContent}
          </View>
        ) : null
      ) : (
        <ModalSheetHost
          accessibilityLabel="프로필 전환"
          animationType="fade"
          interactionDisabled={false}
          navigationBarTranslucent
          onRequestClose={() => setOpen(false)}
          role="dialog"
          statusBarTranslucent
          transparent
          visible={open}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.nativeKeyboardAvoidingView}
          >
            <PressableSurface
              background="scrim"
              feedback="none"
              onPress={() => setOpen(false)}
              style={[styles.backdrop, safeAreaStyle]}
            >
              <PressableSurface
                accessibilityLabel="프로필 전환"
                accessibilityViewIsModal
                feedback="none"
                onPress={(event) => event.stopPropagation()}
                style={styles.nativeMenu}
              >
                {pickerContent}
              </PressableSurface>
            </PressableSurface>
          </KeyboardAvoidingView>
        </ModalSheetHost>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { position: 'relative' },
  compactRoot: { alignItems: 'center', height: 44, width: 64 },
  fullRoot: { alignSelf: 'stretch' },
  trigger: { alignItems: 'center', flexDirection: 'row' },
  compactTrigger: { height: 44, justifyContent: 'center', width: 44 },
  compactAvatar: { position: 'relative' },
  fullTrigger: { alignSelf: 'flex-start', gap: spacing.sm, height: 42, maxWidth: '100%' },
  webProfileTrigger: { marginBottom: -spacing.sm },
  webTriggerContent: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
    gap: spacing.sm,
    maxWidth: '100%',
  },
  triggerName: { flexShrink: 1 },
  chevron: { height: iconSizes[20], position: 'relative', width: iconSizes[20] },
  webMenu: { position: 'absolute', width: 280, zIndex: 30 },
  compactMenuPosition: { left: 72, top: 0 },
  drawerMenuPosition: { left: 0, top: 190 },
  fullOverlayPosition: { left: -space[16], top: 50 },
  profileHeader: { height: 260, position: 'relative', width: 320, zIndex: 20 },
  stretchedProfileHeader: { width: '100%' },
  cover: { height: 104, left: 0, overflow: 'hidden', position: 'absolute', right: 0, top: 0 },
  coverImage: { height: '100%', width: '100%' },
  largeAvatar: { left: space[24], position: 'absolute', top: 54 },
  profileCopy: {
    left: space[16],
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    position: 'absolute',
    top: 140,
    width: 300,
  },
  profileCopyWithEditAction: { width: 210 },
  nativeDrawerProfileCopy: { right: 10, width: 'auto' },
  nativeDrawerProfileCopyWithEditAction: { right: 100, width: 'auto' },
  profileEditAction: { position: 'absolute', right: 20, top: 158, width: 72, zIndex: 1 },
  emptyProfile: { marginTop: spacing.sm },
  counts: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.sm },
  countLink: { flexDirection: 'row', gap: spacing.sm },
  backdrop: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    minHeight: 0,
    padding: spacing.lg,
  },
  nativeKeyboardAvoidingView: { flex: 1 },
  nativeMenu: { flexShrink: 1, maxHeight: '100%', width: 280 },
  createForm: { ...layoutRecipes.labelSupportStack, padding: spacing.xs },
  createRow: { alignItems: 'flex-start', flexDirection: 'row', gap: spacing.sm },
  inputField: { flex: 1, minWidth: 0 },
  input: { flex: 1, minWidth: 0 },
  createButton: { minHeight: 40, minWidth: 72, paddingHorizontal: spacing.md },
  help: { paddingHorizontal: spacing.xs },
  error: { paddingHorizontal: spacing.xs },
  addProfile: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    padding: spacing.sm,
  },
  addIcon: { alignItems: 'center', justifyContent: 'center', width: 32 },
});
