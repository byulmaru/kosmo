import PostHistoryRoute from '@/app/(tabs)/(post)/[profileHandle]/[postId]/history';
import { SessionProvider } from '@/session/SessionProvider';
import ogDefaultUrl from '../../../public/og-default.png?url';
import { profile } from '../fixtures';
import type { Meta, StoryObj } from '@storybook/react-vite';

const postId = 'history-post';
const author = profile({
  displayName: '코스모',
  handle: 'kosmo',
  id: 'history-author',
  relativeHandle: '@kosmo',
});

function revision(
  id: string,
  createdAt: string,
  bodyText: string,
  contentWarning: string | null = null,
  image: 'plain' | 'sensitive' | null = null,
) {
  const mediaId = `${id}-media`;
  const media = image !== null;
  return {
    __typename: 'PostContent',
    bodyText,
    contentWarning,
    createdAt,
    document: {
      body: {
        type: 'doc',
        ...(image === 'sensitive' ? { attrs: { sensitiveMedia: true } } : {}),
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: bodyText }] },
          ...(media ? [{ type: 'media', attrs: { mediaId } }] : []),
        ],
      },
      summary: contentWarning,
      version: 1,
    },
    id,
    media: media
      ? [
          {
            altText: '회색 배경의 첨부 이미지',
            aiProhibitFilterApplied: null,
            id: mediaId,
            thumbhash: null,
            url: ogDefaultUrl,
          },
        ]
      : [],
    mentionedProfiles: [],
  };
}

const revisions = [
  revision(
    'history-rev-4',
    '2027-01-02T10:30:00.000Z',
    '내용 경고가 있는 최신 수정본입니다.',
    '스포일러 경고',
    'plain',
  ),
  revision('history-rev-3', '2027-01-01T09:00:00.000Z', '같은 내용으로 다시 저장한 수정본입니다.'),
  revision('history-rev-2', '2026-12-31T18:20:00.000Z', '같은 내용으로 다시 저장한 수정본입니다.'),
  revision('history-rev-1', '2026-12-30T12:00:00.000Z', '최초 작성 본문입니다.', null, 'sensitive'),
];

const meta = {
  component: PostHistoryRoute,
  parameters: {
    layout: 'fullscreen',
    relay: {
      operationResponses: {
        PostHistoryRouteQuery: {
          data: {
            node: {
              __typename: 'Post',
              content: { id: 'history-rev-4' },
              contentRevisions: {
                edges: revisions.map((node) => ({ cursor: `cursor-${node.id}`, node })),
                pageInfo: { endCursor: 'cursor-history-rev-1', hasNextPage: false },
              },
              id: postId,
              profile: { relativeHandle: author.relativeHandle },
              replyParent: null,
              repostSource: null,
              state: 'ACTIVE',
            },
          },
        },
        SessionProviderQuery: {
          data: {
            currentSession: { id: 'history-session', selectedProfile: author },
            me: { id: 'history-account', name: 'history-account' },
          },
        },
      },
    },
    router: {
      params: { postId, profileHandle: '@kosmo' },
      pathname: `/@kosmo/${postId}/history`,
      segments: ['(tabs)', '(post)', '[profileHandle]', '[postId]', 'history'],
    },
  },
  render: () => (
    <SessionProvider>
      <PostHistoryRoute />
    </SessionProvider>
  ),
  title: 'KOSMO/Screens/Post History',
} satisfies Meta<typeof PostHistoryRoute>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
};
