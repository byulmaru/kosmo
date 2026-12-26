import { expect, userEvent, waitFor, within } from 'storybook/test';
import appleTouchIconUrl from '../../../public/apple-touch-icon.png?url';
import ogDefaultUrl from '../../../public/og-default.png?url';
import baseMeta from './ProfileHero.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  ...baseMeta,
  parameters: { ...baseMeta.parameters, controls: { disable: true } },
  title: 'KOSMO/Patterns/ProfileHero/Tests',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const MobileFollowError: Story = {
  args: { containerWidth: 390 },
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: { relay: { mutationError: '팔로우 실패' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = await canvas.findByRole('button', { name: '팔로우' });
    const surface = canvas.getByTestId('profile-hero-surface');
    await userEvent.click(button);
    const alert = await within(canvasElement.ownerDocument.body).findByRole('alert');
    expect(surface.contains(alert)).toBe(false);
    expect(alert).toHaveTextContent('팔로우 상태를 변경하지 못했습니다.');
    expect(button).toBeEnabled();
  },
};

export const BioPrivacyContract: Story = {
  args: { profileId: 'profile-hero-bio-privacy' },
  play: ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const boundary = canvas.getByTestId('profile-bio-privacy');
    expect(
      canvas
        .getByText('Synthetic bio for Web Replay masking: river comet 47.')
        .closest('.ph-mask.ph-no-capture'),
    ).not.toBeNull();
    expect(
      within(boundary).getByText('Synthetic bio for Web Replay masking: river comet 47.'),
    ).toBeVisible();
    expect(boundary).not.toHaveTextContent('소개 있는 프로필');
    expect(boundary).not.toHaveTextContent('@bio-privacy');
    expect(canvas.getByText('소개 있는 프로필')).toBeVisible();
    expect(canvas.getByText('@bio-privacy')).toBeVisible();
    expect(canvas.getByRole('link', { name: /팔로잉/ })).toBeVisible();
    expect(canvas.getByRole('link', { name: /팔로워/ })).toBeVisible();
    expect(canvas.getByRole('button', { name: '팔로우' })).toBeVisible();
  },
};

const maxLengthTag = '가'.repeat(20);

export const CenterActionsAndCounts: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoFull' } },
  play: ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const moreButton = canvas.getByRole('button', { name: '더보기' });
    const moreRect = moreButton.getBoundingClientRect();
    const followButton = canvas.getByRole('button', { name: '팔로우' });
    const followRect = followButton.getBoundingClientRect();
    expect(moreRect.right).toBeLessThanOrEqual(followRect.left);
    expect(canvas.getByRole('heading', { name: '프로필 히어로' })).toBeVisible();
    expect(canvas.getByRole('link', { name: /팔로잉/ })).toHaveAttribute(
      'href',
      '/@profile-hero/following',
    );
    expect(canvas.getByRole('link', { name: /팔로워/ })).toHaveAttribute(
      'href',
      '/@profile-hero/followers',
    );
  },
};

export const MobileActionsFit: Story = {
  args: { containerWidth: 390, profileId: 'profile-hero-no-bio' },
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  play: ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const moreButton = canvas.getByRole('button', { name: '더보기' });
    const moreRect = moreButton.getBoundingClientRect();
    const followButton = canvas.getByRole('button', { name: '팔로우' });
    const followRect = followButton.getBoundingClientRect();
    expect(moreRect.right).toBeLessThanOrEqual(followRect.left);
    expect(followRect.right).toBeLessThanOrEqual(
      canvas.getByTestId('profile-hero-surface').getBoundingClientRect().right,
    );
    expect(canvas.getByLabelText('소개 없는 히어로 프로필 이미지')).toBeVisible();
    const handle = canvas.getByText('@no-bio');
    const handleRect = handle.getBoundingClientRect();
    const countsRect = canvas.getByRole('link', { name: /팔로잉/ }).getBoundingClientRect();
    expect(countsRect.top).toBeGreaterThanOrEqual(handleRect.bottom);
  },
};

export const MobileEditActionDoesNotOverlapMore: Story = {
  args: { actionKind: 'edit', containerWidth: 390 },
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  play: ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const moreButton = canvas.getByRole('button', { name: '더보기' });
    const editButton = canvas.getByRole('button', { name: '편집' });
    expect(moreButton.getBoundingClientRect().right).toBeLessThanOrEqual(
      editButton.getBoundingClientRect().left,
    );
  },
};

export const LoadingKeepsAction: Story = {
  args: { loading: true, showAction: true },
  globals: { viewport: { isRotated: false, value: 'kosmoFull' } },
  play: ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('button', { name: '팔로우' })).toBeVisible();
    expect(canvas.getByText('프로필을 불러오는 중입니다.')).toBeInTheDocument();
  },
};

