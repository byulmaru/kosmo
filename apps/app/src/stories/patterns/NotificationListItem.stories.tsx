import { useState } from 'react';
import { View } from 'react-native';
import { graphql, useLazyLoadQuery } from 'react-relay';
import { expect, fireEvent, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import { MentionNotificationPost } from '@/components/notification/MentionNotificationPost';
import { ReactionNotificationListItem } from '@/components/notification/NotificationListItem';
import { NotificationListItemView } from '@/components/notification/NotificationListItemView';
import { PostEditedNotificationPost } from '@/components/notification/PostEditedNotificationPost';
import { QuoteNotificationPost } from '@/components/notification/QuoteNotificationPost';
import { ReplyNotificationPost } from '@/components/notification/ReplyNotificationPost';
import { PostActionAuthenticationProvider } from '@/components/post/PostActionAuthentication';
import { PostComposerCoordinatorProvider } from '@/components/post/PostComposerCoordinator';
import { PostMediaViewerHostProvider } from '@/components/post/PostMediaViewerHost';
import { SessionProvider } from '@/session/SessionProvider';
import { getCopiedStrings, resetClipboardMock } from '../../../.storybook/mocks/postClipboard';
import { post, profile } from '../fixtures';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement } from 'react';
import type { NotificationListItemViewProps } from '@/components/notification/NotificationListItemView';
import type { NotificationListItemNullableReactionQuery as NullableReactionQuery } from './__generated__/NotificationListItemNullableReactionQuery.graphql';
import type { NotificationListItemStoriesQuery as Query } from './__generated__/NotificationListItemStoriesQuery.graphql';

const thumbnail = {
  aiProhibitFilterApplied: true,
  id: 'notification-thumbnail',
  altText: '보라색 하늘',
  url:
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#8b7dea"/></svg>',
    ),
};
const author = profile({
  id: 'notification-reply-author',
  displayName: '별빛여행자',
  handle: 'starlight',
  relativeHandle: '@starlight',
});
const reactionProfileActors = [
  { id: 'reaction-actor-one', name: '반응자 하나', profileHref: '/@reaction-one' },
  { id: 'reaction-actor-two', name: '반응자 둘', profileHref: '/@reaction-two' },
  { id: 'reaction-actor-three', name: '반응자 셋', profileHref: '/@reaction-three' },
  { id: 'reaction-actor-four', name: '반응자 넷', profileHref: '/@reaction-four' },
] as const;
const replyPost = {
  ...post({
    id: 'notification-reply-post',
    profile: author,
    bodyText: '코스모에서 함께 나누고 싶은 오늘의 이야기입니다.',
  }),
  replyCount: 12,
  repostCount: 3,
  viewerReactions: [],
  replyParent: post({
    id: 'notification-parent',
    profile: profile({ id: 'notification-parent-author', displayName: '원글 작성자' }),
  }),
};

export type NotificationStoryArgs = {
  kind: Exclude<NotificationListItemViewProps['kind'], 'mention' | 'quote'>;
  name: string;
  grouped: boolean;
  otherActorCount: number;
  timestamp: string;
  unread: boolean;
  pending: boolean;
  disabled: boolean;
  bodyText: string;
  contentWarning: string;
  hasMedia: boolean;
  sensitiveMedia: boolean;
  unavailable: boolean;
  containerWidth: 'auto' | number;
  onNavigate: ReturnType<typeof fn>;
  notification?: PlaygroundNotification;
};

type SerializableNotification<T = NotificationListItemViewProps> = T extends unknown
  ? T extends { children: ReactElement }
    ? never
    : Omit<T, 'onNavigate'>
  : never;
type PlaygroundNotification = SerializableNotification;
type Args = NotificationStoryArgs;

const defaultPlaygroundActor = {
  id: 'notification-actor',
  name: '별빛 여행자',
  profileHref: '/@notification-actor',
};
const defaultPlaygroundNotification: Omit<
  Extract<NotificationListItemViewProps, { kind: 'follow' | 'followRequest' }>,
  'onNavigate'
> = {
  actors: [defaultPlaygroundActor],
  href: '/@kosmo',
  kind: 'follow',
  timestamp: '5분 전',
  unread: false,
};

type PostNotificationKind = 'mention' | 'postEdited' | 'quote' | 'reply';

