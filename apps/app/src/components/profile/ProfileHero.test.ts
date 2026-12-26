import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, before, describe, it, mock } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { colors, elevations } from '@/theme/tokens';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { ProfileHero as ProfileHeroExport } from './ProfileHero';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type ProfileData = {
  avatar: { id: string; url: string | null } | null;
  bio: string | null;
  displayName: string | null;
  followersCount: number | null;
  followingCount: number | null;
  handle: string;
  header: { id: string; url: string | null } | null;
  relativeHandle: string;
  tags: ReadonlyArray<{ id: string; name: string }> | null;
  viewerState?: {
    blockedBy: boolean;
    isSelf: boolean;
    profileBlock: { id: string; targetProfile: ProfileData } | null;
    profileMute: { id: string } | null;
  } | null;
};

let fragmentData: ProfileData;
const trackEvent = mock.fn();
let renderer: ReactTestRenderer | null = null;
let windowWidth = 1280;
const platform = {
  OS: 'web',
  select: (options: Record<string, number>) => options[platform.OS] ?? options.default,
};

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

mockModule(new URL('../shell/NavigationLink.tsx', import.meta.url), {
  NavigationLink: ({
    children,
    href,
    onExternalNavigate,
    onNavigate,
  }: {
    children: ReturnType<typeof createElement>;
    href: unknown;
    onExternalNavigate?: () => void;
    onNavigate?: () => void;
  }) => createElement('NavigationLink', { href, onExternalNavigate, onNavigate }, children),
});
mockModule('@/config/origin', { getPublicWebOrigin: () => 'https://kosmo.example' });
mockModule('@/analytics/client', {
  trackAnalytics: trackEvent,
});
mockModule(new URL('../../session/SessionProvider.tsx', import.meta.url), {
  useSession: () => ({ accountId: 'account-a' }),
});
mockModule('@/lib/RemoteImage', { Image: 'Image' });
mockModule('react-native', {
  Platform: platform,
  StyleSheet: {
    absoluteFillObject: {},
    create: <T>(styles: T) => styles,
    flatten: (styles: ReadonlyArray<Record<string, unknown>>) => Object.assign({}, ...styles),
  },
  Text: 'Text',
  useWindowDimensions: () => ({ height: 800, width: windowWidth }),
  View: 'View',
});
mockModule('react-relay', {
  graphql: () => 'ProfileHero_profile',
  useFragment: () => fragmentData,
});
mockModule(new URL('../../theme/ThemeProvider.tsx', import.meta.url), {
  useElevation: () => elevations.light,
  useTheme: () => colors.light,
  useThemeMode: () => 'light',
});
mockModule(new URL('../ui/PressableSurface.tsx', import.meta.url), {
  PressableSurface: 'PressableSurface',
});
mockModule(new URL('../ui/StateView.tsx', import.meta.url), {
  Skeleton: (props: object) =>
    createElement('Skeleton', {
      accessibilityElementsHidden: true,
      importantForAccessibility: 'no-hide-descendants',
      ...props,
    }),
});
mockModule(new URL('../post/postClipboard.ts', import.meta.url), {
  setStringAsync: async () => true,
});
mockModule(new URL('../ui/ToastProvider.tsx', import.meta.url), {
  useToast: () => ({ showToast: mock.fn() }),
});

const require = createRequire(import.meta.url);
require.extensions['.png'] = (module, filename) => {
  module.exports = filename;
};
mockModule('lucide-react-native', {
  Ban: 'Ban',
  Link2: 'Link2',
  VolumeOff: 'VolumeOff',
  XIcon: 'XIcon',
});
mockModule(require.resolve('lucide-react-native'), {
  Ban: 'Ban',
  Link2: 'Link2',
  VolumeOff: 'VolumeOff',
  XIcon: 'XIcon',
});
mockModule(new URL('./ProfileBlockAction.tsx', import.meta.url), {
  ProfileBlockAction: 'ProfileBlockAction',
});
mockModule(new URL('./ProfileMuteAction.tsx', import.meta.url), {
  ProfileMuteAction: 'ProfileMuteAction',
});
mockModule(new URL('./ProfileMoreMenu.tsx', import.meta.url), {
  ProfileMoreMenu: 'ProfileMoreMenu',
});

