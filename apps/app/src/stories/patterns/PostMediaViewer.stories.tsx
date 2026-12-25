import { useContext, useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { graphql, useLazyLoadQuery } from 'react-relay';
import { fn } from 'storybook/test';
import { PostActionAuthenticationProvider } from '@/components/post/PostActionAuthentication';
import { PostComposerCoordinatorProvider } from '@/components/post/PostComposerCoordinator';
import { PostLayout } from '@/components/post/PostLayout';
import { PostMediaViewerHostProvider } from '@/components/post/PostMediaViewerHost';
import { PostMediaViewerSurface } from '@/components/post/PostMediaViewerSurface';
import { PostMediaViewerThread } from '@/components/post/PostMediaViewerThread';
import { ActionMenuPresentationProvider } from '@/components/ui/ActionMenu';
import { SessionProvider } from '@/session/SessionProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { StoryArgsUpdaterContext } from '../../../.storybook/StoryArgsUpdater';
import appleTouchImage from '../../../public/apple-touch-icon.png?url';
import iconImage from '../../../public/icon-512.png?url';
import maskableIconImage from '../../../public/icon-maskable-512.png?url';
import ogImage from '../../../public/og-default.png?url';
import { post, shellQuery } from '../fixtures';
import type { Decorator, Meta, StoryObj } from '@storybook/react-vite';
import type { PostMediaItem } from '@/components/post/PostMediaImage';
import type { PostMediaViewerStoryQuery } from './__generated__/PostMediaViewerStoryQuery.graphql';

export type StoryArgs = {
  currentIndex: number;
  mediaCount: number;
  onClose: () => void;
  onIndexChange?: (index: number) => void;
  onNext: () => void;
  onPrevious: () => void;
  onRetry: () => void;
  presentation: 'compact' | 'wide';
  viewState: 'ready' | 'loading' | 'error' | 'unavailable';
};

const mediaUrls = [ogImage, iconImage, maskableIconImage, appleTouchImage] as const;

const wideRailAncestorPost = {
  ...post({ bodyText: '오늘도 별을 보며 나누고 싶은 이야기를 남겨요.', id: 'wide-rail-ancestor' }),
  viewerReactions: [],
};
export const wideRailCurrentPost = {
  ...post({
    bodyText: '코스모에서 함께 나누고 싶은 오늘의 이야기입니다.',
    id: 'wide-rail-current',
    media: [
      {
        __typename: 'Media',
        altText: '스토리 첨부 이미지 1',
        id: 'wide-rail-media',
        thumbhash: null,
        url: ogImage,
      },
    ],
    replyParent: {
      __typename: 'Post',
      id: wideRailAncestorPost.id,
      profile: wideRailAncestorPost.profile,
    },
    repostCount: 3,
  }),
  viewerReactions: [],
};
const wideRailDescendantPost = {
  ...post({
    bodyText: '같은 하늘을 보고 있던 답글도 이어서 확인할 수 있어요.',
    id: 'wide-rail-descendant',
    replyParent: {
      __typename: 'Post',
      id: wideRailCurrentPost.id,
      profile: wideRailCurrentPost.profile,
    },
  }),
  viewerReactions: [],
};
const wideRailSession = shellQuery();
const wideRailThreadResponseData = {
  currentSession: wideRailSession.currentSession,
  node: {
    ...wideRailCurrentPost,
    replyAncestors: [wideRailAncestorPost],
    replyDescendants: {
      edges: [{ cursor: wideRailDescendantPost.id, node: wideRailDescendantPost }],
      pageInfo: { endCursor: null, hasNextPage: false },
    },
  },
};

const PostMediaViewerStoryOperation = graphql`
  query PostMediaViewerStoryQuery($surfacePostId: ID!, $viewerProfileId: ID!) {
    surface: node(id: $surfacePostId) {
      __typename
      ... on Post {
        ...PostLayout_post @alias(as: "layout")
      }
    }
    viewerProfile: node(id: $viewerProfileId) {
      __typename
      ... on Profile {
        ...ReplyComposerSurface_profile @alias(as: "replySurface")
      }
    }
  }
`;

function mediaForCount(count: number): PostMediaItem[] {
  const normalizedCount = Math.max(1, Math.min(mediaUrls.length, Math.trunc(count)));

  return mediaUrls.slice(0, normalizedCount).map((url, index) => ({
    aiProhibitFilterApplied:
      index === 0 ? true : index === 1 ? false : index === 2 ? null : undefined,
    altText: `스토리 첨부 이미지 ${index + 1}`,
    id: `post-media-viewer-story-${index + 1}`,
    url,
  }));
}

function clampMediaIndex(index: number, mediaLength: number) {
  return Math.max(0, Math.min(mediaLength - 1, Math.trunc(index)));
}

export function PostMediaViewerCatalog({
  compactSurfacePostId = wideRailCurrentPost.id,
  contentRevisionId = wideRailCurrentPost.content?.id ?? null,
  mediaItems,
  currentIndex,
  mediaCount,
  onIndexChange,
  onClose,
  onNext,
  onPrevious,
  onRetry,
  presentation,
  viewState,
}: StoryArgs & {
  compactSurfacePostId?: string;
  contentRevisionId?: string | null;
  mediaItems?: PostMediaItem[];
}) {
  const { height } = useWindowDimensions();
  const media = mediaItems ?? mediaForCount(mediaCount);
  const clampedIndex = clampMediaIndex(currentIndex, media.length);
  const surfaceProps = {
    contentRevisionId,
    currentIndex: clampedIndex,
    media,
    onClose,
    onIndexChange: onIndexChange ?? fn(),
    onNext,
    onPrevious,
    onRetry,
    viewState,
  } as const;

  return (
    <View style={{ height, width: '100%' }}>
      {presentation === 'compact' ? (
        <PostMediaViewerSurface
          {...surfaceProps}
          compactDetail={<ViewerCompactDetailFixture surfacePostId={compactSurfacePostId} />}
          presentation="compact"
        />
      ) : (
        <PostMediaViewerSurface
          {...surfaceProps}
          contextRail={<ContextRailFixture />}
          presentation="wide"
        />
      )}
    </View>
  );
}

type PlaygroundArgs = StoryArgs & { mediaItems?: PostMediaItem[] };

function PostMediaViewerPlaygroundState({
  args,
  currentIndex: initialIndex,
  media,
}: {
  args: PlaygroundArgs;
  currentIndex: number;
  media: PostMediaItem[];
}) {
  const updateArgs = useContext(StoryArgsUpdaterContext);
  const [currentIndex, setCurrentIndex] = useState(initialIndex);

  if (updateArgs === null) {
    throw new globalThis.Error('Post Media Viewer Playground에는 Story Args Updater가 필요합니다.');
  }

  useEffect(() => {
    setCurrentIndex(initialIndex);
    if (args.currentIndex !== initialIndex) {
      updateArgs({ currentIndex: initialIndex });
    }
  }, [args.currentIndex, initialIndex, updateArgs]);
  const displayedIndex = clampMediaIndex(currentIndex, media.length);

  const setIndex = (index: number) => {
    const clampedIndex = clampMediaIndex(index, media.length);
    setCurrentIndex(clampedIndex);
    updateArgs({ currentIndex: clampedIndex });
  };

  return (
    <PostMediaViewerCatalog
      {...args}
      currentIndex={displayedIndex}
      mediaItems={media}
      onIndexChange={(index) => {
        args.onIndexChange?.(index);
        setIndex(index);
      }}
      onNext={() => {
        args.onNext();
        setIndex(displayedIndex + 1);
      }}
      onPrevious={() => {
        args.onPrevious();
        setIndex(displayedIndex - 1);
      }}
    />
  );
}

export function PostMediaViewerPlayground(args: PlaygroundArgs) {
  const media = args.mediaItems ?? mediaForCount(args.mediaCount);
  const currentIndex = clampMediaIndex(args.currentIndex, media.length);

  return <PostMediaViewerPlaygroundState args={args} currentIndex={currentIndex} media={media} />;
}

function ViewerCompactDetailFixture({ surfacePostId }: { surfacePostId: string }) {
  const viewerProfileId = wideRailSession.currentSession.selectedProfile?.id;
  if (!viewerProfileId) {
    throw new globalThis.Error('Post Media Viewer detail fixture에는 선택 Profile이 필요합니다.');
  }
  const data = useLazyLoadQuery<PostMediaViewerStoryQuery>(
    PostMediaViewerStoryOperation,
    { surfacePostId, viewerProfileId },
    { fetchPolicy: 'store-or-network' },
  );

  if (
    data.surface?.__typename !== 'Post' ||
    !data.surface.layout ||
    data.viewerProfile?.__typename !== 'Profile' ||
    !data.viewerProfile.replySurface
  ) {
    throw new globalThis.Error('Post Media Viewer detail fixture에는 Post detail이 필요합니다.');
  }

  return (
    <PostMediaViewerHostProvider>
      <PostComposerCoordinatorProvider owner="detail" profile={data.viewerProfile.replySurface}>
        <PostLayout
          contentWarningPresentation="revealed"
          mediaPresentation="hidden"
          post={data.surface.layout}
          presentation="compact"
          replyAvailable
        />
      </PostComposerCoordinatorProvider>
    </PostMediaViewerHostProvider>
  );
}

function ContextRailFixture() {
  const theme = useTheme();

  return (
    <View style={[styles.contextRail, { backgroundColor: theme.backgroundCanvas }]}>
      <PostMediaViewerThread
        contentId={wideRailCurrentPost.content!.id}
        mediaOwnerPostId={wideRailCurrentPost.id}
        mediaViewerHost={PostMediaViewerHostProvider}
        replyAvailable
        replySurfacePostId={wideRailCurrentPost.id}
      />
    </View>
  );
}

const withViewerProviders: Decorator = (Story, context) => (
  <ActionMenuPresentationProvider
    presentation={context.globals.viewport?.value === 'kosmoMobile' ? 'sheet' : 'platform'}
  >
    <SessionProvider>
      <PostActionAuthenticationProvider>
        <Story />
      </PostActionAuthenticationProvider>
    </SessionProvider>
  </ActionMenuPresentationProvider>
);

const meta = {
  args: {
    currentIndex: 0,
    mediaCount: 4,
    onClose: fn(),
    onNext: fn(),
    onPrevious: fn(),
    onRetry: fn(),
    presentation: 'compact',
    viewState: 'ready',
  },
  argTypes: {
    currentIndex: { control: { min: 0, step: 1, type: 'number' } },
    mediaCount: { control: { max: 4, min: 1, step: 1, type: 'range' } },
    mediaItems: { control: 'object' },
    onClose: { action: 'close', control: false },
    onIndexChange: { action: 'indexChange', control: false },
    onNext: { action: 'next', control: false },
    onPrevious: { action: 'previous', control: false },
    onRetry: { action: 'retry', control: false },
    presentation: { control: 'inline-radio', options: ['compact', 'wide'] },
    viewState: {
      control: 'select',
      options: ['ready', 'loading', 'error', 'unavailable'],
    },
  },
  component: PostMediaViewerCatalog,
  decorators: [withViewerProviders],
  excludeStories: ['PostMediaViewerCatalog', 'PostMediaViewerPlayground', 'wideRailCurrentPost'],
  parameters: {
    controls: { disable: true },
    layout: 'fullscreen',
    relay: {
      data: {
        currentSession: wideRailSession.currentSession,
        me: wideRailSession.me,
        surface: wideRailCurrentPost,
        viewerProfile: wideRailSession.currentSession.selectedProfile,
      },
      operationResponses: {
        PostMediaViewerThreadQuery: { data: wideRailThreadResponseData },
      },
    },
    storyArgsUpdater: true,
  },
  title: 'KOSMO/Patterns/Post Media Viewer',
} satisfies Meta<typeof PostMediaViewerCatalog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  args: { mediaItems: mediaForCount(4), onIndexChange: fn() },
  parameters: {
    controls: {
      disable: false,
      include: ['presentation', 'mediaItems', 'currentIndex', 'viewState'],
    },
  },
  render: (args) => {
    return PostMediaViewerPlayground(args);
  },
};