function PostNotificationStory({
  kind,
  onActivate,
  unread = false,
}: {
  kind: PostNotificationKind;
  onActivate?: ReturnType<typeof fn>;
  unread?: boolean;
}) {
  const data = useLazyLoadQuery<Query>(
    graphql`
      query NotificationListItemStoriesQuery {
        node(id: "notification-reply-post") {
          ... on Post {
            ...ReplyNotificationPost_post @alias(as: "post")
            ...MentionNotificationPost_post @alias(as: "mention")
            ...QuoteNotificationPost_post @alias(as: "quote")
            ...PostEditedNotificationPost_post @alias(as: "postEdited")
          }
        }
        composer: node(id: "notification-viewer") {
          ... on Profile {
            ...ReplyComposerSurface_profile @alias(as: "replyProfile")
          }
        }
      }
    `,
    {},
  );
  if (!data.node?.post || !data.node.mention || !data.node.quote || !data.node.postEdited) {
    throw new Error('Reply story Post fixture is missing.');
  }
  const notificationPost =
    kind === 'reply' ? (
      <ReplyNotificationPost onActivate={onActivate} post={data.node.post} />
    ) : kind === 'mention' ? (
      <MentionNotificationPost onActivate={onActivate} post={data.node.mention} />
    ) : kind === 'postEdited' ? (
      <PostEditedNotificationPost onActivate={onActivate} post={data.node.postEdited} />
    ) : (
      <QuoteNotificationPost onActivate={onActivate} post={data.node.quote} />
    );
  return (
    <SessionProvider>
      <PostActionAuthenticationProvider>
        <PostComposerCoordinatorProvider owner="list" profile={data.composer?.replyProfile ?? null}>
          <PostMediaViewerHostProvider>
            <NotificationListItemView kind={kind} unread={unread}>
              {notificationPost}
            </NotificationListItemView>
          </PostMediaViewerHostProvider>
        </PostComposerCoordinatorProvider>
      </PostActionAuthenticationProvider>
    </SessionProvider>
  );
}

function NullableReaction() {
  const data = useLazyLoadQuery<NullableReactionQuery>(
    graphql`
      query NotificationListItemNullableReactionQuery {
        node(id: "notification-reaction-null") {
          ... on ReactionNotification {
            ...ReactionNotificationListItem_notification @alias(as: "reaction")
          }
        }
      }
    `,
    {},
  );
  if (!data.node?.reaction) {
    throw new Error('Nullable Reaction fixture is missing.');
  }
  return <ReactionNotificationListItem notification={data.node.reaction} />;
}

export function NotificationExample(args: Args) {
  if (args.notification) {
    if ('sourceUnavailable' in args.notification) {
      return <NotificationListItemView {...args.notification} />;
    }
    return <NotificationListItemView {...args.notification} onNavigate={args.onNavigate} />;
  }

  const actor = {
    id: 'notification-actor',
    name: args.name,
    profileHref: '/@notification-actor' as const,
  };
  const shared = {
    disabled: args.disabled,
    onNavigate: args.onNavigate,
    pending: args.pending,
    timestamp: args.timestamp,
    unread: args.unread,
  };
  if (args.kind === 'reply') {
    return <PostNotificationStory kind="reply" onActivate={args.onNavigate} unread={args.unread} />;
  }
  if (args.kind === 'postEdited') {
    return (
      <PostNotificationStory kind="postEdited" onActivate={args.onNavigate} unread={args.unread} />
    );
  }
  if (args.kind === 'operational') {
    return (
      <NotificationListItemView
        body={args.bodyText || null}
        href={{ href: '/notifications', kind: 'internal' }}
        kind="operational"
        onNavigate={args.onNavigate}
        timestamp={args.timestamp}
        title={args.name}
        unread={args.unread}
      />
    );
  }
  const actors = args.grouped
    ? ([
        actor,
        { id: 'actor-2', name: '은하 관측자', profileHref: '/@actor-two' },
        { id: 'actor-3', name: '우주 여행자', profileHref: '/@actor-three' },
      ] as const)
    : ([actor] as const);
  const summary = {
    actors,
    totalActorCount: args.grouped ? Math.max(3, (args.otherActorCount ?? 3) + 1) : 1,
  };
  if (args.kind === 'follow' || args.kind === 'followRequest') {
    return (
      <NotificationListItemView
        {...shared}
        {...summary}
        href={args.kind === 'follow' ? '/@kosmo' : '/follow-requests'}
        kind={args.kind}
      />
    );
  }
  return (
    <NotificationListItemView
      {...shared}
      {...summary}
      href="/@kosmo/notification-related-post"
      kind={args.kind}
      preview={
        args.unavailable
          ? null
          : {
              bodyText: args.bodyText,
              contentWarning: args.contentWarning || null,
              media: args.hasMedia ? [thumbnail] : [],
              sensitiveMedia: args.sensitiveMedia,
            }
      }
    />
  );
}

// 종류 아이콘 아래 빈 줄 영역을 실제 hit test로 눌러 행 전체가 눌림 대상인지 확인한다.
function clickEmptyAreaBelowIcon(icon: HTMLElement, row: HTMLElement) {
  // 뷰포트 밖 좌표는 elementFromPoint가 null을 돌려주므로 행의 아랫부분이 보이게 먼저 스크롤한다.
  row.scrollIntoView({ block: 'end' });
  const iconBounds = icon.getBoundingClientRect();
  const rowBounds = row.getBoundingClientRect();
  const clientX = iconBounds.left + iconBounds.width / 2;
  const clientY = rowBounds.bottom - 1;
  const hitTarget = row.ownerDocument.elementFromPoint(clientX, clientY);

  expect(clientY).toBeGreaterThan(iconBounds.bottom);
  expect(hitTarget).not.toBeNull();
  expect(row.contains(hitTarget)).toBe(true);
  expect(hitTarget?.closest('a')).toBeNull();
  fireEvent.click(hitTarget!, { clientX, clientY });
}

