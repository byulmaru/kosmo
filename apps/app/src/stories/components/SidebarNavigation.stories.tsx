import { useEffect, useState } from 'react';
import { Button, View } from 'react-native';
import { useArgs } from 'storybook/preview-api';
import { expect, fn, mocked, screen, userEvent, waitFor, within } from 'storybook/test';
import { SidebarNavigation } from '@/components/ui/SidebarNavigation';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { NavigationDestination, NavigationProfile } from '@/components/ui/navigationChrome';
import type {
  SidebarNavigationProps,
  SidebarPresentation,
} from '@/components/ui/SidebarNavigation';

const profile = {
  imageUri: null,
  label: '사샤',
} satisfies NavigationProfile;

const destinations = [
  'home',
  'search',
  'notifications',
  'profile',
  'followRequests',
  'bookmarks',
  'compose',
  'feedback',
  'settings',
] as const satisfies readonly NavigationDestination[];

const labels = {
  bookmarks: '북마크',
  compose: '글쓰기',
  feedback: '피드백 보내기',
  followRequests: '팔로워 요청',
  home: '홈',
  notifications: '알림',
  profile: '프로필',
  search: '검색',
  settings: '설정',
} satisfies Record<NavigationDestination, string>;
const discordCommunityLabel = '디스코드 커뮤니티 참여하기';
const discordCommunityHref = 'https://discord.gg/Zjd7ENfuxz';

function SidebarNavigationCatalog({
  currentDestination = 'home',
  logoutError = null,
  logoutPending = false,
  onLogout,
  onMenuOpenChange,
  onNavigate,
  presentation = 'full',
  profile,
  showFeedback = true,
  unreadNotificationCount = null,
  updateArgs,
}: SidebarNavigationProps & {
  updateArgs?: (update: Partial<SidebarNavigationProps>) => void;
}) {
  const [destination, setDestination] = useState<NavigationDestination | null>(currentDestination);

  useEffect(() => setDestination(currentDestination), [currentDestination]);

  return (
    <View
      style={{
        height: 720,
        width: presentation === 'compact' ? 80 : 320,
      }}
    >
      <SidebarNavigation
        currentDestination={destination}
        logoutError={logoutError}
        logoutPending={logoutPending}
        onLogout={onLogout}
        onMenuOpenChange={onMenuOpenChange}
        onNavigate={(nextDestination) => {
          onNavigate(nextDestination);
          setDestination(nextDestination);
          updateArgs?.({ currentDestination: nextDestination });
        }}
        presentation={presentation}
        profile={profile}
        showFeedback={showFeedback}
        unreadNotificationCount={unreadNotificationCount}
      />
    </View>
  );
}

function SidebarNavigationLogoutLifecycleFixture({
  presentation,
}: {
  presentation: SidebarPresentation;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <View>
      <Button
        onPress={() => {
          setPending(false);
          setError('로그아웃하지 못했어요.');
        }}
        title="로그아웃 실패 응답"
      />
      <View style={{ height: 720, width: presentation === 'compact' ? 80 : 320 }}>
        <SidebarNavigation
          currentDestination="home"
          logoutError={error}
          logoutPending={pending}
          onLogout={() => {
            setError(null);
            setPending(true);
          }}
          onNavigate={() => undefined}
          presentation={presentation}
          profile={profile}
        />
      </View>
    </View>
  );
}

function SidebarNavigationTransitionFixture({
  onLogout,
  onMenuOpenChange,
  onNavigate,
}: Pick<SidebarNavigationProps, 'onLogout' | 'onMenuOpenChange' | 'onNavigate'>) {
  const [presentation, setPresentation] = useState<SidebarPresentation>('full');

  return (
    <View>
      <Button
        onPress={() => setPresentation((current) => (current === 'compact' ? 'full' : 'compact'))}
        title={`${presentation === 'compact' ? 'full' : 'compact'}로 전환`}
      />
      <View style={{ height: 720, width: presentation === 'compact' ? 80 : 320 }}>
        <SidebarNavigation
          currentDestination="home"
          onLogout={onLogout}
          onMenuOpenChange={onMenuOpenChange}
          onNavigate={onNavigate}
          presentation={presentation}
          profile={profile}
        />
      </View>
    </View>
  );
}

