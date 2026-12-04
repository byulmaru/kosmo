import { Suspense, useMemo, useState } from 'react';
import { graphql, RelayEnvironmentProvider, useLazyLoadQuery } from 'react-relay';
import { Environment, Network, RecordSource, Store } from 'relay-runtime';
import { expect, screen, userEvent, waitFor, within } from 'storybook/test';
import { PostEditComposerSurface } from '@/components/post/PostEditComposerSurface';
import { ToastProvider } from '@/components/ui/ToastProvider';
import { SessionProvider } from '@/session/SessionProvider';
import { post, profile } from '../fixtures';
import { Catalog } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { GraphQLResponse, RequestParameters } from 'relay-runtime';
import type { PostEditComposerStoryQuery as PostEditComposerStoryQueryType } from './__generated__/PostEditComposerStoryQuery.graphql';

const editPostId = 'post-edit-composer';
const editProfileId = 'profile-edit-composer';

const editImageSvg = (fill: string) =>
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="${fill}"/></svg>`,
  );

const editPostFixture = post({
  bodyDocument: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: '수정할 본문 ' },
          { type: 'mention', attrs: { profileId: 'profile-mention-friend' } },
          { type: 'text', text: ' 님을 언급합니다.' },
        ],
      },
    ],
  },
  bodyText: '수정할 본문 @kosmo-friend 님을 언급합니다.',
  contentWarning: '스포일러 주의',
  id: editPostId,
});

const editPostNode = {
  ...editPostFixture,
  content: editPostFixture.content && {
    ...editPostFixture.content,
    media: [
      {
        __typename: 'Media' as const,
        aiProhibitFilterApplied: null,
        altText: '파란 이미지',
        id: 'media-edit-first',
        thumbhash: null,
        url: editImageSvg('#2563eb'),
      },
      {
        __typename: 'Media' as const,
        aiProhibitFilterApplied: null,
        altText: '빨간 이미지',
        id: 'media-edit-second',
        thumbhash: null,
        url: editImageSvg('#dc2626'),
      },
    ],
  },
};
const editComposerProfileNode = {
  ...profile({ id: editProfileId }),
  __typename: 'Profile',
};

const PostEditComposerStoryQuery = graphql`
  query PostEditComposerStoryQuery($postId: ID!, $profileId: ID!) {
    node(id: $postId) {
      __typename
      ... on Post {
        id
        ...PostEditComposerSurface_post @alias(as: "editSurface")
      }
    }
    composerProfile: node(id: $profileId) {
      __typename
      ... on Profile {
        ...ReplyComposerSurface_profile @alias(as: "replySurface")
      }
    }
  }