const meta = {
  component: NotificationExample,
  title: 'KOSMO/Patterns/Notification List Item',
  args: {
    kind: 'follow',
    name: '별빛 여행자',
    grouped: false,
    otherActorCount: 3,
    timestamp: '5분 전',
    unread: false,
    pending: false,
    disabled: false,
    bodyText: '새 디자인 시스템을 적용한 게시글의 한 줄 미리보기입니다.',
    contentWarning: '',
    hasMedia: false,
    sensitiveMedia: false,
    unavailable: false,
    containerWidth: 600,
    onNavigate: fn(),
  },
  argTypes: {
    onNavigate: { action: 'navigate', control: false },
    kind: {
      control: 'select',
      options: [
        'follow',
        'followRequest',
        'reaction',
        'repost',
        'reply',
        'postEdited',
        'operational',
      ],
    },
    name: { control: 'text', if: { arg: 'kind', neq: 'reply' } },
    timestamp: { control: 'text', if: { arg: 'kind', neq: 'reply' } },
    grouped: { control: 'boolean', if: { arg: 'kind', neq: 'reply' } },
    otherActorCount: { control: { type: 'number', min: 2, step: 1 }, if: { arg: 'grouped' } },
    unread: { control: 'boolean' },
    pending: { control: 'boolean', if: { arg: 'kind', neq: 'reply' } },
    disabled: { control: 'boolean', if: { arg: 'kind', neq: 'reply' } },
    bodyText: { control: 'text' },
    contentWarning: { control: 'text' },
    hasMedia: { control: 'boolean' },
    sensitiveMedia: { control: 'boolean' },
    unavailable: { control: 'boolean' },
    containerWidth: { control: 'select', options: [320, 390, 600, 720, 'auto'] },
  },
  decorators: [
    (Story, context) => (
      <View
        style={{
          width: context.args.containerWidth === 'auto' ? '100%' : context.args.containerWidth,
          maxWidth: '100%',
        }}
      >
        <Story />
      </View>
    ),
  ],
  excludeStories: [
    'NotificationExample',
    'ActivationContract',
    'PendingContract',
    'CompositionContract',
    'ProtectionContract',
    'ReplyLayoutContract',
    'ReplyQuoteContract',
    'ReplyActionsContract',
    'ReplyRowActivationContract',
    'ReactionRepostProfileTargetsContract',
    'OperationalActivationContract',
    'PostNotificationRowActivationContract',
  ],
  parameters: {
    controls: { disable: true },
    layout: 'fullscreen',
    relay: {
      operationResponses: {
        NotificationListItemStoriesQuery: {
          data: { node: replyPost, composer: profile({ id: 'notification-viewer' }) },
        },
        SessionProviderQuery: {
          data: {
            currentSession: {
              id: 'notification-session',
              selectedProfile: { id: 'notification-viewer' },
            },
            me: { id: 'notification-account', name: 'Story' },
          },
        },
      },
    },
  },
  render: (args) => <NotificationExample {...args} />,
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  args: { notification: defaultPlaygroundNotification },
  parameters: {
    controls: {
      disable: false,
      include: ['notification', 'containerWidth'],
    },
  },
};

export const GroupedKinds: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <View>
      {(['follow', 'followRequest', 'reaction', 'repost'] as const).map((kind) => (
        <NotificationExample
          key={kind}
          {...args}
          grouped
          kind={kind}
          hasMedia={kind === 'repost'}
        />
      ))}
    </View>
  ),
};

export const Reply: Story = { args: { kind: 'reply' } };

export const PostEdited: Story = {
  args: { kind: 'postEdited', unread: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('notification-reason')).toHaveTextContent(
      '게시글을 수정했습니다',
    );
    await expect(canvas.getByTestId('notification-post-author')).toHaveAttribute('role', 'link');
    await expect(canvas.queryByRole('link', { name: '수정 알림 게시글로 이동' })).toBeNull();
  },
};

export const Operational: Story = {
  args: {
    kind: 'operational',
    name: '서비스 점검 안내',
    bodyText: '안정적인 서비스 제공을 위해 점검을 진행합니다.',
    unread: true,
  },
};

export const ReplyLongName: Story = {
  args: { kind: 'reply', containerWidth: 320, unread: true },
  parameters: {
    relay: {
      operationResponses: {
        NotificationListItemStoriesQuery: {
          data: {
            node: {
              ...replyPost,
              profile: { ...author, displayName: '아주 긴 이름으로 우주를 여행하는 별빛 여행자' },
            },
            composer: profile({ id: 'notification-viewer' }),
          },
        },
      },
    },
  },
};

export const LongContent: Story = {
  args: {
    kind: 'reaction',
    grouped: true,
    name: '아주 긴 표시 이름을 사용하는 머나먼 은하의 여행자',
    timestamp: '2026년 9월 7일',
    bodyText: '긴 첫 번째 줄입니다. '.repeat(20) + '\n두 번째 줄입니다.',
    hasMedia: true,
    containerWidth: 320,
  },
};