const meta = {
  args: {
    currentDestination: 'home',
    logoutError: null,
    logoutPending: false,
    onLogout: fn(),
    onMenuOpenChange: fn(),
    onNavigate: fn(),
    presentation: 'full',
    profile,
    showFeedback: true,
    unreadNotificationCount: null,
  },
  argTypes: {
    currentDestination: {
      control: 'select',
      options: [null, ...destinations],
    },
    presentation: {
      control: 'inline-radio',
      options: ['full', 'compact', 'drawer'],
    },
    profile: { control: 'object' },
    unreadNotificationCount: { control: { min: 0, step: 1, type: 'number' } },
  },
  component: SidebarNavigationCatalog,
  excludeStories: [
    'CompactInteractionContract',
    'ComposeDisabledContract',
    'GuestContract',
    'GuestCompactContract',
    'DrawerInteractionContract',
    'InteractionContract',
    'CompactLogoutPendingContract',
    'CompactLogoutLifecycleContract',
    'DrawerLogoutLifecycleContract',
    'FeedbackUnavailableContract',
    'LogoutErrorContract',
    'LogoutLifecycleContract',
    'LogoutPendingContract',
    'NarrowDrawerLayoutContract',
    'PresentationTransitionContract',
    'ProfileUnavailableContract',
    'SettingsNavigationDisclosure',
    'SettingsNavigationDisclosureDrawer',
  ],
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/Sidebar Navigation',
} satisfies Meta<typeof SidebarNavigationCatalog>;

export default meta;
type Story = StoryObj<typeof meta>;

function getNavigation(canvasElement: HTMLElement) {
  return within(canvasElement).getByRole('navigation', { name: '주요 메뉴' });
}

function getButton(navigation: HTMLElement, destination: NavigationDestination) {
  return within(navigation).getByRole('button', {
    name:
      destination === 'notifications' ? /^알림(?:, 읽지 않은 알림 \d+개)?$/ : labels[destination],
  });
}

function expectTouchTarget(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  expect(rect.width).toBeGreaterThanOrEqual(44);
  expect(rect.height).toBeGreaterThanOrEqual(44);
}

function expectCurrent(navigation: HTMLElement, name: string | null) {
  const current = within(navigation)
    .getAllByRole('button')
    .filter((control) => control.getAttribute('aria-current') === 'page')
    .map((control) => control.getAttribute('aria-label'));
  expect(current).toEqual(name === null ? [] : [name]);
}

