import { graphql, useLazyLoadQuery } from 'react-relay';
import { expect, fn, within } from 'storybook/test';
import { ProfileListItem } from '@/components/profile/ProfileListItem';
import { SessionProvider } from '@/session/SessionProvider';
import appleTouchIconUrl from '../../../public/apple-touch-icon.png?url';
import { profile } from '../fixtures';
import { Catalog, Section } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ProfileListItemStoriesQuery as ProfileListItemStoriesQueryType } from './__generated__/ProfileListItemStoriesQuery.graphql';

export const longBio =
  '우주와 사람을 잇는 코스모 프로필입니다. 서로 다른 행성과 인스턴스의 이야기를 천천히 나눠요. 관측소에서 찍은 사진과 여행 기록, 좋아하는 음악 이야기도 자주 올리니 편하게 말을 걸어 주세요. 답장은 조금 늦을 수 있어요.';
const withBio = profile({
  avatar: { id: 'profile-list-item-avatar', url: appleTouchIconUrl },
  bio: longBio,
  displayName: '긴 소개 프로필',
  id: 'profile-list-item-with-bio',
  relativeHandle: '@with-bio',
});
const following = profile({
  displayName: '팔로잉 프로필',
  id: 'profile-list-item-following',
  relativeHandle: '@following',
  viewerState: {
    follow: {
      follower: { followingCount: 42, id: 'profile-viewer' },
      id: 'profile-list-item-following-edge',
    },
    followRequest: null,
    isSelf: false,
  },
});
const noBio = profile({
  bio: null,
  displayName: '소개 없는 프로필',
  id: 'profile-list-item-no-bio',
  relativeHandle: '@no-bio',
});
const self = profile({
  displayName: '내 프로필',
  id: 'profile-list-item-self',
  relativeHandle: '@self',
  viewerState: { follow: null, followRequest: null, isSelf: true },
});
const noViewer = profile({
  displayName: '상태 없는 프로필',
  id: 'profile-list-item-no-viewer',
  relativeHandle: '@no-viewer',
  viewerState: null,
});

const storyProfiles = [withBio, following, noBio, self, noViewer];
const storyProfileIds = storyProfiles.map(({ id }) => id);

const ProfileListItemStoriesQuery = graphql`
  query ProfileListItemStoriesQuery($ids: [ID!]!) {
    nodes(ids: $ids) {
      __typename
      ... on Profile {
        id
        ...ProfileListItem_profile @alias(as: "listItem")
      }
    }
  }
`;

function useStoryProfiles() {
  const data = useLazyLoadQuery<ProfileListItemStoriesQueryType>(ProfileListItemStoriesQuery, {
    ids: storyProfileIds,
  });

  return data.nodes.map((node) => {
    if (node?.__typename !== 'Profile' || !node.listItem) {
      throw new Error(
        'ProfileListItemStoriesQuery must return Profile fragments in fixture order.',
      );
    }
    return { id: node.id, listItem: node.listItem };
  });
}

function requireProfile(profiles: ReturnType<typeof useStoryProfiles>, id: string) {
  const result = profiles.find((profileNode) => profileNode.id === id);
  if (!result) {
    throw new Error(`Missing ProfileListItem profile fixture: ${id}.`);
  }
  return result;
}

function ProfileListItemFixture({
  linked = true,
  onPress,
  profileId = withBio.id,
  showBio = true,
}: {
  linked?: boolean;
  onPress?: () => void;
  profileId?: string;
  showBio?: boolean;
}) {
  const profiles = useStoryProfiles();
  const target = requireProfile(profiles, profileId);

  return (
    <SessionProvider>
      <Catalog>
        <ProfileListItem
          linked={linked}
          onPress={onPress}
          profile={target.listItem}
          showBio={showBio}
        />
      </Catalog>
    </SessionProvider>
  );
}

function ProfileListItemCatalog() {
  const profiles = useStoryProfiles();

  return (
    <Catalog>
      <Section title="Bio and relation action">
        <ProfileListItem linked profile={requireProfile(profiles, withBio.id).listItem} />
      </Section>
      <Section title="Following and no bio">
        <ProfileListItem linked profile={requireProfile(profiles, following.id).listItem} />
        <ProfileListItem profile={requireProfile(profiles, noBio.id).listItem} />
      </Section>
      <Section title="Self and unavailable viewer state">
        <ProfileListItem profile={requireProfile(profiles, self.id).listItem} />
        <ProfileListItem profile={requireProfile(profiles, noViewer.id).listItem} />
      </Section>
    </Catalog>
  );
}

const meta = {
  args: { linked: true, onPress: fn(), profileId: withBio.id, showBio: true },
  argTypes: {
    linked: { control: 'boolean' },
    onPress: { action: 'profilePress', control: false, table: { disable: true } },
    profileId: { control: 'select', options: storyProfileIds },
    showBio: { control: 'boolean' },
  },
  component: ProfileListItemFixture,
  excludeStories: ['LayoutContract', 'MobileActionStaysInViewport', 'longBio'],
  parameters: {
    layout: 'padded',
    relay: {
      data: {
        currentSession: {
          id: 'profile-list-item-session',
          selectedProfile: { id: 'profile-viewer' },
        },
        me: { id: 'account-story', name: '스토리 계정' },
        nodes: storyProfiles,
      },
    },
  },
  title: 'KOSMO/Patterns/ProfileListItem',
} satisfies Meta<typeof ProfileListItemFixture>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  parameters: {
    controls: { disable: false, include: ['profileId', 'linked', 'showBio'] },
  },
};

export const RepresentativeStates: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <SessionProvider>
      <ProfileListItemCatalog />
    </SessionProvider>
  ),
};

export const LayoutContract: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoFull' } },
  render: () => (
    <SessionProvider>
      <ProfileListItemCatalog />
    </SessionProvider>
  ),
  play: ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const followButton = canvas.getAllByRole('button', { name: '팔로우' })[0]!;
    expect(canvas.getByText(longBio)).toBeVisible();
    expect(followButton).toBeVisible();
    const withBioAvatar = canvas.getByLabelText('긴 소개 프로필 프로필 이미지');
    expect(withBioAvatar).toBeVisible();
    expect(withBioAvatar.querySelector('img')).toHaveAttribute('src', appleTouchIconUrl);
    expect(canvasElement.querySelector('a[href="/@with-bio"]')).toBeInTheDocument();
    const fallbackAvatar = canvas.getByLabelText('상태 없는 프로필 프로필 이미지');
    expect(fallbackAvatar.querySelector('img')?.getAttribute('src')).toMatch(
      /\/assets\/avatar\/default-avatar\.png$/,
    );
  },
};

export const MobileActionStaysInViewport: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  render: () => (
    <SessionProvider>
      <ProfileListItemCatalog />
    </SessionProvider>
  ),
  play: ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const link = canvas.getAllByRole('link')[0]!;
    const followButton = canvas.getAllByRole('button', { name: '팔로우' })[0]!;
    expect(link.getBoundingClientRect().right).toBeLessThanOrEqual(
      followButton.getBoundingClientRect().left,
    );
    expect(followButton.getBoundingClientRect().right).toBeLessThanOrEqual(
      canvasElement.ownerDocument.defaultView!.innerWidth,
    );
    const bio = canvas.getByText(longBio);
    expect(bio.scrollHeight).toBeGreaterThan(bio.clientHeight);
  },
};