export const Default: Story = {
  args: { currentIndex: 0, mediaCount: 1, presentation: 'compact', viewState: 'ready' },
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
};

export const FirstOfFour: Story = {
  args: { currentIndex: 0, mediaCount: 4, presentation: 'compact', viewState: 'ready' },
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
};

export const MiddleOfFour: Story = {
  args: { currentIndex: 1, mediaCount: 4, presentation: 'wide', viewState: 'ready' },
  globals: { viewport: { isRotated: false, value: 'kosmoMediaViewerWide' } },
};

export const LastOfFour: Story = {
  args: { currentIndex: 3, mediaCount: 4, presentation: 'wide', viewState: 'ready' },
  globals: { viewport: { isRotated: false, value: 'kosmoProfileFull' } },
};

export const Loading: Story = {
  args: { currentIndex: 0, mediaCount: 4, presentation: 'compact', viewState: 'loading' },
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
};

export const Error: Story = {
  args: { currentIndex: 0, mediaCount: 4, presentation: 'wide', viewState: 'error' },
  globals: { viewport: { isRotated: false, value: 'kosmoMediaViewerWide' } },
};

export const Unavailable: Story = {
  args: { currentIndex: 0, mediaCount: 4, presentation: 'wide', viewState: 'unavailable' },
  globals: { viewport: { isRotated: false, value: 'kosmoMediaViewerWide' } },
};

export const Dark: Story = {
  args: { currentIndex: 1, mediaCount: 4, presentation: 'wide', viewState: 'ready' },
  globals: {
    backgrounds: { value: 'kosmoDark' },
    theme: 'dark',
    viewport: { isRotated: false, value: 'kosmoProfileFull' },
  },
};

const styles = StyleSheet.create({
  contextRail: { flex: 1, minHeight: 0, overflow: 'hidden', width: '100%' },
});