export const Playground: Story = {
  args: { unreadNotificationCount: 3 },
  render: (args) => {
    const [, updateArgs] = useArgs();
    return <SidebarNavigationCatalog {...args} updateArgs={updateArgs} />;
  },
  parameters: {
    controls: {
      disable: false,
      include: [
        'currentDestination',
        'logoutError',
        'logoutPending',
        'presentation',
        'profile',
        'unreadNotificationCount',
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const navigation = getNavigation(canvasElement);
    expectCurrent(navigation, '홈');
    const notifications = within(navigation).getByRole('button', {
      name: '알림, 읽지 않은 알림 3개',
    });
    expect(within(notifications).getByText('3')).toBeVisible();
  },
};

export const InteractionContract: Story = {
  args: { unreadNotificationCount: 3 },
  parameters: { controls: { disable: true } },
  play: async ({ args, canvasElement, step }) => {
    args.onNavigate.mockClear();
    const navigation = getNavigation(canvasElement);
    const discordCommunity = within(navigation).getByRole('link', { name: discordCommunityLabel });
    const feedback = getButton(navigation, 'feedback');
    const rel = discordCommunity.getAttribute('rel') ?? '';

    expect(discordCommunity).toHaveAttribute('href', discordCommunityHref);
    expect(discordCommunity).toHaveAttribute('target', '_blank');
    expect(rel.split(/\s+/)).toContain('noopener');
    expect(rel.split(/\s+/)).toContain('noreferrer');
    expect(
      discordCommunity.compareDocumentPosition(feedback) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const home = getButton(navigation, 'home');
    const search = getButton(navigation, 'search');
    const profileButton = getButton(navigation, 'profile');

    await step('Tab과 Enter로 destination callback 확인', async () => {
      home.focus();
      await userEvent.tab();
      expect(search).toHaveFocus();
      await userEvent.keyboard('{Enter}');
      expect(args.onNavigate).toHaveBeenLastCalledWith('search');
      await waitFor(() => expect(search).toHaveAttribute('aria-current', 'page'));
    });

    await step('프로필이 있으면 프로필 destination을 활성화', async () => {
      if (args.profile) {
        expect(profileButton).toBeEnabled();
        profileButton.focus();
        await userEvent.keyboard('{Enter}');
        expect(args.onNavigate).toHaveBeenLastCalledWith('profile');
        await waitFor(() => expect(profileButton).toHaveAttribute('aria-current', 'page'));
      }
    });
  },
};

export const ReducedMotion: Story = {
  args: { unreadNotificationCount: 3 },
  globals: { reduceMotion: true },
};

export const Compact: Story = {
  args: { presentation: 'compact', unreadNotificationCount: 3 },
  play: async ({ canvasElement }) => {
    const navigation = getNavigation(canvasElement);
    expectCurrent(navigation, '홈');
    expect(
      within(navigation).getByRole('button', { name: '알림, 읽지 않은 알림 3개' }),
    ).toBeVisible();
    for (const control of within(navigation).getAllByRole('button')) {
      expectTouchTarget(control);
    }
    expectTouchTarget(within(navigation).getByRole('link', { name: discordCommunityLabel }));
  },
};

export const CompactInteractionContract: Story = {
  ...Compact,
  parameters: { controls: { disable: true } },
  play: async ({ args, canvasElement, step }) => {
    args.onLogout.mockClear();
    const onMenuOpenChange = mocked(args.onMenuOpenChange!);
    onMenuOpenChange.mockClear();
    args.onNavigate.mockClear();
    const navigation = getNavigation(canvasElement);
    const utility = within(navigation).getByRole('button', { name: '설정 및 기타' });

    await step('ActionMenu 선택 callback 확인', async () => {
      await userEvent.click(utility);
      expect(onMenuOpenChange).toHaveBeenLastCalledWith(true);
      const menu = await screen.findByRole('menu');
      const settings = within(menu).getByRole('menuitem', { name: labels.settings });
      await userEvent.click(settings);
      expect(args.onNavigate).toHaveBeenLastCalledWith('settings');
      await waitFor(() => expect(onMenuOpenChange).toHaveBeenLastCalledWith(false));

      await userEvent.click(utility);
      const logoutMenu = await screen.findByRole('menu');
      await userEvent.click(within(logoutMenu).getByRole('menuitem', { name: '로그아웃' }));
      expect(args.onLogout).toHaveBeenCalledOnce();
      expect(onMenuOpenChange).toHaveBeenLastCalledWith(true);
      expect(logoutMenu).toBeVisible();
    });
  },
};

async function playInlineUtility({
  args,
  canvasElement,
}: {
  args: NonNullable<Story['args']>;
  canvasElement: HTMLElement;
}) {
  const onMenuOpenChange = mocked(args.onMenuOpenChange!);
  const onNavigate = mocked(args.onNavigate!);
  onMenuOpenChange.mockClear();
  onNavigate.mockClear();
  const navigation = getNavigation(canvasElement);
  const controls = within(navigation);
  const utility = controls.getByRole('button', { name: '설정 및 기타' });
  const home = getButton(navigation, 'home');

  expectCurrent(navigation, '홈');
  expect(
    within(controls.getByRole('button', { name: '알림, 읽지 않은 알림 10개' })).getByText('9+'),
  ).toBeVisible();
  expect(utility).toHaveAttribute('aria-expanded', 'false');

  await userEvent.click(utility);
  expect(onMenuOpenChange).toHaveBeenLastCalledWith(true);
  expect(utility).toHaveAttribute('aria-expanded', 'true');
  expect(controls.getByRole('button', { name: '로그아웃' })).toBeVisible();
  await userEvent.click(controls.getByRole('button', { name: labels.settings }));
  expect(onNavigate).toHaveBeenLastCalledWith('settings');
  await waitFor(() => expect(onMenuOpenChange).toHaveBeenLastCalledWith(false));
  expectCurrent(navigation, labels.settings);
  expect(controls.getByRole('button', { name: '로그아웃' })).toBeVisible();

  await userEvent.click(home);
  expect(onNavigate).toHaveBeenLastCalledWith('home');
  await waitFor(() => expect(utility).toHaveAttribute('aria-expanded', 'false'));
  expect(controls.queryByRole('button', { name: labels.settings })).toBeNull();
  expect(controls.queryByRole('button', { name: '로그아웃' })).toBeNull();
}

export const SettingsNavigationDisclosure: Story = {
  args: { currentDestination: 'settings', presentation: 'full' },
  parameters: { controls: { disable: true } },
  play: async ({ canvasElement }) => {
    const navigation = getNavigation(canvasElement);
    const utility = within(navigation).getByRole('button', { name: '설정 및 기타' });
    const settings = within(navigation).getByRole('button', { name: labels.settings });

    expect(utility).toHaveAttribute('aria-expanded', 'true');
    expect(utility).not.toHaveAttribute('aria-current');
    expect(settings).toHaveAttribute('aria-current', 'page');
    expect(settings).toBeVisible();

    await userEvent.click(within(navigation).getByRole('button', { name: labels.home }));
    await waitFor(() => expect(utility).toHaveAttribute('aria-expanded', 'false'));
    expect(within(navigation).queryByRole('button', { name: labels.settings })).toBeNull();
    expect(within(navigation).getByRole('button', { name: labels.home })).toHaveAttribute(
      'aria-current',
      'page',
    );
  },
};

export const SettingsNavigationDisclosureDrawer: Story = {
  ...SettingsNavigationDisclosure,
  args: { currentDestination: 'settings', presentation: 'drawer' },
};

export const Drawer: Story = {
  args: { presentation: 'drawer', unreadNotificationCount: 10 },
};

export const DrawerInteractionContract: Story = {
  ...Drawer,
  play: async ({ args, canvasElement }) => {
    await playInlineUtility({ args, canvasElement });
  },
};

export const NarrowDrawerLayoutContract: Story = {
  render: (args) => (
    <View style={{ height: 720, width: 272 }}>
      <SidebarNavigation
        currentDestination="home"
        onLogout={args.onLogout}
        onNavigate={args.onNavigate}
        presentation="drawer"
        profile={profile}
      />
    </View>
  ),
  parameters: { controls: { disable: true } },
  play: async ({ canvasElement }) => {
    const navigation = getNavigation(canvasElement);
    const discordCommunity = within(navigation).getByRole('link', { name: discordCommunityLabel });
    const communityLabel = within(discordCommunity).getByText(discordCommunityLabel);
    const controls = within(navigation).getAllByRole('button');

    await waitFor(() => {
      const right = navigation.getBoundingClientRect().right;
      for (const control of controls) {
        expect(control.getBoundingClientRect().right).toBeLessThanOrEqual(right);
      }
      const community = discordCommunity.getBoundingClientRect();
      const label = communityLabel.getBoundingClientRect();
      expect(label.right).toBeLessThanOrEqual(community.right);
      expect(label.bottom).toBeLessThanOrEqual(community.bottom);
    });
  },
};

export const ProfileUnavailable: Story = {
  args: { currentDestination: 'profile', profile: null },
  play: async ({ canvasElement }) => {
    const navigation = getNavigation(canvasElement);
    const profileButton = getButton(navigation, 'profile');

    expect(profileButton).toBeDisabled();
    expect(profileButton).toHaveAttribute('aria-disabled', 'true');
    expect(profileButton).not.toHaveAttribute('aria-current', 'page');
  },
};

export const ProfileUnavailableContract: Story = {
  ...ProfileUnavailable,
  play: async ({ args, canvasElement }) => {
    args.onNavigate.mockClear();
    const navigation = getNavigation(canvasElement);
    const profileButton = getButton(navigation, 'profile');

    expect(profileButton).toBeDisabled();
    expect(profileButton).toHaveAttribute('aria-disabled', 'true');
    expect(profileButton).not.toHaveAttribute('aria-current', 'page');
    profileButton.click();
    expect(args.onNavigate).not.toHaveBeenCalled();
  },
};

export const ComposeDisabledContract: Story = {
  render: (args) => <SidebarNavigation {...args} composeDisabled presentation="compact" />,
  play: async ({ args, canvasElement }) => {
    args.onNavigate.mockClear();
    const compose = getButton(getNavigation(canvasElement), 'compose');
    expect(compose).toBeDisabled();
    compose.click();
    expect(args.onNavigate).not.toHaveBeenCalled();
  },
};

export const GuestContract: Story = {
  render: (args) => <SidebarNavigation {...args} guestPublicContent />,
  play: async ({ canvasElement }) => {
    const names = within(getNavigation(canvasElement))
      .getAllByRole('button')
      .map((control) => control.getAttribute('aria-label'));
    expect(names).toEqual(['가입하기', '로그인']);
  },
};

export const GuestCompactContract: Story = {
  ...GuestContract,
  args: { presentation: 'compact' },
};

export const FeedbackUnavailableContract: Story = {
  args: { showFeedback: false },
  play: async ({ args, canvasElement }) => {
    args.onNavigate.mockClear();
    const navigation = getNavigation(canvasElement);
    expect(within(navigation).queryByRole('button', { name: '피드백 보내기' })).toBeNull();
    expect(within(navigation).queryByRole('link', { name: discordCommunityLabel })).toBeNull();
    expect(within(navigation).getByRole('button', { name: '설정 및 기타' })).toBeVisible();
    expect(args.onNavigate).not.toHaveBeenCalledWith('feedback');
  },
};

export const LogoutPendingContract: Story = {
  args: { logoutPending: true },
  parameters: { controls: { disable: true } },
  play: async ({ args, canvasElement }) => {
    args.onLogout.mockClear();
    const canvas = within(canvasElement);

    await userEvent.click(canvas.getByRole('button', { name: '설정 및 기타' }));
    const logout = canvas.getByRole('button', { name: '로그아웃' });
    expect(logout).toHaveAttribute('aria-disabled', 'true');
    expect(logout).toHaveAttribute('tabindex', '-1');
    expect(logout).toHaveAttribute('aria-busy', 'true');
    expect(within(logout).getByLabelText('로그아웃 처리 중')).toBeVisible();
    logout.click();
    expect(args.onLogout).not.toHaveBeenCalled();
  },
};

export const CompactLogoutPendingContract: Story = {
  render: () => <SidebarNavigationLogoutLifecycleFixture presentation="compact" />,
  parameters: { controls: { disable: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.click(canvas.getByRole('button', { name: '설정 및 기타' }));
    const menu = screen.getByRole('menu', { name: '설정 및 기타 메뉴' });
    const logout = within(menu).getByRole('menuitem', { name: '로그아웃' });
    await userEvent.click(logout);
    await waitFor(() => expect(logout).toHaveAttribute('aria-busy', 'true'));
    expect(logout).toHaveAttribute('aria-disabled', 'true');
    expect(logout).toHaveAttribute('tabindex', '-1');
    expect(logout.querySelector('svg')).not.toBeNull();
  },
};

export const LogoutErrorContract: Story = {
  args: { logoutError: '로그아웃하지 못했어요.' },
  parameters: { controls: { disable: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('alert')).toHaveTextContent('로그아웃하지 못했어요.');

    await userEvent.click(canvas.getByRole('button', { name: '설정 및 기타' }));
    expect(canvas.getByRole('button', { name: '로그아웃' })).toBeEnabled();
  },
};

async function playLogoutLifecycle(canvasElement: HTMLElement, compact: boolean) {
  const canvas = within(canvasElement);
  await userEvent.click(canvas.getByRole('button', { name: '설정 및 기타' }));
  const getLogout = () =>
    compact
      ? within(screen.getByRole('menu', { name: '설정 및 기타 메뉴' })).getByRole('menuitem', {
          name: '로그아웃',
        })
      : canvas.getByRole('button', { name: '로그아웃' });

  await userEvent.click(getLogout());
  await waitFor(() => expect(getLogout()).toHaveAttribute('aria-busy', 'true'));
  if (compact) {
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('menu', { name: '설정 및 기타 메뉴' })).toBeVisible();
  }

  canvas.getByRole('button', { name: '로그아웃 실패 응답' }).click();
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('로그아웃하지 못했어요.'),
  );
  expect(getLogout()).toBeEnabled();

  await userEvent.click(getLogout());
  await waitFor(() => expect(getLogout()).toHaveAttribute('aria-busy', 'true'));
}

export const LogoutLifecycleContract: Story = {
  render: () => <SidebarNavigationLogoutLifecycleFixture presentation="full" />,
  play: async ({ canvasElement }) => playLogoutLifecycle(canvasElement, false),
};

export const DrawerLogoutLifecycleContract: Story = {
  render: () => <SidebarNavigationLogoutLifecycleFixture presentation="drawer" />,
  play: async ({ canvasElement }) => playLogoutLifecycle(canvasElement, false),
};

export const CompactLogoutLifecycleContract: Story = {
  render: () => <SidebarNavigationLogoutLifecycleFixture presentation="compact" />,
  play: async ({ canvasElement }) => playLogoutLifecycle(canvasElement, true),
};

export const PresentationTransitionContract: Story = {
  render: (args) => (
    <SidebarNavigationTransitionFixture
      onLogout={args.onLogout}
      onMenuOpenChange={args.onMenuOpenChange}
      onNavigate={args.onNavigate}
    />
  ),
  play: async ({ args, canvasElement, step }) => {
    const onMenuOpenChange = mocked(args.onMenuOpenChange!);
    onMenuOpenChange.mockClear();
    const canvas = within(canvasElement);

    await step('열린 full utility는 compact 전환에서 닫힘', async () => {
      await userEvent.click(canvas.getByRole('button', { name: '설정 및 기타' }));
      expect(onMenuOpenChange).toHaveBeenLastCalledWith(true);
      expect(canvas.getByRole('button', { name: labels.settings })).toBeVisible();

      await userEvent.click(canvas.getByRole('button', { name: 'compact로 전환' }));
      await waitFor(() => expect(onMenuOpenChange).toHaveBeenLastCalledWith(false));
      expect(canvas.queryByRole('button', { name: labels.settings })).not.toBeInTheDocument();

      await userEvent.click(canvas.getByRole('button', { name: 'full로 전환' }));
      expect(canvas.queryByRole('button', { name: labels.settings })).not.toBeInTheDocument();
    });

    await step('열린 compact ActionMenu는 full 전환에서 닫힘', async () => {
      await userEvent.click(canvas.getByRole('button', { name: 'compact로 전환' }));
      await userEvent.click(canvas.getByRole('button', { name: '설정 및 기타' }));
      await screen.findByRole('menu', { name: '설정 및 기타 메뉴' });
      expect(onMenuOpenChange).toHaveBeenLastCalledWith(true);

      await userEvent.click(canvas.getByRole('button', { name: 'full로 전환' }));
      await waitFor(() => expect(onMenuOpenChange).toHaveBeenLastCalledWith(false));
      expect(screen.queryByRole('menu', { name: '설정 및 기타 메뉴' })).not.toBeInTheDocument();
      expect(canvas.queryByRole('button', { name: labels.settings })).not.toBeInTheDocument();
    });
  },
};