export const ProtectedContent: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <View>
      <NotificationExample
        {...args}
        kind="reaction"
        hasMedia
        contentWarning="내용 확인에 주의가 필요합니다"
      />
      <NotificationExample {...args} kind="repost" hasMedia sensitiveMedia />
      <NotificationExample {...args} kind="reaction" unavailable />
    </View>
  ),
};

export const NullableReactionPost: Story = {
  parameters: {
    controls: { disable: true },
    relay: {
      operationResponses: {
        NotificationListItemNullableReactionQuery: {
          data: {
            node: {
              __typename: 'ReactionNotification',
              id: 'notification-reaction-null',
              createdAt: '2026-09-18T00:00:00.000Z',
              readAt: null,
              profile: {
                id: 'notification-reaction-author',
                displayName: '게시글 반응자',
                handle: 'reaction-author',
                relativeHandle: '@reaction-author',
                avatar: null,
              },
              post: null,
            },
          },
        },
      },
    },
  },
  render: () => <NullableReaction />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const fallback = canvas.getByTestId('notification-source-unavailable-reaction');
    await expect(fallback).toBeVisible();
    await expect(fallback.querySelector('a, button, [role="link"], [role="button"]')).toBeNull();
  },
};

export const ReadAndUnavailableStates: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <View>
      <NotificationExample {...args} unread={false} name="읽은 알림" />
      <NotificationExample {...args} unread />
      <NotificationExample {...args} pending name="이동 처리 중" />
      <NotificationExample {...args} disabled name="더 이상 접근할 수 없는 알림" />
    </View>
  ),
};

export const ActivationContract: Story = {
  args: { kind: 'followRequest' },
  parameters: { controls: { disable: true } },
  play: async ({ args, canvasElement }) => {
    args.onNavigate.mockClear();
    const canvas = within(canvasElement);
    const link = canvas.getByRole('link', { name: /팔로우 요청 관리 화면으로 이동/ });
    await expect(link).toHaveAttribute('href', '/follow-requests');
    await expect(canvas.queryByRole('button', { name: /수락/ })).not.toBeInTheDocument();
    await userEvent.tab();
    await expect(link).toHaveFocus();
    await expect(link).toHaveStyle({ outlineWidth: '2px' });
    await userEvent.keyboard('{Enter}');
    await expect(args.onNavigate).toHaveBeenCalledOnce();
  },
};

export const ReactionRepostProfileTargetsContract: Story = {
  args: { kind: 'reaction' },
  parameters: { controls: { disable: true } },
  render: (args) => (
    <View>
      {(['reaction', 'repost'] as const).map((kind) => (
        <View key={kind} testID={`${kind}-profile-targets`}>
          <NotificationListItemView
            actors={reactionProfileActors}
            href="/@notification-post-author/notification-post"
            kind={kind}
            onNavigate={args.onNavigate}
            preview={{
              bodyText: '프로필과 분리된 대상 게시글 내용입니다.',
              contentWarning: null,
              media: [thumbnail],
              sensitiveMedia: false,
            }}
            timestamp="5분 전"
          />
        </View>
      ))}
    </View>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const displayedActorNames = ['반응자 하나', '반응자 둘', '반응자 셋'];

    for (const kind of ['reaction', 'repost'] as const) {
      const group = within(canvas.getByTestId(`${kind}-profile-targets`));
      const profileLinks = displayedActorNames.map((name) =>
        group.getByRole('link', { name: `${name} 프로필로 이동` }),
      );
      const bounds = profileLinks.map((link) => link.getBoundingClientRect());

      expect(group.queryByRole('link', { name: '반응자 넷 프로필로 이동' })).toBeNull();
      for (const [index, link] of profileLinks.entries()) {
        await expect(link).toHaveAttribute('href', reactionProfileActors[index]!.profileHref);
        expect(bounds[index]!.width).toBe(28);
        expect(bounds[index]!.height).toBe(28);
        expect(bounds[index]!.width).toBeGreaterThanOrEqual(24);
        if (index > 0) {
          expect(bounds[index - 1]!.right).toBeLessThanOrEqual(bounds[index]!.left);
        }
      }

      const row = group.getByTestId('notification-row-target');
      const kindIcon = group.getByTestId(`${kind}-notification-kind`);
      const rowBounds = row.getBoundingClientRect();
      const iconBounds = kindIcon.getBoundingClientRect();
      expect(iconBounds.width).toBe(48);
      expect(iconBounds.height).toBe(48);
      expect(rowBounds.height).toBeGreaterThan(iconBounds.height);
      // 행 자체는 포인터 전용이라 포커스 정지점이나 접근성 요소가 아니다.
      expect(row).not.toHaveAttribute('href');
      expect(row).not.toHaveAttribute('role');
      expect(row).toHaveAttribute('tabindex', '-1');
      expect(group.getAllByRole('link')).toHaveLength(6);
      const postTargets = [
        group.getByTestId('notification-post-time-target'),
        group.getByTestId('notification-post-summary-target'),
        group.getByTestId('notification-post-preview-target'),
      ];
      for (const postTarget of postTargets) {
        const bounds = postTarget.getBoundingClientRect();
        expect(bounds.width).toBeGreaterThanOrEqual(24);
        expect(bounds.height).toBeGreaterThanOrEqual(24);
        await expect(postTarget).toHaveAttribute(
          'href',
          '/@notification-post-author/notification-post',
        );
        await expect(postTarget).toHaveAccessibleName(/학습방지 필터 적용됨/);
      }
      args.onNavigate.mockClear();
      await userEvent.click(profileLinks[0]!);
      await expect(args.onNavigate).toHaveBeenCalledOnce();
      args.onNavigate.mockClear();
      clickEmptyAreaBelowIcon(kindIcon, row);
      await expect(args.onNavigate).toHaveBeenCalledOnce();
      args.onNavigate.mockClear();
      await userEvent.click(kindIcon);
      await expect(args.onNavigate).toHaveBeenCalledOnce();
      for (const postTarget of postTargets) {
        args.onNavigate.mockClear();
        await userEvent.click(postTarget);
        await expect(args.onNavigate).toHaveBeenCalledOnce();
      }
    }
  },
};