let ProfileHero: typeof ProfileHeroExport;

before(async () => {
  ({ ProfileHero } = await import('./ProfileHero'));
});

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
  trackEvent.mock.resetCalls();
  windowWidth = 1280;
  platform.OS = 'web';
});

const renderProfile = async (data: ProfileData) => {
  fragmentData = data;
  await act(async () => {
    renderer = create(createElement(ProfileHero, { profile: {} as never }));
  });
  assert.ok(renderer);
};

const baseProfile: ProfileData = {
  avatar: null,
  bio: '소개',
  displayName: '코스모',
  followersCount: 2,
  followingCount: 1,
  handle: 'kosmo',
  header: null,
  relativeHandle: '@kosmo',
  tags: [],
  viewerState: { blockedBy: false, isSelf: false, profileBlock: null, profileMute: null },
};

const textContent = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textContent).join('');
const flattenStyle = (style: unknown): Record<string, unknown> =>
  Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

const ringOf = (skeleton: ReactTestInstance) => {
  let ancestor = skeleton.parent;
  while (ancestor && ancestor.props.tone !== 'canvas') {
    ancestor = ancestor.parent;
  }
  assert.ok(ancestor);
  return ancestor;
};

const findCoverStyle = () => {
  const cover = renderer!.root.find(
    (node) =>
      ['View', 'Skeleton'].includes(node.type as string) &&
      flattenStyle(node.props.style).aspectRatio === 3,
  );
  const { aspectRatio, width } = flattenStyle(cover.props.style);
  return { aspectRatio, width };
};

for (const [os, targetHeight, inset] of [
  ['ios', 40, 0],
  ['android', 40, 0],
] as const) {
  it(`${os} action parent keeps the same layout as Web and preserves the visual center`, async () => {
    platform.OS = os;
    fragmentData = baseProfile;
    for (const loading of [false, true]) {
      await act(async () => {
        const element = createElement(ProfileHero, {
          action: createElement('Action'),
          loading,
          profile: {} as never,
        });
        if (renderer) {
          renderer.update(element);
        } else {
          renderer = create(element);
        }
      });
      assert.ok(renderer);
      const actionParent = renderer.root.find(
        (node) => (node.type as unknown) === 'Action',
      ).parent!;
      const actionStyle = Object.assign(
        {},
        ...[(loading ? actionParent : actionParent.parent!).props.style].flat(),
      );
      const contentStyle = Object.assign({}, ...[actionParent.props.style].flat());
      assert.equal(actionStyle.minHeight, targetHeight);
      assert.equal(actionStyle.marginTop + inset, 12);
      assert.equal(contentStyle.justifyContent, 'center');
      assert.ok(actionStyle.marginTop >= 0);
      assert.ok(actionStyle.marginTop + targetHeight <= 64);

      if (loading) {
        const action = renderer.root.find((node) => (node.type as unknown) === 'Action');
        for (let ancestor = action.parent; ancestor; ancestor = ancestor.parent) {
          assert.notEqual(ancestor.props.accessibilityElementsHidden, true);
          assert.notEqual(ancestor.props.importantForAccessibility, 'no-hide-descendants');
          assert.notEqual(ancestor.props['aria-hidden'], true);
          assert.notEqual(ancestor.props['aria-hidden'], 'true');
        }

        const cover = renderer.root.find(
          (node) => (node.type as unknown) === 'Skeleton' && node.props.style?.aspectRatio === 3,
        );
        assert.equal(cover.props.accessibilityElementsHidden, true);
        assert.equal(cover.props.importantForAccessibility, 'no-hide-descendants');

        const skeletons = renderer.root.findAll((node) => (node.type as unknown) === 'Skeleton');
        for (const skeleton of skeletons) {
          let hidden = false;
          for (
            let ancestor: ReactTestInstance | null = skeleton;
            ancestor;
            ancestor = ancestor.parent
          ) {
            if (
              ancestor.props.accessibilityElementsHidden === true &&
              ancestor.props.importantForAccessibility === 'no-hide-descendants'
            ) {
              hidden = true;
              break;
            }
          }
          assert.equal(hidden, true);
        }
      }
    }
  });
}

