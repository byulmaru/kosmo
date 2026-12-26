import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useArgs } from 'storybook/preview-api';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { BottomTabBar } from '@/components/ui/BottomTabBar';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type {
  BottomTabBarProps,
  BottomTabDestination,
  NavigationProfile,
} from '@/components/ui/navigationChrome';

const defaultProfile = {
  imageUri: null,
  label: '사샤',
} satisfies NavigationProfile;

type CatalogProps = BottomTabBarProps & {
  updateArgs?: (update: Partial<Pick<BottomTabBarProps, 'currentDestination'>>) => void;
};

function BottomTabBarCatalog({
  currentDestination = null,
  onNavigate,
  platform = 'web',
  profile = defaultProfile,
  safeAreaBottom = 0,
  unreadNotificationCount = null,
  updateArgs,
}: CatalogProps) {
  const [destination, setDestination] = useState<BottomTabDestination | null>(currentDestination);

  useEffect(() => setDestination(currentDestination), [currentDestination]);

  return (
    <View style={{ width: 390 }}>
      <BottomTabBar
        currentDestination={destination}
        onNavigate={(nextDestination) => {
          onNavigate(nextDestination);
          setDestination(nextDestination);
          updateArgs?.({ currentDestination: nextDestination });
        }}
        platform={platform}
        profile={profile}
        safeAreaBottom={safeAreaBottom}
        unreadNotificationCount={unreadNotificationCount}
      />
    </View>
  );
}