export const ReactionRepostKeyboardContract: Story = {
  ...ReactionRepostProfileTargetsContract,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    for (const kind of ['reaction', 'repost'] as const) {
      const group = within(canvas.getByTestId(`${kind}-profile-targets`));
      const targets = [
        ...reactionProfileActors
          .slice(0, 3)
          .map((actor) => group.getByRole('link', { name: `${actor.name} 프로필로 이동` })),
        group.getByTestId('notification-post-time-target'),
        group.getByTestId('notification-post-summary-target'),
        group.getByTestId('notification-post-preview-target'),
      ];
      const row = group.getByTestId('notification-row-target');
      for (const target of targets) {
        args.onNavigate.mockClear();
        await userEvent.tab();
        // Tab 순서에 행이나 종류 아이콘 줄이 끼지 않는다.
        await expect(row).not.toHaveFocus();
        await expect(target).toHaveFocus();
        await expect(target).toHaveStyle({ outlineWidth: '2px', outlineStyle: 'solid' });
        await userEvent.keyboard('{Enter}');
        await expect(args.onNavigate).toHaveBeenCalledOnce();
      }
    }
  },
};

export const GroupedNotificationsBlockedContract: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <View>
      {(['follow', 'followRequest', 'reaction', 'repost'] as const).map((kind) =>
        (['pending', 'disabled'] as const).map((state) => (
          <View key={`${kind}-${state}`} testID={`${kind}-${state}`}>
            <NotificationExample
              {...args}
              disabled={state === 'disabled'}
              grouped
              kind={kind}
              pending={state === 'pending'}
            />
          </View>
        )),
      )}
    </View>
  ),
  play: async ({ args, canvasElement }) => {
    args.onNavigate.mockClear();
    const canvas = within(canvasElement);
    for (const kind of ['follow', 'followRequest', 'reaction', 'repost'] as const) {
      for (const state of ['pending', 'disabled'] as const) {
        const group = within(canvas.getByTestId(`${kind}-${state}`));
        const targets = group.getAllByRole('link');
        await expect(targets).toHaveLength(kind === 'reaction' || kind === 'repost' ? 6 : 1);
        for (const target of targets) {
          await expect(target).not.toHaveAttribute('href');
          await expect(target).toHaveAttribute('aria-disabled', 'true');
          await expect(target).toHaveAttribute('aria-busy', String(state === 'pending'));
          await expect(target).toHaveStyle({ opacity: '0.6', pointerEvents: 'none' });
          fireEvent.click(target);
          target.focus();
          await userEvent.keyboard('{Enter}');
          await expect(args.onNavigate).not.toHaveBeenCalled();
        }
      }
    }
  },
};

export const OperationalActivationContract: Story = {
  args: {
    kind: 'operational',
    name: '서비스 점검 안내',
    bodyText: '안정적인 서비스 제공을 위해 점검을 진행합니다.',
    unread: true,
  },
  parameters: { controls: { disable: true } },
  render: (args) => (
    <View>
      <NotificationListItemView
        body="내부 서비스 공지 본문"
        href={{ href: '/notifications?source=operational', kind: 'internal' }}
        kind="operational"
        onNavigate={args.onNavigate}
        timestamp="5분 전"
        title="내부 서비스 공지"
        unread
      />
      <NotificationListItemView
        body="외부 서비스 공지 본문"
        href={{ href: 'https://status.example.com/notices/42', kind: 'external' }}
        kind="operational"
        onNavigate={args.onNavigate}
        timestamp="1시간 전"
        title="외부 서비스 공지"
        unread
      />
    </View>
  ),
  play: async ({ args, canvasElement }) => {
    args.onNavigate.mockClear();
    const canvas = within(canvasElement);
    const internalLink = canvas.getByRole('link', {
      name: /내부 서비스 공지.*내부 서비스 공지 본문.*읽지 않은 알림.*알림 열기/,
    });
    const externalLink = canvas.getByRole('link', {
      name: /외부 서비스 공지.*외부 서비스 공지 본문.*읽지 않은 알림.*알림 열기/,
    });
    await expect(internalLink).toHaveAttribute('href', '/notifications?source=operational');
    await expect(externalLink).toHaveAttribute('href', 'https://status.example.com/notices/42');
    await userEvent.tab();
    await expect(internalLink).toHaveFocus();
    await expect(internalLink).toHaveStyle({ outlineWidth: '2px' });
    await userEvent.keyboard('{Enter}');
    await expect(args.onNavigate).toHaveBeenCalledOnce();
    await userEvent.click(externalLink);
    await expect(args.onNavigate).toHaveBeenCalledTimes(2);
  },
};