describe('ProfileHero cover geometry', () => {
  it('data/no-header branch uses the shared 3:1 cover geometry', async () => {
    await renderProfile(baseProfile);

    assert.deepEqual(findCoverStyle(), { aspectRatio: 3, width: '100%' });
  });

  it('loading branch uses the shared 3:1 cover geometry', async () => {
    await act(async () => {
      renderer = create(createElement(ProfileHero, { loading: true }));
    });
    assert.ok(renderer);

    assert.deepEqual(findCoverStyle(), { aspectRatio: 3, width: '100%' });
  });

  it('loading branch uses the shared Skeleton and canvas role', async () => {
    await act(async () => {
      renderer = create(createElement(ProfileHero, { loading: true }));
    });
    assert.ok(renderer);

    const cover = renderer.root.find(
      (node) => (node.type as unknown) === 'Skeleton' && node.props.style?.aspectRatio === 3,
    );
    const avatar = renderer.root.find(
      (node) => (node.type as unknown) === 'Skeleton' && node.props.circular === true,
    );

    assert.equal(cover.props.height, 'auto');
    assert.equal(cover.props.borderRadius, 0);
    assert.equal(ringOf(avatar).props.tone, 'canvas');
  });

  it('center와 mobile에서 Figma Avatar 크기를 사용한다', async () => {
    await renderProfile(baseProfile);

    const centerAvatar = renderer!.root.findByProps({
      accessibilityLabel: '코스모 프로필 이미지',
    });
    assert.equal(centerAvatar.props.style[1].width, 120);

    windowWidth = 390;
    await act(async () => {
      renderer!.update(createElement(ProfileHero, { profile: {} as never }));
    });

    const mobileAvatar = renderer!.root.findByProps({
      accessibilityLabel: '코스모 프로필 이미지',
    });
    assert.equal(mobileAvatar.props.style[1].width, 88);
  });

  it('loading Avatar도 center와 mobile 외곽 크기를 유지한다', async () => {
    const ringSize = (skeleton: ReactTestInstance) =>
      skeleton.props.width + 2 * (ringOf(skeleton).props.padding as number);
    await act(async () => {
      renderer = create(createElement(ProfileHero, { loading: true }));
    });
    assert.ok(renderer);
    assert.equal(
      ringSize(
        renderer.root.find(
          (node) => (node.type as unknown) === 'Skeleton' && node.props.circular === true,
        ),
      ),
      128,
    );

    windowWidth = 390;
    await act(async () => {
      renderer!.update(createElement(ProfileHero, { loading: true }));
    });
    assert.equal(
      ringSize(
        renderer.root.find(
          (node) => (node.type as unknown) === 'Skeleton' && node.props.circular === true,
        ),
      ),
      96,
    );
  });
});

describe('ProfileHero media presentation', () => {
  it('header와 avatar URL을 각각 cover 이미지로 렌더한다', async () => {
    await renderProfile({
      ...baseProfile,
      avatar: { id: 'media-avatar', url: 'https://media.example/avatar.webp' },
      header: { id: 'media-header', url: 'https://media.example/header.webp' },
    });

    const images = renderer!.root.findAll((node) => (node.type as unknown) === 'Image');
    assert.deepEqual(
      images.map((node) => node.props.source),
      [{ uri: 'https://media.example/header.webp' }, { uri: 'https://media.example/avatar.webp' }],
    );
    assert.ok(images.every((node) => node.props.contentFit === 'cover'));
  });

  it('URL이 없으면 승인된 기본 아바타 asset을 렌더한다', async () => {
    await renderProfile(baseProfile);

    const images = renderer!.root.findAll((node) => (node.type as unknown) === 'Image');
    assert.equal(images.length, 1);
    assert.match(String((images[0]!.props.source as { uri?: string }).uri), /default-avatar\.png$/);
  });
});