export const ImageAndTagsContract: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoFull' } },
  args: { containerWidth: 240, profileId: 'profile-hero-long-tags', showAction: false },
  play: ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('#공예')).toBeInTheDocument();
    expect(canvas.getByText('#사진')).toBeInTheDocument();
    expect(canvas.getByText('#아주긴프로필태그이름입니다')).toBeInTheDocument();
    expect(canvas.getByText(`#${maxLengthTag}`)).toBeInTheDocument();
    const tagList = canvas.getByTestId('profile-tag-list');
    const chips = within(tagList).getAllByTestId('profile-tag-chip');
    expect(chips).toHaveLength(6);
    expect(
      new Set(chips.map((chip) => Math.round(chip.getBoundingClientRect().top))).size,
    ).toBeGreaterThan(1);
    expect(tagList.scrollWidth).toBeLessThanOrEqual(tagList.clientWidth + 1);
    const maxLengthText = within(tagList).getByText(`#${maxLengthTag}`);
    const maxLengthLink = within(tagList).getByRole('link', {
      name: `#${maxLengthTag} 관련 프로필 보기`,
    });
    expect(maxLengthLink.getBoundingClientRect().height).toBeGreaterThanOrEqual(24);
    expect(maxLengthLink.getBoundingClientRect().width).toBeGreaterThanOrEqual(24);
    expect(maxLengthText.scrollWidth).toBeGreaterThan(maxLengthText.clientWidth);
    for (const chip of chips) {
      expect(chip.getBoundingClientRect().right).toBeLessThanOrEqual(
        tagList.getBoundingClientRect().right + 1,
      );
    }
    expect(canvas.getByRole('link', { name: '#공예 관련 프로필 보기' })).toHaveAttribute(
      'href',
      '/hashtags/[hashtagId]/profiles',
    );
  },
};
export const ImagePresentationContract: Story = {
  args: { profileId: 'profile-hero-images' },
  play: ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(
      canvas.getByLabelText('이미지 프로필 프로필 이미지').querySelector('img'),
    ).toHaveAttribute('src', appleTouchIconUrl);
    expect(canvasElement.querySelector(`img[src="${ogDefaultUrl}"]`)).toBeInTheDocument();
  },
};

export const DefaultAvatarContract: Story = {
  args: { profileId: 'profile-hero-no-bio' },
  play: ({ canvasElement }) => {
    const avatar = within(canvasElement).getByLabelText('소개 없는 히어로 프로필 이미지');
    expect(avatar.querySelector('img')?.getAttribute('src')).toMatch(/default-avatar\.png$/);
  },
};
export const MuteContract: Story = {
  args: { profileId: 'profile-hero-muted' },
  play: ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('이 사용자의 게시글은 뮤트되어 있습니다.')).toBeVisible();
    expect(canvas.getByRole('button', { name: '팔로우' })).toBeVisible();
    expect(canvas.getByRole('button', { name: '뮤트 해제' })).toBeVisible();
  },
};

export const MutedLoadingContract: Story = {
  args: { loading: true, profileId: 'profile-hero-muted' },
  play: ({ canvasElement }) => {
    expect(
      within(canvasElement).queryByRole('button', { name: '뮤트 해제' }),
    ).not.toBeInTheDocument();
  },
};

export const MenuMuteContract: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole('button', { name: '더보기' });
    expect(trigger.getBoundingClientRect().height).toBeGreaterThanOrEqual(24);
    expect(trigger.getBoundingClientRect().width).toBeGreaterThanOrEqual(24);
    await userEvent.click(trigger);
    expect(await body.findByRole('menuitem', { name: '프로필 링크 복사' })).toBeVisible();
    expect(body.getByRole('menuitem', { name: '뮤트' })).toBeVisible();
  },
};

export const CompactMenuViewportCollision: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole('button', { name: '더보기' });
    Object.assign(trigger.style, { bottom: '8px', left: '8px', position: 'fixed' });
    await userEvent.click(trigger);
    const menu = await body.findByRole('menu', { name: '더보기' });
    const viewport = canvasElement.ownerDocument.documentElement;

    await waitFor(() => {
      const menuRect = menu.getBoundingClientRect();
      expect(menuRect.left).toBeGreaterThanOrEqual(0);
      expect(menuRect.top).toBeGreaterThanOrEqual(0);
      expect(menuRect.right).toBeLessThanOrEqual(viewport.clientWidth);
      expect(menuRect.bottom).toBeLessThanOrEqual(viewport.clientHeight);
    });

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