function PendingExample(args: Args) {
  const [pending, setPending] = useState(false);
  return (
    <NotificationListItemView
      actors={[{ id: 'pending-actor', name: args.name }]}
      href="/@kosmo"
      kind="follow"
      onNavigate={() => {
        args.onNavigate();
        setPending(true);
      }}
      pending={pending}
      timestamp={args.timestamp}
    />
  );
}

export const PendingContract: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => <PendingExample {...args} />,
  play: async ({ args, canvasElement }) => {
    args.onNavigate.mockClear();
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('link'));
    const pending = canvas.getByRole('link');
    await expect(pending).toHaveAttribute('aria-busy', 'true');
    await expect(pending).toHaveAttribute('aria-disabled', 'true');
    await expect(pending).not.toHaveAttribute('href');
    await expect(pending).toHaveStyle({ pointerEvents: 'none' });
    fireEvent.click(pending);
    await expect(args.onNavigate).toHaveBeenCalledOnce();
  },
};

export const CompositionContract: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <View>
      <View testID="reaction-notification">
        <NotificationExample {...args} kind="reaction" grouped hasMedia unread />
      </View>
      <View testID="reply-notification">
        <NotificationExample {...args} kind="reply" unread />
      </View>
    </View>
  ),
  play: async ({ args, canvasElement }) => {
    args.onNavigate.mockClear();
    const canvas = within(canvasElement);
    const reaction = within(canvas.getByTestId('reaction-notification'));
    const surface = reaction.getByTestId('notification-item-surface');
    const excerpt = reaction.getByText(args.bodyText);
    const unreadBackground = getComputedStyle(surface).backgroundColor;
    await expect(unreadBackground).not.toBe('rgba(0, 0, 0, 0)');
    await userEvent.hover(excerpt);
    await expect(getComputedStyle(surface).backgroundColor).toBe(unreadBackground);
    await expect(reaction.getByTestId('notification-hover-overlay')).toHaveStyle({
      pointerEvents: 'none',
    });
    await userEvent.click(excerpt);
    await expect(args.onNavigate).toHaveBeenCalledOnce();
    await userEvent.click(reaction.getByTestId('post-media-frame-notification-thumbnail'));
    await expect(args.onNavigate).toHaveBeenCalledTimes(2);
    await userEvent.unhover(excerpt);
    await expect(reaction.getByText(/외 3명/)).toBeInTheDocument();
    await expect(reaction.queryByRole('button')).not.toBeInTheDocument();
    await expect(reaction.getByTestId('post-media-frame-notification-thumbnail')).toHaveStyle({
      width: '64px',
      height: '64px',
    });
    const reply = within(canvas.getByTestId('reply-notification'));
    const replySurface = reply.getByTestId('notification-item-surface');
    const replyPost = reply.getByTestId('reply-notification-post');
    await expect(replyPost).toHaveStyle({ paddingLeft: '0px', paddingRight: '0px' });
    await expect(replyPost).toHaveStyle({ paddingTop: '16px', paddingBottom: '8px' });
    await expect(reply.getByTestId('reply-notification-inset')).toHaveStyle({
      paddingLeft: '12px',
      paddingRight: '24px',
    });
    await expect(reply.getByTestId('reply-notification-kind')).toHaveStyle({
      height: '48px',
      width: '48px',
    });
    await expect(reply.getAllByText('별빛여행자')).toHaveLength(1);
    await expect(reply.queryByText(/원글 작성자/)).not.toBeInTheDocument();
    await expect(reply.getByText('읽지 않은 알림')).toBeInTheDocument();
    await expect(getComputedStyle(replySurface).backgroundColor).toBe(unreadBackground);
    await userEvent.hover(replyPost);
    await expect(getComputedStyle(replySurface).backgroundColor).toBe(unreadBackground);
    await expect(reply.getByTestId('notification-hover-overlay')).toBeInTheDocument();
    const action = await reply.findByRole('button', { name: '답글, 12' });
    await expect(action.closest('a')).toBeNull();
    await expect(reply.getByRole('button', { name: /더 보기/ })).toBeInTheDocument();
    await userEvent.click(reply.getByRole('button', { name: /더 보기/ }));
    await expect(args.onNavigate).toHaveBeenCalledTimes(2);
  },
};