describe('ProfileHero 관리 메뉴 조립', () => {
  it('blockedBy는 Profile viewerState에서 읽어 관계 관리 action을 숨긴다', async () => {
    fragmentData = {
      ...baseProfile,
      viewerState: { ...baseProfile.viewerState!, blockedBy: true },
    };
    await act(async () => {
      renderer = create(
        createElement(ProfileHero, {
          moreItems: [{ key: 'report', label: '신고하기', onSelect: () => undefined }],
          profile: {} as never,
        }),
      );
    });
    assert.ok(renderer);

    assert.equal(
      renderer.root.findAll((node) => (node.type as unknown) === 'ProfileBlockAction').length,
      0,
    );
    assert.equal(
      renderer.root.findAll((node) => (node.type as unknown) === 'ProfileMuteAction').length,
      0,
    );
  });

  it('뮤트·차단·신고 action을 한 메뉴에 합성하고 포커스 연결을 유지한다', async () => {
    fragmentData = baseProfile;
    await act(async () => {
      renderer = create(
        createElement(ProfileHero, {
          moreItems: [{ key: 'report', label: '신고하기', onSelect: () => undefined }],
          profile: {} as never,
        }),
      );
    });
    assert.ok(renderer);

    const muteAction = renderer.root.find((node) => (node.type as unknown) === 'ProfileMuteAction');
    const blockAction = muteAction.props.renderMenuItem({
      disabled: false,
      focusTriggerRef: { current: () => undefined },
      item: { key: 'mute' },
    });
    assert.equal(blockAction.type, 'ProfileBlockAction');
    const actionMenu = blockAction.props.renderMenuItem({
      disabled: false,
      focusTriggerRef: { current: () => undefined },
      item: { key: 'block' },
    });
    assert.deepEqual(
      actionMenu.props.items.map((item: { key: string }) => item.key),
      ['copy-profile-link', 'mute', 'block', 'report'],
    );
  });

  it('프로필 링크 복사가 성공하면 link_copied를 기록한다', async () => {
    fragmentData = baseProfile;
    await act(async () => {
      renderer = create(createElement(ProfileHero, { profile: {} as never }));
    });
    assert.ok(renderer);
    const muteAction = renderer.root.find((node) => (node.type as unknown) === 'ProfileMuteAction');
    const blockAction = muteAction.props.renderMenuItem({
      disabled: false,
      focusTriggerRef: { current: () => undefined },
      item: { key: 'mute' },
    });
    const actionMenu = blockAction.props.renderMenuItem({
      disabled: false,
      focusTriggerRef: { current: () => undefined },
      item: { key: 'block' },
    });
    const copy = actionMenu.props.items.find(
      (item: { key: string }) => item.key === 'copy-profile-link',
    );

    await act(async () => copy.onSelect());

    assert.deepEqual(trackEvent.mock.calls[0]?.arguments, ['link_copied', { target: 'profile' }]);
  });

  it('차단 해제와 신고 항목을 별도 더보기 없이 같은 메뉴에 표시한다', async () => {
    fragmentData = {
      ...baseProfile,
      viewerState: {
        blockedBy: true,
        isSelf: false,
        profileBlock: { id: 'block-a', targetProfile: baseProfile },
        profileMute: null,
      },
    };
    const onUnblock = mock.fn();
    const onReport = mock.fn();
    await act(async () => {
      renderer = create(
        createElement(ProfileHero, {
          moreItems: [{ key: 'report', label: '신고하기', onSelect: onReport }],
          profile: {} as never,
        }),
      );
    });
    assert.ok(renderer);

    assert.equal(
      renderer.root.findAll((node) => (node.type as unknown) === 'ProfileMoreMenu').length,
      0,
    );
    const action = renderer.root.find((node) => (node.type as unknown) === 'ProfileBlockAction');
    const menu = action.props.renderMenuItem({
      disabled: false,
      focusTriggerRef: { current: () => undefined },
      item: { key: 'unblock', onSelect: onUnblock },
    });
    assert.deepEqual(
      menu.props.items.map((item: { key: string }) => item.key),
      ['copy-profile-link', 'unblock', 'report'],
    );
    menu.props.items[1].onSelect();
    assert.equal(onUnblock.mock.callCount(), 1);
    menu.props.items[2].onSelect();
    assert.equal(onReport.mock.callCount(), 1);
  });
});

