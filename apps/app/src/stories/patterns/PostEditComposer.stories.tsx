import { Suspense, useMemo, useState } from 'react';
import { graphql, RelayEnvironmentProvider, useLazyLoadQuery } from 'react-relay';
import { Environment, Network, RecordSource, Store } from 'relay-runtime';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { PostEditComposerSurface } from '@/components/post/PostEditComposerSurface';
import { profile } from '../fixtures';
import { Catalog } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { GraphQLResponse, RequestParameters } from 'relay-runtime';
import type { PostEditComposerStoryQuery as PostEditComposerStoryQueryType } from './__generated__/PostEditComposerStoryQuery.graphql';

const editPostId = 'post-edit-composer';
const editProfileId = 'profile-edit-composer';

const editImageSvg = (fill: string) =>
  `data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="96" height="96"%3E%3Crect width="96" height="96" fill="${fill}"/%3E%3C/svg%3E`;

const editPostNode = {
  __typename: 'Post',
  content: {
    __typename: 'PostContent',
    bodyText: '수정할 본문 @kosmo-friend 님을 언급합니다.',
    contentWarning: '스포일러 주의',
    document: {
      body: {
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
      summary: '스포일러 주의',
      version: 1,
    },
    media: [
      {
        __typename: 'Media',
        altText: '파란 이미지',
        id: 'media-edit-first',
        thumbhash: null,
        url: editImageSvg('%232563eb'),
      },
      {
        __typename: 'Media',
        altText: '빨간 이미지',
        id: 'media-edit-second',
        thumbhash: null,
        url: editImageSvg('%23dc2626'),
      },
    ],
  },
  id: editPostId,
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

  return (
    <Catalog>
      <PostEditComposerSurface
        onRequestClose={() => setOpen(false)}
        open={open}
        post={post}
        profile={profileFragment}
      />
    </Catalog>
  );
}

function PostEditComposerStoryHost() {
  const environment = useMemo(() => createEditComposerEnvironment(), []);

  return (
    <RelayEnvironmentProvider environment={environment}>
      <Suspense fallback={<Catalog />}>
        <PostEditComposerStoryContents />
      </Suspense>
    </RelayEnvironmentProvider>
  );
}

const meta = {
  title: 'KOSMO/Patterns/Post/Edit Composer',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const PrefilledWithMentionCwAndImages: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoFull' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const dialog = await canvas.findByTestId('edit-composer-dialog-surface');
    const dialogScope = within(dialog);

    expect(dialogScope.getByText(/@kosmo-friend/)).toBeVisible();
    expect(dialogScope.getByText('스포일러 주의')).toBeVisible();
    expect(dialogScope.getByRole('button', { name: '수정' })).toBeDisabled();

    await userEvent.type(dialogScope.getByRole('textbox', { name: '게시글 본문' }), '!');
    await waitFor(() => expect(dialogScope.getByRole('button', { name: '수정' })).toBeEnabled());

    expect(dialogScope.getAllByRole('button', { name: /^첨부 이미지 \d+ 제거$/ })).toHaveLength(2);
    await userEvent.click(dialogScope.getByRole('button', { name: '첨부 이미지 2 제거' }));
    await waitFor(() =>
      expect(dialogScope.getAllByRole('button', { name: /^첨부 이미지 \d+ 제거$/ })).toHaveLength(
        1,
      ),
    );
  },
  render: () => <PostEditComposerStoryHost />,
};