export const ReplyLayoutContract: Story = {
  ...ReplyLongName,
  parameters: { ...ReplyLongName.parameters, controls: { disable: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const author = canvas.getByTestId('notification-post-author');
    const name = within(author).getByText('아주 긴 이름으로 우주를 여행하는 별빛 여행자');
    const handle = within(author).getByText('@starlight');
    const avatar = within(author).getByTestId('notification-post-avatar');
    await expect(avatar).toHaveStyle({ height: '24px', width: '24px' });
    await expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
    await expect(handle.getBoundingClientRect().width).toBeLessThanOrEqual(1);
    await expect(name.getBoundingClientRect().right).toBeLessThanOrEqual(
      author.getBoundingClientRect().right,
    );
    await expect(canvas.getByRole('toolbar', { name: '액션 바' })).toBeVisible();
    const row = canvas.getByTestId('reply-notification-row-target');
    // 행과 종류 아이콘 줄은 포커스 정지점이 아니므로 첫 Tab이 작성자 링크로 간다.
    await userEvent.tab();
    await expect(row).not.toHaveFocus();
    await expect(author).toHaveFocus();
    await userEvent.tab();
    await expect(document.activeElement).toHaveAttribute(
      'href',
      '/@starlight/notification-reply-post',
    );
  },
};

export const ReplyQuoteContract: Story = {
  args: { kind: 'reply' },
  parameters: {
    controls: { disable: true },
    relay: {
      operationResponses: {
        NotificationListItemStoriesQuery: {
          data: {
            node: {
              ...replyPost,
              repostSource: {
                ...post({
                  id: 'quoted-post',
                  profile: profile({ id: 'notification-quoted-author' }),
                  bodyText: '답글이 인용한 게시글 본문입니다.',
                }),
                viewerReactions: [],
              },
            },
            composer: profile({ id: 'notification-viewer' }),
          },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('답글이 인용한 게시글 본문입니다.')).toBeVisible();
    await expect(canvas.queryByText(/원글 작성자/)).not.toBeInTheDocument();
    await expect(canvas.getAllByRole('toolbar', { name: '액션 바' })).toHaveLength(1);
  },
};

export const ProtectionContract: Story = {
  ...ProtectedContent,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('내용 경고: 내용 확인에 주의가 필요합니다')).toBeInTheDocument();
    await expect(canvas.getByText('게시글을 볼 수 없습니다')).toBeInTheDocument();
    await expect(
      canvas.queryByTestId('post-media-image-notification-thumbnail'),
    ).not.toBeInTheDocument();
    await expect(canvas.getAllByText(args.bodyText)).toHaveLength(1);
  },
};

export const ReplyActionsContract: Story = {
  args: { kind: 'reply' },
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  parameters: {
    controls: { disable: true },
  },
  play: async ({ args, canvasElement }) => {
    args.onNavigate.mockClear();
    const canvas = within(canvasElement);
    const reply = canvas.getByRole('button', { name: '답글, 12' });
    await userEvent.click(reply);
    const composer = await screen.findByRole('dialog', { name: '답글 쓰기' });
    await expect(within(composer).getByRole('textbox', { name: '답글 본문' })).toHaveFocus();
    await userEvent.click(within(composer).getByRole('button', { name: '닫기' }));
    const confirm = await screen.findByRole('alertdialog', { name: '답글 작성을 취소할까요?' });
    await userEvent.click(within(confirm).getByRole('button', { name: '작성 취소' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '답글 쓰기' })).toBeNull());
    await expect(reply).toHaveFocus();
    await expect(args.onNavigate).not.toHaveBeenCalled();

    await userEvent.click(canvas.getByRole('button', { name: '재게시' }));
    const repostMenu = await screen.findByRole('menu', { name: '재게시 메뉴' });
    await expect(within(repostMenu).queryByRole('menuitem', { name: '인용하기' })).toBeNull();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu', { name: '재게시 메뉴' })).toBeNull());
    await expect(args.onNavigate).not.toHaveBeenCalled();

    resetClipboardMock();
    await userEvent.click(canvas.getByRole('button', { name: '더 보기' }));
    const menu = await screen.findByRole('menu', { name: '더 보기 메뉴' });
    await userEvent.click(within(menu).getByRole('menuitem', { name: '링크 복사' }));
    await waitFor(() =>
      expect(getCopiedStrings()).toEqual([
        `${window.location.origin}/@starlight/notification-reply-post`,
      ]),
    );
    await expect(args.onNavigate).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole('button', { name: '더 보기' }));
    const reopenedMenu = await screen.findByRole('menu', { name: '더 보기 메뉴' });
    await expect(within(reopenedMenu).queryByRole('menuitem', { name: '게시글 삭제' })).toBeNull();
    await expect(args.onNavigate).not.toHaveBeenCalled();
  },
};