`;

function createEditComposerEnvironment() {
  return new Environment({
    network: Network.create((request: RequestParameters) => {
      if (request.name === 'PostEditComposerSurfaceEditPostMutation') {
        return Promise.resolve({
          data: {
            editPost: {
              post: {
                content: editPostNode.content,
                id: editPostId,
                lastEditedAt: '2026-12-04T00:00:00.000Z',
              },
            },
          },
        } as GraphQLResponse);
      }
      if (request.name === 'SessionProviderQuery') {
        return Promise.resolve({
          data: {
            currentSession: {
              id: 'session-edit-composer',
              selectedProfile: { id: editProfileId },
            },
            me: { id: 'account-edit-composer', name: 'Edit Composer' },
          },
        } as GraphQLResponse);
      }
      if (request.name === 'PostEditComposerStoryQuery') {
        return Promise.resolve({
          data: {
            composerProfile: editComposerProfileNode,
            node: editPostNode,
          },
        } as GraphQLResponse);
      }
      return Promise.resolve({ data: {} } as GraphQLResponse);
    }),
    store: new Store(new RecordSource()),
  });
}

function PostEditComposerStoryContents() {
  const data = useLazyLoadQuery<PostEditComposerStoryQueryType>(PostEditComposerStoryQuery, {
    postId: editPostId,
    profileId: editProfileId,
  });
  const [open, setOpen] = useState(true);
  const post = data.node?.__typename === 'Post' ? data.node.editSurface : null;
  const profileFragment =
    data.composerProfile?.__typename === 'Profile' ? data.composerProfile.replySurface : null;
  if (!post || !profileFragment) {
    throw new Error('Post edit composer fixture is missing its post or profile.');
  }

  // 실제 화면에서는 composer 바깥의 ToastProvider가 닫힌 뒤에도 성공 toast를 보여준다.
  return (
    <Catalog>
      <ToastProvider>
        <PostEditComposerSurface
          onRequestClose={() => setOpen(false)}
          open={open}
          post={post}
          profile={profileFragment}
        />
      </ToastProvider>
    </Catalog>
  );
}

function PostEditComposerStoryHost() {
  const environment = useMemo(() => createEditComposerEnvironment(), []);

  return (
    <RelayEnvironmentProvider environment={environment}>
      <SessionProvider>
        <Suspense fallback={<Catalog />}>
          <PostEditComposerStoryContents />
        </Suspense>
      </SessionProvider>
    </RelayEnvironmentProvider>
  );
}

const meta = {
  component: PostEditComposerSurface,
  title: 'KOSMO/Patterns/Post/Edit Composer',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof PostEditComposerStoryHost>;

export const Prefilled: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoFull' } },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: '게시글 수정 쓰기' });
    const dialogScope = within(dialog);

    expect(dialogScope.getByTestId('edit-composer-dialog-surface')).toBeVisible();
    expect(dialogScope.getByText(/@kosmo-friend/)).toBeVisible();
    expect(dialogScope.getByRole('textbox', { name: '콘텐츠 경고' })).toHaveValue('스포일러 주의');
    expect(dialogScope.getByRole('textbox', { name: '게시글 본문' })).toHaveTextContent(
      '수정할 본문',
    );
    expect(dialogScope.queryAllByRole('button', { name: /^첨부 이미지 \d+ 제거$/ })).toHaveLength(
      0,
    );
    expect(dialogScope.getByRole('button', { name: '수정' })).toBeDisabled();
  },
  render: () => <PostEditComposerStoryHost />,
};

export const ChangedEnablesSubmit: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoFull' } },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: '게시글 수정 쓰기' });
    const dialogScope = within(dialog);

    expect(dialogScope.getByRole('button', { name: '수정' })).toBeDisabled();

    await userEvent.type(dialogScope.getByRole('textbox', { name: '게시글 본문' }), '!');
    await waitFor(() => expect(dialogScope.getByRole('button', { name: '수정' })).toBeEnabled());

    expect(dialogScope.queryAllByRole('button', { name: /^첨부 이미지 \d+ 제거$/ })).toHaveLength(
      0,
    );
  },
  render: () => <PostEditComposerStoryHost />,
};
export const UnchangedCloseSkipsDiscardConfirm: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoFull' } },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: '게시글 수정 쓰기' });
    const dialogScope = within(dialog);

    await userEvent.click(dialogScope.getByRole('button', { name: '닫기' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '게시글 수정 쓰기' })).toBeNull(),
    );
    expect(screen.queryByText('게시글 수정을 취소할까요?')).toBeNull();
  },
  render: () => <PostEditComposerStoryHost />,
};

export const SubmitShowsToastAfterClose: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoFull' } },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: '게시글 수정 쓰기' });
    const dialogScope = within(dialog);

    await userEvent.type(dialogScope.getByRole('textbox', { name: '게시글 본문' }), '!');
    await waitFor(() => expect(dialogScope.getByRole('button', { name: '수정' })).toBeEnabled());
    await userEvent.click(dialogScope.getByRole('button', { name: '수정' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '게시글 수정 쓰기' })).toBeNull(),
    );
    expect(await screen.findByText('게시글을 수정했어요')).toBeVisible();
  },
  render: () => <PostEditComposerStoryHost />,
};