const meta = {
  args: {
    currentDestination: 'home',
    onNavigate: fn(),
    platform: 'web',
    profile: defaultProfile,
    safeAreaBottom: 0,
    unreadNotificationCount: null,
  },
  argTypes: {
    currentDestination: {
      control: 'select',
      options: [null, 'home', 'search', 'compose', 'notifications', 'profile'],
    },
    profile: { control: 'object' },
    platform: { control: 'inline-radio', options: ['web', 'ios', 'android'] },
    safeAreaBottom: { control: { min: 0, step: 4, type: 'number' } },
    unreadNotificationCount: { control: { min: 0, step: 1, type: 'number' } },
  },
  component: BottomTabBarCatalog,
  excludeStories: ['ComposeDisabledContract', 'InteractionContract', 'ProfileUnavailableContract'],
  parameters: { controls: { disable: true }, layout: 'fullscreen' },
  title: 'KOSMO/Components/Bottom Tab Bar',
} satisfies Meta<typeof BottomTabBarCatalog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  args: { currentDestination: 'notifications', unreadNotificationCount: 3 },
  parameters: {
    controls: {
      disable: false,
      include: [
        'currentDestination',
        'platform',
        'profile',
        'safeAreaBottom',
        'unreadNotificationCount',
      ],
    },
  },
  render: (args) => {
    const [, updateArgs] = useArgs<BottomTabBarProps>();
    return <BottomTabBarCatalog {...args} updateArgs={updateArgs} />;
  },
  play: async ({ canvasElement }) => {
    const navigation = within(canvasElement).getByRole('navigation', { name: '하단 탐색' });
    const controls = within(navigation).getAllByRole('button');
    expect(controls.map((control) => control.getAttribute('aria-label'))).toEqual([
      '홈',
      '검색',
      '글쓰기',
      '알림, 읽지 않은 알림 3개',
      '프로필',
    ]);
    expect(controls.filter((control) => control.hasAttribute('aria-current'))).toEqual([
      within(navigation).getByRole('button', { name: '알림, 읽지 않은 알림 3개' }),
    ]);
    for (const control of controls) {
      expect(control.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
  },
};

export const InteractionContract: Story = {
  args: { currentDestination: 'notifications', unreadNotificationCount: 3 },
  parameters: { controls: { disable: true } },
  play: async ({ args, canvasElement, step }) => {
    args.onNavigate.mockClear();
    const canvas = within(canvasElement);
    const navigation = canvas.getByRole('navigation', { name: '하단 탐색' });
    const home = within(navigation).getByRole('button', { name: '홈' });
    const search = within(navigation).getByRole('button', { name: '검색' });
    const unreadNotificationCount = args.unreadNotificationCount ?? 0;
    const notificationName =
      unreadNotificationCount > 0 ? `알림, 읽지 않은 알림 ${unreadNotificationCount}개` : '알림';
    const notifications = within(navigation).getByRole('button', { name: notificationName });

    await step('키보드 선택과 callback 확인', async () => {
      await userEvent.tab();
      expect(home).toHaveFocus();
      await userEvent.tab();
      expect(search).toHaveFocus();
      await userEvent.keyboard('{Enter}');
      expect(args.onNavigate).toHaveBeenLastCalledWith('search');
      await waitFor(() => expect(search).toHaveAttribute('aria-current', 'page'));
    });

    await step('포인터 선택과 callback 확인', async () => {
      args.onNavigate.mockClear();
      await userEvent.click(notifications);
      expect(args.onNavigate).toHaveBeenLastCalledWith('notifications');
      await waitFor(() => expect(notifications).toHaveAttribute('aria-current', 'page'));
    });
  },
};

export const ReducedMotion: Story = {
  args: { unreadNotificationCount: 3 },
  globals: { reduceMotion: true },
};

export const ProfileUnavailable: Story = {
  args: { currentDestination: 'profile', profile: null },
  play: async ({ canvasElement }) => {
    const navigation = within(canvasElement).getByRole('navigation', { name: '하단 탐색' });
    const profileControl = within(navigation).getByRole('button', { name: '프로필' });

    expect(profileControl).toBeDisabled();
    expect(profileControl).toHaveAttribute('aria-disabled', 'true');
    expect(profileControl).not.toHaveAttribute('aria-current', 'page');
    expect(within(profileControl).queryByRole('img')).not.toBeInTheDocument();
  },
};

export const ProfileUnavailableContract: Story = {
  ...ProfileUnavailable,
  play: async ({ args, canvasElement }) => {
    args.onNavigate.mockClear();
    const navigation = within(canvasElement).getByRole('navigation', { name: '하단 탐색' });
    const profileControl = within(navigation).getByRole('button', { name: '프로필' });

    expect(profileControl).toBeDisabled();
    expect(profileControl).toHaveAttribute('aria-disabled', 'true');
    expect(profileControl).not.toHaveAttribute('aria-current', 'page');
    profileControl.click();
    expect(args.onNavigate).not.toHaveBeenCalled();
  },
};

const safeAreaPlay: Story['play'] = async ({ args, canvasElement }) => {
  const navigation = within(canvasElement).getByRole('navigation', { name: '하단 탐색' });
  const safeAreaTop =
    navigation.getBoundingClientRect().bottom - (args.safeAreaBottom ?? Number.NaN);
  for (const control of within(navigation).getAllByRole('button')) {
    const rect = control.getBoundingClientRect();
    expect(rect.height).toBeGreaterThanOrEqual(44);
    expect(rect.bottom).toBeLessThanOrEqual(safeAreaTop + 1);
  }
};

export const ComposeDisabledContract: Story = {
  render: (args) => <BottomTabBar {...args} composeDisabled />,
  play: async ({ args, canvasElement }) => {
    args.onNavigate.mockClear();
    const compose = within(canvasElement).getByRole('button', { name: '글쓰기' });
    expect(compose).toBeDisabled();
    compose.click();
    expect(args.onNavigate).not.toHaveBeenCalled();
  },
};

export const IosSafeArea: Story = {
  args: { platform: 'ios', safeAreaBottom: 52 },
  play: safeAreaPlay,
};

export const AndroidSafeArea: Story = {
  args: { platform: 'android', safeAreaBottom: 40 },
  play: safeAreaPlay,
};