export const ReplyRowActivationContract: Story = {
  args: { kind: 'reply', unread: true },
  parameters: {
    controls: { disable: true },
    relay: {
      operationResponses: {
        NotificationListItemStoriesQuery: {
          data: {
            node: {
              ...replyPost,
              content: replyPost.content
                ? {
                    ...replyPost.content,
                    contentWarning: '답글 본문을 확인하기 전에 주의해 주세요',
                  }
                : null,
            },
            composer: profile({ id: 'notification-viewer' }),
          },
        },
      },
    },
  },
  play: async ({ args, canvasElement }) => {
    args.onNavigate.mockClear();
    const canvas = within(canvasElement);
    const row = canvas.getByTestId('reply-notification-row-target');
    const kind = canvas.getByTestId('reply-notification-kind');
    await expect(row).not.toHaveAttribute('href');
    await expect(row).toHaveAttribute('tabindex', '-1');
    await expect(kind).toHaveStyle({ height: '48px', width: '48px' });
    await expect(row.getBoundingClientRect().height).toBeGreaterThan(
      kind.getBoundingClientRect().height,
    );
    const warning = canvas.getByRole('button', {
      name: /답글 본문을 확인하기 전에 주의해 주세요.*보기/,
    });
    await expect(warning).toHaveAttribute('aria-expanded', 'false');

    clickEmptyAreaBelowIcon(kind, row);
    await expect(args.onNavigate).toHaveBeenCalledOnce();

    await userEvent.click(warning);
    await expect(warning).toHaveAttribute('aria-expanded', 'true');
    await expect(
      canvas.getByText('코스모에서 함께 나누고 싶은 오늘의 이야기입니다.'),
    ).toBeVisible();
    await expect(row.getBoundingClientRect().height).toBeGreaterThan(
      kind.getBoundingClientRect().height,
    );
    await expect(args.onNavigate).toHaveBeenCalledOnce();

    clickEmptyAreaBelowIcon(kind, row);
    await expect(args.onNavigate).toHaveBeenCalledTimes(2);

    await userEvent.click(warning);
    await expect(warning).toHaveAttribute('aria-expanded', 'false');
    await expect(args.onNavigate).toHaveBeenCalledTimes(2);
    await expect(row.getBoundingClientRect().height).toBeGreaterThan(
      kind.getBoundingClientRect().height,
    );

    await userEvent.click(warning);
    await expect(warning).toHaveAttribute('aria-expanded', 'true');

    const author = canvas.getByTestId('notification-post-author');
    await userEvent.click(author);
    await expect(args.onNavigate).toHaveBeenCalledTimes(3);
    await userEvent.click(canvas.getByText('5분 전'));
    await expect(args.onNavigate).toHaveBeenCalledTimes(4);
    await userEvent.click(canvas.getByText('코스모에서 함께 나누고 싶은 오늘의 이야기입니다.'));
    await expect(args.onNavigate).toHaveBeenCalledTimes(5);
  },
};

export const PostNotificationRowActivationContract: Story = {
  args: { kind: 'reply', unread: true },
  parameters: {
    controls: { disable: true },
    relay: {
      operationResponses: {
        NotificationListItemStoriesQuery: {
          data: {
            node: {
              ...replyPost,
              repostSource: {
                ...post({
                  id: 'notification-source-post',
                  profile: profile({
                    id: 'notification-source-author',
                    displayName: '원문 작성자',
                    relativeHandle: '@source-author',
                  }),
                  bodyText: '인용 게시글이 연결한 원문입니다.',
                }),
                viewerReactions: [],
              },
            },
            composer: profile({ id: 'notification-viewer' }),
          },
        },
      },
    },
  },
  render: (args) => (
    <View>
      {(['mention', 'postEdited', 'reply', 'quote'] as const).map((kind) => (
        <View key={kind} testID={`post-notification-${kind}`}>
          <PostNotificationStory kind={kind} onActivate={args.onNavigate} unread />
        </View>
      ))}
    </View>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    for (const kind of ['mention', 'postEdited', 'reply', 'quote'] as const) {
      const group = within(canvas.getByTestId(`post-notification-${kind}`));
      const row = group.getByTestId(`${kind}-notification-row-target`);
      const icon = group.getByTestId(`${kind}-notification-kind`);
      const iconBounds = icon.getBoundingClientRect();

      await expect(row).not.toHaveAttribute('href');
      await expect(row).not.toHaveAttribute('role');
      await expect(row).toHaveAttribute('tabindex', '-1');
      expect(row.getBoundingClientRect().height).toBeGreaterThan(iconBounds.height);
      expect(iconBounds.width).toBe(48);
      expect(iconBounds.height).toBe(48);

      args.onNavigate.mockClear();
      clickEmptyAreaBelowIcon(icon, row);
      await expect(args.onNavigate).toHaveBeenCalledOnce();

      // 안쪽 링크를 누르면 행 눌림이 겹쳐 두 번 실행되지 않는다.
      args.onNavigate.mockClear();
      await userEvent.click(group.getByTestId('notification-post-author'));
      await expect(args.onNavigate).toHaveBeenCalledOnce();
    }
  },
};