describe('ProfileHero Profile Tag presentation', () => {
  const profileWithTags: ProfileData = {
    ...baseProfile,
    tags: [
      { id: 'hashtag-fediverse', name: 'Fediverse' },
      { id: 'hashtag-development', name: '개발' },
    ],
  };

  it('빈 Profile Tag 목록은 섹션을 렌더하지 않는다', async () => {
    await renderProfile(baseProfile);

    assert.equal(renderer!.root.findAllByProps({ testID: 'profile-tag-list' }).length, 0);
  });

  for (const [os, targetSize] of [
    ['ios', 32],
    ['android', 32],
  ] as const) {
    it(`${os} Profile Tag links expose the same target size as Web`, async () => {
      platform.OS = os;
      await renderProfile(profileWithTags);

      const tagList = renderer!.root.findByProps({ testID: 'profile-tag-list' });
      assert.deepEqual(
        tagList
          .findAll((node) => (node.type as unknown) === 'PressableSurface')
          .map((node) => ({
            role: node.props.accessibilityRole,
            minHeight: flattenStyle(node.props.style).minHeight,
            minWidth: flattenStyle(node.props.style).minWidth,
          })),
        [
          { role: 'link', minHeight: targetSize, minWidth: targetSize },
          { role: 'link', minHeight: targetSize, minWidth: targetSize },
        ],
      );
    });
  }

  it('Profile Tag를 bio 다음과 통계 전에 exact Hashtag link로 표시한다', async () => {
    await renderProfile(profileWithTags);

    const tagList = renderer!.root.findByProps({ testID: 'profile-tag-list' });
    assert.equal(flattenStyle(tagList.props.style).flexDirection, 'row');
    assert.equal(flattenStyle(tagList.props.style).flexWrap, 'wrap');
    const links = tagList.findAll((node) => (node.type as unknown) === 'NavigationLink');
    const targets = tagList.findAll((node) => (node.type as unknown) === 'PressableSurface');
    assert.deepEqual(
      links.map((node) => node.props.href),
      [
        {
          params: { hashtagId: 'hashtag-fediverse' },
          pathname: '/hashtags/[hashtagId]/profiles',
        },
        {
          params: { hashtagId: 'hashtag-development' },
          pathname: '/hashtags/[hashtagId]/profiles',
        },
      ],
    );
    links[0]?.props.onNavigate?.();
    assert.deepEqual(trackEvent.mock.calls[0]?.arguments, [
      'profile_hashtag_clicked',
      { hashtag_id: 'hashtag-fediverse' },
    ]);
    links[0]?.props.onExternalNavigate?.();
    assert.deepEqual(trackEvent.mock.calls[1]?.arguments, [
      'profile_hashtag_clicked',
      { hashtag_id: 'hashtag-fediverse' },
    ]);
    assert.deepEqual(
      targets.map((node) => ({
        label: node.props.accessibilityLabel,
        role: node.props.accessibilityRole,
        target: {
          height: flattenStyle(node.props.style).minHeight,
          width: flattenStyle(node.props.style).minWidth,
        },
      })),
      [
        {
          label: '#Fediverse 관련 프로필 보기',
          role: 'link',
          target: { height: 32, width: 32 },
        },
        {
          label: '#개발 관련 프로필 보기',
          role: 'link',
          target: { height: 32, width: 32 },
        },
      ],
    );
    const text = renderer!.root
      .findAll((node) => (node.type as unknown) === 'Text')
      .map(textContent);
    const bioIndex = text.indexOf('소개');
    const fediverseIndex = text.indexOf('#Fediverse');
    const developmentIndex = text.indexOf('#개발');
    const followingIndex = text.indexOf('팔로잉');
    assert.ok(bioIndex < fediverseIndex);
    assert.ok(bioIndex < developmentIndex);
    assert.ok(fediverseIndex < followingIndex);
    assert.ok(developmentIndex < followingIndex);
  });
});
