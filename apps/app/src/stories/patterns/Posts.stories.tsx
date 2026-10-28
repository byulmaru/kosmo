import { usePathname } from 'expo-router';
import { act, Profiler, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import {
  graphql,
  RelayEnvironmentProvider,
  useLazyLoadQuery,
  useRelayEnvironment,
} from 'react-relay';
import {
  commitLocalUpdate,
  createOperationDescriptor,
  Environment,
  getRequest,
  Network,
  Observable,
  RecordSource,
  Store,
} from 'relay-runtime';
import { expect, fn, mocked, screen, userEvent, waitFor, within } from 'storybook/test';
import { Temporal } from 'temporal-polyfill';
import { trackAnalytics } from '@/analytics/client';
import PostDetailScreen from '@/app/(tabs)/(post)/[profileHandle]/[postId]';
import { startWebLogin } from '@/auth/webLogin';
import { PostActionAuthenticationProvider } from '@/components/post/PostActionAuthentication';
import { PostActionSurface } from '@/components/post/PostActionSurface';
import { PostBody } from '@/components/post/PostBody';
import { PostComposerController } from '@/components/post/PostComposerController';
import { PostComposerCoordinatorProvider } from '@/components/post/PostComposerCoordinator';
import { PostComposerMediaItems } from '@/components/post/PostComposerMediaControls';
import { PostContentRenderer } from '@/components/post/PostContentRenderer';
import { PostDetailThread } from '@/components/post/PostDetailThread';
import { PostLayout } from '@/components/post/PostLayout';
import { PostList } from '@/components/post/PostList';
import { PostListItem } from '@/components/post/PostListItem';
import { PostMediaViewer, PostMediaViewerContent } from '@/components/post/PostMediaViewer';
import { PostMediaViewerHostProvider } from '@/components/post/PostMediaViewerHost';
import {
  PostSourcePresentationView,
  PostSourcePreview,
} from '@/components/post/PostSourcePresentationView';
import { PostThreadLayout } from '@/components/post/PostThreadLayout';
import { ReplyComposerSurface } from '@/components/post/ReplyComposerSurface';
import { ShellChromeProvider } from '@/components/shell/ShellChromeContext';
import { formatTimelineTimestamp } from '@/lib/date';
import { RelayActorBoundary, RelayActorProvider, useRelayActor } from '@/relay/RelayActorProvider';
import { RelayEnvironmentBoundary } from '@/relay/RelayEnvironmentBoundary';
import { SessionErrorProvider, SessionProvider } from '@/session/SessionProvider';
import { colors } from '@/theme/tokens';
import {
  getImagePickerLaunchCount,
  resetImagePickerMock,
  setNextImagePickerResult,
} from '../../../.storybook/mocks/expo-image-picker';
import { RouterMockProvider } from '../../../.storybook/mocks/expo-router';
import {
  getCopiedStrings,
  resetClipboardMock,
  resolvePendingClipboard,
  setNextClipboardPending,
  setNextClipboardResult,
} from '../../../.storybook/mocks/postClipboard';
import appleTouchIconUrl from '../../../public/apple-touch-icon.png?url';
import appIconUrl from '../../../public/icon-192.png?url';
import ogDefaultUrl from '../../../public/og-default.png?url';
import {
  longBody,
  post,
  profile,
  profileSelectionSessionResponses,
  profileWithPosts,
  shellQuery,
  timeline,
} from '../fixtures';
import {
  checkActionBarCancelledPresses,
  checkActionBarScrollCancelledPress,
  checkActionBarWhitespace,
  pressActionBarPoint,
} from '../postActionBarHitTest';
import {
  checkReactionSummaryExcludedTouches,
  tapReactionSummaryWhitespace,
} from '../reactionSummaryHitTest';
import { Catalog, Section } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { GraphQLResponse, RequestParameters, Variables } from 'relay-runtime';
import type { PostComposerCreatePostMutation$variables } from '@/components/post/__generated__/PostComposerCreatePostMutation.graphql';
import type { ComposerMediaItem } from '@/components/post/PostComposerMediaControls';
import type { StoryPost } from '../fixtures';
import type { PostDeletionListEdgeSafetyQuery as PostDeletionListEdgeSafetyQueryType } from './__generated__/PostDeletionListEdgeSafetyQuery.graphql';
import type { PostDetailThreadIdentityStoryQuery } from './__generated__/PostDetailThreadIdentityStoryQuery.graphql';
import type { PostsProductionComposerAdapterStoryQuery } from './__generated__/PostsProductionComposerAdapterStoryQuery.graphql';
import type { PostsStoriesQuery as PostsStoriesQueryType } from './__generated__/PostsStoriesQuery.graphql';

const postMediaImageUri = ogDefaultUrl;

const storyShareOrigin = () => window.location.origin;
const quoteMutationRequestObserver = fn().mockName('Quote composer mutation');
const postComposerMutationRequestObserver = fn().mockName('Post composer mutation');
const composerFileDropIssueMutationObserver = fn().mockName(
  'Composer file drop issue upload mutation',
);
const composerFileDropCreatePostMutationObserver = fn().mockName(
  'Composer file drop create post mutation',
);
const postDetailQueryRequestObserver = fn().mockName('Post detail query');
const actionBarNavigationObserver = fn().mockName('Action Bar route request');

async function dispatchPointerBoundary(
  target: HTMLElement,
  boundary: 'enter' | 'leave',
  pointerType: 'pen' | 'touch',
  pointerId: number,
) {
  await act(async () => {
    const entering = boundary === 'enter';
    const relatedTarget = entering ? null : document.body;
    const eventInit = { pointerId, pointerType, isPrimary: true, relatedTarget };

    target.dispatchEvent(
      new PointerEvent(entering ? 'pointerover' : 'pointerout', { ...eventInit, bubbles: true }),
    );

    const ancestors: HTMLElement[] = [];
    for (let current: HTMLElement | null = target; current; current = current.parentElement) {
      ancestors.push(current);
    }
    if (entering) {
      ancestors.reverse();
    }

    for (const element of ancestors) {
      element.dispatchEvent(
        new PointerEvent(entering ? 'pointerenter' : 'pointerleave', {
          ...eventInit,
          bubbles: false,
        }),
      );
    }
  });
}

const shortPost = {
  ...post({
    bodyText: '짧은 본문 한 줄.',
    id: 'short',
    reactionCounts: [{ count: 2, type: '❤️' }],
  }),
  repostCount: 2,
  viewerRepost: { __typename: 'Post' as const, id: 'short-viewer-repost' },
};
const longPost = post({ bodyText: longBody, id: 'long' });
const multilinePost = post({
  bodyText: '첫 번째 문단입니다.\n두 번째 줄입니다.\n\n빈 줄 뒤의 마지막 문단입니다.',
  id: 'multiline',
});
const emptyPost = post({ bodyText: null, id: 'empty' });
const manyLinesPost = post({
  bodyText: Array.from({ length: 14 }, (_, index) => `${index + 1}번째 줄`).join('\n'),
  id: 'many-lines',
});
const nowPost = post({
  bodyText: '지금 작성된 게시글.',
  createdAt: Temporal.Now.instant().toString(),
  id: 'now',
});
const secondsOldPost = post({
  bodyText: '30초 전에 작성된 게시글.',
  createdAt: Temporal.Now.instant().subtract({ seconds: 30 }).toString(),
  id: 'seconds-old',
});
const hoursOldPost = post({
  bodyText: '3시간 전에 작성된 게시글.',
  createdAt: Temporal.Now.instant().subtract({ hours: 3 }).toString(),
  id: 'hours-old',
});
const oldPost = post({
  bodyText: '하루 이상 지난 게시글입니다.',
  createdAt: '2026-04-27T21:14:00.000Z',
  id: 'old',
});
const editedPost = post({
  bodyText: '수정된 게시글입니다.',
  createdAt: '2026-04-27T21:14:00.000Z',
  id: 'edited',
  lastEditedAt: '2026-04-28T09:30:00.000Z',
});
const visibilityPosts = (['PUBLIC', 'UNLISTED', 'FOLLOWERS', 'DIRECT'] as const).map((visibility) =>
  post({
    bodyText: `${visibility} 게시글.`,
    id: `detail-${visibility.toLowerCase()}`,
    visibility,
  }),
);
const remoteAuthorPost = post({
  bodyText: '긴 이름과 핸들에서도 본문 정렬은 유지됩니다.',
  id: 'detail-remote',
  profile: profile({
    displayName: '정말 아주 긴 표시 이름을 가진 게시글 작성자 프로필',
    handle: 'very-long-author-handle-that-should-not-break-layout',
    id: 'profile-detail-remote',
    relativeHandle: '@user@remote.example',
  }),
});
const linkedPost = post({
  bodyDocument: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: '일반 텍스트와 ' },
          {
            type: 'text',
            text: '안전한 외부 링크',
            marks: [{ type: 'link', attrs: { href: 'https://example.com/path' } }],
          },
          { type: 'hard_break' },
          { type: 'text', text: '강제 개행을 함께 표시합니다.' },
        ],
      },
      { type: 'paragraph', content: [{ type: 'text', text: '두 번째 문단입니다.' }] },
    ],
  },
  bodyText: '일반 텍스트와 안전한 외부 링크\n강제 개행을 함께 표시합니다.\n\n두 번째 문단입니다.',
  id: 'linked',
});
const unknownNodesPost = post({
  bodyDocument: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: '지원되는 첫 문단입니다.' }],
      },
      { type: 'pre', content: [{ type: 'text', text: '실행하면 안 되는 구조' }] },
      {
        type: 'paragraph',
        content: [{ type: 'text', text: '지원되는 다음 문단입니다.' }],
      },
    ],
  } as never,
  bodyText: '지원되는 첫 문단입니다.\n\n실행하면 안 되는 구조\n\n지원되는 다음 문단입니다.',
  id: 'unknown-nodes',
});
const mediaTextPost = post({
  bodyDocument: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'document text' }] },
      { type: 'media', attrs: { mediaId: 'media-story' } },
    ],
  },
  bodyText: '이미지가 있는 문서는 안전한 Plain Text로 표시합니다.',
  id: 'media-text',
  media: [
    {
      __typename: 'Media',
      altText: '회색 배경의 첫 번째 첨부 이미지',
      id: 'media-story',
      url: postMediaImageUri,
    },
  ],
});
const mediaOnlyPost = post({
  bodyDocument: {
    type: 'doc',
    attrs: { sensitiveMedia: true },
    content: [{ type: 'paragraph' }, { type: 'media', attrs: { mediaId: 'media-only-story' } }],
  },
  bodyText: '',
  id: 'media-only',
  media: [
    {
      __typename: 'Media',
      altText: null,
      id: 'media-only-story',
      url: postMediaImageUri,
    },
  ],
});
const contentWarningPost = post({
  bodyText: '실제 Post 소비자에서 가림 해제되는 본문입니다.',
  contentWarning: '실제 Post 소비자 통합 검증 경고',
  id: 'content-warning-consumer',
});
const sensitiveTwoMediaPost = post({
  bodyDocument: {
    type: 'doc',
    attrs: { sensitiveMedia: true },
    content: [
      { type: 'paragraph' },
      ...Array.from({ length: 2 }, (_, index) => ({
        type: 'media' as const,
        attrs: { mediaId: `media-sensitive-two-${index + 1}` },
      })),
    ],
  },
  bodyText: '',
  id: 'media-sensitive-two',
  media: Array.from({ length: 2 }, (_, index) => ({
    __typename: 'Media' as const,
    altText: `${index + 1}번째 Sensitive 이미지`,
    id: `media-sensitive-two-${index + 1}`,
    url: postMediaImageUri,
  })),
});
const threeMediaPost = post({
  bodyDocument: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: '세 장의 이미지입니다.' }] },
      ...Array.from({ length: 3 }, (_, index) => ({
        type: 'media' as const,
        attrs: { mediaId: `media-three-${index + 1}` },
      })),
    ],
  },
  bodyText: '세 장의 이미지입니다.',
  id: 'media-three',
  media: Array.from({ length: 3 }, (_, index) => ({
    __typename: 'Media' as const,
    altText: `${index + 1}번째 3장 gallery 이미지`,
    id: `media-three-${index + 1}`,
    url: postMediaImageUri,
  })),
});
const fourMediaPost = post({
  bodyDocument: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: '네 장의 이미지입니다.' }] },
      ...Array.from({ length: 4 }, (_, index) => ({
        type: 'media' as const,
        attrs: { mediaId: `media-four-${index + 1}` },
      })),
    ],
  },
  bodyText: '네 장의 이미지입니다.',
  id: 'media-four',
  media: Array.from({ length: 4 }, (_, index) => ({
    __typename: 'Media' as const,
    altText: index === 1 ? null : `${index + 1}번째 순서 이미지`,
    id: `media-four-${index + 1}`,
    url: postMediaImageUri,
  })),
});
const loadErrorMediaPost = post({
  bodyDocument: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: '일부 이미지 로딩 실패입니다.' }] },
      { type: 'media', attrs: { mediaId: 'media-error-story' } },
      { type: 'media', attrs: { mediaId: 'media-error-safe-story' } },
    ],
  },
  bodyText: '일부 이미지 로딩 실패입니다.',
  id: 'media-load-error',
  media: [
    {
      __typename: 'Media',
      altText: '실패 이미지',
      id: 'media-error-story',
      url: 'data:image/png;base64,not-valid',
    },
    {
      __typename: 'Media',
      altText: '정상 이미지',
      id: 'media-error-safe-story',
      url: postMediaImageUri,
    },
  ],
});
const loadErrorThreeMediaPost = post({
  bodyDocument: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: '세 장 gallery의 오른쪽 이미지 로딩 실패입니다.' }],
      },
      { type: 'media', attrs: { mediaId: 'media-three-error-safe-first-story' } },
      { type: 'media', attrs: { mediaId: 'media-three-error-story' } },
      { type: 'media', attrs: { mediaId: 'media-three-error-safe-last-story' } },
    ],
  },
  bodyText: '세 장 gallery의 오른쪽 이미지 로딩 실패입니다.',
  id: 'media-load-error-three',
  media: [
    {
      __typename: 'Media',
      altText: '첫 번째 정상 이미지',
      id: 'media-three-error-safe-first-story',
      url: postMediaImageUri,
    },
    {
      __typename: 'Media',
      altText: '오른쪽 실패 이미지',
      id: 'media-three-error-story',
      url: 'data:image/png;base64,not-valid',
    },
    {
      __typename: 'Media',
      altText: '세 번째 정상 이미지',
      id: 'media-three-error-safe-last-story',
      url: postMediaImageUri,
    },
  ],
});
const sourceAuthorAvatarUrl = appleTouchIconUrl;
const repostAuthorAvatarUrl = appIconUrl;
const sourceAuthor = profile({
  avatar: { id: 'media-source-avatar', url: sourceAuthorAvatarUrl },
  displayName: '아주 긴 Source 작성자 표시 이름',
  handle: 'source@remote.example',
  id: 'profile-repost-source',
  relativeHandle: '@source@remote.example',
});
const deepestSourceAuthor = profile({
  displayName: '두 번째 Source 작성자',
  handle: 'deep-source@remote.example',
  id: 'profile-source-depth-2',
  relativeHandle: '@deep-source@remote.example',
});
const thirdSourceAuthor = profile({
  displayName: '세 번째 Source 작성자',
  handle: 'third-source@remote.example',
  id: 'profile-source-depth-3',
  relativeHandle: '@third-source@remote.example',
});
const deepestSourcePost = post({
  bodyText: '세 번째 Source의 본문은 목록에 표시하지 않습니다.',
  id: 'post-source-depth-3',
  profile: thirdSourceAuthor,
});
const contentWarningSourcePreviewPost = post({
  bodyText: '가림 해제 뒤 표시되는 원문 프리뷰 본문입니다.',
  bodyDocument: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: '가림 해제 뒤 표시되는 원문 프리뷰 본문입니다. ' },
          {
            type: 'text',
            text: '안전한 외부 링크',
            marks: [{ type: 'link', attrs: { href: 'https://example.com/path' } }],
          },
        ],
      },
    ],
  },
  contentWarning: '원문 프리뷰 경고',
  id: 'content-warning-source-preview-post',
  media: [
    {
      __typename: 'Media',
      altText: '가림 해제 뒤 표시되는 원문 프리뷰 이미지',
      id: 'content-warning-source-preview-media',
      url: postMediaImageUri,
    },
  ],
  profile: deepestSourceAuthor,
  repostSource: deepestSourcePost,
});
const replyTargetProfile = profile({
  displayName: 'Reply 대상 작성자',
  handle: 'reply-target',
  id: 'profile-reply-target',
  relativeHandle: '@reply-target',
});
const replyTargetReference = {
  __typename: 'Post' as const,
  id: 'post-reply-parent',
  profile: replyTargetProfile,
};
const replyPost = post({
  bodyText: '일반 목록에 표시되는 Reply입니다.',
  id: 'post-reply',
  replyParent: replyTargetReference,
});
const repostAuthor = profile({
  avatar: { id: 'media-repost-avatar', url: repostAuthorAvatarUrl },
  displayName: '재게시한 코스모 사용자',
  handle: 'reposter',
  id: 'profile-repost-author',
  relativeHandle: '@reposter',
});
const contentWarningQuoteSourcePost = post({
  bodyText: '인용 원문의 가림 해제 뒤 표시되는 본문입니다.',
  contentWarning: '인용 원문 자체 경고',
  id: 'content-warning-quote-source',
  profile: sourceAuthor,
});
const contentWarningQuotePost = {
  ...post({
    bodyText: '인용 게시글의 가림 해제 뒤 표시되는 본문입니다.',
    contentWarning: '인용 게시글 바깥 경고',
    id: 'content-warning-quote-outer',
    profile: repostAuthor,
    repostSource: contentWarningQuoteSourcePost,
  }),
  repostCount: 1,
  viewerRepost: null,
};
const sourcePost = {
  ...post({
    bodyText: '원문 작성자의 긴 본문과 줄바꿈을 표시합니다.\n두 번째 줄입니다.',
    id: 'post-source',
    profile: sourceAuthor,
    reactionCounts: [{ count: 4, type: '👀' }],
  }),
  repostCount: 7,
  viewerRepost: { __typename: 'Post' as const, id: 'source-viewer-repost' },
};
const sourceQuotePost = post({
  bodyText: '첫 번째 direct Source Quote의 본문입니다.',
  id: 'post-source-quote',
  profile: sourceAuthor,
  reactionCounts: [{ count: 5, type: '🌟' }],
  repostSource: contentWarningSourcePreviewPost,
});
const pureRepost = {
  ...post({
    bodyText: null,
    id: 'post-repost',
    profile: repostAuthor,
    reactionCounts: [{ count: 99, type: '🌈' }],
    repostSource: sourcePost,
  }),
  repostCount: 1,
  viewerRepost: null,
};
const visibilityOwnershipSourcePost = post({
  bodyText: '공개 범위가 다른 Quote·Repost의 원문입니다.',
  createdAt: '2026-04-27T21:14:00.000Z',
  id: 'visibility-ownership-source',
  profile: sourceAuthor,
  visibility: 'PUBLIC',
});
const visibilityOwnershipQuotePost = post({
  bodyText: '팔로워에게만 공개하는 인용 게시글입니다.',
  id: 'visibility-ownership-quote',
  profile: repostAuthor,
  repostSource: visibilityOwnershipSourcePost,
  visibility: 'FOLLOWERS',
});
const visibilityOwnershipPureRepost = post({
  bodyText: null,
  createdAt: '2026-04-28T21:14:00.000Z',
  id: 'visibility-ownership-repost',
  profile: repostAuthor,
  repostSource: visibilityOwnershipSourcePost,
  visibility: 'DIRECT',
});
const longPureRepost = post({
  bodyText: null,
  id: 'post-repost-long-author',
  profile: profile({
    displayName: '모바일 너비에서도 한 줄로 줄어들어야 하는 아주 길고 긴 재게시 작성자 표시 이름',
    handle: 'extremely-long-repost-author-handle-for-mobile-overflow',
    id: 'profile-repost-author-long',
    relativeHandle: '@extremely-long-repost-author-handle-for-mobile-overflow',
  }),
  repostSource: sourcePost,
});
const quotePost = {
  ...post({
    bodyText: '이 원문에 덧붙이는 인용자의 본문입니다.',
    id: 'post-quote',
    profile: repostAuthor,
    reactionCounts: [{ count: 3, type: '🎉' }],
    repostSource: sourcePost,
  }),
  repostCount: 3,
  viewerRepost: null,
};
const editedQuotePost = post({
  bodyText: '수정된 인용 게시글입니다.',
  createdAt: '2026-04-27T21:14:00.000Z',
  id: 'edited-quote',
  lastEditedAt: '2026-04-28T09:30:00.000Z',
  profile: repostAuthor,
  repostSource: sourcePost,
});
const mediaViewerQuotePost = {
  ...post({
    bodyText: `${longBody}\n${longBody}`,
    id: 'post-media-viewer-quote',
    media: fourMediaPost.content?.media ?? [],
    profile: repostAuthor,
    reactionCounts: [{ count: 6, type: '🌌' }],
    repostSource: sourcePost,
  }),
  repostCount: 5,
  viewerRepost: null,
};
const pureRepostOfQuote = post({
  bodyText: null,
  id: 'post-repost-of-quote',
  profile: repostAuthor,
  repostSource: sourceQuotePost,
});
const sourceQuoteWithoutPreview = post({
  bodyText: '원문이 없어도 유지되는 직접 Quote 본문입니다.',
  id: 'post-source-quote-without-preview',
  profile: sourceAuthor,
});
const pureRepostOfQuoteWithoutPreview = post({
  bodyText: null,
  id: 'post-repost-of-quote-without-preview',
  profile: repostAuthor,
  repostSource: sourceQuoteWithoutPreview,
});
const quoteOfQuotePost = post({
  bodyText: 'Source Quote를 인용하는 outer Quote 본문입니다.',
  id: 'post-quote-of-quote',
  profile: repostAuthor,
  repostSource: sourceQuotePost,
});
const replyQuotePost = post({
  bodyText: '답글 관계를 유지하는 인용입니다.',
  id: 'post-reply-quote',
  profile: repostAuthor,
  replyParent: replyTargetReference,
  repostSource: sourcePost,
});
const quoteWithoutSource = post({
  bodyText: '원문을 더 이상 볼 수 없어도 남는 인용 본문입니다.',
  id: 'post-quote-source-null',
  profile: repostAuthor,
});
const invalidContentlessReplySource = post({
  bodyText: null,
  id: 'post-invalid-contentless-reply-source',
  profile: repostAuthor,
  replyParent: replyTargetReference,
  repostSource: sourcePost,
});
const longSourcePost = post({
  bodyText: `${longBody}\n${longBody}`,
  id: 'post-source-long',
  profile: profile({
    displayName: '모바일 너비를 확인하기 위한 매우 길고 줄어들 수 있는 Source 작성자 표시 이름',
    handle: 'extremely-long-source-handle-for-mobile-overflow@remote.example',
    id: 'profile-source-long',
    relativeHandle: '@extremely-long-source-handle-for-mobile-overflow@remote.example',
  }),
});
const longQuotePost = post({
  bodyText: `${longBody}\n${longBody}`,
  id: 'post-quote-long',
  profile: repostAuthor,
  repostSource: longSourcePost,
});
const linkedSourceQuote = {
  ...linkedPost,
  id: 'post-quote-linked-source',
  profile: repostAuthor,
  repostSource: { ...linkedPost, id: 'post-linked-source', profile: sourceAuthor },
};
const threadRootPost = post({ bodyText: '대화의 시작입니다.', id: 'thread-root' });
const threadParentPost = post({
  bodyText: '직접 Parent Reply입니다.',
  id: 'thread-parent',
  replyParent: {
    __typename: 'Post',
    id: threadRootPost.id,
    profile: threadRootPost.profile,
  },
});
const threadCurrentPost = post({
  bodyText: '지금 보고 있는 Reply입니다.',
  id: 'thread-current',
  replyParent: {
    __typename: 'Post',
    id: threadParentPost.id,
    profile: threadParentPost.profile,
  },
});
const threadChildPost = post({
  bodyText: '현재 Reply에 이어진 답글입니다.',
  id: 'thread-child',
  replyParent: {
    __typename: 'Post',
    id: threadCurrentPost.id,
    profile: threadCurrentPost.profile,
  },
});
const threadSiblingPost = post({
  bodyText: '별도 분기의 답글입니다.',
  id: 'thread-sibling',
  replyParent: {
    __typename: 'Post',
    id: threadCurrentPost.id,
    profile: threadCurrentPost.profile,
  },
});
const threadQuoteSourcePost = post({
  bodyText: '인용된 Source 본문입니다.',
  id: 'thread-quote-source',
});
const threadReplyQuotePost = {
  ...post({
    bodyText: 'Reply이면서 Quote인 Post의 자체 Content입니다.',
    id: 'thread-reply-quote',
    replyParent: {
      __typename: 'Post',
      id: threadSiblingPost.id,
      profile: threadSiblingPost.profile,
    },
  }),
  repostSource: threadQuoteSourcePost,
};
const routeRootPost = {
  ...post({ bodyText: 'Route Root 본문', id: 'route-root' }),
  viewerReactions: [],
};
const routeParentPost = {
  ...post({
    bodyText: 'Route Parent 본문',
    id: 'route-parent',
    replyParent: { __typename: 'Post', id: routeRootPost.id, profile: routeRootPost.profile },
  }),
  viewerReactions: [],
};
const routeSourcePost = {
  ...post({ bodyText: 'Source 본문', id: 'route-source' }),
  viewerReactions: [],
};
const routeCurrentPost = {
  ...post({
    bodyText: '현재 Reply 본문',
    id: 'route-current',
    replyParent: {
      __typename: 'Post',
      id: routeParentPost.id,
      profile: routeParentPost.profile,
    },
  }),
  viewerReactions: [],
};
const routeCurrentPostReactionCounts = [{ count: 2, type: '❤️' }];
const postLayoutReactionPost = {
  ...post({
    bodyText: 'PostLayout이 반응 요약을 직접 소유하는 게시글입니다.',
    id: 'post-layout-reaction',
    reactionCounts: routeCurrentPostReactionCounts,
  }),
  viewerReactions: [],
};
const routeCurrentPostWithoutReactions = { ...routeCurrentPost, reactionCounts: [] };
const routeChildPost = {
  ...post({
    bodyText: 'Child 본문',
    id: 'route-child',
    replyParent: {
      __typename: 'Post',
      id: routeCurrentPost.id,
      profile: routeCurrentPost.profile,
    },
  }),
  viewerReactions: [],
};
const routeSiblingPost = {
  ...post({
    bodyText: 'Sibling 본문',
    id: 'route-sibling',
    replyParent: {
      __typename: 'Post',
      id: routeParentPost.id,
      profile: routeParentPost.profile,
    },
  }),
  viewerReactions: [],
};
const routeReplyQuotePost = {
  ...post({
    bodyText: 'Reply+Quote 자체 Content',
    id: 'route-reply-quote',
    replyParent: {
      __typename: 'Post',
      id: routeSiblingPost.id,
      profile: routeSiblingPost.profile,
    },
    repostSource: routeSourcePost,
  }),
  viewerReactions: [],
};
const routeSourceNullPost = {
  ...post({
    bodyText: 'Source가 없어도 남는 Content',
    id: 'route-source-null',
    replyParent: {
      __typename: 'Post',
      id: routeSiblingPost.id,
      profile: routeSiblingPost.profile,
    },
  }),
  viewerReactions: [],
};
const routeHiddenAncestorPost = {
  ...post({
    bodyText: '숨겨진 답글',
    id: 'route-hidden-ancestor',
  }),
  viewerReactions: [],
};
const routeVisibleParentPost = {
  ...post({
    bodyText: '조회 가능한 직접 Parent',
    id: 'route-visible-parent',
    replyParent: {
      __typename: 'Post',
      id: routeHiddenAncestorPost.id,
      profile: routeHiddenAncestorPost.profile,
    },
  }),
  viewerReactions: [],
};
const routeBoundaryCurrentPost = {
  ...post({
    bodyText: '경계 Current 본문',
    id: 'route-boundary-current',
    replyParent: {
      __typename: 'Post',
      id: routeVisibleParentPost.id,
      profile: routeVisibleParentPost.profile,
    },
  }),
  viewerReactions: [],
};
const routeBoundaryCurrentPostWithoutReactions = {
  ...routeBoundaryCurrentPost,
  reactionCounts: [],
};
const paginationInitialReplies = Array.from({ length: 20 }, (_, index) => ({
  ...post({
    bodyText: `기존 Reply ${index + 1}\n${Array.from({ length: 8 }, () => '긴 document scroll 검증 본문').join('\n')}`,
    id: `pagination-initial-${index + 1}`,
    replyParent: {
      __typename: 'Post',
      id: routeCurrentPost.id,
      profile: routeCurrentPost.profile,
    },
  }),
  viewerReactions: [],
}));
const paginationInitialReply = {
  ...post({
    bodyText: '짧은 화면의 초기 Reply',
    id: 'pagination-short-initial',
    replyParent: {
      __typename: 'Post',
      id: routeCurrentPost.id,
      profile: routeCurrentPost.profile,
    },
  }),
  viewerReactions: [],
};
const paginationFirstNextReply = {
  ...post({
    bodyText: '첫 다음 page Reply',
    id: 'pagination-next-first',
    replyParent: {
      __typename: 'Post',
      id: routeCurrentPost.id,
      profile: routeCurrentPost.profile,
    },
  }),
  viewerReactions: [],
};
const paginationDuplicateNextReply = {
  ...post({
    bodyText: '중복 요청이면 나타나는 Reply',
    id: 'pagination-next-duplicate',
    replyParent: {
      __typename: 'Post',
      id: routeCurrentPost.id,
      profile: routeCurrentPost.profile,
    },
  }),
  viewerReactions: [],
};
const paginationRetryReply = {
  ...post({
    bodyText: '재시도로 추가된 Reply',
    id: 'pagination-next-retry',
    replyParent: {
      __typename: 'Post',
      id: routeCurrentPost.id,
      profile: routeCurrentPost.profile,
    },
  }),
  viewerReactions: [],
};
const threadItems = {
  ancestors: [
    { connectedToPrevious: false, id: threadRootPost.id },
    { connectedToPrevious: true, id: threadParentPost.id },
  ],
  current: { connectedToPrevious: true, id: threadCurrentPost.id },
  descendants: [
    { connectedToPrevious: true, id: threadChildPost.id },
    { connectedToPrevious: false, id: threadSiblingPost.id },
    { connectedToPrevious: true, id: threadReplyQuotePost.id },
  ],
} as const;
const threadStoryPosts = [
  threadRootPost,
  threadParentPost,
  threadCurrentPost,
  threadChildPost,
  threadSiblingPost,
  threadReplyQuotePost,
  threadQuoteSourcePost,
];
const authorBoundaryPosts = [
  ['long-name', '이름이 더 길게 표시되는 작성자', '@a'],
  ['long-handle', '가', '@longer-author@remote.example'],
  ['short', '가', '@a'],
  [
    'truncated',
    '좁은 화면에서 잘리는 아주 긴 작성자 이름입니다',
    '@very-long-author-handle@remote.example',
  ],
].map(([id, displayName, relativeHandle]) =>
  post({
    id: `author-boundary-${id}`,
    bodyText: '작성자 이동 경계를 확인하는 게시글입니다.',
    profile: profile({ id: `author-boundary-profile-${id}`, displayName, relativeHandle }),
  }),
);

const storyPosts = [
  shortPost,
  longPost,
  multilinePost,
  emptyPost,
  manyLinesPost,
  nowPost,
  secondsOldPost,
  hoursOldPost,
  oldPost,
  ...visibilityPosts,
  remoteAuthorPost,
  linkedPost,
  unknownNodesPost,
  ...threadStoryPosts,
  sourcePost,
  pureRepost,
  longPureRepost,
  quotePost,
  mediaViewerQuotePost,
  replyQuotePost,
  quoteWithoutSource,
  invalidContentlessReplySource,
  longSourcePost,
  longQuotePost,
  linkedSourceQuote,
  routeRootPost,
  routeParentPost,
  routeCurrentPost,
  routeChildPost,
  routeSiblingPost,
  routeReplyQuotePost,
  routeSourcePost,
  routeSourceNullPost,
  routeHiddenAncestorPost,
  routeVisibleParentPost,
  routeBoundaryCurrentPost,
  postLayoutReactionPost,
  deepestSourcePost,
  sourceQuotePost,
  pureRepostOfQuote,
  sourceQuoteWithoutPreview,
  pureRepostOfQuoteWithoutPreview,
  quoteOfQuotePost,
  mediaTextPost,
  mediaOnlyPost,
  contentWarningPost,
  contentWarningQuoteSourcePost,
  contentWarningQuotePost,
  contentWarningSourcePreviewPost,
  sensitiveTwoMediaPost,
  threeMediaPost,
  fourMediaPost,
  loadErrorMediaPost,
  loadErrorThreeMediaPost,
  replyPost,
  ...authorBoundaryPosts,
  visibilityOwnershipSourcePost,
  visibilityOwnershipQuotePost,
  visibilityOwnershipPureRepost,
  editedPost,
  editedQuotePost,
];
const composerAvatarUrl =
  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="96" height="96"%3E%3Crect width="96" height="96" fill="%232563eb"/%3E%3C/svg%3E';
const composerProfile = profile({
  avatar: { id: 'media-composer-avatar', url: composerAvatarUrl },
  id: 'profile-composer',
});
const composerPublicProfile = profile({
  ...composerProfile,
  defaultPostVisibility: 'PUBLIC',
});
const composerUnavailableProfile = {
  ...composerProfile,
  defaultPostVisibility: null,
  private: null,
} as unknown as typeof composerProfile;
const alternateComposerProfile = profile({ id: 'profile-composer-alternate' });

type PostComposerCreatePostInput = PostComposerCreatePostMutation$variables['input'];

let generatedPostRequestIdSequence = 0;

function acceptedCreatePostResponse(variables: PostComposerCreatePostMutation$variables) {
  const { input } = variables;
  const authorProfile = [composerProfile, alternateComposerProfile].find(
    (candidate) => candidate.id === input.actorProfileId,
  );
  if (!authorProfile) {
    throw new Error('Accepted Post request fixture requires its actor ID.');
  }
  const requestId = `00000000-0000-4000-8000-${String(++generatedPostRequestIdSequence).padStart(12, '0')}`;

  return {
    data: {
      createPost: {
        request: {
          __typename: 'PostRequest',
          authorProfile,
          bodyText: input.bodyText,
          contentWarning: input.contentWarning ?? null,
          id: `post-request-${requestId}`,
          media: (input.media ?? []).map((item) => ({
            __typename: 'Media',
            altText: item.altText ?? null,
            aiProhibitFilterApplied: null,
            id: item.mediaId,
            url: postMediaImageUri,
          })),
          post: null,
          requestId,
          sensitiveMedia: input.sensitiveMedia ?? false,
          status: 'QUEUED',
        },
      },
    },
  };
}

const emptyPostsProfile = profileWithPosts([], { id: 'profile-posts-empty' });
const contentPostsProfile = profileWithPosts(
  [shortPost, pureRepostOfQuote, quotePost, quoteWithoutSource].map(withReactionViewerState),
  { id: 'profile-posts-content' },
);
const deletionProfile = profileWithPosts([withReactionViewerState(shortPost)], {
  id: 'profile-posts-deletion',
});
const homeTimeline = timeline(
  ...[
    shortPost,
    replyPost,
    pureRepost,
    quotePost,
    replyQuotePost,
    quoteOfQuotePost,
    linkedSourceQuote,
  ].map(withReactionViewerState),
);
const paginationHomeInitialPost = withReactionViewerState(
  post({ bodyText: 'Home 첫 page 게시글', id: 'post-pagination-home-initial' }),
);
const paginationHomeNextPost = withReactionViewerState(
  post({ bodyText: 'Home 다음 page 게시글', id: 'post-pagination-home-next' }),
);
const paginationProfileInitialPost = withReactionViewerState(
  post({ bodyText: 'Profile 첫 page 게시글', id: 'post-pagination-profile-initial' }),
);
const paginationProfileNextPost = withReactionViewerState(
  post({ bodyText: 'Profile 다음 page 게시글', id: 'post-pagination-profile-next' }),
);

function paginatedTimeline(storyPost: StoryPost, hasNextPage: boolean) {
  const connection = timeline(storyPost);
  return {
    ...connection,
    pageInfo: {
      ...connection.pageInfo,
      endCursor: hasNextPage ? storyPost.id : null,
      hasNextPage,
      startCursor: storyPost.id,
    },
  };
}

const paginationHomeTimeline = paginatedTimeline(paginationHomeInitialPost, true);
const paginationProfile = {
  ...profileWithPosts([paginationProfileInitialPost], { id: 'profile-posts-content' }),
  posts: paginatedTimeline(paginationProfileInitialPost, true),
};
const paginationHomeNextPageResponse = {
  data: { homeTimeline: paginatedTimeline(paginationHomeNextPost, false) },
};
const paginationProfileNextPageResponse = {
  data: {
    node: {
      __typename: 'Profile',
      id: paginationProfile.id,
      instance: paginationProfile.instance,
      pinnedPosts: [],
      posts: paginatedTimeline(paginationProfileNextPost, false),
    },
  },
};
const homeAppendPaginationRequestObserver = fn();
const profileAppendPaginationRequestObserver = fn();
const homeRetryPaginationRequestObserver = fn();
const homeLoadingPaginationRequestObserver = fn();
const homeIdentityPaginationRequestObserver = fn();
const homePrependPaginationRequestObserver = fn();
const deletionHomeTimeline = timeline(withReactionViewerState(shortPost));

const PostsStoriesQuery = graphql`
  query PostsStoriesQuery($ids: [ID!]!) {
    nodes(ids: $ids) {
      __typename
      ... on Post {
        id
        repostSource {
          id
        }
        ...PostBody_post @alias(as: "body")
        ...PostActionSurface_post @alias(as: "actionSurface")
        ...PostLayout_post @alias(as: "layout")
        ...PostListItem_post @alias(as: "listItem")
        ...PostMediaViewer_post @alias(as: "viewer")
        ...PostSourcePresentationView_post @alias(as: "sourcePresentation")
        ...PostSourcePreview_source @alias(as: "sourcePreview")
        ...ReplyComposerSurface_parent @alias(as: "replySurface")
      }
    }
    composerProfile: node(id: "profile-composer") {
      __typename
      ... on Profile {
        id
        ...PostComposer_profile @alias(as: "composer")
        ...ReplyComposerSurface_profile @alias(as: "replySurface")
      }
    }
    alternateComposerProfile: node(id: "profile-composer-alternate") {
      __typename
      ... on Profile {
        id
        ...PostComposer_profile @alias(as: "composer")
        ...ReplyComposerSurface_profile @alias(as: "replySurface")
      }
    }
    emptyPostsProfile: node(id: "profile-posts-empty") {
      __typename
      ... on Profile @alias(as: "profile") {
        id
        ...PostList_profile @arguments(count: 20)
        ...PostList_profile_pinned
      }
    }
    contentPostsProfile: node(id: "profile-posts-content") {
      __typename
      ... on Profile @alias(as: "profile") {
        id
        ...PostList_profile @arguments(count: 20)
        ...PostList_profile_pinned
      }
    }
    ...PostList_home @arguments(count: 20) @alias(as: "home")
  }
`;
const postsStoriesOperation = createOperationDescriptor(getRequest(PostsStoriesQuery), {
  ids: storyPosts.map(({ id }) => id),
});

const ProductionComposerAdapterStoryQuery = graphql`
  query PostsProductionComposerAdapterStoryQuery {
    ...PostList_home @arguments(count: 1) @alias(as: "home")
    composerProfile: node(id: "profile-composer") {
      __typename
      ... on Profile {
        ...PostComposer_profile @alias(as: "composer")
      }
    }
  }
`;

const PostDeletionListEdgeSafetyQuery = graphql`
  query PostDeletionListEdgeSafetyQuery {
    ...PostList_home @arguments(count: 1) @alias(as: "home")
    deletionProfile: node(id: "profile-posts-deletion") {
      __typename
      ... on Profile @alias(as: "profile") {
        id
        ...PostList_profile @arguments(count: 1)
        ...PostList_profile_pinned
      }
    }
  }
`;

const PostDetailThreadIdentityStoryQuery = graphql`
  query PostDetailThreadIdentityStoryQuery($postId: ID!) {
    node(id: $postId) {
      __typename
      ... on Post {
        id
        ...PostDetailThread_post @arguments(count: 20) @alias(as: "thread")
      }
    }
  }
`;

type PostNode = Extract<
  NonNullable<PostsStoriesQueryType['response']['nodes'][number]>,
  { readonly __typename: 'Post' }
>;

type PostsStoryArgs = {
  onRetry?: ReturnType<typeof fn>;
};

function usePostsStoryData() {
  const data = useLazyLoadQuery<PostsStoriesQueryType>(PostsStoriesQuery, {
    ids: storyPosts.map(({ id }) => id),
  });
  const posts = data.nodes.map((node) => {
    if (node?.__typename !== 'Post') {
      throw new Error('PostsStoriesQuery must return Post nodes in fixture order.');
    }
    return node;
  });
  if (
    data.alternateComposerProfile?.__typename !== 'Profile' ||
    data.composerProfile?.__typename !== 'Profile' ||
    data.contentPostsProfile?.__typename !== 'Profile' ||
    data.emptyPostsProfile?.__typename !== 'Profile' ||
    !data.home
  ) {
    throw new Error('PostsStoriesQuery must return a home timeline fixture.');
  }

  return {
    alternateComposerProfile: requireFragment(
      data.alternateComposerProfile.composer,
      'alternate composer profile',
    ),
    composerProfile: requireFragment(data.composerProfile.composer, 'composer profile'),
    replyComposerProfile: requireFragment(
      data.composerProfile.replySurface,
      'Reply Composer profile',
    ),
    contentPostsProfile: requireFragment(data.contentPostsProfile.profile, 'content post list'),
    emptyPostsProfile: requireFragment(data.emptyPostsProfile.profile, 'empty post list'),
    home: requireFragment(data.home, 'home post list'),
    posts,
  };
}

function requireFragment<T>(fragment: T | null | undefined, label: string): T {
  if (!fragment) {
    throw new Error(`Missing ${label} fragment reference.`);
  }
  return fragment;
}

function requirePost(posts: ReadonlyArray<PostNode>, index: number): PostNode {
  const result = posts[index];
  if (!result) {
    throw new Error(`Missing post fixture at index ${index}.`);
  }
  return result;
}

function requireStoryPostById(posts: ReadonlyArray<StoryPost>, id: string): StoryPost {
  const result = posts.find((post) => post.id === id);
  if (!result) {
    throw new Error(`Missing post fixture with id ${id}.`);
  }
  return result;
}

function requirePostById(posts: ReadonlyArray<PostNode>, id: string): PostNode {
  const result = posts.find((postNode) => postNode.id === id);
  if (!result) {
    throw new Error(`Missing post fixture ${id}.`);
  }
  return result;
}

type PostsWebBaselineAction = 'initial' | 'append20' | 'refresh' | 'update-row' | 'detail-return';
type PostsWebBaselineProfilerCommit = {
  action: PostsWebBaselineAction | 'idle';
  actualDuration: number;
  baseDuration: number;
  commitTime: number;
  mountedRows: number;
  phase: 'mount' | 'update' | 'nested-update';
  startTime: number;
};
type PostsWebBaselineMemory = {
  jsHeapSizeLimit: number;
  totalJSHeapSize: number;
  usedJSHeapSize: number;
} | null;
type PostsWebBaselineResult = {
  actions: Array<{
    action: PostsWebBaselineAction;
    memory: PostsWebBaselineMemory;
    mountedRows: number;
    time: number;
  }>;
  jsStalls: Array<{ duration: number; startTime: number }>;
  memory: PostsWebBaselineMemory;
  mountedRows: number;
  profilerCommits: PostsWebBaselineProfilerCommit[];
  runtime: { longtaskSupported: boolean; memorySupported: boolean; userAgent: string };
  storyId: 'KOSMO/Patterns/Post/Catalog/WebBaselineMeasurement';
};
type PostsWebBaselineMetricsApi = {
  reset: () => void;
  readonly result: PostsWebBaselineResult;
};

declare global {
  interface Window {
    __KOSMO_POSTS_WEB_BASELINE__?: PostsWebBaselineMetricsApi;
  }
}

const postsWebBaselineStoryId = 'KOSMO/Patterns/Post/Catalog/WebBaselineMeasurement' as const;
const postsWebBaselineBody =
  'Web baseline에서 반복 렌더링 비용을 측정하기 위한 고정 본문입니다.\n\n두 번째 문단과 미디어를 포함합니다.';
const postsWebBaselineProfile = profile({
  displayName: 'Web baseline 작성자',
  handle: 'web-baseline-author',
  id: 'profile-web-baseline',
  relativeHandle: '@web-baseline-author',
});
const postsWebBaselineMedia = {
  __typename: 'Media' as const,
  altText: 'Web baseline 고정 미디어',
  id: 'media-web-baseline',
  url: postMediaImageUri,
};

function createPostsWebBaselinePosts() {
  return Array.from({ length: 200 }, (_, index) =>
    withReactionViewerState(
      post({
        bodyText: postsWebBaselineBody,
        createdAt: '2026-01-01T00:00:00.000Z',
        id: `web-baseline-post-${index + 1}`,
        media: [postsWebBaselineMedia],
        profile: postsWebBaselineProfile,
        reactionCounts: [{ count: 3, type: '❤️' }],
        repostCount: 2,
        replyCount: 1,
        visibility: 'PUBLIC',
      }),
    ),
  );
}

const postsWebBaselinePosts = createPostsWebBaselinePosts();

function postsWebBaselineTimeline(posts: ReadonlyArray<StoryPost>) {
  const connection = timeline(...posts);
  return {
    ...connection,
    pageInfo: {
      ...connection.pageInfo,
      endCursor: posts.at(-1)?.id ?? null,
      hasNextPage: posts.length < postsWebBaselinePosts.length,
      startCursor: posts[0]?.id ?? null,
    },
  };
}

function postsWebBaselineQueryData(
  count: number,
  posts: ReadonlyArray<StoryPost> = postsWebBaselinePosts,
) {
  return {
    ...postsStoryRelayData,
    homeTimeline: postsWebBaselineTimeline(posts.slice(0, count)),
    nodes: posts.slice(0, count).map(withReactionViewerState),
  };
}

function createPostsWebBaselineCollector(storyWindow: Window) {
  let actionResults: PostsWebBaselineResult['actions'] = [];
  let jsStalls: PostsWebBaselineResult['jsStalls'] = [];
  let memory: PostsWebBaselineMemory = null;
  let profilerCommits: PostsWebBaselineProfilerCommit[] = [];
  const Observer: typeof PerformanceObserver | undefined =
    typeof PerformanceObserver === 'undefined' ? undefined : PerformanceObserver;
  const longtaskSupported = Boolean(Observer?.supportedEntryTypes?.includes('longtask'));
  const browserPerformance = storyWindow.performance as Performance & {
    memory?: PostsWebBaselineMemory;
  };

  const mountedRows = () =>
    storyWindow.document.querySelectorAll('[data-testid="post-list-standard-row"]').length;
  const readMemory = (): PostsWebBaselineMemory =>
    browserPerformance.memory
      ? {
          jsHeapSizeLimit: browserPerformance.memory.jsHeapSizeLimit,
          totalJSHeapSize: browserPerformance.memory.totalJSHeapSize,
          usedJSHeapSize: browserPerformance.memory.usedJSHeapSize,
        }
      : null;
  const result = (): PostsWebBaselineResult => ({
    actions: [...actionResults],
    jsStalls: [...jsStalls],
    memory,
    mountedRows: mountedRows(),
    profilerCommits: [...profilerCommits],
    runtime: {
      longtaskSupported,
      memorySupported: Boolean(browserPerformance.memory),
      userAgent: storyWindow.navigator.userAgent,
    },
    storyId: postsWebBaselineStoryId,
  });
  const reset = (actionRef?: { current: PostsWebBaselineAction | 'idle' }) => {
    actionResults = [];
    jsStalls = [];
    memory = readMemory();
    profilerCommits = [];
    if (actionRef) {
      actionRef.current = 'idle';
    }
  };
  const recordAction = (action: PostsWebBaselineAction) => {
    memory = readMemory();
    actionResults.push({
      action,
      memory,
      mountedRows: mountedRows(),
      time: storyWindow.performance.now(),
    });
  };
  const recordProfiler = (
    action: PostsWebBaselineAction | 'idle',
    phase: 'mount' | 'update' | 'nested-update',
    actualDuration: number,
    baseDuration: number,
    startTime: number,
    commitTime: number,
  ) => {
    profilerCommits.push({
      action,
      actualDuration,
      baseDuration,
      commitTime,
      mountedRows: mountedRows(),
      phase,
      startTime,
    });
  };
  const mount = (actionRef: { current: PostsWebBaselineAction | 'idle' }) => {
    const previousApi = storyWindow.__KOSMO_POSTS_WEB_BASELINE__;
    let observer: PerformanceObserver | null = null;
    memory = readMemory();
    if (Observer && longtaskSupported) {
      try {
        const nextObserver = new Observer((list) => {
          for (const entry of list.getEntries()) {
            jsStalls.push({ duration: entry.duration, startTime: entry.startTime });
          }
        });
        nextObserver.observe({ type: 'longtask' } as PerformanceObserverInit);
        observer = nextObserver;
      } catch {
        observer = null;
      }
    }
    const api: PostsWebBaselineMetricsApi = {
      get result() {
        return result();
      },
      reset: () => reset(actionRef),
    };
    storyWindow.__KOSMO_POSTS_WEB_BASELINE__ = api;
    return () => {
      observer?.disconnect();
      if (previousApi) {
        storyWindow.__KOSMO_POSTS_WEB_BASELINE__ = previousApi;
      } else {
        delete storyWindow.__KOSMO_POSTS_WEB_BASELINE__;
      }
    };
  };

  return { mount, recordAction, recordProfiler, reset, result };
}

function WebBaselineMeasurementStory() {
  const createEnvironment = useCallback(
    (_nativeToken: string | null, selectedProfileId: string | null) => {
      const environment = new Environment({
        network: Network.create((request: RequestParameters) => {
          if (request.name === 'SessionProviderQuery') {
            return Promise.resolve({
              data: {
                currentSession: {
                  id: 'session-web-baseline',
                  selectedProfile: { id: selectedProfileId ?? postsWebBaselineProfile.id },
                },
                me: { id: 'account-web-baseline', name: 'Web baseline account' },
              },
            } as GraphQLResponse);
          }
          if (request.name === 'PostsStoriesQuery') {
            return Promise.resolve({ data: postsWebBaselineQueryData(20) } as GraphQLResponse);
          }
          return Promise.resolve({ data: {} } as GraphQLResponse);
        }),
        store: new Store(new RecordSource()),
      });
      environment.commitPayload(postsStoriesOperation, postsWebBaselineQueryData(20));
      return environment;
    },
    [],
  );

  return (
    <RelayActorProvider createEnvironment={createEnvironment}>
      <SessionProvider>
        <RelayActorBoundary>
          <Suspense fallback={<Text>Web baseline fixture를 불러오는 중입니다.</Text>}>
            <WebBaselineMeasurementContents />
          </Suspense>
        </RelayActorBoundary>
      </SessionProvider>
    </RelayActorProvider>
  );
}

function WebBaselineMeasurementContents() {
  const data = usePostsStoryData();
  const environment = useRelayEnvironment();
  const actionRef = useRef<PostsWebBaselineAction | 'idle'>('initial');
  const collectorRef = useRef<ReturnType<typeof createPostsWebBaselineCollector> | null>(null);
  if (!collectorRef.current) {
    collectorRef.current = createPostsWebBaselineCollector(window);
  }
  const collector = collectorRef.current;
  const [detailOpen, setDetailOpen] = useState(false);
  const [targetRows, setTargetRows] = useState(20);
  const [metrics, setMetrics] = useState<PostsWebBaselineResult>(() => collector.result());
  const visibleCountRef = useRef(20);

  useEffect(() => {
    const cleanup = collector.mount(actionRef);
    return () => {
      cleanup();
    };
  }, [collector]);

  const handleProfilerRender = useCallback(
    (
      _id: string,
      phase: 'mount' | 'update' | 'nested-update',
      actualDuration: number,
      baseDuration: number,
      startTime: number,
      commitTime: number,
    ) => {
      collector.recordProfiler(
        actionRef.current,
        phase,
        actualDuration,
        baseDuration,
        startTime,
        commitTime,
      );
    },
    [collector],
  );

  const runAction = useCallback(
    (action: PostsWebBaselineAction, update: () => void) => {
      actionRef.current = action;
      update();
      window.requestAnimationFrame(() => {
        collector.recordAction(action);
      });
    },
    [collector],
  );

  const appendTwenty = useCallback(() => {
    const currentCount = visibleCountRef.current;
    const nextCount = Math.min(currentCount + 20, postsWebBaselinePosts.length);
    if (nextCount === currentCount) {
      return;
    }
    runAction('append20', () => {
      environment.commitPayload(postsStoriesOperation, postsWebBaselineQueryData(nextCount));
      visibleCountRef.current = nextCount;
      setTargetRows(nextCount);
    });
  }, [environment, runAction]);

  const refresh = useCallback(() => {
    const count = visibleCountRef.current;
    runAction('refresh', () => {
      environment.commitPayload(
        postsStoriesOperation,
        postsWebBaselineQueryData(count, createPostsWebBaselinePosts()),
      );
    });
  }, [environment, runAction]);

  const updateRow = useCallback(() => {
    runAction('update-row', () => {
      const count = visibleCountRef.current;
      const updatedBodyText = `${postsWebBaselineBody} 한 행이 갱신되었습니다.`;
      const updatedPosts: StoryPost[] = createPostsWebBaselinePosts().map((postNode, index) => {
        if (index !== 0 || !postNode.content) {
          return postNode;
        }
        return {
          ...postNode,
          content: {
            ...postNode.content,
            bodyText: updatedBodyText,
            document: {
              ...postNode.content.document,
              body: {
                ...postNode.content.document.body,
                content: [
                  {
                    content: [{ text: updatedBodyText, type: 'text' as const }],
                    type: 'paragraph' as const,
                  },
                ],
              },
            },
          },
        };
      });
      environment.commitPayload(
        postsStoriesOperation,
        postsWebBaselineQueryData(count, updatedPosts),
      );
    });
  }, [environment, runAction]);

  const detailReturn = useCallback(() => {
    if (detailOpen) {
      return;
    }
    setDetailOpen(true);
    window.setTimeout(() => {
      runAction('detail-return', () => setDetailOpen(false));
    }, 0);
  }, [detailOpen, runAction]);

  const resetMetrics = useCallback(() => {
    collector.reset(actionRef);
    setMetrics(collector.result());
  }, [collector]);

  return (
    <View style={{ gap: 8, width: '100%' }}>
      <Text>
        Web baseline 측정 전용 story입니다. detail-return는 route/router가 없는 목록 unmount/remount
        시뮬레이션입니다.
      </Text>
      <Text>
        append20은 다음 20개까지의 고정 query payload를 Relay Store에 publish하는 append 진단입니다.
        refresh는 같은 값을 다시 publish하는 진단입니다.
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Pressable
          accessibilityLabel="append20"
          accessibilityRole="button"
          onPress={appendTwenty}
          testID="posts-web-baseline-append20"
        >
          <Text>append20</Text>
        </Pressable>
        <Pressable
          accessibilityLabel="refresh"
          accessibilityRole="button"
          onPress={refresh}
          testID="posts-web-baseline-refresh"
        >
          <Text>refresh (same-value republish)</Text>
        </Pressable>
        <Pressable
          accessibilityLabel="update-row"
          accessibilityRole="button"
          onPress={updateRow}
          testID="posts-web-baseline-update-row"
        >
          <Text>update-row</Text>
        </Pressable>
        <Pressable
          accessibilityLabel="detail-return"
          accessibilityRole="button"
          onPress={detailReturn}
          testID="posts-web-baseline-detail-return"
        >
          <Text>detail-return (unmount/remount simulation)</Text>
        </Pressable>
        <Pressable
          accessibilityLabel="reset metrics"
          accessibilityRole="button"
          onPress={resetMetrics}
          testID="posts-web-baseline-reset"
        >
          <Text>reset metrics</Text>
        </Pressable>
        <Pressable
          accessibilityLabel="snapshot metrics"
          accessibilityRole="button"
          onPress={() => setMetrics(collector.result())}
          testID="posts-web-baseline-snapshot"
        >
          <Text>snapshot metrics</Text>
        </Pressable>
      </View>
      <Text testID="posts-web-baseline-status">
        target rows: {targetRows} · last snapshot mounted rows: {metrics.mountedRows}
      </Text>
      <Text selectable testID="post-list-performance-results">
        {JSON.stringify(metrics)}
      </Text>
      <Profiler id="posts-web-baseline-list" onRender={handleProfilerRender}>
        {detailOpen ? (
          <View testID="posts-web-baseline-detail-simulation">
            <Text>상세 화면 unmount/remount 시뮬레이션 중</Text>
          </View>
        ) : (
          <PostList home={data.home} />
        )}
      </Profiler>
    </View>
  );
}

function PostCatalog(_args: PostsStoryArgs) {
  void _args;
  const { posts } = usePostsStoryData();

  return (
    <Catalog>
      <Section title="Body · list md / detail lg / empty">
        <PostBody post={requireFragment(requirePost(posts, 2).body, 'multiline post body')} />
        <PostBody
          post={requireFragment(requirePost(posts, 2).body, 'large multiline post body')}
          size="lg"
        />
        <PostBody post={requireFragment(requirePost(posts, 3).body, 'empty post body')} />
        <PostBody post={requireFragment(requirePost(posts, 14).body, 'linked post body')} />
        <PostBody
          post={requireFragment(requirePost(posts, 15).body, 'unsupported document post body')}
        />
        <View testID="media-text">
          <PostBody
            post={requireFragment(
              requirePostById(posts, mediaTextPost.id).body,
              'text and media post body',
            )}
          />
        </View>
        <View testID="media-only">
          <PostBody
            post={requireFragment(
              requirePostById(posts, mediaOnlyPost.id).body,
              'media-only post body',
            )}
          />
        </View>
        <View testID="media-sensitive-two">
          <PostBody
            post={requireFragment(
              requirePostById(posts, sensitiveTwoMediaPost.id).body,
              'two-media sensitive post body',
            )}
          />
        </View>
        <View testID="media-three">
          <PostBody
            post={requireFragment(
              requirePostById(posts, threeMediaPost.id).body,
              'three-media post body',
            )}
          />
        </View>
        <View testID="media-four">
          <PostBody
            post={requireFragment(
              requirePostById(posts, fourMediaPost.id).body,
              'four-media post body',
            )}
          />
        </View>
        <View testID="media-load-error">
          <PostBody
            post={requireFragment(
              requirePostById(posts, loadErrorMediaPost.id).body,
              'load-error media post body',
            )}
          />
        </View>
      </Section>

      <Section title="Post Media · list and detail">
        <View testID="media-list">
          <PostListItem
            post={requireFragment(
              requirePostById(posts, mediaTextPost.id).listItem,
              'media post list item',
            )}
            presentation="mobile"
          />
        </View>
        <View testID="media-only-list">
          <PostListItem
            post={requireFragment(
              requirePostById(posts, mediaOnlyPost.id).listItem,
              'media-only post list item',
            )}
            presentation="mobile"
          />
        </View>
        <View testID="media-load-error-list">
          <PostListItem
            post={requireFragment(
              requirePostById(posts, loadErrorMediaPost.id).listItem,
              'load-error media post list item',
            )}
            presentation="mobile"
          />
        </View>
        <View testID="media-load-error-three-list">
          <PostListItem
            post={requireFragment(
              requirePostById(posts, loadErrorThreeMediaPost.id).listItem,
              'three-image load-error media post list item',
            )}
            presentation="mobile"
          />
        </View>
        <View testID="media-detail">
          <PostLayout
            post={requireFragment(
              requirePostById(posts, mediaTextPost.id).layout,
              'media post detail layout',
            )}
          />
        </View>
      </Section>

      <Section title="List items · body states">
        <PostListItem
          post={requireFragment(requirePost(posts, 0).listItem, 'short post item')}
          presentation="mobile"
        />
        <PostListItem
          post={requireFragment(requirePost(posts, 1).listItem, 'long post item')}
          presentation="mobile"
        />
        <PostListItem
          post={requireFragment(requirePost(posts, 4).listItem, 'many-lines post item')}
          presentation="mobile"
        />
        <PostListItem
          post={requireFragment(requirePost(posts, 3).listItem, 'empty post item')}
          presentation="mobile"
        />
      </Section>

      <Section title="List items · time states">
        <PostListItem
          post={requireFragment(requirePost(posts, 5).listItem, 'new post item')}
          presentation="mobile"
        />
        <PostListItem
          post={requireFragment(requirePost(posts, 6).listItem, 'seconds-old post item')}
          presentation="mobile"
        />
        <PostListItem
          post={requireFragment(requirePost(posts, 7).listItem, 'hours-old post item')}
          presentation="mobile"
        />
        <PostListItem
          post={requireFragment(requirePost(posts, 8).listItem, 'old post item')}
          presentation="mobile"
        />
        <PostListItem
          post={requireFragment(requirePost(posts, 13).listItem, 'remote author post item')}
          presentation="mobile"
        />
      </Section>

      <Section title="Detail layout · visibility and long author">
        {visibilityPosts.map((visibilityPost, index) => (
          <View
            key={visibilityPost.id}
            testID={`detail-${visibilityPost.visibility.toLowerCase()}`}
          >
            <PostLayout
              post={requireFragment(requirePost(posts, index + 9).layout, 'visibility post layout')}
            />
          </View>
        ))}
        <PostLayout
          post={requireFragment(requirePost(posts, 13).layout, 'remote author post layout')}
        />
        <View testID="detail-quote-layout">
          <PostLayout
            post={requireFragment(
              requirePostById(posts, quotePost.id).layout,
              'quote post detail layout',
            )}
          />
        </View>
        <View testID="detail-default-action-layout">
          <PostLayout
            post={requireFragment(requirePost(posts, 2).layout, 'default action detail layout')}
          />
        </View>
        <View testID="detail-pure-repost-action-layout">
          <PostLayout
            post={requireFragment(
              requirePostById(posts, pureRepost.id).layout,
              'pure Repost action detail layout',
            )}
          />
        </View>
      </Section>
    </Catalog>
  );
}

function PostListCatalog({ onRetry }: PostsStoryArgs) {
  const data = usePostsStoryData();

  return (
    <Catalog>
      <Section title="Loading">
        <PostList loading />
      </Section>
      <Section title="Error and retry">
        <PostList error onRetry={onRetry} />
      </Section>
      <Section title="Empty profile">
        <PostList profile={data.emptyPostsProfile} />
      </Section>
      <Section title="Profile content">
        <PostList profile={data.contentPostsProfile} />
      </Section>
      <Section title="Home timeline content">
        <PostList home={data.home} />
      </Section>
    </Catalog>
  );
}

function ProductionRepostQuoteLists() {
  const data = usePostsStoryData();

  return (
    <Catalog>
      <StoryPathname testID="current-story-pathname" />
      <View testID="production-home-reposts">
        <PostList home={data.home} />
      </View>
      <View testID="production-profile-reposts">
        <PostList profile={data.contentPostsProfile} />
      </View>
    </Catalog>
  );
}

function HomePostListPaginationStory() {
  return <PostList home={usePostsStoryData().home} />;
}

function ProfilePostListPaginationStory() {
  return <PostList profile={usePostsStoryData().contentPostsProfile} />;
}

function HomePostComposerPaginationStory() {
  const data = usePostsStoryData();

  return (
    <>
      <PostComposerController profile={data.composerProfile} />
      <PostList home={data.home} />
    </>
  );
}

function HomePostListPaginationIdentityStory() {
  const [identity, setIdentity] = useState<'actor-a' | 'actor-b'>('actor-a');
  const data = usePostsStoryData();

  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setIdentity('actor-b')}>
        <Text>다른 actor로 전환</Text>
      </Pressable>
      <PostList home={data.home} identityKey={identity} />
    </>
  );
}

function scrollStoryToEnd(canvasElement: HTMLElement) {
  const storyWindow = canvasElement.ownerDocument.defaultView!;
  storyWindow.scrollTo(0, storyWindow.document.documentElement.scrollHeight);
  storyWindow.dispatchEvent(new Event('scroll'));
  return storyWindow;
}

function PostDeletionListEdgeSafety() {
  const data = useLazyLoadQuery<PostDeletionListEdgeSafetyQueryType>(
    PostDeletionListEdgeSafetyQuery,
    {},
  );
  if (data.deletionProfile?.__typename !== 'Profile' || !data.home) {
    throw new Error('PostDeletionListEdgeSafetyQuery must return both list fixtures.');
  }

  return (
    <SessionProvider>
      <Catalog>
        <View testID="post-deletion-home-list">
          <PostList home={requireFragment(data.home, 'deletion home list')} />
        </View>
        <View testID="post-deletion-profile-list">
          <PostList
            profile={requireFragment(data.deletionProfile.profile, 'deletion profile list')}
          />
        </View>
      </Catalog>
    </SessionProvider>
  );
}

type ProductionReactionRequest = Readonly<{ postId: string; type: string }>;
type ProductionTargetActionRequest = Readonly<{
  kind: 'bookmark' | 'repost';
  postId: string;
}>;

type ProductionBookmarkRequest =
  | Readonly<{ action: 'create'; postId: string }>
  | Readonly<{ action: 'delete'; bookmarkId: string }>;

function withReactionViewerState(storyPost: StoryPost): StoryPost & {
  viewerReactions: [];
} {
  return {
    ...storyPost,
    repostSource: storyPost.repostSource ? withReactionViewerState(storyPost.repostSource) : null,
    viewerReactions: [],
  };
}

function ProductionReactionMutationTargetsStory() {
  const [requests, setRequests] = useState<ProductionReactionRequest[]>([]);
  const [actionRequests, setActionRequests] = useState<ProductionTargetActionRequest[]>([]);
  const createEnvironment = useCallback(
    (_nativeToken: string | null, selectedProfileId: string | null) => {
      const selectedTypesByPost = new Map<string, Set<string>>();
      const queryData = {
        alternateComposerProfile,
        composerProfile,
        contentPostsProfile,
        emptyPostsProfile,
        homeTimeline,
        nodes: storyPosts.map(withReactionViewerState),
      };

      const environment = new Environment({
        network: Network.create((request: RequestParameters, variables: Variables) => {
          if (request.name === 'SessionProviderQuery') {
            return Promise.resolve({
              data: {
                currentSession: {
                  __typename: 'Session',
                  id: 'session-production-reaction-targets',
                  selectedProfile: {
                    __typename: 'Profile',
                    id: selectedProfileId ?? 'profile-production-reaction-targets',
                  },
                },
                me: {
                  __typename: 'Account',
                  id: 'account-production-reaction-targets',
                  name: 'Reaction Target Story',
                },
              },
            } as GraphQLResponse);
          }
          if (request.name === 'PostsStoriesQuery') {
            return Promise.resolve({ data: queryData } as GraphQLResponse);
          }
          if (request.name === 'RepostActionRepostPostMutation') {
            const postId = String(variables.sourceId);
            setActionRequests((current) => [...current, { kind: 'repost', postId }]);
            return Promise.resolve({
              data: { repostPost: null },
              errors: [{ message: 'target verification repost failure' }],
            } as GraphQLResponse);
          }
          if (request.name === 'PostBookmarkActionCreateBookmarkMutation') {
            const input = variables.input as { postId: string };
            setActionRequests((current) => [
              ...current,
              { kind: 'bookmark', postId: input.postId },
            ]);
            return Promise.resolve({
              data: { createBookmark: null },
              errors: [{ message: 'target verification bookmark failure' }],
            } as GraphQLResponse);
          }
          if (request.name === 'PostReactionControllerAddReactionMutation') {
            const postId = String(variables.postId);
            const type = String(variables.type);
            const target = requireStoryPostById(storyPosts, postId);
            const selectedTypes = selectedTypesByPost.get(postId) ?? new Set<string>();
            selectedTypes.add(type);
            selectedTypesByPost.set(postId, selectedTypes);
            setRequests((current) => [...current, { postId, type }]);
            return Promise.resolve({
              data: {
                addReaction: {
                  post: {
                    __typename: 'Post',
                    id: postId,
                    reactionCounts: target.reactionCounts.map((entry) => ({
                      ...entry,
                      count: entry.count + (selectedTypes.has(entry.type) ? 1 : 0),
                    })),
                    viewerReactions: [...selectedTypes].map((selectedType) => ({
                      __typename: 'Reaction',
                      id: `reaction-${postId}-${selectedType}`,
                      type: selectedType,
                    })),
                  },
                  reaction: {
                    __typename: 'Reaction',
                    id: `reaction-${postId}-${type}`,
                    type,
                  },
                },
              },
            } as GraphQLResponse);
          }
          return Promise.resolve({ data: {} } as GraphQLResponse);
        }),
        store: new Store(new RecordSource()),
      });
      environment.commitPayload(postsStoriesOperation, queryData);
      return environment;
    },
    [],
  );

  return (
    <RelayActorProvider createEnvironment={createEnvironment}>
      <SessionProvider>
        <RelayActorBoundary>
          <Suspense fallback={<Text>Reaction target fixture를 불러오는 중입니다.</Text>}>
            <ProductionReactionMutationSurfaces />
          </Suspense>
        </RelayActorBoundary>
      </SessionProvider>
      <Text testID="production-reaction-request-log">{JSON.stringify(requests)}</Text>
      <Text testID="production-target-action-request-log">{JSON.stringify(actionRequests)}</Text>
    </RelayActorProvider>
  );
}

function ProductionReactionMutationSurfaces() {
  const data = usePostsStoryData();

  return (
    <Catalog>
      <View testID="production-home-reposts">
        <PostList home={data.home} />
      </View>
      <View testID="production-profile-reposts">
        <PostList profile={data.contentPostsProfile} />
      </View>
      <View testID="production-detail-ordinary">
        <PostLayout
          post={requireFragment(
            requirePostById(data.posts, shortPost.id).layout,
            'production ordinary detail',
          )}
        />
      </View>
      <View testID="production-detail-quote">
        <PostLayout
          post={requireFragment(
            requirePostById(data.posts, quotePost.id).layout,
            'production Quote detail',
          )}
        />
      </View>
      <View testID="production-detail-pure-repost">
        <PostLayout
          post={requireFragment(
            requirePostById(data.posts, pureRepost.id).layout,
            'production pure Repost detail',
          )}
        />
      </View>
    </Catalog>
  );
}

type ProductionBookmarkMutationMode =
  | 'success'
  | 'pending'
  | 'create-failure'
  | 'delete-failure'
  | 'delete-graphql-failure'
  | 'delete-partial-success';

function ProductionBookmarkMutationStory({
  initiallyBookmarked = false,
  mode = 'success',
}: {
  initiallyBookmarked?: boolean;
  mode?: ProductionBookmarkMutationMode;
}) {
  const [requests, setRequests] = useState<ProductionBookmarkRequest[]>([]);
  const createEnvironment = useCallback(
    (_nativeToken: string | null, selectedProfileId: string | null) => {
      let activeBookmarkId: string | null = initiallyBookmarked ? `bookmark-${shortPost.id}` : null;
      let createAttempts = 0;
      let deleteAttempts = 0;
      const posts = storyPosts.map(withReactionViewerState).map((candidate) =>
        candidate.id === shortPost.id
          ? {
              ...candidate,
              viewerBookmark: activeBookmarkId
                ? { __typename: 'Bookmark' as const, id: activeBookmarkId }
                : null,
            }
          : candidate,
      );
      const bookmarkHomeTimeline = {
        ...homeTimeline,
        edges: homeTimeline.edges.map((edge) => ({
          ...edge,
          node: posts.find((candidate) => candidate.id === edge.node.id) ?? edge.node,
        })),
      };
      const bookmarkContentPostsProfile = {
        ...contentPostsProfile,
        posts: {
          ...contentPostsProfile.posts,
          edges: contentPostsProfile.posts.edges.map((edge) => ({
            ...edge,
            node: posts.find((candidate) => candidate.id === edge.node.id) ?? edge.node,
          })),
        },
      };
      const queryData = {
        alternateComposerProfile,
        composerProfile,
        contentPostsProfile: bookmarkContentPostsProfile,
        emptyPostsProfile,
        homeTimeline: bookmarkHomeTimeline,
        nodes: posts,
      };

      const environment = new Environment({
        network: Network.create((request: RequestParameters, variables: Variables) => {
          if (request.name === 'SessionProviderQuery') {
            return Promise.resolve({
              data: {
                currentSession: {
                  __typename: 'Session',
                  id: 'session-production-bookmark',
                  selectedProfile: {
                    __typename: 'Profile',
                    id: selectedProfileId ?? 'profile-production-bookmark',
                  },
                },
                me: {
                  __typename: 'Account',
                  id: 'account-production-bookmark',
                  name: 'Bookmark Story',
                },
              },
            } as GraphQLResponse);
          }
          if (request.name === 'PostsStoriesQuery') {
            return Promise.resolve({ data: queryData } as GraphQLResponse);
          }
          if (request.name === 'PostBookmarkActionCreateBookmarkMutation') {
            const input = variables.input as { postId: string };
            setRequests((current) => [...current, { action: 'create', postId: input.postId }]);
            createAttempts += 1;
            if (mode === 'pending') {
              return new Promise<GraphQLResponse>(() => undefined);
            }
            if (mode === 'create-failure' && createAttempts === 1) {
              return Promise.reject(new Error('bookmark create failed'));
            }
            activeBookmarkId = `bookmark-${input.postId}`;
            return Promise.resolve({
              data: {
                createBookmark: {
                  bookmark: {
                    __typename: 'Bookmark',
                    id: activeBookmarkId,
                    post: {
                      __typename: 'Post',
                      id: input.postId,
                      viewerBookmark: { __typename: 'Bookmark', id: activeBookmarkId },
                    },
                  },
                },
              },
            } as GraphQLResponse);
          }
          if (request.name === 'PostBookmarkActionDeleteBookmarkMutation') {
            const input = variables.input as { id: string };
            setRequests((current) => [...current, { action: 'delete', bookmarkId: input.id }]);
            deleteAttempts += 1;
            if (mode === 'delete-failure' && deleteAttempts === 1) {
              return Promise.reject(new Error('bookmark delete failed'));
            }
            if (mode === 'delete-graphql-failure' && deleteAttempts === 1) {
              return Promise.resolve({
                data: { deleteBookmark: null },
                errors: [{ message: 'bookmark delete failed' }],
              } as GraphQLResponse);
            }
            activeBookmarkId = null;
            const response = {
              data: {
                deleteBookmark: {
                  requestedBookmarkId: input.id,
                  post: {
                    __typename: 'Post',
                    id: shortPost.id,
                    viewerBookmark: null,
                  },
                },
              },
            } as GraphQLResponse;
            if (mode === 'delete-partial-success') {
              return Promise.resolve({
                ...response,
                errors: [
                  {
                    message: 'viewerBookmark projection failed',
                    path: ['deleteBookmark', 'post', 'viewerBookmark'],
                  },
                ],
              } as GraphQLResponse);
            }
            return Promise.resolve(response);
          }
          return Promise.resolve({ data: {} } as GraphQLResponse);
        }),
        store: new Store(new RecordSource()),
      });
      environment.commitPayload(postsStoriesOperation, queryData);
      return environment;
    },
    [initiallyBookmarked, mode],
  );

  return (
    <RelayActorProvider createEnvironment={createEnvironment}>
      <SessionProvider>
        <RelayActorBoundary>
          <Suspense fallback={<Text>Bookmark fixture를 불러오는 중입니다.</Text>}>
            <ProductionBookmarkMutationContents />
          </Suspense>
        </RelayActorBoundary>
      </SessionProvider>
      <Text testID="production-bookmark-request-log">{JSON.stringify(requests)}</Text>
    </RelayActorProvider>
  );
}

function ProductionBookmarkMutationContents() {
  const data = usePostsStoryData();

  return (
    <PostComposerCoordinatorProvider owner="detail" profile={data.replyComposerProfile}>
      <PostLayout
        post={requireFragment(
          requirePostById(data.posts, shortPost.id).layout,
          'production Bookmark detail',
        )}
      />
    </PostComposerCoordinatorProvider>
  );
}

function ProductionBookmarkEnvironmentReplacementStory() {
  const staleFailure = useRef<((error: Error) => void) | null>(null);
  const [sessionId] = useState(
    () => `session-production-bookmark-environment-replacement-${crypto.randomUUID()}`,
  );
  const [requests, setRequests] = useState<ProductionBookmarkRequest[]>([]);
  const createEnvironment = useCallback(
    (_nativeToken: string | null, selectedProfileId: string | null) => {
      const profileId = selectedProfileId ?? 'profile-production-bookmark-environment-first';
      const queryData = {
        alternateComposerProfile,
        composerProfile,
        contentPostsProfile,
        emptyPostsProfile,
        homeTimeline,
        nodes: storyPosts.map(withReactionViewerState),
      };

      const environment = new Environment({
        network: Network.create((request: RequestParameters, variables: Variables) => {
          if (request.name === 'SessionProviderQuery') {
            return Promise.resolve({
              data: {
                currentSession: {
                  __typename: 'Session',
                  id: sessionId,
                  selectedProfile: {
                    __typename: 'Profile',
                    id: profileId,
                  },
                },
                me: {
                  __typename: 'Account',
                  id: 'account-production-bookmark',
                  name: 'Bookmark Environment Story',
                },
              },
            } as GraphQLResponse);
          }
          if (request.name === 'PostsStoriesQuery') {
            return Promise.resolve({ data: queryData } as GraphQLResponse);
          }
          if (request.name === 'PostBookmarkActionCreateBookmarkMutation') {
            const input = variables.input as { postId: string };
            setRequests((current) => [...current, { action: 'create', postId: input.postId }]);
            if (profileId === 'profile-production-bookmark-environment-first') {
              return Observable.create((sink) => {
                staleFailure.current = (error) => sink.error(error);
              });
            }
            const bookmarkId = `bookmark-${input.postId}-replacement`;
            return Promise.resolve({
              data: {
                createBookmark: {
                  bookmark: {
                    __typename: 'Bookmark',
                    id: bookmarkId,
                    post: {
                      __typename: 'Post',
                      id: input.postId,
                      viewerBookmark: { __typename: 'Bookmark', id: bookmarkId },
                    },
                  },
                },
              },
            } as GraphQLResponse);
          }
          return Promise.resolve({ data: {} } as GraphQLResponse);
        }),
        store: new Store(new RecordSource()),
      });
      environment.commitPayload(postsStoriesOperation, queryData);
      return environment;
    },
    [sessionId],
  );

  return (
    <RelayActorProvider createEnvironment={createEnvironment}>
      <View>
        <SessionProvider>
          <RelayActorBoundary>
            <Suspense fallback={<Text>Bookmark Environment fixture를 불러오는 중입니다.</Text>}>
              <ProductionBookmarkMutationContents />
            </Suspense>
          </RelayActorBoundary>
        </SessionProvider>
        <ProductionBookmarkEnvironmentReplacementControls />
        <Pressable
          accessibilityLabel="이전 Store 요청 실패"
          accessibilityRole="button"
          onPress={() => staleFailure.current?.(new Error('stale bookmark failure'))}
        >
          <Text>이전 Store 요청 실패</Text>
        </Pressable>
        <Text testID="production-bookmark-request-log">{JSON.stringify(requests)}</Text>
      </View>
    </RelayActorProvider>
  );
}

function ProductionBookmarkEnvironmentReplacementControls() {
  const { resetActor } = useRelayActor();

  return (
    <Pressable
      accessibilityLabel="두 번째 Profile Store로 전환"
      accessibilityRole="button"
      onPress={() => resetActor('profile-production-bookmark-environment-second')}
    >
      <Text>두 번째 Profile Store로 전환</Text>
    </Pressable>
  );
}

type PostActionSessionState = 'error' | 'guest' | 'profile';

function ProductionPostActionSessionBoundaryStory({
  postId = shortPost.id,
  state,
}: {
  postId?: string;
  state: PostActionSessionState;
}) {
  const data = usePostsStoryData();
  const [profileResolutionCount, setProfileResolutionCount] = useState(0);
  const contents = (
    <PostActionAuthenticationProvider>
      <PostComposerCoordinatorProvider owner="list" profile={null}>
        <View testID="production-session-action-post">
          <PostListItem
            post={requireFragment(
              requirePostById(data.posts, postId).listItem,
              'session action boundary Post',
            )}
            presentation="wide"
          />
        </View>
      </PostComposerCoordinatorProvider>
      <Text testID="profile-resolution-count">{profileResolutionCount}</Text>
    </PostActionAuthenticationProvider>
  );

  return (
    <ShellChromeProvider
      navigationDrawerOpen={false}
      openNavigationDrawer={() => undefined}
      openProfileSwitcher={() => setProfileResolutionCount((count) => count + 1)}
      registerHomeReselection={() => () => undefined}
      reselectHome={() => undefined}
    >
      {state === 'error' ? <SessionErrorProvider>{contents}</SessionErrorProvider> : contents}
    </ShellChromeProvider>
  );
}

function RepostQuotePresentationStory({ postId }: { postId: string }) {
  const post = requirePostById(usePostsStoryData().posts, postId);

  return (
    <Catalog>
      <StoryPathname testID="presentation-story-pathname" />
      <PostSourcePresentationView
        post={requireFragment(post.sourcePresentation, 'Post Source presentation')}
      />
    </Catalog>
  );
}

function ComposerStory() {
  return (
    <Catalog>
      <PostComposerController
        onExpand={() => undefined}
        onRequestClose={() => undefined}
        presentation="rail"
        profile={usePostsStoryData().composerProfile}
      />
    </Catalog>
  );
}

function ProductionComposerAdapterStory() {
  const [acceptedRequestCount, setAcceptedRequestCount] = useState(0);
  const data = useLazyLoadQuery<PostsProductionComposerAdapterStoryQuery>(
    ProductionComposerAdapterStoryQuery,
    {},
  );
  if (data.composerProfile?.__typename !== 'Profile') {
    throw new Error('Production Composer adapter story requires a profile.');
  }

  return (
    <Catalog>
      <PostComposerController
        onExpand={() => undefined}
        onPostRequestAccepted={() => setAcceptedRequestCount((count) => count + 1)}
        onRequestClose={() => undefined}
        presentation="rail"
        profile={requireFragment(data.composerProfile.composer, 'production composer profile')}
      />
      <Text testID="production-composer-accepted-count">{acceptedRequestCount}</Text>
    </Catalog>
  );
}

function ProductionComposerDefaultVisibilityUpdateStory() {
  const environment = useRelayEnvironment();
  return (
    <>
      <ProductionComposerAdapterStory />
      {(['PUBLIC', 'FOLLOWERS'] as const).map((visibility) => (
        <Pressable
          accessibilityRole="button"
          key={visibility}
          onPress={() =>
            commitLocalUpdate(environment, (store) => {
              store
                .get('profile-composer')
                ?.getLinkedRecord('private')
                ?.setValue(visibility, 'defaultPostVisibility');
            })
          }
        >
          <Text>설정에서 기본 공개 범위를 {visibility}(으)로 저장</Text>
        </Pressable>
      ))}
    </>
  );
}

function ComposerRailMediaFocusStory() {
  const [presentation, setPresentation] = useState<'overlay' | 'rail'>('rail');
  const profile = usePostsStoryData().composerProfile;

  return (
    <View style={{ width: presentation === 'rail' ? 350 : 640 }}>
      {presentation === 'rail' ? (
        <PostComposerController
          onExpand={() => setPresentation('overlay')}
          onRequestClose={() => setPresentation('rail')}
          presentation="rail"
          profile={profile}
        />
      ) : (
        <PostComposerController
          onRequestClose={() => setPresentation('rail')}
          presentation="overlay"
          profile={profile}
        />
      )}
    </View>
  );
}

function ContentWarningRevealStory() {
  return (
    <Catalog>
      <PostContentRenderer
        bodyText="가림 해제 뒤 표시되는 #원문 본문입니다."
        contentWarning="민감한 내용이 포함되어 있습니다."
        document={{
          version: 1,
          summary: null,
          body: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', text: '가림 해제 뒤 표시되는 ' },
                  {
                    type: 'hashtag',
                    attrs: {
                      hashtagId: '019f6678-86fa-709b-984e-1520766b8447',
                      token: '#원문',
                    },
                  },
                  { type: 'text', text: ' 본문입니다.' },
                ],
              },
            ],
          },
        }}
        media={[
          {
            altText: '가림 해제 뒤 표시되는 이미지',
            id: 'content-warning-media',
            url: postMediaImageUri,
          },
        ]}
        mentionedProfiles={[]}
        postId="content-warning-story-post"
      />
    </Catalog>
  );
}

function PostMediaProtectionStory() {
  return (
    <Catalog>
      <PostContentRenderer
        bodyText="오늘 산책길에서 찍은 사진이에요."
        contentWarning={null}
        document={null}
        media={[
          {
            aiProhibitFilterApplied: true,
            altText: '필터가 적용된 이미지',
            id: 'post-media-protection-filtered',
            url: postMediaImageUri,
          },
          {
            aiProhibitFilterApplied: false,
            altText: '필터가 적용되지 않은 이미지',
            id: 'post-media-protection-unfiltered',
            url: postMediaImageUri,
          },
          {
            aiProhibitFilterApplied: null,
            altText: '적용 상태를 알 수 없는 이미지',
            id: 'post-media-protection-unknown',
            url: postMediaImageUri,
          },
        ]}
        mentionedProfiles={[]}
        postId="post-media-protection-story-post"
      />
    </Catalog>
  );
}

function ContentWarningSourcePreviewStory() {
  const source = requirePostById(usePostsStoryData().posts, contentWarningSourcePreviewPost.id);

  return (
    <Catalog>
      <PostSourcePreview
        source={requireFragment(source.sourcePreview, 'Content Warning Source preview')}
      />
    </Catalog>
  );
}

function ContentWarningConsumerIntegrationStory() {
  const post = requirePostById(usePostsStoryData().posts, contentWarningPost.id);

  return (
    <Catalog>
      <StoryPathname testID="content-warning-list-pathname" />
      <View testID="content-warning-list-surface">
        <PostListItem
          post={requireFragment(post.listItem, 'Content Warning list item consumer')}
          presentation="wide"
        />
      </View>
      <View testID="content-warning-layout-surface">
        <PostLayout post={requireFragment(post.layout, 'Content Warning PostLayout consumer')} />
      </View>
    </Catalog>
  );
}

function ContentWarningQuoteIndependentLifecycleStory() {
  const post = requirePostById(usePostsStoryData().posts, contentWarningQuotePost.id);

  return (
    <Catalog>
      <View testID="content-warning-quote-list-surface">
        <PostListItem
          post={requireFragment(post.listItem, 'Content Warning Quote list item consumer')}
          presentation="wide"
        />
      </View>
      <View testID="content-warning-quote-layout-surface">
        <PostLayout
          post={requireFragment(post.layout, 'Content Warning Quote PostLayout consumer')}
        />
      </View>
    </Catalog>
  );
}

function ComposerPickerUnmountStory() {
  const [composerVisible, setComposerVisible] = useState(true);
  const profile = usePostsStoryData().composerProfile;

  return (
    <Catalog>
      <Pressable
        accessibilityLabel="Composer 닫기"
        accessibilityRole="button"
        onPress={() => setComposerVisible(false)}
      >
        <Text>Composer 닫기</Text>
      </Pressable>
      {composerVisible ? <PostComposerController profile={profile} /> : null}
    </Catalog>
  );
}

function ReplyModalPresentationStory({
  mode = 'reply',
  parentId = shortPost.id,
}: {
  mode?: 'quote' | 'reply';
  parentId?: string;
}) {
  const [open, setOpen] = useState(true);
  const triggerRef = useRef<View>(null);
  const data = usePostsStoryData();
  const parent = requireFragment(
    requirePostById(data.posts, parentId).replySurface,
    'Reply Composer Parent',
  );

  return (
    <Catalog>
      <Pressable
        accessibilityLabel="Reply modal 다시 열기"
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        ref={triggerRef}
      >
        <Text>Reply modal 다시 열기</Text>
      </Pressable>
      <ReplyComposerSurface
        mode={mode}
        onRequestClose={() => setOpen(false)}
        open={open}
        parent={parent}
        profile={data.replyComposerProfile}
        triggerRef={triggerRef}
      />
      <Text testID="reply-modal-open-state">{open ? 'open' : 'closed'}</Text>
    </Catalog>
  );
}

const composerMediaAsset = {
  height: 96,
  uri: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="96" height="96"%3E%3Crect width="96" height="96" fill="%236b7280"/%3E%3C/svg%3E',
  width: 96,
};

function createComposerMediaFile(fileName: string): File {
  const encodedSvg = composerMediaAsset.uri.split(',', 2)[1];
  if (!encodedSvg) {
    throw new Error('Missing composer media fixture data.');
  }

  return new File([decodeURIComponent(encodedSvg)], fileName, { type: 'image/svg+xml' });
}

function createComposerPickerAsset(fileName: string) {
  const file = createComposerMediaFile(fileName);
  return {
    ...composerMediaAsset,
    file,
    mimeType: file.type,
    uri: URL.createObjectURL(file),
  };
}

function isImageUploadPut(input: RequestInfo | URL, init?: RequestInit): boolean {
  return init?.method === 'PUT' && String(input).startsWith('https://upload.example/');
}

function installImageUploadFetch(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
) {
  const originalFetch = globalThis.fetch;
  const upload = fn(handler);
  globalThis.fetch = async (input, init) =>
    isImageUploadPut(input, init) ? upload(input, init) : originalFetch(input, init);
  return { originalFetch, upload };
}

function ComposerMediaStatesStory() {
  const [media, setMedia] = useState<ComposerMediaItem[]>([
    { altText: '', asset: composerMediaAsset, key: 'uploading', state: 'uploading' },
    {
      altText: '회색 이미지의 대체 텍스트',
      asset: composerMediaAsset,
      key: 'ready',
      mediaId: 'media-ready',
      state: 'ready',
    },
    {
      altText: '',
      asset: composerMediaAsset,
      failure: { reason: 'file-too-large', stage: 'transfer' },
      key: 'failed',
      state: 'failed',
    },
  ]);
  const [sensitiveMedia, setSensitiveMedia] = useState(true);

  return (
    <Catalog>
      <PostComposerMediaItems
        disabled={false}
        media={media}
        onAltTextChange={(key, altText) =>
          setMedia((items) => items.map((item) => (item.key === key ? { ...item, altText } : item)))
        }
        onRemove={(key) => setMedia((items) => items.filter((item) => item.key !== key))}
        onRetry={(item) =>
          setMedia((items) =>
            items.map((candidate) =>
              candidate.key === item.key && candidate.kind !== 'existing'
                ? { ...candidate, state: 'uploading' }
                : candidate,
            ),
          )
        }
        onSensitiveMediaChange={setSensitiveMedia}
        sensitiveMedia={sensitiveMedia}
      />
    </Catalog>
  );
}

function ReplyListSurfaceStory() {
  const data = usePostsStoryData();

  return (
    <Catalog>
      <StoryPathname testID="reply-success-pathname" />
      <PostList home={data.home} replyProfile={data.replyComposerProfile} />
    </Catalog>
  );
}

type ReplyComposerRequest = PostComposerCreatePostInput;

function ReplyComposerContractStory({
  defaultPostVisibility = 'UNLISTED',
}: {
  defaultPostVisibility?: 'FOLLOWERS' | 'PUBLIC' | 'UNLISTED';
} = {}) {
  const [acceptedRequestCount, setAcceptedRequestCount] = useState(0);
  const [requests, setRequests] = useState<ReplyComposerRequest[]>([]);
  const fixtureProfile =
    defaultPostVisibility === 'PUBLIC' ? composerPublicProfile : composerProfile;
  const environment = useMemo(() => {
    let nextMediaId = 0;
    return new Environment({
      network: Network.create((request: RequestParameters, variables: Variables) => {
        if (request.name === 'PostsStoriesQuery') {
          return Promise.resolve({
            data: {
              alternateComposerProfile,
              composerProfile: fixtureProfile,
              contentPostsProfile,
              emptyPostsProfile,
              homeTimeline,
              nodes: storyPosts.map(withReactionViewerState),
            },
          } as GraphQLResponse);
        }
        if (request.name === 'PostComposerCreatePostMutation') {
          const input = variables.input as ReplyComposerRequest;
          setRequests((current) => [...current, input]);
          return Promise.resolve(
            acceptedCreatePostResponse(variables as PostComposerCreatePostMutation$variables),
          );
        }
        if (request.name === 'PostComposerIssueMediaUploadUrlMutation') {
          nextMediaId += 1;
          return Promise.resolve({
            data: {
              issueMediaUploadUrl: {
                media: { id: `media-reply-story-${nextMediaId}` },
                uploadUrl: `https://upload.example/reply/${nextMediaId}`,
              },
            },
          } as GraphQLResponse);
        }
        if (request.name === 'PostComposerCompleteMediaUploadMutation') {
          const input = variables.input as Readonly<{ id: string }>;
          return Promise.resolve({
            data: { completeMediaUpload: { media: { id: input.id, state: 'READY' } } },
          } as GraphQLResponse);
        }
        return Promise.resolve({ data: {} } as GraphQLResponse);
      }),
      store: new Store(new RecordSource()),
    });
  }, [fixtureProfile]);

  return (
    <RelayEnvironmentProvider environment={environment}>
      <Suspense fallback={<Text>Reply Composer fixture를 불러오는 중입니다.</Text>}>
        <ReplyComposerContractContents
          onPostRequestAccepted={() => setAcceptedRequestCount((count) => count + 1)}
        />
      </Suspense>
      <Text testID="reply-composer-request-log">{JSON.stringify(requests)}</Text>
      <Text testID="reply-composer-accepted-count">{acceptedRequestCount}</Text>
    </RelayEnvironmentProvider>
  );
}

function ReplyComposerContractContents({
  onPostRequestAccepted,
}: {
  onPostRequestAccepted: () => void;
}) {
  const { composerProfile } = usePostsStoryData();

  return (
    <PostComposerController
      onPostRequestAccepted={onPostRequestAccepted}
      profile={composerProfile}
      replyParentId="post-parent"
      replyParentVisibility="UNLISTED"
    />
  );
}

function ReplyComposerContextIsolationStory() {
  const [acceptedRequestCount, setAcceptedRequestCount] = useState(0);
  const [requests, setRequests] = useState<ReplyComposerRequest[]>([]);
  const [firstCommittedBody, setFirstCommittedBody] = useState<string | null>(null);
  const [alternateProfile, setAlternateProfile] = useState(false);
  const [parentId, setParentId] = useState('post-parent-a');
  const composerRoot = useRef<View>(null);
  const captureNextCommit = useRef(false);
  const environment = useMemo(
    () =>
      new Environment({
        network: Network.create(async (request: RequestParameters, variables: Variables) => {
          if (request.name === 'PostsStoriesQuery') {
            return {
              data: {
                alternateComposerProfile,
                composerProfile,
                contentPostsProfile,
                emptyPostsProfile,
                homeTimeline,
                nodes: storyPosts.map(withReactionViewerState),
              },
            } as GraphQLResponse;
          }
          if (request.name === 'PostComposerCreatePostMutation') {
            const input = variables as PostComposerCreatePostMutation$variables;
            setRequests((current) => [...current, input.input]);
            await new Promise((resolve) => setTimeout(resolve, 200));
            return acceptedCreatePostResponse(input);
          }
          if (request.name === 'PostComposerIssueMediaUploadUrlMutation') {
            return {
              data: {
                issueMediaUploadUrl: {
                  media: { id: 'media-reply-context' },
                  uploadUrl: 'https://upload.example/reply-context',
                },
              },
            } as GraphQLResponse;
          }
          if (request.name === 'PostComposerCompleteMediaUploadMutation') {
            return {
              data: {
                completeMediaUpload: {
                  media: { id: 'media-reply-context', state: 'READY' },
                },
              },
            } as GraphQLResponse;
          }
          return { data: {} } as GraphQLResponse;
        }),
        store: new Store(new RecordSource()),
      }),
    [],
  );

  return (
    <RelayEnvironmentProvider environment={environment}>
      <View ref={composerRoot}>
        <Profiler
          id="reply-context-composer"
          onRender={() => {
            if (!captureNextCommit.current) {
              return;
            }
            const root = composerRoot.current as unknown as HTMLElement | null;
            const body = root?.querySelector<HTMLTextAreaElement>('[aria-label="답글 본문"]');
            if (!body) {
              return;
            }
            captureNextCommit.current = false;
            setFirstCommittedBody(body.value);
          }}
        >
          <Suspense fallback={<Text>Reply Composer context fixture를 불러오는 중입니다.</Text>}>
            <ReplyComposerContextIsolationContents
              alternateProfile={alternateProfile}
              onPostRequestAccepted={() => setAcceptedRequestCount((count) => count + 1)}
              parentId={parentId}
            />
          </Suspense>
        </Profiler>
      </View>
      <Text testID="reply-context-request-log">{JSON.stringify(requests)}</Text>
      <Pressable
        accessibilityLabel="다른 Parent로 전환"
        accessibilityRole="button"
        onPress={() => {
          captureNextCommit.current = true;
          setAlternateProfile(true);
          setParentId('post-parent-b');
        }}
      >
        <Text>다른 Parent로 전환</Text>
      </Pressable>
      <Text testID="reply-context-first-committed-body">{JSON.stringify(firstCommittedBody)}</Text>
      <Text testID="reply-context-accepted-count">{acceptedRequestCount}</Text>
    </RelayEnvironmentProvider>
  );
}

function ReplyComposerContextIsolationContents({
  alternateProfile,
  onPostRequestAccepted,
  parentId,
}: {
  alternateProfile: boolean;
  onPostRequestAccepted: () => void;
  parentId: string;
}) {
  const data = usePostsStoryData();

  return (
    <PostComposerController
      onPostRequestAccepted={onPostRequestAccepted}
      profile={alternateProfile ? data.alternateComposerProfile : data.composerProfile}
      replyParentId={parentId}
      replyParentVisibility="UNLISTED"
    />
  );
}

function createReplyComposerEnvironment({
  mutationDelay,
  queryDelay = 0,
}: {
  mutationDelay: number;
  queryDelay?: number;
}) {
  return new Environment({
    network: Network.create(async (request: RequestParameters, variables: Variables) => {
      if (request.name === 'PostsStoriesQuery') {
        await new Promise((resolve) => setTimeout(resolve, queryDelay));
        return {
          data: {
            alternateComposerProfile,
            composerProfile,
            contentPostsProfile,
            emptyPostsProfile,
            homeTimeline,
            nodes: storyPosts.map(withReactionViewerState),
          },
        } as GraphQLResponse;
      }
      if (request.name === 'PostComposerCreatePostMutation') {
        await new Promise((resolve) => setTimeout(resolve, mutationDelay));
        return acceptedCreatePostResponse(variables as PostComposerCreatePostMutation$variables);
      }
      if (request.name === 'PostComposerIssueMediaUploadUrlMutation') {
        return {
          data: {
            issueMediaUploadUrl: {
              media: { id: 'media-reply-environment' },
              uploadUrl: 'https://upload.example/reply-environment',
            },
          },
        } as GraphQLResponse;
      }
      if (request.name === 'PostComposerCompleteMediaUploadMutation') {
        return {
          data: {
            completeMediaUpload: {
              media: { id: 'media-reply-environment', state: 'READY' },
            },
          },
        } as GraphQLResponse;
      }
      return { data: {} } as GraphQLResponse;
    }),
    store: new Store(new RecordSource()),
  });
}

function ReplyComposerEnvironmentIsolationStory() {
  const [closeRequests, setCloseRequests] = useState(0);
  const [environment, setEnvironment] = useState(() =>
    createReplyComposerEnvironment({ mutationDelay: 200 }),
  );
  const [firstCommittedState, setFirstCommittedState] = useState<{
    body: string;
    closeDisabled: boolean;
  } | null>(null);
  const captureNextCommit = useRef(false);
  const environmentGenerationRef = useRef(0);

  return (
    <RelayEnvironmentBoundary environment={environment} generationRef={environmentGenerationRef}>
      <View>
        <Suspense fallback={<Text>새 Reply Composer 문맥을 불러오는 중입니다.</Text>}>
          <ReplyComposerEnvironmentIsolationContents
            onSurfaceRender={() => {
              if (!captureNextCommit.current) {
                return;
              }
              const body = document.querySelector<HTMLTextAreaElement>('[aria-label="답글 본문"]');
              const close = document.querySelector<HTMLButtonElement>('[aria-label="닫기"]');
              if (!body || !close) {
                return;
              }
              captureNextCommit.current = false;
              setFirstCommittedState({ body: body.value, closeDisabled: close.disabled });
            }}
            onRequestClose={() => setCloseRequests((current) => current + 1)}
          />
        </Suspense>
      </View>
      <Pressable
        accessibilityLabel="Relay Environment 교체"
        accessibilityRole="button"
        onPress={() => {
          captureNextCommit.current = true;
          environmentGenerationRef.current += 1;
          setEnvironment(createReplyComposerEnvironment({ mutationDelay: 0, queryDelay: 400 }));
        }}
      >
        <Text>Relay Environment 교체</Text>
      </Pressable>
      <Text testID="reply-environment-first-committed-state">
        {JSON.stringify(firstCommittedState)}
      </Text>
      <Text testID="reply-environment-close-log">{closeRequests}</Text>
    </RelayEnvironmentBoundary>
  );
}

function ReplyComposerEnvironmentIsolationContents({
  onRequestClose,
  onSurfaceRender,
}: {
  onRequestClose: () => void;
  onSurfaceRender: () => void;
}) {
  const data = usePostsStoryData();
  const parent = requireFragment(
    requirePostById(data.posts, shortPost.id).replySurface,
    'Environment Reply Composer Parent',
  );

  return (
    <Profiler id="reply-environment-surface" onRender={onSurfaceRender}>
      <ReplyComposerSurface
        onRequestClose={onRequestClose}
        open
        parent={parent}
        profile={data.replyComposerProfile}
      />
    </Profiler>
  );
}

function LinkedPostListItemStory() {
  const { posts } = usePostsStoryData();

  return (
    <Catalog>
      <StoryPathname testID="current-story-pathname" />
      <PostListItem
        post={requireFragment(requirePost(posts, 14).listItem, 'linked post item')}
        presentation="wide"
      />
    </Catalog>
  );
}

function LongPureRepostListItemStory() {
  const { posts } = usePostsStoryData();

  return (
    <Catalog>
      <PostListItem
        post={requireFragment(
          requirePostById(posts, longPureRepost.id).listItem,
          'long pure repost list item',
        )}
        presentation="mobile"
      />
    </Catalog>
  );
}

function ProductionPostListItemStory({
  postId,
  presentation,
}: {
  postId: string;
  presentation: 'mobile' | 'wide';
}) {
  const { posts, replyComposerProfile } = usePostsStoryData();

  return (
    <PostComposerCoordinatorProvider owner="list" profile={replyComposerProfile}>
      <PostMediaViewerHostProvider>
        <Catalog>
          <StoryPathname testID="presentation-story-pathname" />
          <PostListItem
            post={requireFragment(
              requirePostById(posts, postId).listItem,
              `production post list item ${postId}`,
            )}
            presentation={presentation}
          />
        </Catalog>
      </PostMediaViewerHostProvider>
    </PostComposerCoordinatorProvider>
  );
}

function QuoteListSurfaceStory() {
  const data = usePostsStoryData();
  const post = requireFragment(
    requirePostById(data.posts, shortPost.id).listItem,
    'Quote list surface Post',
  );

  return (
    <PostComposerCoordinatorProvider owner="list" profile={data.replyComposerProfile}>
      <Catalog>
        <StoryPathname testID="quote-success-pathname" />
        <PostListItem post={post} presentation="wide" />
      </Catalog>
    </PostComposerCoordinatorProvider>
  );
}

function PostMediaViewerRevisionStory() {
  const environment = useRelayEnvironment();
  const phase = useRef(0);
  const originalContent = mediaViewerThreadCurrentPost.content!;

  return (
    <>
      <ProductionPostListItemStory postId={mediaViewerThreadCurrentPost.id} presentation="mobile" />
      <Pressable
        accessibilityLabel="Viewer Content 상태 전환"
        accessibilityRole="button"
        onPress={() => {
          commitLocalUpdate(environment, (store) => {
            const postRecord = store.get(mediaViewerThreadCurrentPost.id);
            if (!postRecord) {
              throw new Error('Viewer Host Post fixture가 필요합니다.');
            }
            if (phase.current === 0) {
              postRecord.setValue(null, 'content');
            } else if (phase.current === 1) {
              const contentRecord = store.get(originalContent.id);
              if (!contentRecord) {
                throw new Error('Viewer Host Content fixture가 필요합니다.');
              }
              postRecord.setLinkedRecord(contentRecord, 'content');
            } else {
              const contentRecord = store.create(
                'content-post-media-viewer-quote-revision',
                'PostContent',
              );
              contentRecord.setValue('content-post-media-viewer-quote-revision', 'id');
              contentRecord.setValue(longBody, 'bodyText');
              contentRecord.setLinkedRecords([], 'mentionedProfiles');
              contentRecord.setLinkedRecords(
                originalContent.media!.map((media, index) => {
                  const mediaRecord = store.create(`viewer-revision-media-${index}`, 'Media');
                  mediaRecord.setValue(`revision ${index + 1}`, 'altText');
                  mediaRecord.setValue(`viewer-revision-media-${index}`, 'id');
                  mediaRecord.setValue(postMediaImageUri, 'url');
                  return mediaRecord;
                }),
                'media',
              );
              postRecord.setLinkedRecord(contentRecord, 'content');
            }
            phase.current += 1;
          });
        }}
        testID="post-media-viewer-content-transition"
      >
        <Text>Viewer Content 상태 전환</Text>
      </Pressable>
    </>
  );
}

function DirectPostMediaViewerStory({
  postId,
  selectedIndex,
}: {
  postId: string;
  selectedIndex: number;
}) {
  const { posts } = usePostsStoryData();
  const node = requirePostById(posts, postId);
  const storyPost = requireStoryPostById(storyPosts, postId);
  const [open, setOpen] = useState(true);
  const originRef = useRef<View>(null);
  const content = storyPost.content;
  if (!content?.media?.length) {
    throw new Error(`Direct Post Media Viewer fixture ${postId} needs Media.`);
  }
  return (
    <Catalog>
      <Pressable
        accessibilityLabel="이미지 뷰어 다시 열기"
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        ref={originRef}
      >
        <Text>이미지 뷰어 다시 열기</Text>
      </Pressable>
      {open ? (
        <PostMediaViewer
          fallbackFocus={originRef}
          onClose={() => setOpen(false)}
          originControl={originRef}
          selectedIndex={selectedIndex}
        >
          <PostMediaViewerContent
            actionBar={
              <PostActionSurface
                reactionSummaryStyle={{ display: 'none' }}
                socialActionTarget={requireFragment(node.actionSurface, 'viewer action surface')}
              />
            }
            post={requireFragment(node.viewer, 'viewer Post')}
            wideDetail={null}
          />
        </PostMediaViewer>
      ) : null}
    </Catalog>
  );
}

function StoryPathname({ testID }: { testID: string }) {
  return (
    <Text style={{ display: 'none' }} testID={testID}>
      {usePathname()}
    </Text>
  );
}

function PostLayoutEditedStory() {
  const { posts } = usePostsStoryData();

  return (
    <PostLayout
      post={requireFragment(requirePostById(posts, editedPost.id).layout, 'post layout edited')}
    />
  );
}

function PostLayoutReactionSummaryStory() {
  const { posts } = usePostsStoryData();

  return (
    <PostLayout
      post={requireFragment(
        requirePostById(posts, postLayoutReactionPost.id).layout,
        'post layout reaction summary',
      )}
    />
  );
}

function ThreadCatalog() {
  const { posts } = usePostsStoryData();

  return (
    <Catalog width={600}>
      <Section title="Reply thread · current anchor">
        <PostThreadLayout
          ancestors={threadItems.ancestors.map((item) => ({
            ...item,
            post: requirePostById(posts, item.id),
          }))}
          current={{
            ...threadItems.current,
            post: requirePostById(posts, threadItems.current.id),
          }}
          descendants={threadItems.descendants.map((item) => ({
            ...item,
            post: requirePostById(posts, item.id),
          }))}
          presentation="wide"
          renderPost={({ item, role }) => (
            <View>
              {role === 'current' ? (
                <View testID={`post-thread-renderer-detail-${item.id}`}>
                  <PostLayout post={requireFragment(item.post.layout, 'thread current layout')} />
                </View>
              ) : (
                <View testID={`post-thread-renderer-list-${item.id}`}>
                  <PostListItem
                    post={requireFragment(item.post.listItem, 'thread list item')}
                    presentation="wide"
                    showDivider={false}
                    showReplyAttribution={false}
                  />
                </View>
              )}
              {item.post.repostSource ? (
                <View testID={`reply-quote-source-subtree-${item.post.repostSource.id}`} />
              ) : null}
            </View>
          )}
        />
      </Section>
    </Catalog>
  );
}

function ThreadNavigationCatalog() {
  const [selectedPostId, setSelectedPostId] = useState('없음');
  const items = [
    { connectedToPrevious: false, id: 'thread-current', post: '현재 Post' },
    { connectedToPrevious: true, id: 'thread-child', post: '하위 Reply' },
  ] as const;

  return (
    <Catalog width={390}>
      <PostThreadLayout
        ancestors={[]}
        current={items[0]}
        descendants={[items[1]]}
        presentation="wide"
        renderPost={({ item }) => (
          <Pressable
            accessibilityLabel={`${item.post} 상세 선택`}
            accessibilityRole="link"
            onPress={() => setSelectedPostId(item.id)}
          >
            <Text>{item.post}</Text>
          </Pressable>
        )}
      />
      <Text testID="selected-thread-post">{selectedPostId}</Text>
    </Catalog>
  );
}

const defaultStoryProfile = profile({ id: 'profile-story' });
const defaultSession = shellQuery({
  profiles: [defaultStoryProfile],
  selectedProfile: defaultStoryProfile,
});
const mediaViewerThreadCurrentPost = {
  ...withReactionViewerState(mediaViewerQuotePost),
  replyParent: { __typename: 'Post' as const, id: routeParentPost.id },
};
const mediaViewerThreadMediaReply = {
  ...post({
    bodyDocument: {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Media Reply' }] },
        { type: 'media', attrs: { mediaId: 'media-viewer-thread-reply-asset' } },
      ],
    },
    bodyText: '주변 Reply Media 본문',
    id: 'media-viewer-thread-reply',
    media: [
      {
        __typename: 'Media',
        altText: '주변 Reply 이미지',
        id: 'media-viewer-thread-reply-asset',
        url: postMediaImageUri,
      },
    ],
    replyParent: {
      __typename: 'Post',
      id: mediaViewerThreadCurrentPost.id,
      profile: mediaViewerThreadCurrentPost.profile,
    },
  }),
  viewerReactions: [],
};
const mediaViewerThreadNextReply = {
  ...post({
    bodyText: 'Viewer 오른쪽 scroller로 불러온 Reply',
    id: 'media-viewer-thread-next-reply',
    replyParent: {
      __typename: 'Post',
      id: mediaViewerThreadMediaReply.id,
      profile: mediaViewerThreadMediaReply.profile,
    },
  }),
  viewerReactions: [],
};
const postMediaViewerThreadResponseData = {
  currentSession: defaultSession.currentSession,
  node: {
    ...mediaViewerThreadCurrentPost,
    replyAncestors: [routeParentPost, routeRootPost],
    replyDescendants: {
      edges: [{ cursor: mediaViewerThreadMediaReply.id, node: mediaViewerThreadMediaReply }],
      pageInfo: { endCursor: mediaViewerThreadMediaReply.id, hasNextPage: true },
    },
  },
};
const postMediaViewerThreadRetryErrorResponse = { error: 'Viewer thread fixture failure' };
const postMediaViewerThreadRetryResponse = fn(
  (): { data?: unknown; error?: string } => postMediaViewerThreadRetryErrorResponse,
);
const postMediaViewerHostResponseData = {
  surface: mediaViewerThreadCurrentPost,
};
const postMediaViewerThreadNextPageData = {
  node: {
    ...mediaViewerThreadCurrentPost,
    replyAncestors: [routeParentPost, routeRootPost],
    replyDescendants: {
      edges: [{ cursor: mediaViewerThreadNextReply.id, node: mediaViewerThreadNextReply }],
      pageInfo: { endCursor: null, hasNextPage: false },
    },
  },
};
const postMediaViewerSingleHostResponseData = {
  surface: withReactionViewerState(requireStoryPostById(storyPosts, 'media-text')),
};
const postsStoryRelayData = {
  alternateComposerProfile,
  composerProfile,
  contentPostsProfile,
  currentSession: defaultSession.currentSession,
  deletionHomeTimeline,
  deletionProfile,
  emptyPostsProfile,
  homeTimeline,
  me: defaultSession.me,
  nodes: storyPosts.map(withReactionViewerState),
};
const guestPostActionRelayData = {
  ...postsStoryRelayData,
  currentSession: null,
  me: null,
};
const profileResolutionSession = shellQuery({ selectedProfile: null });
const profileResolutionPostActionRelayData = {
  ...postsStoryRelayData,
  currentSession: profileResolutionSession.currentSession,
  me: profileResolutionSession.me,
};
const deletionOwnerSession = shellQuery();
const deletionOwnerRelayData = {
  ...postsStoryRelayData,
  currentSession: deletionOwnerSession.currentSession,
  homeTimeline: deletionHomeTimeline,
  me: deletionOwnerSession.me,
};
const postListPaginationRelayData = {
  ...postsStoryRelayData,
  contentPostsProfile: paginationProfile,
  homeTimeline: paginationHomeTimeline,
};
const meta = {
  beforeEach: () => {
    generatedPostRequestIdSequence = 0;
    mocked(trackAnalytics).mockClear();
    mocked(startWebLogin).mockReset();
    mocked(startWebLogin).mockImplementation(() => undefined);
    quoteMutationRequestObserver.mockClear();
    postComposerMutationRequestObserver.mockClear();
    postDetailQueryRequestObserver.mockClear();
    actionBarNavigationObserver.mockClear();
    resetClipboardMock();
    resetImagePickerMock();
  },
  component: PostCatalog,
  excludeStories: [
    'ActionBarPostNavigation',
    'ActionBarQuoteNavigation',
    'ActionBarRepostNavigation',
    'ActionBarRepostOfQuoteNavigation',
    'ActionBarThreadNavigation',
    'ActionBarPendingNavigation',
    'VisibilityListRows',

    'AuthorNavigationLongName',
    'AuthorNavigationLongHandle',
    'AuthorNavigationShort',
    'AuthorNavigationTruncated',
    'AuthorNavigationQuote',
    'AuthorNavigationRepost',
    'AuthorNavigationRepostOfQuote',
    'ComposerBeforeUnloadContract',
    'ComposerKeyboardSubmitInteraction',
    'ContentWarningProductionConsumersShareRevealStateInteraction',
    'ContentWarningCardPressableFeedbackInteraction',
    'ContentWarningQuoteIndependentLifecycleInteraction',
    'ContentWarningRevealInteraction',
    'ContentWarningSourcePreviewRevealInteraction',
    'LinkedSourceQuoteInteraction',
    'ProductionMoreShareReferences',
    'ReactionSummaryPostNavigation',
    'ReactionSummaryQuoteNavigation',
    'ReactionSummaryRepostNavigation',
    'ReplyModalBackdropDismissInteraction',
    'ReplyModalComposerMediaEditorGeometry',
    'ReplyFullscreenVisibleViewport',
  ],
  decorators: [
    (Story) => (
      <SessionProvider>
        <PostActionAuthenticationProvider>
          <PostComposerCoordinatorProvider owner="list" profile={null}>
            <PostMediaViewerHostProvider>
              <Story />
            </PostMediaViewerHostProvider>
          </PostComposerCoordinatorProvider>
        </PostActionAuthenticationProvider>
      </SessionProvider>
    ),
  ],
  parameters: {
    relay: {
      data: postsStoryRelayData,
      operationResponses: {
        PostComposerCreatePostMutation: (_selectedProfileId: string | null, variables: Variables) =>
          acceptedCreatePostResponse(variables as PostComposerCreatePostMutation$variables),
      },
    },
    router: {
      pathname: '/@kosmo/post-1',
      segments: ['(tabs)', '(post)', '[profileHandle]', '[postId]'],
    },
  },
  title: 'KOSMO/Patterns/Post/Catalog',
} satisfies Meta<typeof PostCatalog>;

export default meta;
type Story = StoryObj<typeof meta>;

type VisibleThreadPost = Readonly<{ body: HTMLElement; row: HTMLElement }>;

function expectVisibleContentInOrder(elements: readonly HTMLElement[]) {
  for (const [index, element] of elements.entries()) {
    expect(element).toBeVisible();
    if (index > 0) {
      expect(element.getBoundingClientRect().top).toBeGreaterThan(
        elements[index - 1]!.getBoundingClientRect().top,
      );
    }
  }
}

function expectThreadBodiesInOrder(
  thread: HTMLElement,
  bodyTexts: readonly string[],
): VisibleThreadPost[] {
  const posts = bodyTexts.map((bodyText) => {
    const body = within(thread).getByText(bodyText);
    const row = body.closest<HTMLElement>(
      '[data-testid^="post-thread-item-"], [data-testid^="post-thread-current-"]',
    );
    expect(body).toBeVisible();
    expect(row).not.toBeNull();
    return { body, row: row! };
  });
  expectVisibleContentInOrder(posts.map(({ body }) => body));
  return posts;
}
export const WebBaselineMeasurement: Story = {
  parameters: {
    controls: { disable: true },
    layout: 'fullscreen',
  },
  render: () => <WebBaselineMeasurementStory />,
};

export const BodyTimeAndLayoutStates: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvasElement.querySelector('a[href="/@user@remote.example"]')).toBeInTheDocument();
    expect(
      canvasElement.querySelector('a[href="/@user@remote.example/detail-remote"]'),
    ).toBeInTheDocument();
    const contentLink = canvas.getByRole('link', {
      name: /안전한 외부 링크, https:\/\/example\.com\/path/,
    });
    expect(contentLink).toBeVisible();
    expect(canvasElement.textContent).toContain('강제 개행을 함께 표시합니다.');
    expect(canvasElement.textContent).toContain(
      '강제 개행을 함께 표시합니다.\n\n두 번째 문단입니다.',
    );
    expect(canvas.getByText('지원되는 첫 문단입니다.', { exact: false })).toBeVisible();
    expect(canvas.getByText('지원되는 다음 문단입니다.', { exact: false })).toBeVisible();
    expect(canvasElement.textContent).not.toContain('실행하면 안 되는 구조');
    const mediaText = within(canvas.getByTestId('media-text'));
    expect(mediaText.getByText('document text')).toBeVisible();
    const renderedMediaImage = mediaText.getByTestId('post-media-image-media-story');
    const renderedMediaFrame = mediaText.getByTestId('post-media-frame-media-story');
    expect(renderedMediaImage).toBeVisible();
    await waitFor(() => {
      const sourceImage = renderedMediaImage.querySelector('img');
      expect(sourceImage?.naturalWidth).toBeGreaterThan(0);
      expect(sourceImage?.naturalHeight).toBeGreaterThan(0);
      expect(getComputedStyle(renderedMediaImage.firstElementChild!).backgroundImage).not.toBe(
        'none',
      );
      expect(
        renderedMediaFrame.getBoundingClientRect().width /
          renderedMediaFrame.getBoundingClientRect().height,
      ).toBeCloseTo(sourceImage!.naturalWidth / sourceImage!.naturalHeight, 2);
    });
    expect(
      mediaText.getByRole('img', { name: '회색 배경의 첫 번째 첨부 이미지' }),
    ).toBeInTheDocument();
    expect(
      canvas.queryByText('이미지가 있는 문서는 안전한 Plain Text로 표시합니다.'),
    ).not.toBeInTheDocument();
    const mediaOnly = within(canvas.getByTestId('media-only'));
    expect(mediaOnly.queryByRole('img')).not.toBeInTheDocument();
    const revealSensitiveMedia = mediaOnly.getByRole('button', { name: '민감한 이미지 표시' });
    expect(revealSensitiveMedia).toHaveAttribute('aria-expanded', 'false');
    revealSensitiveMedia.focus();
    await userEvent.keyboard('{Enter}');
    expect(mediaOnly.getByRole('img', { name: '1번째 첨부 이미지' })).toBeInTheDocument();
    const hideSensitiveMedia = mediaOnly.getByRole('button', {
      name: '민감한 이미지 다시 가리기',
    });
    expect(hideSensitiveMedia).toHaveAttribute('aria-expanded', 'true');
    expect(hideSensitiveMedia).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(mediaOnly.queryByRole('img')).not.toBeInTheDocument();
    expect(mediaOnly.getByRole('button', { name: '민감한 이미지 표시' })).toHaveFocus();

    const sensitiveTwoMedia = within(canvas.getByTestId('media-sensitive-two'));
    const hiddenSensitiveTwo = sensitiveTwoMedia.getByTestId('post-media-sensitive');
    const hiddenSensitiveTwoBounds = hiddenSensitiveTwo.getBoundingClientRect();
    expect(hiddenSensitiveTwoBounds.height).toBeCloseTo(
      (hiddenSensitiveTwoBounds.width - 8) / 2,
      0,
    );
    expect(getComputedStyle(hiddenSensitiveTwo).borderTopWidth).toBe('0px');
    expect(
      hiddenSensitiveTwo.querySelector('[data-testid^="post-media-sensitive-tile-"]'),
    ).toBeNull();
    await userEvent.click(sensitiveTwoMedia.getByRole('button', { name: '민감한 이미지 표시' }));
    const revealedSensitiveTwoBounds = sensitiveTwoMedia
      .getByTestId('post-media-gallery')
      .getBoundingClientRect();
    expect(revealedSensitiveTwoBounds.height).toBeCloseTo(hiddenSensitiveTwoBounds.height, 0);
    expect(sensitiveTwoMedia.getAllByRole('img')).toHaveLength(2);

    const threeMedia = within(canvas.getByTestId('media-three'));
    expect(threeMedia.getAllByRole('img').map((image) => image.getAttribute('alt'))).toEqual([
      '1번째 3장 gallery 이미지',
      '2번째 3장 gallery 이미지',
      '3번째 3장 gallery 이미지',
    ]);
    const threeGallery = threeMedia.getByTestId('post-media-gallery');
    const [firstThreeTile, secondThreeTile, thirdThreeTile] = [0, 1, 2].map((index) =>
      threeMedia.getByTestId(`post-media-tile-3-${index}`).getBoundingClientRect(),
    );
    expect(
      threeGallery.getBoundingClientRect().width / threeGallery.getBoundingClientRect().height,
    ).toBeCloseTo(16 / 9, 1);
    expect(getComputedStyle(threeGallery).borderTopWidth).toBe('0px');
    expect(firstThreeTile!.height).toBeGreaterThan(secondThreeTile!.height);
    expect(firstThreeTile!.left).toBeLessThan(secondThreeTile!.left);
    expect(secondThreeTile!.left).toBeCloseTo(thirdThreeTile!.left, 0);
    expect(secondThreeTile!.top).toBeLessThan(thirdThreeTile!.top);

    const fourMedia = within(canvas.getByTestId('media-four'));
    expect(fourMedia.getAllByRole('img').map((image) => image.getAttribute('alt'))).toEqual([
      '1번째 순서 이미지',
      '2번째 첨부 이미지',
      '3번째 순서 이미지',
      '4번째 순서 이미지',
    ]);
    const fourGallery = fourMedia.getByTestId('post-media-gallery');
    const fourTiles = [0, 1, 2, 3].map((index) =>
      fourMedia.getByTestId(`post-media-tile-4-${index}`).getBoundingClientRect(),
    );
    expect(
      fourGallery.getBoundingClientRect().width / fourGallery.getBoundingClientRect().height,
    ).toBeCloseTo(1, 1);
    expect(getComputedStyle(fourGallery).borderTopWidth).toBe('0px');
    for (const tile of fourTiles.slice(1)) {
      expect(tile.width).toBeCloseTo(fourTiles[0]!.width, 0);
      expect(tile.height).toBeCloseTo(fourTiles[0]!.height, 0);
    }
    expect(fourTiles[0]!.top).toBeCloseTo(fourTiles[1]!.top, 0);
    expect(fourTiles[0]!.left).toBeCloseTo(fourTiles[2]!.left, 0);
    expect(fourTiles[0]!.left).toBeLessThan(fourTiles[1]!.left);
    expect(fourTiles[0]!.top).toBeLessThan(fourTiles[2]!.top);
    const loadErrorMedia = within(canvas.getByTestId('media-load-error'));
    expect(loadErrorMedia.getByRole('img', { name: '정상 이미지' })).toBeInTheDocument();
    const retryFailedMedia = await loadErrorMedia.findByRole('button', {
      name: '실패 이미지 다시 시도',
    });
    await userEvent.click(retryFailedMedia);
    await expect(
      loadErrorMedia.findByRole('button', { name: '실패 이미지 다시 시도' }),
    ).resolves.toBeVisible();
    expect(loadErrorMedia.getByRole('img', { name: '정상 이미지' })).toBeInTheDocument();
    const loadErrorMediaList = within(canvas.getByTestId('media-load-error-list'));
    const twoGalleryBounds = loadErrorMediaList
      .getByTestId('post-media-gallery')
      .getBoundingClientRect();
    const twoTileBounds = [0, 1].map((index) =>
      loadErrorMediaList.getByTestId(`post-media-tile-2-${index}`).getBoundingClientRect(),
    );
    for (const tile of twoTileBounds) {
      expect(tile.width / tile.height).toBeCloseTo(1, 1);
    }
    expect(twoTileBounds[0]!.width).toBeCloseTo(twoTileBounds[1]!.width, 0);
    expect(twoGalleryBounds.height).toBeCloseTo(twoTileBounds[0]!.height, 0);
    expect(twoGalleryBounds.width).toBeCloseTo(
      twoTileBounds[0]!.width + twoTileBounds[1]!.width + 8,
      0,
    );
    expect(
      getComputedStyle(loadErrorMediaList.getByTestId('post-media-gallery')).borderTopWidth,
    ).toBe('0px');
    const compactRetryBounds = (
      await loadErrorMediaList.findByRole('button', { name: '실패 이미지 다시 시도' })
    ).getBoundingClientRect();
    expect(compactRetryBounds.left).toBeGreaterThanOrEqual(twoTileBounds[0]!.left);
    expect(compactRetryBounds.right).toBeLessThanOrEqual(twoTileBounds[0]!.right);
    expect(compactRetryBounds.width).toBeLessThanOrEqual(twoTileBounds[0]!.width);
    const loadErrorThreeMediaList = within(canvas.getByTestId('media-load-error-three-list'));
    const threeErrorGalleryBounds = loadErrorThreeMediaList
      .getByTestId('post-media-gallery')
      .getBoundingClientRect();
    expect(threeErrorGalleryBounds.width / threeErrorGalleryBounds.height).toBeCloseTo(16 / 9, 1);
    const compactThreeErrorTileBounds = loadErrorThreeMediaList
      .getByTestId('post-media-tile-3-1')
      .getBoundingClientRect();
    const compactThreeRetryBounds = (
      await loadErrorThreeMediaList.findByRole('button', { name: '오른쪽 실패 이미지 다시 시도' })
    ).getBoundingClientRect();
    expect(compactThreeRetryBounds.height).toBeGreaterThanOrEqual(48);
    expect(compactThreeRetryBounds.top).toBeGreaterThanOrEqual(compactThreeErrorTileBounds.top);
    expect(compactThreeRetryBounds.bottom).toBeLessThanOrEqual(compactThreeErrorTileBounds.bottom);
    expect(
      within(canvas.getByTestId('media-list')).getByTestId('post-media-image-media-story'),
    ).toBeVisible();
    expect(
      within(canvas.getByTestId('media-detail')).getByTestId('post-media-image-media-story'),
    ).toBeVisible();
    expect(
      within(canvas.getByTestId('media-only-list')).queryByTestId('post-list-row-body'),
    ).not.toBeInTheDocument();
    const quoteLayout = within(canvas.getByTestId('detail-quote-layout'));
    expect(quoteLayout.getAllByTestId('source-post-preview')).toHaveLength(1);
    expect(quoteLayout.getByTestId('source-post-body')).toHaveTextContent(
      '원문 작성자의 긴 본문과 줄바꿈을 표시합니다.',
    );
    const detailActionBar = quoteLayout.getByRole('toolbar', { name: '액션 바' });
    expect(detailActionBar.parentElement?.closest('a, [role="link"], [role="button"]')).toBeNull();
    expect(detailActionBar.parentElement?.lastElementChild).toBe(detailActionBar);
    expect(within(detailActionBar).getByRole('button', { name: '재게시' })).toHaveTextContent('3');
    const defaultActionBar = within(canvas.getByTestId('detail-default-action-layout')).getByRole(
      'toolbar',
      { name: '액션 바' },
    );
    expect(within(defaultActionBar).getByRole('button', { name: '재게시' })).toHaveTextContent('0');
    for (const visibility of ['public', 'unlisted'] as const) {
      const actionBar = within(canvas.getByTestId(`detail-${visibility}`)).getByRole('toolbar', {
        name: '액션 바',
      });
      expect(within(actionBar).getByRole('button', { name: /^재게시/ })).toBeEnabled();
    }
    for (const visibility of ['followers', 'direct'] as const) {
      const actionBar = within(canvas.getByTestId(`detail-${visibility}`)).getByRole('toolbar', {
        name: '액션 바',
      });
      expect(within(actionBar).getByRole('button', { name: /^재게시/ })).toBeDisabled();
    }

    const pureRepostActionBar = within(
      canvas.getByTestId('detail-pure-repost-action-layout'),
    ).getByRole('toolbar', { name: '액션 바' });
    expect(
      within(pureRepostActionBar).getByRole('button', { name: '재게시 취소' }),
    ).toHaveTextContent('7');
    expect(within(pureRepostActionBar).getByRole('button', { name: '답글' })).toBeDisabled();
    expect(within(pureRepostActionBar).getByRole('button', { name: '반응' })).toBeEnabled();
    expect(within(pureRepostActionBar).getByRole('button', { name: '북마크' })).toBeEnabled();
    expect(within(pureRepostActionBar).getByRole('button', { name: '더 보기' })).toBeEnabled();
    await userEvent.click(within(pureRepostActionBar).getByRole('button', { name: '재게시 취소' }));
    expect(await screen.findByRole('menu', { name: '재게시 메뉴' })).toBeVisible();
    expect(
      within(screen.getByRole('menu', { name: '재게시 메뉴' })).getByRole('menuitem', {
        name: '재게시 취소',
      }),
    ).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('menu', { name: '재게시 메뉴' })).not.toBeInTheDocument(),
    );
    await userEvent.click(within(detailActionBar).getByRole('button', { name: '재게시' }));
    const quoteMenu = await screen.findByRole('menu', { name: '재게시 메뉴' });
    expect(within(quoteMenu).getByRole('menuitem', { name: '재게시하기' })).toBeVisible();
  },
};

export const ListLoadingErrorEmptyAndContent: Story = {
  args: { onRetry: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('게시글 목록을 불러오는 중입니다.')).toBeVisible();
    expect(canvas.getByRole('alert')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: '다시 시도' }));
    await expect(args.onRetry).toHaveBeenCalledTimes(1);
  },
  render: (args) => <PostListCatalog onRetry={args.onRetry} />,
};

export const HomePostListAutomaticallyLoadsNextPageOnce: Story = {
  parameters: {
    relay: {
      data: postListPaginationRelayData,
      paginationRequestObserver: homeAppendPaginationRequestObserver,
      paginationResponses: [paginationHomeNextPageResponse],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const storyWindow = scrollStoryToEnd(canvasElement);

    await expect(canvas.findByText('Home 다음 page 게시글')).resolves.toBeVisible();
    expect(canvas.getByText('Home 첫 page 게시글')).toBeVisible();
    expect(homeAppendPaginationRequestObserver).toHaveBeenCalledOnce();
    expect(homeAppendPaginationRequestObserver).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'PostListHomeNextPageQuery' }),
      expect.objectContaining({ count: 20, cursor: paginationHomeInitialPost.id }),
    );

    storyWindow.dispatchEvent(new Event('scroll'));
    storyWindow.dispatchEvent(new Event('resize'));
    await waitFor(() => expect(homeAppendPaginationRequestObserver).toHaveBeenCalledOnce());
    storyWindow.scrollTo(0, 0);
  },
  render: () => <HomePostListPaginationStory />,
};

export const ProfilePostListAutomaticallyLoadsNextPage: Story = {
  parameters: {
    relay: {
      data: postListPaginationRelayData,
      paginationRequestObserver: profileAppendPaginationRequestObserver,
      paginationResponses: [paginationProfileNextPageResponse],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const storyWindow = scrollStoryToEnd(canvasElement);

    await expect(canvas.findByText('Profile 다음 page 게시글')).resolves.toBeVisible();
    expect(canvas.getByText('Profile 첫 page 게시글')).toBeVisible();
    expect(profileAppendPaginationRequestObserver).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'PostListProfileNextPageQuery' }),
      expect.objectContaining({ count: 20, cursor: paginationProfileInitialPost.id }),
    );
    storyWindow.scrollTo(0, 0);
  },
  render: () => <ProfilePostListPaginationStory />,
};

export const HomePostListPageFailureRequiresManualRetry: Story = {
  parameters: {
    relay: {
      data: postListPaginationRelayData,
      paginationRequestObserver: homeRetryPaginationRequestObserver,
      paginationResponses: [{ error: 'Home 다음 page 실패' }, paginationHomeNextPageResponse],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const storyWindow = scrollStoryToEnd(canvasElement);

    await expect(canvas.findByRole('alert')).resolves.toHaveTextContent(
      '게시글을 더 불러오지 못했어요.',
    );
    expect(canvas.getByText('Home 첫 page 게시글')).toBeVisible();
    storyWindow.dispatchEvent(new Event('scroll'));
    expect(homeRetryPaginationRequestObserver).toHaveBeenCalledOnce();

    await userEvent.click(canvas.getByRole('button', { name: '다시 시도' }));
    await expect(canvas.findByText('Home 다음 page 게시글')).resolves.toBeVisible();
    expect(homeRetryPaginationRequestObserver).toHaveBeenCalledTimes(2);
    storyWindow.scrollTo(0, 0);
  },
  render: () => <HomePostListPaginationStory />,
};

export const HomePostListPageLoadingPreservesRows: Story = {
  parameters: {
    relay: {
      data: postListPaginationRelayData,
      paginationLoading: true,
      paginationRequestObserver: homeLoadingPaginationRequestObserver,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const storyWindow = scrollStoryToEnd(canvasElement);

    const loadingText = await canvas.findByText('게시글을 더 불러오는 중입니다.');
    expect(loadingText).toHaveAttribute('aria-live', 'polite');
    expect(canvas.getByText('Home 첫 page 게시글')).toBeVisible();
    expect(homeLoadingPaginationRequestObserver).toHaveBeenCalledOnce();
    storyWindow.scrollTo(0, 0);
  },
  render: () => <HomePostListPaginationStory />,
};

export const HomePostListPageFailureClearsOnIdentityChange: Story = {
  parameters: {
    relay: {
      data: postListPaginationRelayData,
      paginationRequestObserver: homeIdentityPaginationRequestObserver,
      paginationResponses: [
        { error: '이전 actor Home 다음 page 실패' },
        paginationHomeNextPageResponse,
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const storyWindow = scrollStoryToEnd(canvasElement);

    await expect(canvas.findByRole('alert')).resolves.toHaveTextContent(
      '게시글을 더 불러오지 못했어요.',
    );
    await userEvent.click(canvas.getByRole('button', { name: '다른 actor로 전환' }));
    await waitFor(() => expect(canvas.queryByRole('alert')).not.toBeInTheDocument());
    await expect(canvas.findByText('Home 다음 page 게시글')).resolves.toBeVisible();
    expect(homeIdentityPaginationRequestObserver).toHaveBeenCalledTimes(2);
    storyWindow.scrollTo(0, 0);
  },
  render: () => <HomePostListPaginationIdentityStory />,
};

export const HomePostPrependAndPaginationShareConnection: Story = {
  name: 'Home request acceptance and pagination',
  parameters: {
    relay: {
      data: postListPaginationRelayData,
      mutationRequestObserver: postComposerMutationRequestObserver,
      paginationRequestObserver: homePrependPaginationRequestObserver,
      paginationResponses: [paginationHomeNextPageResponse],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByRole('textbox', { name: '게시글 본문' }),
      'Home에 새로 작성한 게시글',
    );
    await userEvent.click(canvas.getByRole('button', { name: '게시' }));
    await waitFor(() =>
      expect(canvas.getByRole('textbox', { name: '게시글 본문' })).toHaveValue(''),
    );
    expect(canvas.queryByText('Home에 새로 작성한 게시글')).not.toBeInTheDocument();
    await expect(screen.findByRole('alert')).resolves.toHaveTextContent('게시 요청을 접수했어요');
    expect(postComposerMutationRequestObserver).toHaveBeenCalledOnce();
    const submittedInput = postComposerMutationRequestObserver.mock.calls[0]?.[1]
      .input as PostComposerCreatePostInput;
    expect(submittedInput).toMatchObject({
      actorProfileId: composerProfile.id,
      bodyText: 'Home에 새로 작성한 게시글',
      media: [],
      sensitiveMedia: false,
      visibility: 'UNLISTED',
    });

    const storyWindow = scrollStoryToEnd(canvasElement);
    await expect(canvas.findByText('Home 다음 page 게시글')).resolves.toBeVisible();

    expect(canvas.queryByText('Home에 새로 작성한 게시글')).not.toBeInTheDocument();
    expect(canvas.getAllByText('Home 첫 page 게시글')).toHaveLength(1);
    expect(canvas.getAllByText('Home 다음 page 게시글')).toHaveLength(1);
    const rows = canvas.getAllByRole('article').map((row) => row.textContent ?? '');
    expect(rows.findIndex((row) => row.includes('Home 첫 page 게시글'))).toBeLessThan(
      rows.findIndex((row) => row.includes('Home 다음 page 게시글')),
    );
    expect(homePrependPaginationRequestObserver).toHaveBeenCalledOnce();
    storyWindow.scrollTo(0, 0);
  },
  render: () => <HomePostComposerPaginationStory />,
};

export const ProductionRepostQuoteListIntegration: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const homeRoot = canvas.getByTestId('production-home-reposts');
    const profileRoot = canvas.getByTestId('production-profile-reposts');
    const home = within(homeRoot);
    const profile = within(profileRoot);
    const pureRepostRow = home
      .getByText('재게시한 코스모 사용자님이 재게시함')
      .closest<HTMLElement>('[role="article"]');
    const quoteRow = home
      .getByText('이 원문에 덧붙이는 인용자의 본문입니다.')
      .closest<HTMLElement>('[role="article"]');
    const replyQuoteRow = home
      .getByText('답글 관계를 유지하는 인용입니다.')
      .closest<HTMLElement>('[role="article"]');
    const replyRow = home
      .getByText('일반 목록에 표시되는 Reply입니다.')
      .closest<HTMLElement>('[role="article"]');
    const linkedSourceRow = home
      .getAllByText(/두 번째 문단입니다\./)[0]!
      .closest<HTMLElement>('[role="article"]');
    const quoteOfQuoteRow = home
      .getByText('Source Quote를 인용하는 outer Quote 본문입니다.')
      .closest<HTMLElement>('[role="article"]');
    const repostOfQuoteRow = profile
      .getByText('재게시한 코스모 사용자님이 재게시함')
      .closest<HTMLElement>('[role="article"]');
    const sourceNullQuoteRow = profile
      .getByText('원문을 더 이상 볼 수 없어도 남는 인용 본문입니다.')
      .closest<HTMLElement>('[role="article"]');

    expect(pureRepostRow).not.toBeNull();
    expect(quoteRow).not.toBeNull();
    expect(replyQuoteRow).not.toBeNull();
    expect(replyRow).not.toBeNull();
    expect(linkedSourceRow).not.toBeNull();
    expect(quoteOfQuoteRow).not.toBeNull();
    expect(repostOfQuoteRow).not.toBeNull();
    expect(sourceNullQuoteRow).not.toBeNull();
    const replyLabel = within(replyRow!).getByText('Reply 대상 작성자님에게 답글');
    expect(replyLabel).toBeVisible();
    expect(replyLabel.closest('a, button')).toBeNull();
    expect(within(replyRow!).getAllByText('Reply 대상 작성자님에게 답글')).toHaveLength(1);
    expect(within(replyRow!).queryByText('재게시한 코스모 사용자님이 재게시함')).toBeNull();
    const replyQuoteCard = replyQuoteRow!.parentElement!.parentElement!.parentElement!;
    expect(within(replyQuoteCard).getAllByText('Reply 대상 작성자님에게 답글')).toHaveLength(1);
    expect(home.getAllByText('Reply 대상 작성자님에게 답글')).toHaveLength(2);
    expect(within(pureRepostRow!).queryByText(/님에게 답글$/)).toBeNull();
    const pureRepostActionBar = within(pureRepostRow!).getByRole('toolbar', {
      name: '액션 바',
    });
    const repostOfQuoteActionBar = within(repostOfQuoteRow!).getByRole('toolbar', {
      name: '액션 바',
    });
    const quoteActionBar = within(quoteRow!.parentElement!).getByRole('toolbar', {
      name: '액션 바',
    });
    const ordinaryActionBar = within(home.getAllByRole('article')[0]!).getByRole('toolbar', {
      name: '액션 바',
    });
    const ordinaryCard = ordinaryActionBar.closest<HTMLElement>('[role="article"]')!;
    expect(within(ordinaryCard).queryByText(/님에게 답글$/)).toBeNull();
    const quoteCard = quoteRow!.parentElement!.parentElement!.parentElement!;
    const pureRepostAttributionLink = home
      .getByText('재게시한 코스모 사용자님이 재게시함')
      .closest<HTMLAnchorElement>('a')!;
    const pureRepostSourceRow = within(pureRepostRow!).getByTestId('post-list-standard-row');
    const pureRepostSourceAvatar = within(pureRepostSourceRow).getByLabelText(
      `${sourceAuthor.displayName} 프로필 이미지`,
    );
    const replyStandardRow = within(replyRow!).getByTestId('post-list-standard-row');
    expect(replyLabel.getBoundingClientRect().height).toBe(20);
    expect(
      replyStandardRow.getBoundingClientRect().top - replyLabel.getBoundingClientRect().bottom,
    ).toBeCloseTo(0, 0);
    const quoteSourcePreview = within(quoteRow!).getByTestId('source-post-preview');
    const quoteSourceBody = within(quoteSourcePreview).getByTestId('source-post-body');
    const repostQuotePreview = within(repostOfQuoteRow!).getByTestId('source-post-preview');
    const repostQuoteSourceBody = within(repostQuotePreview).getByTestId('source-post-body');
    const quoteReactionSummary = await within(quoteCard).findByRole('button', {
      name: '🎉 반응 3개',
    });
    const repostQuoteReactionSummary = await within(repostOfQuoteRow!).findByRole('button', {
      name: '🌟 반응 5개',
    });
    const ordinaryReactionSummary = within(ordinaryCard).getByRole('button', {
      name: '❤️ 반응 2개',
    });
    const replyActionBar = within(replyRow!).getByRole('toolbar', { name: '액션 바' });
    const replyBody = within(replyRow!).getByTestId('post-list-row-body');
    expect(pureRepostAttributionLink.getBoundingClientRect().height).toBe(20);
    expect(
      pureRepostSourceAvatar.getBoundingClientRect().top -
        pureRepostAttributionLink.getBoundingClientRect().bottom,
    ).toBeCloseTo(0, 0);
    expect(
      quoteReactionSummary.getBoundingClientRect().top -
        quoteSourcePreview.getBoundingClientRect().bottom,
    ).toBeCloseTo(8, 0);
    expect(
      quoteActionBar.getBoundingClientRect().top -
        quoteReactionSummary.getBoundingClientRect().bottom,
    ).toBeCloseTo(12, 0);
    expect(
      ordinaryActionBar.getBoundingClientRect().top -
        ordinaryReactionSummary.getBoundingClientRect().bottom,
    ).toBeCloseTo(12, 0);
    expect(
      replyActionBar.getBoundingClientRect().top - replyBody.getBoundingClientRect().bottom,
    ).toBeCloseTo(12, 0);
    expect(
      repostQuoteReactionSummary.getBoundingClientRect().top -
        repostQuotePreview.getBoundingClientRect().bottom,
    ).toBeCloseTo(8, 0);
    expect(
      repostOfQuoteActionBar.getBoundingClientRect().top -
        repostQuoteReactionSummary.getBoundingClientRect().bottom,
    ).toBeCloseTo(12, 0);
    expect(
      quoteSourcePreview.getBoundingClientRect().bottom -
        Number.parseFloat(getComputedStyle(quoteSourcePreview).borderBottomWidth) -
        quoteSourceBody.getBoundingClientRect().bottom,
    ).toBeCloseTo(4, 0);
    expect(
      repostQuotePreview.getBoundingClientRect().bottom -
        Number.parseFloat(getComputedStyle(repostQuotePreview).borderBottomWidth) -
        repostQuoteSourceBody.getBoundingClientRect().bottom,
    ).toBeCloseTo(4, 0);
    for (const { actionBar, card, geometry } of [
      {
        actionBar: ordinaryActionBar,
        card: ordinaryCard,
        geometry: { cardBottom: 8, cardTop: '12px', slotBottom: '0px', slotTop: '8px' },
      },
      {
        actionBar: quoteActionBar,
        card: quoteCard,
        geometry: { cardBottom: 8, cardTop: '8px', slotBottom: '0px', slotTop: '12px' },
      },
      {
        actionBar: pureRepostActionBar,
        card: pureRepostRow!,
        geometry: { cardBottom: 8, cardTop: '8px', slotBottom: '0px', slotTop: '8px' },
      },
      {
        actionBar: repostOfQuoteActionBar,
        card: repostOfQuoteRow!,
        geometry: { cardBottom: 8, cardTop: '8px', slotBottom: '0px', slotTop: '8px' },
      },
    ] as const) {
      const cardBounds = card.getBoundingClientRect();
      const actionBarBounds = actionBar.getBoundingClientRect();
      const cardDivider = card.nextElementSibling as HTMLElement;
      const cardStyle = getComputedStyle(card);
      const actionBarSlotStyle = getComputedStyle(actionBar.parentElement!);
      expect(cardStyle.paddingTop).toBe(geometry.cardTop);
      expect(cardStyle.paddingBottom).toBe(`${geometry.cardBottom}px`);
      expect(actionBarSlotStyle.paddingTop).toBe(geometry.slotTop);
      expect(actionBarSlotStyle.paddingBottom).toBe(geometry.slotBottom);
      expect(cardBounds.bottom - actionBarBounds.bottom).toBeCloseTo(geometry.cardBottom, 0);
      expect(cardDivider.getBoundingClientRect().height).toBe(1);
      expect(getComputedStyle(cardDivider).backgroundColor).toBe('rgb(236, 236, 240)');
    }
    for (const actionBar of [
      ordinaryActionBar,
      quoteActionBar,
      pureRepostActionBar,
      repostOfQuoteActionBar,
    ]) {
      expect(
        within(actionBar)
          .getAllByRole('button')
          .map((button) => button.getAttribute('aria-label')),
      ).toEqual(['답글', expect.stringMatching(/^재게시/), '반응', '북마크', '더 보기']);
      const actionBarSlot = actionBar.parentElement!;
      expect(actionBarSlot.closest('a, [role="link"], [role="button"]')).toBeNull();
      expect(actionBarSlot.lastElementChild).toBe(actionBar);
      expect(actionBarSlot.parentElement?.lastElementChild).toBe(actionBarSlot);
    }
    expect(
      within(ordinaryActionBar).getByRole('button', { name: '재게시 취소' }),
    ).toHaveTextContent('2');
    expect(within(quoteActionBar).getByRole('button', { name: '재게시' })).toHaveTextContent('3');
    expect(
      within(pureRepostActionBar).getByRole('button', { name: '재게시 취소' }),
    ).toHaveTextContent('7');
    expect(home.getAllByRole('article').map((row) => row.textContent)).toEqual([
      expect.stringContaining('짧은 본문 한 줄.'),
      expect.stringContaining('일반 목록에 표시되는 Reply입니다.'),
      expect.stringContaining('재게시한 코스모 사용자님이 재게시함'),
      expect.stringContaining('이 원문에 덧붙이는 인용자의 본문입니다.'),
      expect.stringContaining('답글 관계를 유지하는 인용입니다.'),
      expect.stringContaining('Source Quote를 인용하는 outer Quote 본문입니다.'),
      expect.stringContaining('두 번째 문단입니다.'),
    ]);
    expect(within(quoteRow!).getByTestId('source-post-preview')).toBeVisible();
    expect(within(replyQuoteRow!).getByTestId('source-post-preview')).toBeVisible();
    expect(
      replyQuoteRow!.querySelector('a[href="/@source@remote.example/post-source"]'),
    ).toBeInTheDocument();
    expect(sourceNullQuoteRow!.querySelector('a[href="/@reposter"]')).toBeInTheDocument();
    expect(
      sourceNullQuoteRow!.querySelector('a[href="/@reposter/post-quote-source-null"]'),
    ).toBeInTheDocument();
    expect(
      within(sourceNullQuoteRow!).queryByTestId('source-post-preview'),
    ).not.toBeInTheDocument();
    expect(
      within(sourceNullQuoteRow!).queryByTestId('nested-source-post-placeholder'),
    ).not.toBeInTheDocument();
    expect(
      sourceNullQuoteRow!.querySelector('a[href^="/@source@remote.example"]'),
    ).not.toBeInTheDocument();

    expect(pureRepostRow!.querySelector('a[href="/@reposter"]')).toBeInTheDocument();
    expect(
      pureRepostRow!.querySelector('a[href="/@source@remote.example/post-source"]'),
    ).toBeInTheDocument();
    expect(quoteRow!.querySelector('a[href="/@reposter/post-quote"]')).toBeInTheDocument();
    expect(quoteRow!.querySelector('a[href="/@source@remote.example"]')).toBeInTheDocument();
    expect(
      quoteOfQuoteRow!.querySelector('a[href="/@deep-source@remote.example/post-source-depth-2"]'),
    ).not.toBeInTheDocument();
    expect(
      quoteOfQuoteRow!.querySelectorAll('a[href="/@source@remote.example/post-source-quote"]'),
    ).toHaveLength(1);
    expect(
      repostOfQuoteRow!.querySelectorAll('a[href="/@source@remote.example/post-source-quote"]'),
    ).toHaveLength(1);
    expect(repostOfQuoteRow!.querySelectorAll('[data-testid="source-post-preview"]')).toHaveLength(
      1,
    );
    expect(within(repostOfQuoteRow!).getByRole('button', { name: '답글' })).toBeDisabled();
    expect(repostQuotePreview).toBeVisible();
    expect(
      within(repostQuotePreview).getByRole('button', {
        name: /원문 프리뷰 경고, 본문 · 이미지 1개, 보기/,
      }),
    ).toBeVisible();
    expect(repostOfQuoteRow!.textContent).not.toContain(
      '세 번째 Source의 본문은 목록에 표시하지 않습니다.',
    );
    expect(quoteOfQuoteRow!.querySelectorAll('[data-testid="source-post-preview"]')).toHaveLength(
      1,
    );
    expect(
      within(quoteOfQuoteRow!).queryByRole('link', { name: '인용한 게시글 보기' }),
    ).not.toBeInTheDocument();
    expect(
      within(repostOfQuoteRow!).queryByRole('link', { name: '인용한 게시글 보기' }),
    ).not.toBeInTheDocument();
    expect(
      within(quoteOfQuoteRow!).getByText('첫 번째 direct Source Quote의 본문입니다.'),
    ).toBeVisible();
    expect(
      within(repostOfQuoteRow!).getByText('첫 번째 direct Source Quote의 본문입니다.'),
    ).toBeVisible();
    expect(quoteOfQuoteRow!.textContent).not.toContain(
      '두 번째 Source의 본문은 목록에서 full preview하지 않습니다.',
    );
    expect(quoteOfQuoteRow!.querySelector('a a')).toBeNull();
    expect(repostOfQuoteRow!.querySelector('a a')).toBeNull();
    expect(linkedSourceRow!.querySelector('a a')).toBeNull();
    expect(linkedSourceRow!.querySelector('[role="link"] [role="link"]')).toBeNull();

    const openURL = fn(async () => undefined);
    const originalOpenURL = Linking.openURL;
    Linking.openURL = openURL;
    try {
      await userEvent.click(within(quoteRow!).getByTestId('post-body'));
      expect(canvas.getByTestId('current-story-pathname')).toHaveTextContent(
        '/@reposter/post-quote',
      );

      await userEvent.click(within(replyQuoteRow!).getByTestId('post-body'));
      expect(canvas.getByTestId('current-story-pathname')).toHaveTextContent(
        '/@reposter/post-reply-quote',
      );

      await userEvent.click(
        within(linkedSourceRow!).getAllByLabelText(
          '안전한 외부 링크, https://example.com/path',
        )[0]!,
      );
      await expect(openURL).toHaveBeenCalledWith('https://example.com/path');
      expect(canvas.getByTestId('current-story-pathname')).toHaveTextContent(
        '/@reposter/post-reply-quote',
      );
      await userEvent.click(within(quoteOfQuoteRow!).getByTestId('source-post-body'));
      expect(canvas.getByTestId('current-story-pathname')).toHaveTextContent(
        '/@source@remote.example/post-source-quote',
      );
    } finally {
      Linking.openURL = originalOpenURL;
    }
  },
  render: () => <ProductionRepostQuoteLists />,
};

export const ProductionPostDeletionListEdgeSafety: Story = {
  parameters: {
    relay: {
      data: deletionOwnerRelayData,
      mutationResponse: { deletePost: { postId: shortPost.id } },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const home = within(canvas.getByTestId('post-deletion-home-list'));
    const profile = within(canvas.getByTestId('post-deletion-profile-list'));

    await userEvent.click(home.getByRole('button', { name: '더 보기' }));
    const menu = await screen.findByRole('menu', { name: '더 보기 메뉴' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.getAttribute('aria-label')),
    ).toEqual(['링크 복사', '프로필에 고정', '게시물 신고', '게시글 삭제']);
    await userEvent.click(
      within(menu).getByRole('menuitem', {
        name: '게시글 삭제',
      }),
    );
    const dialog = await screen.findByRole('alertdialog', { name: '게시글을 삭제할까요?' });
    await userEvent.click(within(dialog).getByRole('button', { name: '삭제' }));

    await waitFor(() => {
      expect(home.getByText('아직 게시글이 없어요')).toBeVisible();
      expect(profile.getByText('아직 게시글이 없어요')).toBeVisible();
    });
    expect(home.queryByRole('article')).toBeNull();
    expect(profile.queryByRole('article')).toBeNull();
  },
  render: () => <PostDeletionListEdgeSafety />,
};

export const ProductionReactionMutationTargets: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const home = within(await canvas.findByTestId('production-home-reposts'));
    const profile = within(await canvas.findByTestId('production-profile-reposts'));
    const repostOfQuoteRoot = profile
      .getByText('재게시한 코스모 사용자님이 재게시함')
      .closest<HTMLElement>('[role="article"]')!;
    const repostOfQuoteActionBar = within(repostOfQuoteRoot).getByRole('toolbar', {
      name: '액션 바',
    });
    const ordinaryActionBar = within(home.getAllByRole('article')[0]!).getByRole('toolbar', {
      name: '액션 바',
    });
    const quoteActionBar = within(
      home
        .getByText('이 원문에 덧붙이는 인용자의 본문입니다.')
        .closest<HTMLElement>('[role="article"]')!.parentElement!,
    ).getByRole('toolbar', { name: '액션 바' });
    const pureRepostActionBar = within(
      home
        .getByText('재게시한 코스모 사용자님이 재게시함')
        .closest<HTMLElement>('[role="article"]')!,
    ).getByRole('toolbar', { name: '액션 바' });
    const ordinaryRoot = ordinaryActionBar.closest<HTMLElement>('[role="article"]')!;
    const quoteRoot = home
      .getByText('이 원문에 덧붙이는 인용자의 본문입니다.')
      .closest<HTMLElement>('[role="article"]')!.parentElement!.parentElement!;
    const pureRepostRoot = pureRepostActionBar.closest<HTMLElement>('[role="article"]')!;
    const detailTargets = [
      ['production-detail-ordinary', '❤️ 반응 2개'],
      ['production-detail-quote', '🎉 반응 3개'],
      ['production-detail-pure-repost', '👀 반응 4개'],
    ] as const;

    for (const [testId, summaryLabel] of detailTargets) {
      const detail = within(canvas.getByTestId(testId));
      await expect(detail.findByRole('button', { name: summaryLabel })).resolves.toBeVisible();
      expect(detail.getByRole('button', { name: '반응' })).toBeEnabled();
    }
    expect(
      within(canvas.getByTestId('production-detail-pure-repost')).queryByRole('button', {
        name: '🌈 반응 99개',
      }),
    ).toBeNull();

    const surfaces = [
      {
        actionBar: ordinaryActionBar,
        root: ordinaryRoot,
        summaryLabel: '❤️ 반응 2개',
      },
      {
        actionBar: quoteActionBar,
        root: quoteRoot,
        summaryLabel: '🎉 반응 3개',
      },
      {
        actionBar: pureRepostActionBar,
        root: pureRepostRoot,
        summaryLabel: '👀 반응 4개',
      },
      {
        actionBar: repostOfQuoteActionBar,
        root: repostOfQuoteRoot,
        summaryLabel: '🌟 반응 5개',
      },
    ];

    for (const [index, { actionBar, root, summaryLabel }] of surfaces.entries()) {
      const summaryToken = await within(root).findByRole('button', { name: summaryLabel });
      await userEvent.click(summaryToken);
      expect(screen.queryByRole('dialog', { name: '반응한 프로필' })).toBeNull();
      await waitFor(() => {
        const requests = JSON.parse(
          canvas.getByTestId('production-reaction-request-log').textContent ?? '[]',
        ) as ProductionReactionRequest[];
        expect(requests).toHaveLength(index + 1);
      });
      await waitFor(() =>
        expect(within(actionBar).getByRole('button', { name: '반응' })).toHaveAttribute(
          'aria-pressed',
          'true',
        ),
      );
    }

    const requests = JSON.parse(
      canvas.getByTestId('production-reaction-request-log').textContent ?? '[]',
    ) as ProductionReactionRequest[];
    expect(requests.map(({ postId }) => postId)).toEqual([
      shortPost.id,
      quotePost.id,
      pureRepost.repostSource!.id,
      sourceQuotePost.id,
    ]);

    await userEvent.click(within(repostOfQuoteActionBar).getByRole('button', { name: '재게시' }));
    await userEvent.click(
      within(await screen.findByRole('menu', { name: '재게시 메뉴' })).getByRole('menuitem', {
        name: '재게시하기',
      }),
    );
    await waitFor(() => {
      const actionRequests = JSON.parse(
        canvas.getByTestId('production-target-action-request-log').textContent ?? '[]',
      ) as ProductionTargetActionRequest[];
      expect(actionRequests).toContainEqual({ kind: 'repost', postId: sourceQuotePost.id });
    });

    await userEvent.click(within(repostOfQuoteActionBar).getByRole('button', { name: '북마크' }));
    await waitFor(() => {
      const actionRequests = JSON.parse(
        canvas.getByTestId('production-target-action-request-log').textContent ?? '[]',
      ) as ProductionTargetActionRequest[];
      expect(actionRequests).toContainEqual({ kind: 'bookmark', postId: sourceQuotePost.id });
    });

    resetClipboardMock();
    await userEvent.click(within(repostOfQuoteActionBar).getByRole('button', { name: '더 보기' }));
    await userEvent.click(
      within(await screen.findByRole('menu', { name: '더 보기 메뉴' })).getByRole('menuitem', {
        name: '링크 복사',
      }),
    );
    await waitFor(() =>
      expect(getCopiedStrings()).toEqual([
        `${storyShareOrigin()}/${sourceQuotePost.profile.relativeHandle}/${sourceQuotePost.id}`,
      ]),
    );
  },
  render: () => <ProductionReactionMutationTargetsStory />,
};

export const ProductionBookmarkMutation: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bookmark = await canvas.findByRole('button', { name: '북마크' });

    await userEvent.click(bookmark);
    await waitFor(() => {
      const requests = JSON.parse(
        canvas.getByTestId('production-bookmark-request-log').textContent ?? '[]',
      ) as ProductionBookmarkRequest[];
      expect(requests).toEqual([{ action: 'create', postId: shortPost.id }]);
    });
    await waitFor(() => {
      expect(canvas.getByRole('button', { name: '북마크 취소' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });

    await userEvent.click(canvas.getByRole('button', { name: '북마크 취소' }));
    await waitFor(() => {
      const requests = JSON.parse(
        canvas.getByTestId('production-bookmark-request-log').textContent ?? '[]',
      ) as ProductionBookmarkRequest[];
      expect(requests).toEqual([
        { action: 'create', postId: shortPost.id },
        { action: 'delete', bookmarkId: `bookmark-${shortPost.id}` },
      ]);
    });
    await waitFor(() => {
      expect(canvas.getByRole('button', { name: '북마크' })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    });
  },
  render: () => <ProductionBookmarkMutationStory />,
};

export const ProductionBookmarkPendingGuard: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bookmark = await canvas.findByRole('button', { name: '북마크' });

    await userEvent.click(bookmark);
    await waitFor(() => expect(bookmark).toHaveAttribute('aria-busy', 'true'));
    expect(bookmark).toBeDisabled();
    expect(canvas.getByRole('button', { name: '답글' })).toBeEnabled();
    expect(canvas.getByRole('button', { name: /^재게시/ })).toBeEnabled();
    expect(canvas.getByRole('button', { name: '반응' })).toBeEnabled();
    const more = canvas.getByRole('button', { name: '더 보기' });
    expect(more).toBeEnabled();
    await userEvent.click(more);
    await userEvent.click(
      within(await screen.findByRole('menu', { name: '더 보기 메뉴' })).getByRole('menuitem', {
        name: '링크 복사',
      }),
    );
    await waitFor(() =>
      expect(getCopiedStrings()).toEqual([
        `${storyShareOrigin()}/${shortPost.profile.relativeHandle}/${shortPost.id}`,
      ]),
    );
    expect(bookmark).toHaveAttribute('aria-busy', 'true');
    bookmark.click();
    const requests = JSON.parse(
      canvas.getByTestId('production-bookmark-request-log').textContent ?? '[]',
    ) as ProductionBookmarkRequest[];
    expect(requests).toEqual([{ action: 'create', postId: shortPost.id }]);
  },
  render: () => <ProductionBookmarkMutationStory mode="pending" />,
};

export const ProductionBookmarkCreateFailureRetry: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bookmark = await canvas.findByRole('button', { name: '북마크' });

    await userEvent.click(bookmark);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '북마크하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(bookmark).toBeEnabled();
    expect(bookmark).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(bookmark);
    await waitFor(() => {
      expect(canvas.getByRole('button', { name: '북마크 취소' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });
    const requests = JSON.parse(
      canvas.getByTestId('production-bookmark-request-log').textContent ?? '[]',
    ) as ProductionBookmarkRequest[];
    expect(requests).toEqual([
      { action: 'create', postId: shortPost.id },
      { action: 'create', postId: shortPost.id },
    ]);
  },
  render: () => <ProductionBookmarkMutationStory mode="create-failure" />,
};

export const ProductionBookmarkDeleteFailureRetry: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bookmarkId = `bookmark-${shortPost.id}`;
    const cancel = await canvas.findByRole('button', { name: '북마크 취소' });

    await userEvent.click(cancel);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '북마크를 취소하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(cancel).toBeEnabled();
    expect(cancel).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(cancel);
    await waitFor(() => {
      expect(canvas.getByRole('button', { name: '북마크' })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    });
    const requests = JSON.parse(
      canvas.getByTestId('production-bookmark-request-log').textContent ?? '[]',
    ) as ProductionBookmarkRequest[];
    expect(requests).toEqual([
      { action: 'delete', bookmarkId },
      { action: 'delete', bookmarkId },
    ]);
  },
  render: () => <ProductionBookmarkMutationStory initiallyBookmarked mode="delete-failure" />,
};

export const ProductionBookmarkDeletePartialSuccess: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const cancel = await canvas.findByRole('button', { name: '북마크 취소' });

    await userEvent.click(cancel);
    await waitFor(() => {
      expect(canvas.getByRole('button', { name: '북마크' })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      expect(
        screen.queryByText('북마크를 취소하지 못했습니다. 잠시 후 다시 시도해 주세요.'),
      ).toBeNull();
    });
  },
  render: () => (
    <ProductionBookmarkMutationStory initiallyBookmarked mode="delete-partial-success" />
  ),
};

export const ProductionBookmarkDeleteGraphQLFailureRetry: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const cancel = await canvas.findByRole('button', { name: '북마크 취소' });

    await userEvent.click(cancel);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '북마크를 취소하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(cancel).toBeEnabled();
    expect(cancel).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(cancel);
    await waitFor(() => {
      expect(canvas.getByRole('button', { name: '북마크' })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    });
    const requests = JSON.parse(
      canvas.getByTestId('production-bookmark-request-log').textContent ?? '[]',
    ) as ProductionBookmarkRequest[];
    expect(requests).toEqual([
      { action: 'delete', bookmarkId: `bookmark-${shortPost.id}` },
      { action: 'delete', bookmarkId: `bookmark-${shortPost.id}` },
    ]);
  },
  render: () => (
    <ProductionBookmarkMutationStory initiallyBookmarked mode="delete-graphql-failure" />
  ),
};

const productionBookmarkEnvironmentReplacementSession = shellQuery({
  profiles: [
    profile({ id: 'profile-production-bookmark-environment-first' }),
    profile({ id: 'profile-production-bookmark-environment-second' }),
  ],
});

export const ProductionBookmarkEnvironmentReplacement: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bookmark = await canvas.findByRole('button', { name: '북마크' });

    await userEvent.click(bookmark);
    await waitFor(() => expect(bookmark).toHaveAttribute('aria-busy', 'true'));
    await userEvent.click(canvas.getByRole('button', { name: '두 번째 Profile Store로 전환' }));
    const replacementBookmark = await canvas.findByRole('button', { name: '북마크' });
    await waitFor(() => expect(replacementBookmark).toBeEnabled());
    await userEvent.click(canvas.getByRole('button', { name: '이전 Store 요청 실패' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText('북마크하지 못했습니다. 잠시 후 다시 시도해 주세요.')).toBeNull();
    expect(replacementBookmark).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(replacementBookmark);
    await waitFor(() => {
      expect(canvas.getByRole('button', { name: '북마크 취소' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });
    const requests = JSON.parse(
      canvas.getByTestId('production-bookmark-request-log').textContent ?? '[]',
    ) as ProductionBookmarkRequest[];
    expect(requests).toEqual([
      { action: 'create', postId: shortPost.id },
      { action: 'create', postId: shortPost.id },
    ]);
  },
  parameters: {
    relay: {
      data: {
        ...postsStoryRelayData,
        currentSession: productionBookmarkEnvironmentReplacementSession.currentSession,
        me: {
          ...productionBookmarkEnvironmentReplacementSession.me,
          id: 'account-production-bookmark',
        },
      },
    },
  },
  render: () => <ProductionBookmarkEnvironmentReplacementStory />,
};

export const ProductionGuestActionResolution: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const surface = within(canvas.getByTestId('production-session-action-post'));

    await userEvent.click(surface.getByRole('button', { name: '답글' }));
    await userEvent.click(surface.getByRole('button', { name: /^재게시/ }));
    await userEvent.click(surface.getByRole('button', { name: '반응' }));
    await userEvent.click(surface.getByRole('button', { name: '북마크' }));
    await userEvent.click(surface.getByRole('button', { name: '더 보기' }));
    const moreMenu = await screen.findByRole('menu', { name: '더 보기 메뉴' });
    expect(within(moreMenu).getAllByRole('menuitem')).toHaveLength(1);
    await userEvent.click(within(moreMenu).getByRole('menuitem', { name: '링크 복사' }));

    await waitFor(() => expect(mocked(startWebLogin)).toHaveBeenCalledTimes(4));
    await waitFor(() =>
      expect(getCopiedStrings()).toEqual([
        `${storyShareOrigin()}/${shortPost.profile.relativeHandle}/${shortPost.id}`,
      ]),
    );
    expect(canvas.getByTestId('profile-resolution-count')).toHaveTextContent('0');
    expect(screen.queryByRole('menu', { name: '재게시 메뉴' })).toBeNull();
    expect(screen.queryByRole('dialog', { name: '반응 선택' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: '답글 본문' })).toBeNull();
  },
  parameters: { relay: { data: guestPostActionRelayData } },
  render: () => <ProductionPostActionSessionBoundaryStory state="guest" />,
};

export const ProductionProfileActionResolution: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const surface = within(canvas.getByTestId('production-session-action-post'));

    await userEvent.click(surface.getByRole('button', { name: '답글' }));
    await userEvent.click(surface.getByRole('button', { name: /^재게시/ }));
    await userEvent.click(surface.getByRole('button', { name: '반응' }));
    await userEvent.click(surface.getByRole('button', { name: '북마크' }));

    await waitFor(() =>
      expect(canvas.getByTestId('profile-resolution-count')).toHaveTextContent('4'),
    );
    expect(mocked(startWebLogin)).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu', { name: '재게시 메뉴' })).toBeNull();
    expect(screen.queryByRole('dialog', { name: '반응 선택' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: '답글 본문' })).toBeNull();
  },
  parameters: { relay: { data: profileResolutionPostActionRelayData } },
  render: () => <ProductionPostActionSessionBoundaryStory state="profile" />,
};

export const ProductionFollowersRepostProfileResolution: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const surface = within(canvas.getByTestId('production-session-action-post'));
    const repost = surface.getByRole('button', { name: /^재게시/ });

    expect(repost).toBeEnabled();
    await userEvent.click(repost);
    await waitFor(() =>
      expect(canvas.getByTestId('profile-resolution-count')).toHaveTextContent('1'),
    );
    expect(mocked(startWebLogin)).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu', { name: '재게시 메뉴' })).toBeNull();
  },
  parameters: { relay: { data: profileResolutionPostActionRelayData } },
  render: () => (
    <ProductionPostActionSessionBoundaryStory postId="detail-followers" state="profile" />
  ),
};

export const ProductionSessionErrorDisablesActions: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const surface = within(canvas.getByTestId('production-session-action-post'));

    expect(surface.getByRole('button', { name: '답글' })).toBeDisabled();
    expect(surface.getByRole('button', { name: /^재게시/ })).toBeDisabled();
    expect(surface.getByRole('button', { name: '반응' })).toBeDisabled();
    expect(surface.getByRole('button', { name: '북마크' })).toBeDisabled();
    expect(mocked(startWebLogin)).not.toHaveBeenCalled();
    expect(canvas.getByTestId('profile-resolution-count')).toHaveTextContent('0');
  },
  render: () => <ProductionPostActionSessionBoundaryStory state="error" />,
};

export const ProductionMoreShareReferences: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const home = within(canvas.getByTestId('production-home-reposts'));
    const ordinaryActionBar = within(home.getAllByRole('article')[0]!).getByRole('toolbar', {
      name: '액션 바',
    });
    const quoteActionBar = within(
      home
        .getByText('이 원문에 덧붙이는 인용자의 본문입니다.')
        .closest<HTMLElement>('[role="article"]')!.parentElement!,
    ).getByRole('toolbar', { name: '액션 바' });
    const pureRepostActionBar = within(
      home
        .getByText('재게시한 코스모 사용자님이 재게시함')
        .closest<HTMLElement>('[role="article"]')!,
    ).getByRole('toolbar', { name: '액션 바' });
    const targets = [
      {
        actionBar: ordinaryActionBar,
        reference: `${storyShareOrigin()}/${shortPost.profile.relativeHandle}/${shortPost.id}`,
      },
      {
        actionBar: quoteActionBar,
        reference: `${storyShareOrigin()}/${quotePost.profile.relativeHandle}/${quotePost.id}`,
      },
      {
        actionBar: pureRepostActionBar,
        reference: `${storyShareOrigin()}/${sourcePost.profile.relativeHandle}/${sourcePost.id}`,
      },
    ];

    setNextClipboardPending();
    await userEvent.click(within(targets[0]!.actionBar).getByRole('button', { name: '더 보기' }));
    await userEvent.click(
      within(await screen.findByRole('menu', { name: '더 보기 메뉴' })).getByRole('menuitem', {
        name: '링크 복사',
      }),
    );
    expect(canvas.queryByText('링크를 복사했어요')).toBeNull();
    resolvePendingClipboard(true);
    await expect(canvas.findByRole('alert')).resolves.toHaveTextContent('링크를 복사했어요');
    await waitFor(() => expect(getCopiedStrings()[0]).toBe(targets[0]!.reference));

    for (const [index, { actionBar, reference }] of targets.slice(1).entries()) {
      const more = within(actionBar).getByRole('button', { name: '더 보기' });
      await userEvent.click(more);
      expect(more).toHaveAttribute('aria-expanded', 'true');
      const menu = await screen.findByRole('menu', { name: '더 보기 메뉴' });
      expect(
        within(menu)
          .getAllByRole('menuitem')
          .map((item) => item.getAttribute('aria-label')),
      ).toEqual(['링크 복사', '게시물 신고', '뮤트']);
      await userEvent.click(within(menu).getByRole('menuitem', { name: '링크 복사' }));
      await waitFor(() => expect(more).toHaveAttribute('aria-expanded', 'false'));
      await expect(canvas.findByRole('alert')).resolves.toHaveTextContent('링크를 복사했어요');
      await waitFor(() => expect(getCopiedStrings()[index + 1]).toBe(reference));
    }

    const ordinaryMore = within(ordinaryActionBar).getByRole('button', { name: '더 보기' });
    setNextClipboardResult(false);
    await userEvent.click(ordinaryMore);
    await userEvent.click(
      within(await screen.findByRole('menu', { name: '더 보기 메뉴' })).getByRole('menuitem', {
        name: '링크 복사',
      }),
    );
    await expect(canvas.findByRole('alert')).resolves.toHaveTextContent(
      '링크를 복사하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(canvas.queryByText('링크를 복사했어요')).toBeNull();
    expect(getCopiedStrings()).toHaveLength(3);
    expect(ordinaryMore).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(ordinaryMore);
    await userEvent.click(
      within(await screen.findByRole('menu', { name: '더 보기 메뉴' })).getByRole('menuitem', {
        name: '링크 복사',
      }),
    );
    await expect(canvas.findByRole('alert')).resolves.toHaveTextContent('링크를 복사했어요');
    await waitFor(() => expect(getCopiedStrings()).toHaveLength(4));
    expect(getCopiedStrings()[3]).toBe(
      `${storyShareOrigin()}/${shortPost.profile.relativeHandle}/${shortPost.id}`,
    );
  },
  render: () => <ProductionRepostQuoteLists />,
};

export const ProductionRepostFailureToast: Story = {
  parameters: {
    relay: {
      data: {
        alternateComposerProfile,
        composerProfile,
        contentPostsProfile,
        emptyPostsProfile,
        homeTimeline,
        nodes: storyPosts.map(withReactionViewerState),
      },
      mutationError: 'repost mutation failed',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const home = within(canvas.getByTestId('production-home-reposts'));
    const quoteActionBar = within(
      home
        .getByText('이 원문에 덧붙이는 인용자의 본문입니다.')
        .closest<HTMLElement>('[role="article"]')!.parentElement!,
    ).getByRole('toolbar', { name: '액션 바' });
    const pureRepostActionBar = within(
      home
        .getByText('재게시한 코스모 사용자님이 재게시함')
        .closest<HTMLElement>('[role="article"]')!,
    ).getByRole('toolbar', { name: '액션 바' });

    await userEvent.click(within(quoteActionBar).getByRole('button', { name: '재게시' }));
    await userEvent.click(
      within(await screen.findByRole('menu', { name: '재게시 메뉴' })).getByRole('menuitem', {
        name: '재게시하기',
      }),
    );
    await expect(canvas.findByRole('alert')).resolves.toHaveTextContent(
      '재게시하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(within(quoteActionBar).getByRole('button', { name: '재게시' })).toHaveTextContent('3');

    await userEvent.click(within(pureRepostActionBar).getByRole('button', { name: '재게시 취소' }));
    await userEvent.click(
      within(await screen.findByRole('menu', { name: '재게시 메뉴' })).getByRole('menuitem', {
        name: '재게시 취소',
      }),
    );
    await expect(canvas.findByRole('alert')).resolves.toHaveTextContent(
      '재게시를 취소하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(canvas.getAllByRole('alert')).toHaveLength(1);
    expect(
      within(pureRepostActionBar).getByRole('button', { name: '재게시 취소' }),
    ).toHaveTextContent('7');
  },
  render: () => <ProductionRepostQuoteLists />,
};

export const PureRepost: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const article = canvas.getByRole('article');
    const standardRow = within(article).getByTestId('post-list-standard-row');
    const sourceAvatar = within(standardRow).getByLabelText(
      '아주 긴 Source 작성자 표시 이름 프로필 이미지',
    );

    expect(canvas.getAllByText('재게시한 코스모 사용자님이 재게시함')).toHaveLength(1);
    expect(canvas.getAllByRole('article')).toHaveLength(1);
    expect(article.querySelector('[role="article"]')).toBeNull();
    expect(article.querySelectorAll('[data-testid="post-list-standard-row"]')).toHaveLength(1);
    expect(article.querySelector('[data-testid="post-source-presentation"]')).toBeNull();
    expect(article.querySelector('[data-testid="source-post-preview"]')).toBeNull();
    expect(article.nextElementSibling?.getBoundingClientRect().height).toBe(1);
    expect(sourceAvatar.querySelector('img')).toHaveAttribute('src', sourceAuthorAvatarUrl);
    expect(sourceAvatar.getBoundingClientRect().width).toBe(48);
    expect(sourceAvatar.getBoundingClientRect().height).toBe(48);
    expect(article.querySelector('a a')).toBeNull();
    expect(article.querySelector('[role="link"] [role="link"]')).toBeNull();

    const repostAuthorLink = canvas.getByLabelText('재게시한 코스모 사용자 프로필 보기');
    await userEvent.click(repostAuthorLink);
    expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent('/@reposter');

    const sourceAuthorLink = standardRow.querySelector<HTMLAnchorElement>(
      'a[href="/@source@remote.example"]',
    );
    expect(sourceAuthorLink).not.toBeNull();
    await userEvent.click(sourceAuthorLink!);
    expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent(
      '/@source@remote.example',
    );

    const sourceTimestampLink = standardRow.querySelector<HTMLAnchorElement>(
      'a[href="/@source@remote.example/post-source"]',
    );
    expect(sourceTimestampLink).not.toBeNull();
    expect(sourceTimestampLink!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(sourceTimestampLink!.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    await userEvent.click(sourceTimestampLink!);
    expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent(
      '/@source@remote.example/post-source',
    );

    await userEvent.click(
      within(standardRow).getByText(/원문 작성자의 긴 본문과 줄바꿈을 표시합니다/),
    );
    expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent(
      '/@source@remote.example/post-source',
    );
  },
  render: () => <ProductionPostListItemStory postId="post-repost" presentation="wide" />,
};

export const PureRepostOfQuote: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const article = canvas.getByRole('article');
    const standardRow = within(article).getByTestId('post-list-standard-row');
    const sourcePreview = within(article).getByTestId('source-post-preview');
    const actionBar = within(article).getByRole('toolbar', { name: '액션 바' });
    const sourceAuthorLink = within(sourcePreview).getByRole('link', {
      name: '두 번째 Source 작성자 프로필 보기',
    });
    const sourceTimestampLink = within(sourcePreview).getByRole('link', {
      name: '원문 게시글 보기',
    });
    const warningButton = within(sourcePreview).getByRole('button', {
      name: /원문 프리뷰 경고, 본문 · 이미지 1개, 보기/,
    });

    expect(canvas.getAllByRole('article')).toHaveLength(1);
    expect(article.querySelector('[role="article"]')).toBeNull();
    expect(article.querySelectorAll('[data-testid="post-list-standard-row"]')).toHaveLength(1);
    expect(article.querySelectorAll('[data-testid="source-post-preview"]')).toHaveLength(1);
    expect(within(standardRow).getByText('아주 긴 Source 작성자 표시 이름')).toBeVisible();
    expect(
      within(standardRow).getByText('첫 번째 direct Source Quote의 본문입니다.'),
    ).toBeVisible();
    expect(warningButton).toBeVisible();
    expect(
      within(sourcePreview).queryByText('가림 해제 뒤 표시되는 원문 프리뷰 본문입니다.'),
    ).not.toBeInTheDocument();
    expect(article).not.toHaveTextContent('세 번째 Source의 본문은 목록에 표시하지 않습니다.');
    expect(await within(article).findByRole('button', { name: '🌟 반응 5개' })).toBeVisible();
    expect(within(actionBar).getByRole('button', { name: '답글' })).toBeDisabled();
    expect(sourceAuthorLink).toHaveAttribute('href', '/@deep-source@remote.example');
    expect(sourceTimestampLink).toHaveAttribute(
      'href',
      '/@deep-source@remote.example/content-warning-source-preview-post',
    );
    expect(sourceTimestampLink.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    expect(sourceTimestampLink.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(
      within(sourcePreview).getByTestId('source-post-body').closest('[role="link"]'),
    ).toBeNull();
    expect(article.querySelector('a a')).toBeNull();
    expect(article.querySelector('[role="link"] [role="link"]')).toBeNull();

    const openURL = fn(async () => undefined);
    const originalOpenURL = Linking.openURL;
    Linking.openURL = openURL;
    try {
      const repostAuthorLink = canvas.getByRole('link', {
        name: '재게시한 코스모 사용자 프로필 보기',
      });
      await userEvent.click(repostAuthorLink);
      expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent('/@reposter');

      const quoteAuthorLink = within(standardRow)
        .getByText('아주 긴 Source 작성자 표시 이름')
        .closest('a')!;
      await userEvent.click(quoteAuthorLink);
      expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent(
        '/@source@remote.example',
      );

      const quoteTimestampLink = standardRow.querySelector<HTMLAnchorElement>(
        'a[href="/@source@remote.example/post-source-quote"]',
      )!;
      await userEvent.click(quoteTimestampLink);
      expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent(
        '/@source@remote.example/post-source-quote',
      );

      sourceAuthorLink.focus();
      await userEvent.keyboard('{Enter}');
      expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent(
        '/@deep-source@remote.example',
      );
      sourceTimestampLink.focus();
      await userEvent.keyboard('{Enter}');
      expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent(
        '/@deep-source@remote.example/content-warning-source-preview-post',
      );

      await userEvent.click(warningButton);
      expect(
        within(sourcePreview).getByText('가림 해제 뒤 표시되는 원문 프리뷰 본문입니다.'),
      ).toBeVisible();
      expect(sourcePreview).toHaveTextContent('안전한 외부 링크');
      expect(within(sourcePreview).getByTestId('post-media-gallery')).toBeVisible();
      expect(
        within(sourcePreview).getByLabelText('가림 해제 뒤 표시되는 원문 프리뷰 이미지'),
      ).toBeVisible();

      await userEvent.click(
        within(sourcePreview).getByLabelText('안전한 외부 링크, https://example.com/path'),
      );
      await expect(openURL).toHaveBeenCalledWith('https://example.com/path');
      expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent(
        '/@deep-source@remote.example/content-warning-source-preview-post',
      );

      await userEvent.click(quoteTimestampLink);
      expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent(
        '/@source@remote.example/post-source-quote',
      );
      await userEvent.click(sourcePreview);
      expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent(
        '/@source@remote.example/post-source-quote',
      );
      await userEvent.click(
        within(sourcePreview).getByText('가림 해제 뒤 표시되는 원문 프리뷰 본문입니다.'),
      );
      expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent(
        '/@deep-source@remote.example/content-warning-source-preview-post',
      );

      await userEvent.click(
        within(standardRow).getByText('첫 번째 direct Source Quote의 본문입니다.'),
      );
      expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent(
        '/@source@remote.example/post-source-quote',
      );
    } finally {
      Linking.openURL = originalOpenURL;
    }
  },
  render: () => <ProductionPostListItemStory postId="post-repost-of-quote" presentation="wide" />,
};

export const PureRepostOfQuoteWithoutAvailableSource: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const article = canvas.getByRole('article');
    const standardRow = within(article).getByTestId('post-list-standard-row');
    const actionBar = within(article).getByRole('toolbar', { name: '액션 바' });

    expect(canvas.getAllByRole('article')).toHaveLength(1);
    expect(article).toHaveTextContent('원문이 없어도 유지되는 직접 Quote 본문입니다.');
    expect(article.querySelector('[data-testid="source-post-preview"]')).toBeNull();
    expect(article.querySelector('[role="article"]')).toBeNull();
    expect(within(actionBar).getByRole('button', { name: '답글' })).toBeDisabled();

    await userEvent.click(
      within(standardRow).getByText('원문이 없어도 유지되는 직접 Quote 본문입니다.'),
    );
    expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent(
      '/@source@remote.example/post-source-quote-without-preview',
    );
  },
  render: () => (
    <ProductionPostListItemStory
      postId="post-repost-of-quote-without-preview"
      presentation="wide"
    />
  ),
};

export const Quote: Story = {
  play: async ({ canvasElement }) => {
    const root = within(canvasElement).getByTestId('post-source-presentation');
    const canvas = within(root);
    const outerAvatar = canvas.getByLabelText(`${repostAuthor.displayName} 프로필 이미지`);
    expect(canvas.getByText('이 원문에 덧붙이는 인용자의 본문입니다.')).toBeVisible();
    const outerTimestamp = canvas.getByTestId('post-timestamp');
    const outerTimestampLink = outerTimestamp.closest('[role="link"]');
    expect(outerTimestamp).toHaveTextContent(formatTimelineTimestamp(quotePost.createdAt));
    expect(outerTimestampLink).not.toBeNull();
    expect(outerTimestampLink!.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    expect(outerTimestampLink!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    const preview = canvas.getByTestId('source-post-preview');
    const sourceTimestamp = within(preview).getByText(
      formatTimelineTimestamp(sourcePost.createdAt),
    );
    const sourceTimestampLink = sourceTimestamp.closest('[role="link"]');
    expect(sourceTimestampLink).not.toBeNull();
    expect(
      Math.abs(
        sourceTimestamp.getBoundingClientRect().right -
          sourceTimestampLink!.getBoundingClientRect().right,
      ),
    ).toBeLessThanOrEqual(1);
    expect(sourceTimestampLink!.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    expect(sourceTimestampLink!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    const sourceAvatar = within(preview).getByLabelText(
      `${sourceAuthor.displayName} 프로필 이미지`,
    );
    expect(outerAvatar.querySelector('img')).toHaveAttribute('src', repostAuthorAvatarUrl);
    expect(sourceAvatar.querySelector('img')).toHaveAttribute('src', sourceAuthorAvatarUrl);
    expect(preview.textContent).toContain('원문 작성자의 긴 본문과 줄바꿈을 표시합니다.');
    expect(canvas.getAllByRole('link')).toHaveLength(4);
    expect(within(preview).getAllByRole('link')).toHaveLength(2);
    expect(within(preview).queryByRole('button')).not.toBeInTheDocument();
    expect(canvas.queryByTestId('nested-source-post-placeholder')).not.toBeInTheDocument();
    const postBody = canvas.getByTestId('post-body');
    expect(postBody.getBoundingClientRect().height).toBeLessThan(44);
    expect(postBody.closest('[role="link"]')).toBeNull();

    await userEvent.click(postBody);
    expect(within(canvasElement).getByTestId('presentation-story-pathname')).toHaveTextContent(
      '/@reposter/post-quote',
    );
    const pathnameBeforePadding = within(canvasElement).getByTestId(
      'presentation-story-pathname',
    ).textContent;
    await userEvent.click(preview);
    expect(within(canvasElement).getByTestId('presentation-story-pathname')).toHaveTextContent(
      pathnameBeforePadding ?? '',
    );
  },
  render: () => <RepostQuotePresentationStory postId="post-quote" />,
};

export const QuoteComposerListIntegration: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  parameters: {
    relay: {
      mutationRequestObserver: quoteMutationRequestObserver,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: '재게시 취소' });
    await userEvent.click(trigger);
    const menu = await screen.findByRole('menu', { name: '재게시 메뉴' });
    await userEvent.click(within(menu).getByRole('menuitem', { name: '인용하기' }));

    const dialog = await screen.findByRole('dialog', { name: '인용 게시글 쓰기' });
    expect(within(dialog).getByTestId('source-post-preview')).toHaveTextContent('짧은 본문 한 줄.');
    const body = within(dialog).getByRole('textbox', { name: '인용 게시글 본문' });
    await userEvent.type(body, '실제 메뉴에서 작성한 인용입니다.');
    await userEvent.click(within(dialog).getByRole('button', { name: '인용 게시' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '인용 게시글 쓰기' })).toBeNull(),
    );
    expect(quoteMutationRequestObserver).toHaveBeenCalledTimes(1);
    expect(quoteMutationRequestObserver).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.objectContaining({
        input: expect.objectContaining({
          bodyText: '실제 메뉴에서 작성한 인용입니다.',
          repostSourceId: shortPost.id,
          admissionId: expect.stringMatching(/^\d+:[0-9a-f-]{36}$/),
        }),
      }),
    );
    const submittedInput = quoteMutationRequestObserver.mock.calls[0]?.[1]
      .input as PostComposerCreatePostInput &
      Readonly<{ repostSourceId: string; visibility: string }>;
    expect(submittedInput).toMatchObject({
      actorProfileId: composerProfile.id,
      bodyText: '실제 메뉴에서 작성한 인용입니다.',
      media: [],
      repostSourceId: shortPost.id,
      sensitiveMedia: false,
      visibility: 'UNLISTED',
    });
    expect(submittedInput).not.toHaveProperty('replyParentId');
    expect(trigger).toHaveFocus();
    expect(canvas.getByTestId('quote-success-pathname')).toHaveTextContent('/@kosmo/post-1');
    expect(canvas.queryByText('실제 메뉴에서 작성한 인용입니다.')).not.toBeInTheDocument();
    const success = await screen.findByRole('alert');
    expect(success).toHaveTextContent('게시 요청을 접수했어요');
    expect(within(success).queryByRole('button', { name: '보기' })).not.toBeInTheDocument();
    expect(trackAnalytics).toHaveBeenCalledTimes(1);
    expect(trackAnalytics).toHaveBeenCalledWith('post_created', {
      ai_prohibit_image_count: 0,
      selected_profile_id: composerProfile.id,
      visibility: 'UNLISTED',
    });
    const firstAdmissionId = (
      quoteMutationRequestObserver.mock.calls[0]?.[1] as
        | { input?: { admissionId?: string } }
        | undefined
    )?.input?.admissionId;
    await userEvent.click(trigger);
    await userEvent.click(
      within(await screen.findByRole('menu', { name: '재게시 메뉴' })).getByRole('menuitem', {
        name: '인용하기',
      }),
    );
    const nextDialog = await screen.findByRole('dialog', { name: '인용 게시글 쓰기' });
    await userEvent.type(
      within(nextDialog).getByRole('textbox', { name: '인용 게시글 본문' }),
      '다음 인용입니다.',
    );
    await userEvent.click(within(nextDialog).getByRole('button', { name: '인용 게시' }));
    await waitFor(() => expect(quoteMutationRequestObserver).toHaveBeenCalledTimes(2));
    const secondAdmissionId = (
      quoteMutationRequestObserver.mock.calls[1]?.[1] as
        | { input?: { admissionId?: string } }
        | undefined
    )?.input?.admissionId;
    expect(secondAdmissionId).toMatch(/^\d+:[0-9a-f-]{36}$/);
    expect(secondAdmissionId).not.toBe(firstAdmissionId);
    expect(trigger).toHaveFocus();
  },
  render: () => <QuoteListSurfaceStory />,
};

export const QuoteReplyListCoordinatorIntegration: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const replyButton = canvas.getByRole('button', { name: '답글' });
    const quoteTrigger = canvas.getByRole('button', { name: '재게시 취소' });

    await userEvent.click(replyButton);
    const replyDialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    const replyBody = within(replyDialog).getByRole('textbox', { name: '답글 본문' });
    await userEvent.type(replyBody, '목록에서 작성 중인 답글');

    quoteTrigger.click();
    within(await screen.findByRole('menu', { name: '재게시 메뉴' }))
      .getByRole('menuitem', { name: '인용하기' })
      .click();
    const replyDiscardConfirm = await screen.findByRole('alertdialog', {
      name: '답글 작성을 취소할까요?',
    });
    expect(screen.queryByRole('dialog', { name: '인용 게시글 쓰기' })).toBeNull();
    await userEvent.click(within(replyDiscardConfirm).getByRole('button', { name: '계속 작성' }));
    expect(replyBody).toHaveValue('@kosmo 목록에서 작성 중인 답글');

    quoteTrigger.click();
    within(await screen.findByRole('menu', { name: '재게시 메뉴' }))
      .getByRole('menuitem', { name: '인용하기' })
      .click();
    await userEvent.click(
      within(await screen.findByRole('alertdialog', { name: '답글 작성을 취소할까요?' })).getByRole(
        'button',
        { name: '작성 취소' },
      ),
    );
    const quoteDialog = await screen.findByRole('dialog', { name: '인용 게시글 쓰기' });
    const quoteBody = within(quoteDialog).getByRole('textbox', { name: '인용 게시글 본문' });
    await waitFor(() => expect(quoteBody).toHaveFocus());
    await userEvent.type(quoteBody, '목록에서 작성 중인 인용');
    expect(screen.queryByRole('dialog', { name: '답글 쓰기' })).toBeNull();

    replyButton.click();
    const quoteDiscardConfirm = await screen.findByRole('alertdialog', {
      name: '인용 게시글 작성을 취소할까요?',
    });
    expect(screen.queryByRole('dialog', { name: '답글 쓰기' })).toBeNull();
    await userEvent.click(within(quoteDiscardConfirm).getByRole('button', { name: '작성 취소' }));
    const reopenedReplyDialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    expect(within(reopenedReplyDialog).getByRole('textbox', { name: '답글 본문' })).toHaveValue(
      '@kosmo ',
    );
    await waitFor(() =>
      expect(within(reopenedReplyDialog).getByRole('textbox', { name: '답글 본문' })).toHaveFocus(),
    );
    expect(screen.queryByRole('dialog', { name: '인용 게시글 쓰기' })).toBeNull();

    await userEvent.click(within(reopenedReplyDialog).getByRole('button', { name: '닫기' }));
    await userEvent.click(
      within(await screen.findByRole('alertdialog', { name: '답글 작성을 취소할까요?' })).getByRole(
        'button',
        { name: '작성 취소' },
      ),
    );
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '답글 쓰기' })).toBeNull());
    expect(replyButton).toHaveFocus();
  },
  render: () => <QuoteListSurfaceStory />,
};

export const QuoteListItemInternalBackground: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const root = await canvas.findByTestId('post-source-presentation');
    const body = within(root).getByTestId('post-body');
    const pathname = canvas.getByTestId('presentation-story-pathname');
    const initialPath = pathname.textContent;
    const header = body.previousElementSibling!;
    await waitFor(() =>
      expect(body.getBoundingClientRect().top).toBeGreaterThan(
        header.getBoundingClientRect().bottom,
      ),
    );
    const x = root.getBoundingClientRect().left + 4;
    const y = (header.getBoundingClientRect().bottom + body.getBoundingClientRect().top) / 2;
    const target = document.elementFromPoint(x, y)!;
    expect(target).toBe(root);
    expect(getComputedStyle(target).cursor).toBe('pointer');
    const coords = (offset: number) => ({
      clientX: x + offset,
      clientY: y,
      pageX: x + offset + window.scrollX,
      pageY: y + window.scrollY,
    });
    await userEvent.pointer([
      { keys: '[MouseLeft>]', target, coords: coords(0) },
      { target, coords: coords(30) },
      { target, coords: coords(0) },
      { keys: '[/MouseLeft]', target, coords: coords(0) },
    ]);
    expect(pathname.textContent).toBe(initialPath);
    await userEvent.pointer([
      { keys: '[MouseLeft>]', target, coords: coords(0) },
      { keys: '[/MouseLeft]', target, coords: coords(0) },
    ]);
    expect(pathname).toHaveTextContent('/@reposter/post-quote');
    await userEvent.click(
      canvas.getByRole('link', { name: `${repostAuthor.displayName} 프로필 보기` }),
    );
    expect(pathname.textContent).toBe(`/@reposter`);
    await userEvent.click(canvas.getByRole('link', { name: '원문 게시글 보기' }));
    expect(pathname.textContent).toBe(`/${sourcePost.profile.relativeHandle}/${sourcePost.id}`);
  },
  render: () => <ProductionPostListItemStory postId="post-quote" presentation="wide" />,
};

export const QuoteListItemAvatars: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const outerAvatar = canvas.getByLabelText(`${repostAuthor.displayName} 프로필 이미지`);
    const sourceAvatar = within(canvas.getByTestId('source-post-preview')).getByLabelText(
      `${sourceAuthor.displayName} 프로필 이미지`,
    );

    expect(outerAvatar.querySelector('img')).toHaveAttribute('src', repostAuthorAvatarUrl);
    expect(sourceAvatar.querySelector('img')).toHaveAttribute('src', sourceAuthorAvatarUrl);
    expect(outerAvatar.getBoundingClientRect().width).toBe(48);
    expect(outerAvatar.getBoundingClientRect().height).toBe(48);
    expect(sourceAvatar.getBoundingClientRect().width).toBe(40);
    expect(sourceAvatar.getBoundingClientRect().height).toBe(40);
  },
  render: () => <ProductionPostListItemStory postId="post-quote" presentation="wide" />,
};

export const QuoteOfQuote: Story = {
  play: async ({ canvasElement }) => {
    const root = within(canvasElement).getByTestId('post-source-presentation');
    const canvas = within(root);
    expect(canvas.getByText('Source Quote를 인용하는 outer Quote 본문입니다.')).toBeVisible();
    expect(canvas.queryAllByTestId('source-post-preview')).toHaveLength(1);
    expect(canvas.getByText('아주 긴 Source 작성자 표시 이름')).toBeVisible();
    expect(canvas.getByText('첫 번째 direct Source Quote의 본문입니다.')).toBeVisible();
    expect(root.textContent).not.toContain(
      '두 번째 Source의 본문은 목록에서 full preview하지 않습니다.',
    );
    expect(canvas.getAllByLabelText('원문 게시글 보기')).toHaveLength(1);
    expect(canvas.queryByLabelText('인용한 게시글 보기')).not.toBeInTheDocument();
    expect(root.querySelector('a a')).toBeNull();
    expect(root.querySelector('[role="link"] [role="link"]')).toBeNull();
    await userEvent.click(canvas.getByTestId('source-post-body'));
    expect(within(canvasElement).getByTestId('presentation-story-pathname')).toHaveTextContent(
      '/@source@remote.example/post-source-quote',
    );
  },
  render: () => <RepostQuotePresentationStory postId="post-quote-of-quote" />,
};

export const ReplyQuote: Story = {
  play: async ({ canvasElement }) => {
    const root = within(canvasElement).getByTestId('post-source-presentation');
    const canvas = within(root);
    expect(canvas.getByText('답글 관계를 유지하는 인용입니다.')).toBeVisible();
    expect(canvas.getByTestId('source-post-preview')).toBeVisible();

    await userEvent.click(canvas.getByTestId('post-body'));
    expect(within(canvasElement).getByTestId('presentation-story-pathname')).toHaveTextContent(
      '/@reposter/post-reply-quote',
    );
  },
  render: () => <RepostQuotePresentationStory postId="post-reply-quote" />,
};

export const QuoteWithoutSource: Story = {
  play: async ({ canvasElement }) => {
    const root = within(canvasElement).getByTestId('post-source-presentation');
    const canvas = within(root);
    expect(canvas.getByText('원문을 더 이상 볼 수 없어도 남는 인용 본문입니다.')).toBeVisible();
    expect(canvas.queryByTestId('source-post-preview')).not.toBeInTheDocument();
    expect(canvas.getAllByRole('link')).toHaveLength(2);
  },
  render: () => <RepostQuotePresentationStory postId="post-quote-source-null" />,
};

function VisibilityListRowsStory() {
  const { posts } = usePostsStoryData();

  return (
    <Catalog>
      {visibilityPosts.map((visibilityPost) => (
        <View key={visibilityPost.id} testID={`visibility-${visibilityPost.visibility}`}>
          <PostListItem
            post={requireFragment(
              requirePostById(posts, visibilityPost.id).listItem,
              `${visibilityPost.visibility} post item`,
            )}
            presentation="mobile"
          />
        </View>
      ))}
      <View testID="visibility-quote-row">
        <PostListItem
          post={requireFragment(
            requirePostById(posts, visibilityOwnershipQuotePost.id).listItem,
            'visibility ownership Quote post item',
          )}
          presentation="mobile"
        />
      </View>
      <View testID="visibility-pure-repost-row">
        <PostListItem
          post={requireFragment(
            requirePostById(posts, visibilityOwnershipPureRepost.id).listItem,
            'visibility ownership pure Repost item',
          )}
          presentation="mobile"
        />
      </View>
    </Catalog>
  );
}

export const VisibilityListRows: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const listVisibilityCases = [
      ['PUBLIC', '공개'],
      ['UNLISTED', '조용한 공개'],
      ['FOLLOWERS', '팔로워만'],
      ['DIRECT', '언급한 프로필만'],
    ] as const;
    const expectTimestampTopAligned = (
      row: HTMLElement,
      timestamp: HTMLElement,
      profileRelativeHandle: string,
    ) => {
      const authorName = row
        .querySelector<HTMLAnchorElement>(`a[role="link"][href="/${profileRelativeHandle}"]`)
        ?.querySelector<HTMLElement>('[dir="auto"]');
      expect(authorName).toBeTruthy();
      expect(
        Math.abs(timestamp.getBoundingClientRect().top - authorName!.getBoundingClientRect().top),
      ).toBeLessThanOrEqual(1);
    };

    for (const [visibility, label] of listVisibilityCases) {
      const postFixture = visibilityPosts.find((postItem) => postItem.visibility === visibility)!;
      const row = canvas.getByTestId(`visibility-${visibility}`);
      const icon = within(row).getByRole('img', { name: label });
      const timestamp = within(row).getByTestId('post-timestamp');
      const timestampLink = timestamp.closest<HTMLAnchorElement>('a[role="link"]');

      expect(timestampLink).toHaveAttribute(
        'href',
        `/${postFixture.profile.relativeHandle}/${postFixture.id}`,
      );
      expect(timestampLink!.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
      expect(timestampLink!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      expectTimestampTopAligned(row, timestamp, postFixture.profile.relativeHandle);
      const textRange = row.ownerDocument.createRange();
      textRange.selectNodeContents(timestamp);
      const textBounds = textRange.getBoundingClientRect();
      const iconBounds = icon.getBoundingClientRect();
      const textIconGap = iconBounds.left - textBounds.right;
      expect(
        Math.abs(textBounds.top + textBounds.height / 2 - (iconBounds.top + iconBounds.height / 2)),
      ).toBeLessThanOrEqual(1);
      expect(textIconGap).toBeGreaterThanOrEqual(3);
      expect(textIconGap).toBeLessThanOrEqual(5);
      expect(
        timestampLink!.compareDocumentPosition(icon) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).not.toBe(0);
    }

    const quoteRow = canvas.getByTestId('visibility-quote-row');
    const quoteIcon = within(quoteRow).getByRole('img', { name: '팔로워만' });
    const quoteTimestamp = within(quoteRow).getByTestId('post-timestamp');
    const quoteTimestampLink = quoteTimestamp.closest<HTMLAnchorElement>('a[role="link"]');
    const publicTimestamp = within(canvas.getByTestId('visibility-PUBLIC')).getByTestId(
      'post-timestamp',
    );
    const publicTimestampStyle = window.getComputedStyle(publicTimestamp);
    const quoteTimestampStyle = window.getComputedStyle(quoteTimestamp);
    expect(publicTimestampStyle.fontSize).toBe('14px');
    expect(publicTimestampStyle.lineHeight).toBe('20px');
    expect(publicTimestampStyle.fontWeight).toBe('400');
    expect(quoteTimestampStyle.fontSize).toBe(publicTimestampStyle.fontSize);
    expect(quoteTimestampStyle.lineHeight).toBe(publicTimestampStyle.lineHeight);
    expect(quoteTimestampStyle.fontWeight).toBe(publicTimestampStyle.fontWeight);
    expect(quoteTimestampLink).toHaveAttribute(
      'href',
      `/${visibilityOwnershipQuotePost.profile.relativeHandle}/${visibilityOwnershipQuotePost.id}`,
    );
    expect(quoteTimestampLink!.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    expect(quoteTimestampLink!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expectTimestampTopAligned(
      quoteRow,
      quoteTimestamp,
      visibilityOwnershipQuotePost.profile.relativeHandle,
    );
    const quoteTextRange = quoteRow.ownerDocument.createRange();
    quoteTextRange.selectNodeContents(quoteTimestamp);
    const quoteTextBounds = quoteTextRange.getBoundingClientRect();
    const quoteIconBounds = quoteIcon.getBoundingClientRect();
    const quoteTextIconGap = quoteIconBounds.left - quoteTextBounds.right;
    expect(
      Math.abs(
        quoteTextBounds.top +
          quoteTextBounds.height / 2 -
          (quoteIconBounds.top + quoteIconBounds.height / 2),
      ),
    ).toBeLessThanOrEqual(1);
    expect(quoteTextIconGap).toBeGreaterThanOrEqual(3);
    expect(quoteTextIconGap).toBeLessThanOrEqual(5);
    expect(
      quoteTimestampLink!.compareDocumentPosition(quoteIcon) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);

    const sourcePreview = within(quoteRow).getByTestId('source-post-preview');
    expect(within(sourcePreview).queryByRole('img', { name: '공개' })).not.toBeInTheDocument();
    expect(within(sourcePreview).getByRole('link', { name: '원문 게시글 보기' })).toHaveAttribute(
      'href',
      `/${visibilityOwnershipSourcePost.profile.relativeHandle}/${visibilityOwnershipSourcePost.id}`,
    );
    const sourceAuthorName = sourcePreview
      .querySelector<HTMLAnchorElement>(
        `a[role="link"][href="/${visibilityOwnershipSourcePost.profile.relativeHandle}"]`,
      )
      ?.querySelector<HTMLElement>('[dir="auto"]');
    const sourceTimestampLink = within(sourcePreview).getByRole('link', {
      name: '원문 게시글 보기',
    });
    const sourceTimestamp = sourceTimestampLink.querySelector<HTMLElement>('[dir="auto"]');
    expect(sourceAuthorName).toBeTruthy();
    expect(sourceTimestamp).toBeTruthy();
    const sourceTimestampStyle = window.getComputedStyle(sourceTimestamp!);
    expect(sourceTimestampStyle.fontSize).toBe(publicTimestampStyle.fontSize);
    expect(sourceTimestampStyle.lineHeight).toBe(publicTimestampStyle.lineHeight);
    expect(sourceTimestampStyle.fontWeight).toBe(publicTimestampStyle.fontWeight);
    expect(sourceTimestampLink.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    expect(sourceTimestampLink.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    const sourceAuthorRange = sourcePreview.ownerDocument.createRange();
    sourceAuthorRange.selectNodeContents(sourceAuthorName!);
    const sourceTimestampRange = sourcePreview.ownerDocument.createRange();
    sourceTimestampRange.selectNodeContents(sourceTimestamp!);
    expect(
      Math.abs(
        sourceTimestampRange.getBoundingClientRect().top -
          sourceAuthorRange.getBoundingClientRect().top,
      ),
    ).toBeLessThanOrEqual(3);

    const repostRow = canvas.getByTestId('visibility-pure-repost-row');
    const repostSourceRow = within(repostRow).getByTestId('post-list-standard-row');
    const repostAttribution = within(repostRow).getByText('재게시한 코스모 사용자님이 재게시함');
    const repostSourceIcon = within(repostSourceRow).getByRole('img', { name: '공개' });
    const repostSourceTimestamp = repostSourceRow.querySelector<HTMLAnchorElement>(
      `a[href="/${visibilityOwnershipSourcePost.profile.relativeHandle}/${visibilityOwnershipSourcePost.id}"]`,
    );
    expect(
      within(repostRow).queryByRole('img', { name: '언급한 프로필만' }),
    ).not.toBeInTheDocument();
    expect(repostSourceTimestamp).not.toBeNull();
    expect(repostSourceTimestamp!.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    expect(repostSourceTimestamp!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    const repostSourceTimestampText = repostSourceTimestamp!.querySelector<HTMLElement>(
      '[data-testid="post-timestamp"]',
    );
    expect(repostSourceTimestampText).not.toBeNull();
    expect(repostSourceTimestampText).toHaveTextContent(
      formatTimelineTimestamp(visibilityOwnershipSourcePost.createdAt),
    );
    expect(repostSourceTimestampText).not.toHaveTextContent(
      formatTimelineTimestamp(visibilityOwnershipPureRepost.createdAt),
    );
    const repostAttributionRange = repostRow.ownerDocument.createRange();
    repostAttributionRange.selectNodeContents(repostAttribution);
    const repostAttributionBounds = repostAttributionRange.getBoundingClientRect();
    const repostSourceTextRange = repostSourceRow.ownerDocument.createRange();
    repostSourceTextRange.selectNodeContents(repostSourceTimestampText!);
    const repostSourceTextBounds = repostSourceTextRange.getBoundingClientRect();
    expect(Math.abs(repostSourceTextBounds.top - repostAttributionBounds.top)).toBeLessThanOrEqual(
      1,
    );
    const repostSourceAuthor = repostSourceRow
      .querySelector<HTMLAnchorElement>(
        `a[role="link"][href="/${visibilityOwnershipSourcePost.profile.relativeHandle}"]`,
      )
      ?.querySelector<HTMLElement>('[dir="auto"]');
    expect(repostSourceAuthor).toBeTruthy();
    const repostSourceAuthorRange = repostSourceRow.ownerDocument.createRange();
    repostSourceAuthorRange.selectNodeContents(repostSourceAuthor!);
    expect(repostSourceAuthorRange.getBoundingClientRect().top).toBeGreaterThan(
      repostAttributionBounds.bottom,
    );
    const repostSourceIconBounds = repostSourceIcon.getBoundingClientRect();
    expect(
      Math.abs(
        repostSourceTextBounds.top +
          repostSourceTextBounds.height / 2 -
          (repostSourceIconBounds.top + repostSourceIconBounds.height / 2),
      ),
    ).toBeLessThanOrEqual(1);
    expect(repostSourceIconBounds.left - repostSourceTextBounds.right).toBeGreaterThanOrEqual(3);
    expect(repostSourceIconBounds.left - repostSourceTextBounds.right).toBeLessThanOrEqual(5);
    expect(
      repostSourceTimestamp!.compareDocumentPosition(repostSourceIcon) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
  },
  render: () => <VisibilityListRowsStory />,
};

export const OrdinaryPost: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const article = canvas.getByRole('article');
    const standardRow = within(article).getByTestId('post-list-standard-row');
    const bodyShortcut = within(standardRow).getByTestId('post-list-row-body');
    const avatar = within(standardRow).getByLabelText('코스모 작가 프로필 이미지');
    expect(canvas.getByText('짧은 본문 한 줄.')).toBeVisible();
    expect(avatar.querySelector('img')?.getAttribute('src')).toMatch(
      /\/assets\/avatar\/default-avatar\.png$/,
    );
    expect(canvas.queryByTestId('source-post-preview')).not.toBeInTheDocument();
    expect(article.querySelectorAll('[data-testid="post-list-standard-row"]')).toHaveLength(1);
    expect(article).toHaveStyle({ paddingLeft: '8px', paddingRight: '8px' });
    expect(bodyShortcut).not.toHaveAttribute('role', 'link');
    expect(bodyShortcut.closest('[role="link"]')).toBeNull();
    const timestampLink = standardRow.querySelector<HTMLAnchorElement>('a[href="/@kosmo/short"]');
    expect(timestampLink).not.toBeNull();
    expect(timestampLink!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(timestampLink!.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    await userEvent.click(bodyShortcut);
    expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent('/@kosmo/short');
  },
  render: () => <ProductionPostListItemStory postId="short" presentation="wide" />,
};

export const EditedPostListMarker: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const timestamp = canvas.getByTestId('post-timestamp');
    await expect(within(timestamp).getByTestId('post-edited-marker')).toHaveTextContent('*');
    await expect(timestamp).toHaveTextContent(/ \*$/);
    await expect(canvas.getByLabelText(/, 수정됨$/)).toBeVisible();
  },
  render: () => <ProductionPostListItemStory postId="edited" presentation="wide" />,
};

export const EditedQuotePostListMarker: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const timestamp = canvas.getByTestId('post-timestamp');
    await expect(within(timestamp).getByTestId('post-edited-marker')).toBeVisible();
    await expect(timestamp).toHaveTextContent(/ \*$/);
    await expect(canvas.getByLabelText(/, 수정됨$/)).toBeVisible();
  },
  render: () => <ProductionPostListItemStory postId="edited-quote" presentation="wide" />,
};

export const PostMediaViewerCompact: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: {
    relay: {
      operationResponses: {
        PostMediaViewerHostQuery: { data: postMediaViewerHostResponseData },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const origin = canvas.getByRole('button', {
      name: '2번째 첨부 이미지 크게 보기',
    });
    origin.focus();
    await userEvent.click(origin);

    const dialog = await screen.findByRole('dialog');
    const viewer = within(dialog);
    await waitFor(() =>
      expect(viewer.getByRole('button', { name: '이미지 뷰어 닫기' })).toHaveFocus(),
    );
    expect(await viewer.findByTestId('post-media-viewer-counter')).toHaveTextContent('2 / 4');
    const mediaPane = viewer.getByTestId('post-media-viewer-media-pane');
    const mediaPaneBounds = mediaPane.getBoundingClientRect();
    const compactDetail = viewer.getByTestId('post-media-viewer-compact-detail');
    expect(mediaPane).toBeVisible();
    expect(compactDetail).toBeVisible();
    expect(compactDetail.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      mediaPaneBounds.bottom,
    );
    expect(viewer.getByTestId('post-media-viewer-image')).toBeVisible();
    expect(viewer.getByTestId('post-media-viewer-image')).toHaveAttribute(
      'aria-label',
      '2번째 첨부 이미지',
    );
    const actionBar = viewer.getByRole('toolbar', { name: '액션 바' });
    expect(within(actionBar).getByRole('button', { name: '재게시' })).toHaveTextContent('5');
    expect(viewer.queryByRole('button', { name: /다운로드|저장/ })).toBeNull();

    await userEvent.click(within(actionBar).getByRole('button', { name: '재게시' }));
    const repostMenu = await screen.findByRole('menu', { name: '재게시 메뉴' });
    expect(within(repostMenu).queryByRole('menuitem', { name: '인용하기' })).toBeNull();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu', { name: '재게시 메뉴' })).toBeNull());

    await userEvent.click(await viewer.findByRole('button', { name: '원문 더 보기' }));
    const expandedBody = viewer.getByTestId('post-media-viewer-body-scroll');
    expect(expandedBody).toBeVisible();
    expect(expandedBody).toHaveAttribute('aria-label', '펼친 원문');
    expect(expandedBody).toHaveAttribute('tabindex', '0');
    expandedBody.focus();
    expect(expandedBody).toHaveFocus();
    expect(viewer.getByTestId('post-media-viewer-action-bar')).toBeVisible();

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(origin).toHaveFocus();

    await userEvent.click(origin);
    await screen.findByRole('dialog');
    await userEvent.click(screen.getByTestId('post-media-viewer-backdrop-dismiss'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(origin).toHaveFocus();

    await userEvent.click(origin);
    const replyViewer = within(await screen.findByRole('dialog', { name: '이미지 뷰어' }));
    await userEvent.click(await replyViewer.findByRole('button', { name: '답글' }));
    const replyDialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    expect(screen.queryByTestId('post-media-viewer-dialog')).toBeNull();
    await waitFor(() =>
      expect(within(replyDialog).getByRole('textbox', { name: '답글 본문' })).toHaveFocus(),
    );
  },
  render: () => (
    <ProductionPostListItemStory postId="post-media-viewer-quote" presentation="mobile" />
  ),
};

export const PostMediaViewerWide: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  parameters: {
    relay: {
      operationResponses: {
        PostMediaViewerHostQuery: { data: postMediaViewerHostResponseData },
        PostMediaViewerThreadQuery: { data: postMediaViewerThreadResponseData },
      },
      paginationResponses: [{ data: postMediaViewerThreadNextPageData }],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const pathname = canvas.getByTestId('presentation-story-pathname').textContent;
    const historyLength = canvasElement.ownerDocument.defaultView!.history.length;
    const origin = canvas.getByRole('button', { name: '1번째 순서 이미지 크게 보기' });
    await userEvent.click(origin);

    const dialog = await screen.findByRole('dialog');
    const viewer = within(dialog);
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const thread = await viewer.findByTestId('post-thread');
    const mediaPane = viewer.getByTestId('post-media-viewer-media-pane');
    const mediaPaneBounds = mediaPane.getBoundingClientRect();
    const wideDetail = viewer.getByTestId('post-media-viewer-context-rail');
    const railBounds = wideDetail.getBoundingClientRect();
    expect(mediaPane).toBeVisible();
    expect(railBounds.width).toBe(320);
    expect(railBounds.left).toBeGreaterThanOrEqual(mediaPaneBounds.right);
    expect(Math.abs(railBounds.top - mediaPaneBounds.top)).toBeLessThanOrEqual(1);
    const currentRow = within(wideDetail).getByRole('article', { current: true });
    expect(currentRow).toHaveTextContent('긴 Plain Text 본문');
    expectVisibleContentInOrder([
      within(thread).getByText('Route Root 본문'),
      within(thread).getByText('Route Parent 본문'),
      currentRow,
      within(thread).getByText('Media Reply'),
    ]);

    const currentPost = within(currentRow);
    expect(currentPost.queryByRole('button', { name: /첨부 이미지 크게 보기/ })).toBeNull();
    expect(currentPost.queryByRole('alert')).toBeNull();
    expect(currentPost.queryByRole('button', { name: '원문 더 보기' })).toBeNull();
    expect(currentPost.queryByRole('textbox', { name: '답글 본문' })).toBeNull();
    expect(
      within(wideDetail).getByRole('button', { name: '주변 Reply 이미지 크게 보기' }),
    ).toBeEnabled();

    await userEvent.keyboard('{ArrowRight}');
    expect(viewer.getByTestId('post-media-viewer-counter')).toHaveTextContent('2 / 4');
    await userEvent.click(viewer.getByRole('button', { name: '다음 이미지' }));
    await userEvent.click(viewer.getByRole('button', { name: '다음 이미지' }));
    expect(viewer.getByTestId('post-media-viewer-counter')).toHaveTextContent('4 / 4');
    expect(viewer.getByRole('button', { name: '다음 이미지' })).toBeDisabled();

    const currentActionBar = currentPost.getByRole('toolbar', { name: '액션 바' });
    expect(currentActionBar.scrollWidth).toBeLessThanOrEqual(currentActionBar.clientWidth);

    const threadScroll = within(wideDetail).getByTestId('post-media-viewer-thread-scroll');
    expect(getComputedStyle(threadScroll).overflowY).toBe('auto');
    expect(threadScroll.scrollHeight).toBeGreaterThan(threadScroll.clientHeight);
    threadScroll.scrollTop = threadScroll.scrollHeight;
    expect(threadScroll.scrollTop).toBeGreaterThan(0);
    threadScroll.dispatchEvent(new Event('scroll', { bubbles: true }));
    await expect(
      within(wideDetail).findByText('Viewer 오른쪽 scroller로 불러온 Reply'),
    ).resolves.toBeVisible();
    expect(viewer.getByTestId('post-media-viewer-image')).toBeVisible();
    expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent(pathname ?? '');
    expect(canvasElement.ownerDocument.defaultView!.history.length).toBe(historyLength);

    await userEvent.click(within(currentActionBar).getByRole('button', { name: '재게시' }));
    expect(await screen.findByRole('menu', { name: '재게시 메뉴' })).toBeVisible();
    expect(screen.getByRole('dialog')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu', { name: '재게시 메뉴' })).toBeNull());
    expect(screen.getByRole('dialog')).toBeVisible();
    expect(dialog).toBeVisible();

    const nestedOrigin = within(wideDetail).getByRole('button', {
      name: '주변 Reply 이미지 크게 보기',
    });
    await userEvent.click(nestedOrigin);
    await waitFor(() => expect(screen.getAllByTestId('post-media-viewer-dialog')).toHaveLength(2));
    const nestedDialog = screen
      .getAllByTestId('post-media-viewer-dialog')
      .find((candidate) => !candidate.contains(nestedOrigin));
    expect(nestedDialog).toBeDefined();
    const nestedClose = within(nestedDialog!).getByRole('button', {
      name: '이미지 뷰어 닫기',
    });
    await userEvent.click(nestedClose);
    await waitFor(() => expect(screen.getAllByTestId('post-media-viewer-dialog')).toHaveLength(1));
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(nestedOrigin).toHaveFocus();

    await userEvent.click(within(currentActionBar).getByRole('button', { name: '답글' }));
    const replyDialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    expect(screen.queryByTestId('post-media-viewer-dialog')).toBeNull();
    await waitFor(() =>
      expect(within(replyDialog).getByRole('textbox', { name: '답글 본문' })).toHaveFocus(),
    );
    await userEvent.click(within(replyDialog).getByRole('button', { name: '닫기' }));
    await userEvent.click(
      within(await screen.findByRole('alertdialog', { name: '답글 작성을 취소할까요?' })).getByRole(
        'button',
        { name: '작성 취소' },
      ),
    );
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '답글 쓰기' })).toBeNull());
  },
  render: () => (
    <ProductionPostListItemStory postId="post-media-viewer-quote" presentation="wide" />
  ),
};

export const PostMediaViewerWideThreadLoading: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  parameters: {
    relay: {
      operationResponses: {
        PostMediaViewerHostQuery: { data: postMediaViewerHostResponseData },
        PostMediaViewerThreadQuery: {
          data: postMediaViewerThreadResponseData,
          delayMs: 60_000,
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: '1번째 순서 이미지 크게 보기' }),
    );

    const viewer = within(await screen.findByRole('dialog'));
    const loadingState = await viewer.findByText('답글을 불러오는 중입니다.');
    const wideDetail = viewer
      .getAllByTestId('post-media-viewer-context-rail')
      .find((rail) => rail.contains(loadingState));
    expect(wideDetail).toBeDefined();
    expect(loadingState).toBeVisible();
    expect(viewer.getByTestId('post-media-viewer-image')).toBeVisible();
    expect(viewer.getByRole('button', { name: '이미지 뷰어 닫기' })).toBeEnabled();
  },
  render: () => (
    <ProductionPostListItemStory postId="post-media-viewer-quote" presentation="wide" />
  ),
};

export const PostMediaViewerWideThreadErrorRetry: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  beforeEach: () => {
    postMediaViewerThreadRetryResponse
      .mockReset()
      .mockReturnValue(postMediaViewerThreadRetryErrorResponse);
  },
  parameters: {
    relay: {
      operationResponses: {
        PostMediaViewerHostQuery: { data: postMediaViewerHostResponseData },
        PostMediaViewerThreadQuery: () => postMediaViewerThreadRetryResponse(),
      },
    },
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: '1번째 순서 이미지 크게 보기' }),
    );

    const viewer = within(await screen.findByRole('dialog'));
    const errorState = await viewer.findByText('답글을 불러오지 못했어요');
    const wideDetail = viewer
      .getAllByTestId('post-media-viewer-context-rail')
      .find((rail) => rail.contains(errorState));
    expect(wideDetail).toBeDefined();
    expect(errorState).toBeVisible();
    expect(viewer.getByTestId('post-media-viewer-image')).toBeVisible();
    postMediaViewerThreadRetryResponse.mockReturnValue({
      data: postMediaViewerThreadResponseData,
    });
    await userEvent.click(viewer.getByRole('button', { name: '답글 다시 불러오기' }));
    await expect(viewer.findByTestId('post-thread')).resolves.toBeVisible();
    expect(viewer.getByTestId('post-media-viewer-image')).toBeVisible();
  },
  render: () => (
    <ProductionPostListItemStory postId="post-media-viewer-quote" presentation="wide" />
  ),
};

export const PostMediaViewerHostLoading: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: {
    relay: {
      operationResponses: {
        PostMediaViewerHostQuery: {
          data: postMediaViewerHostResponseData,
          delayMs: 60_000,
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: '1번째 순서 이미지 크게 보기' }),
    );

    const viewer = within(await screen.findByRole('dialog'));
    expect(await viewer.findByText('미디어를 불러오는 중')).toBeVisible();
    expect(viewer.getByRole('button', { name: '이미지 뷰어 닫기' })).toBeEnabled();
  },
  render: () => (
    <ProductionPostListItemStory postId="post-media-viewer-quote" presentation="mobile" />
  ),
};

export const PostMediaViewerHostErrorRetry: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: {
    relay: {
      operationResponses: {
        PostMediaViewerHostQuery: {
          sequence: [
            { error: 'Viewer Host fixture failure' },
            { data: postMediaViewerHostResponseData },
          ],
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: '1번째 순서 이미지 크게 보기' }),
    );

    const viewer = within(await screen.findByRole('dialog'));
    expect(await viewer.findByText('미디어를 불러오지 못했어요')).toBeVisible();
    await userEvent.click(viewer.getByRole('button', { name: '다시 시도' }));
    await expect(viewer.findByTestId('post-media-viewer-image')).resolves.toBeVisible();
  },
  render: () => (
    <ProductionPostListItemStory postId="post-media-viewer-quote" presentation="mobile" />
  ),
};

export const PostMediaViewerHostUnavailable: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: {
    relay: {
      operationResponses: {
        PostMediaViewerHostQuery: { data: { surface: null } },
      },
    },
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: '1번째 순서 이미지 크게 보기' }),
    );

    const viewer = within(await screen.findByRole('dialog'));
    expect(await viewer.findByText('이 미디어를 볼 수 없어요')).toBeVisible();
    expect(viewer.getByRole('button', { name: '이미지 뷰어 닫기' })).toBeEnabled();
  },
  render: () => (
    <ProductionPostListItemStory postId="post-media-viewer-quote" presentation="mobile" />
  ),
};

export const PostMediaViewerHostContentRevision: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: {
    relay: {
      operationResponses: {
        PostMediaViewerHostQuery: { data: postMediaViewerHostResponseData },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: '2번째 첨부 이미지 크게 보기' }));

    const viewer = within(await screen.findByRole('dialog'));
    await viewer.findByTestId('post-media-viewer-counter');
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    expect(viewer.getByTestId('post-media-viewer-counter')).toHaveTextContent('4 / 4');
    await userEvent.click(await viewer.findByRole('button', { name: '원문 더 보기' }));
    const transition = canvas.getByTestId('post-media-viewer-content-transition');

    transition.click();
    await expect(viewer.findByTestId('post-media-viewer-unavailable')).resolves.toBeVisible();
    transition.click();
    await waitFor(() =>
      expect(viewer.getByTestId('post-media-viewer-counter')).toHaveTextContent('4 / 4'),
    );
    expect(await viewer.findByRole('button', { name: '원문 접기' })).toBeVisible();

    transition.click();
    await waitFor(() =>
      expect(viewer.getByTestId('post-media-viewer-counter')).toHaveTextContent('2 / 4'),
    );
    expect(await viewer.findByRole('button', { name: '원문 더 보기' })).toBeVisible();
  },
  render: () => <PostMediaViewerRevisionStory />,
};

export const PostMediaViewerSingle: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: {
    relay: {
      operationResponses: {
        PostMediaViewerHostQuery: { data: postMediaViewerSingleHostResponseData },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', {
        name: '회색 배경의 첫 번째 첨부 이미지 크게 보기',
      }),
    );

    const viewer = within(await screen.findByRole('dialog'));
    expect(await viewer.findByTestId('post-media-viewer-image')).toBeVisible();
    expect(viewer.getByTestId('post-media-viewer-image')).toHaveAttribute(
      'aria-label',
      '회색 배경의 첫 번째 첨부 이미지',
    );
    expect(viewer.queryByTestId('post-media-viewer-counter')).toBeNull();
    expect(viewer.queryByRole('button', { name: '이전 이미지' })).toBeNull();
    expect(viewer.queryByRole('button', { name: '다음 이미지' })).toBeNull();
    expect(viewer.getByTestId('post-media-viewer-position')).toHaveTextContent('1 / 1');
  },
  render: () => <ProductionPostListItemStory postId="media-text" presentation="mobile" />,
};

export const PostMediaViewerLoadingAndError: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  play: async () => {
    const dialog = await screen.findByRole('dialog');
    const viewer = within(dialog);
    expect(viewer.getByTestId('post-media-viewer-counter')).toHaveTextContent('2 / 3');
    expect(viewer.getByTestId('post-media-viewer-action-bar')).toBeVisible();
    const retry = await viewer.findByRole('button', { name: '다시 시도' });
    expect(retry).toBeVisible();
    expect(dialog.textContent).not.toContain('data:image');
    await userEvent.click(retry);
    await waitFor(() => expect(viewer.getByRole('button', { name: '다시 시도' })).toBeVisible());
  },
  render: () => <DirectPostMediaViewerStory postId="media-load-error-three" selectedIndex={1} />,
};

export const InvalidContentlessReplySource: Story = {
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).queryByTestId('post-source-presentation')).not.toBeInTheDocument();
  },
  render: () => <RepostQuotePresentationStory postId="post-invalid-contentless-reply-source" />,
};

export const LinkedSourceQuote: Story = {
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    const sourcePreview = await canvas.findByTestId('source-post-preview');
    const externalLinks = canvas.getAllByLabelText('안전한 외부 링크, https://example.com/path');
    const expectedLinkColor =
      globals.theme === 'dark' ? colors.dark.actionLinkBase : colors.light.actionLinkBase;
    expect(window.getComputedStyle(sourcePreview).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(window.getComputedStyle(sourcePreview).borderTopWidth).toBe('1px');
    for (const externalLink of externalLinks) {
      expect(externalLink).toHaveStyle({ color: expectedLinkColor });
    }
    expect(canvasElement.querySelector('[role="link"] [role="link"]')).toBeNull();
  },
  render: () => <RepostQuotePresentationStory postId="post-quote-linked-source" />,
};

export const LinkedSourceQuoteInteraction: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const postBody = await canvas.findByTestId('post-body');
    const sourcePreview = await canvas.findByTestId('source-post-preview');
    const sourcePreviewLink = within(sourcePreview).getByRole('link', {
      name: '원문 게시글 보기',
    });
    const openURL = fn(async () => undefined);
    const originalOpenURL = Linking.openURL;
    Linking.openURL = openURL;

    try {
      expect(window.getComputedStyle(sourcePreview).backgroundColor).toBe('rgba(0, 0, 0, 0)');
      await userEvent.hover(sourcePreview);
      expect(window.getComputedStyle(sourcePreview).backgroundColor).toBe('rgba(0, 0, 0, 0.04)');
      await userEvent.hover(sourcePreviewLink);
      expect(window.getComputedStyle(sourcePreview).backgroundColor).toBe('rgba(0, 0, 0, 0.04)');
      await userEvent.unhover(sourcePreview);
      expect(window.getComputedStyle(sourcePreview).backgroundColor).toBe('rgba(0, 0, 0, 0)');

      await userEvent.hover(sourcePreviewLink);
      expect(window.getComputedStyle(sourcePreview).backgroundColor).toBe('rgba(0, 0, 0, 0.04)');
      await userEvent.unhover(sourcePreviewLink);
      expect(window.getComputedStyle(sourcePreview).backgroundColor).toBe('rgba(0, 0, 0, 0)');

      await dispatchPointerBoundary(sourcePreviewLink, 'enter', 'touch', 81);
      expect(window.getComputedStyle(sourcePreview).backgroundColor).toBe('rgba(0, 0, 0, 0)');
      await dispatchPointerBoundary(sourcePreviewLink, 'leave', 'touch', 81);

      await userEvent.click(
        within(postBody).getByLabelText('안전한 외부 링크, https://example.com/path'),
      );
      await userEvent.click(
        within(sourcePreview).getByLabelText('안전한 외부 링크, https://example.com/path'),
      );
      await expect(openURL).toHaveBeenCalledTimes(2);
      expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent('/@kosmo/post-1');

      await userEvent.click(within(postBody).getByText(/두 번째 문단입니다\./));
      expect(canvas.getByTestId('presentation-story-pathname')).toHaveTextContent(
        '/@reposter/post-quote-linked-source',
      );
    } finally {
      Linking.openURL = originalOpenURL;
    }
  },
  render: () => <RepostQuotePresentationStory postId="post-quote-linked-source" />,
};

export const RepostQuoteLongContentMobile: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  play: async ({ canvasElement }) => {
    const root = within(canvasElement).getByTestId('post-source-presentation');
    expect(root).toBeVisible();
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
  },
  render: () => <RepostQuotePresentationStory postId="post-quote-long" />,
};

export const ProductionPureRepostLongAuthorMobile: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  play: async ({ canvasElement }) => {
    const article = within(canvasElement).getByRole('article');
    expect(article).toBeVisible();
    expect(article.scrollWidth).toBeLessThanOrEqual(article.clientWidth);
    expect(canvasElement.scrollWidth).toBeLessThanOrEqual(canvasElement.clientWidth);
  },
  render: () => <LongPureRepostListItemStory />,
};

export const PostLayoutOwnsReactionSummary: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const reactionSummary = await canvas.findByRole('button', { name: '❤️ 반응 2개' });
    const actionBar = canvas.getByRole('toolbar', { name: '액션 바' });
    const engagement = canvas.getByTestId('post-layout-engagement');
    const actionBarFrame = actionBar.parentElement!;
    const topDivider = actionBarFrame.previousElementSibling as HTMLElement;
    const bottomDivider = actionBarFrame.nextElementSibling as HTMLElement;
    const metadata = engagement.previousElementSibling as HTMLElement;

    expect(reactionSummary).toBeVisible();
    expect(metadata).toHaveTextContent('조용히 공개');
    expect(
      reactionSummary.getBoundingClientRect().top - metadata.getBoundingClientRect().bottom,
    ).toBeCloseTo(8, 0);
    expect(
      topDivider.getBoundingClientRect().top - reactionSummary.getBoundingClientRect().bottom,
    ).toBeCloseTo(4, 0);
    expect(actionBarFrame.contains(reactionSummary)).toBe(false);
    expect(topDivider.getBoundingClientRect().height).toBe(1);
    expect(bottomDivider.getBoundingClientRect().height).toBe(1);
    expect(getComputedStyle(actionBarFrame).paddingTop).toBe('12px');
    expect(getComputedStyle(actionBarFrame).paddingBottom).toBe('12px');
  },
  render: () => <PostLayoutReactionSummaryStory />,
};

export const PostLayoutEditedMeta: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const editedMeta = await canvas.findByTestId('post-layout-edited-meta');
    expect(editedMeta).toHaveTextContent(/^마지막 수정 \d{4}\. \d{2}\. \d{2} \S/);
  },
  render: () => <PostLayoutEditedStory />,
};

export const LinkedBodyKeepsDetailNavigationIsolated: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const openURL = fn(async () => undefined);
    const originalOpenURL = Linking.openURL;
    Linking.openURL = openURL;

    try {
      expect(canvasElement.querySelector('a a')).toBeNull();
      expect(canvasElement.querySelector('[role="link"] [role="link"]')).toBeNull();
      await userEvent.click(canvas.getByLabelText('안전한 외부 링크, https://example.com/path'));
      await expect(openURL).toHaveBeenCalledWith('https://example.com/path');
      await expect(canvas.getByTestId('current-story-pathname')).toHaveTextContent(
        '/@kosmo/post-1',
      );

      await userEvent.click(canvas.getByTestId('post-list-row-body'));
      await expect(canvas.getByTestId('current-story-pathname')).toHaveTextContent(
        '/@kosmo/linked',
      );
    } finally {
      Linking.openURL = originalOpenURL;
    }
  },
  render: () => <LinkedPostListItemStory />,
};

export const ReplyThreadPresentation: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const thread = await canvas.findByTestId('post-thread');
    const visiblePosts = expectThreadBodiesInOrder(thread, [
      '대화의 시작입니다.',
      '직접 Parent Reply입니다.',
      '지금 보고 있는 Reply입니다.',
      '현재 Reply에 이어진 답글입니다.',
      '별도 분기의 답글입니다.',
      'Reply이면서 Quote인 Post의 자체 Content입니다.',
    ]);
    visiblePosts.forEach(({ row }, index) => {
      const dividers = within(row).queryAllByTestId(/^post-thread-divider-/);
      if (index === visiblePosts.length - 1 || row.getAttribute('aria-current') === 'true') {
        expect(dividers).toHaveLength(0);
        return;
      }

      expect(dividers).toHaveLength(1);
      const divider = dividers[0]!;
      const dividerBounds = divider.getBoundingClientRect();
      const rowBounds = row.getBoundingClientRect();
      expect(dividerBounds.height).toBeCloseTo(1, 0);
      expect(dividerBounds.left - rowBounds.left).toBeCloseTo(64, 0);
      expect(rowBounds.right - dividerBounds.right).toBeCloseTo(8, 0);
      for (const connector of within(row).queryAllByTestId(/^post-thread-connector-/)) {
        expect(connector.getBoundingClientRect().right).toBeLessThan(dividerBounds.left);
      }
      expect(window.getComputedStyle(divider.firstElementChild!).backgroundColor).toBe(
        'rgb(236, 236, 240)',
      );
    });
    const currentRow = canvas.getByTestId('post-thread-current-thread-current');
    const currentEngagement = within(currentRow).getByTestId('post-layout-engagement');
    const currentActionBarFrame = within(currentRow).getByRole('toolbar', {
      name: '액션 바',
    }).parentElement!;
    const currentMetadata = currentEngagement.previousElementSibling as HTMLElement;
    expect(window.getComputedStyle(currentRow).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(window.getComputedStyle(currentRow).borderTopWidth).toBe('0px');
    expect(window.getComputedStyle(currentRow).borderBottomWidth).toBe('0px');
    expect(within(currentRow).queryByRole('button', { name: /반응 \d+개/ })).toBeNull();
    expect(
      (currentActionBarFrame.previousElementSibling as HTMLElement).getBoundingClientRect().top -
        currentMetadata.getBoundingClientRect().bottom,
    ).toBeCloseTo(8, 0);
    expect(
      (currentActionBarFrame.previousElementSibling as HTMLElement).getBoundingClientRect().height,
    ).toBe(1);
    expect(
      (currentActionBarFrame.nextElementSibling as HTMLElement).getBoundingClientRect().height,
    ).toBe(1);
    for (const rowId of [
      'post-thread-item-thread-root',
      'post-thread-item-thread-child',
      'post-thread-item-thread-sibling',
    ]) {
      expect(
        window.getComputedStyle(within(canvas.getByTestId(rowId)).getByRole('article'))
          .borderBottomWidth,
      ).toBe('0px');
    }
    expect(thread.textContent).toContain('대화의 시작입니다.');
    expect(thread.textContent).toContain('지금 보고 있는 Reply입니다.');
    expect(thread.textContent).toContain('현재 Reply에 이어진 답글입니다.');
    expect(canvas.getByTestId('post-thread-current-thread-current')).toBeVisible();
    expect(canvas.getByTestId('post-thread-renderer-list-thread-root')).toBeVisible();
    expect(canvas.getByTestId('post-thread-renderer-list-thread-parent')).toBeVisible();
    expect(canvas.getByTestId('post-thread-renderer-detail-thread-current')).toBeVisible();
    expect(canvas.getByTestId('post-thread-renderer-list-thread-child')).toBeVisible();
    expect(canvas.getByTestId('post-thread-renderer-list-thread-reply-quote')).toBeVisible();
    const currentArticles = canvas.getAllByRole('article', { current: true });
    expect(currentArticles).toHaveLength(1);
    expect(currentArticles[0]).toBe(canvas.getByTestId('post-thread-current-thread-current'));
    expect(within(currentArticles[0]).getByRole('link', { name: /코스모 작가/ })).toBeVisible();
    expect(canvas.queryAllByRole('article', { current: true })).toHaveLength(1);
    for (const article of canvas.getAllByRole('article')) {
      if (article !== currentArticles[0]) {
        expect(article).not.toHaveAttribute('aria-current', 'true');
      }
    }
    expect(
      canvasElement.querySelector(
        '[data-testid^="post-thread-connector-"][data-testid$="-thread-root-before"]',
      ),
    ).toBeNull();
    expect(
      canvas.getByTestId('post-thread-connector-thread-root-thread-parent-after'),
    ).toBeVisible();
    expect(
      canvas.getByTestId('post-thread-connector-thread-root-thread-parent-before'),
    ).toBeVisible();
    expect(
      canvas.getByTestId('post-thread-connector-thread-parent-thread-current-after'),
    ).toBeVisible();
    expect(
      canvas.getByTestId('post-thread-connector-thread-parent-thread-current-before'),
    ).toBeVisible();
    expect(
      canvas.queryByTestId('post-thread-connector-thread-current-thread-child-after'),
    ).toBeNull();
    expect(
      canvas.queryByTestId('post-thread-connector-thread-current-thread-child-before'),
    ).toBeNull();
    expect(
      canvas.queryByTestId('post-thread-connector-thread-child-thread-sibling-after'),
    ).toBeNull();
    expect(
      canvas.queryByTestId('post-thread-connector-thread-child-thread-sibling-before'),
    ).toBeNull();
    expect(
      canvas.queryByTestId('post-thread-connector-thread-sibling-thread-reply-quote-after'),
    ).toBeNull();
    expect(
      canvas.queryByTestId('post-thread-connector-thread-sibling-thread-reply-quote-before'),
    ).toBeNull();
    expect(
      canvasElement.querySelector(
        '[data-testid^="post-thread-connector-thread-reply-quote-"][data-testid$="-after"]',
      ),
    ).toBeNull();

    const replyQuote = within(canvas.getByTestId('post-thread-item-thread-reply-quote'));
    expect(replyQuote.getByText('Reply이면서 Quote인 Post의 자체 Content입니다.')).toBeVisible();
    expect(
      replyQuote.getByTestId('reply-quote-source-subtree-thread-quote-source'),
    ).toBeEmptyDOMElement();
    expect(replyQuote.getByTestId('source-post-preview')).toBeVisible();
    expect(replyQuote.getByText('인용된 Source 본문입니다.')).toBeVisible();
  },
  render: () => <ThreadCatalog />,
};

export const ReplyThreadMockNavigation: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('link', { name: '하위 Reply 상세 선택' }));
    expect(canvas.getByTestId('selected-thread-post')).toHaveTextContent('thread-child');
  },
  render: () => <ThreadNavigationCatalog />,
};

export const PostDetailThreadRoute: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostDetailQuery: {
          data: {
            currentSession: null,
            node: {
              ...routeCurrentPost,
              reactionCounts: routeCurrentPostReactionCounts,
              replyAncestors: [
                { ...routeParentPost, repostSource: routeSourcePost },
                routeRootPost,
              ],
              replyDescendants: {
                edges: [
                  { cursor: 'route-child', node: routeChildPost },
                  { cursor: 'route-sibling', node: routeSiblingPost },
                  { cursor: 'route-reply-quote', node: routeReplyQuotePost },
                  { cursor: 'route-source-null', node: routeSourceNullPost },
                ],
                pageInfo: { endCursor: null, hasNextPage: false },
              },
            },
          },
        },
      },
    },
    router: {
      params: {
        postId: routeCurrentPost.id,
        profileHandle: routeCurrentPost.profile.relativeHandle,
      },
      pathname: `/${routeCurrentPost.profile.relativeHandle}/${routeCurrentPost.id}`,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const thread = await canvas.findByTestId('post-thread');
    const visiblePosts = expectThreadBodiesInOrder(thread, [
      'Route Root 본문',
      'Route Parent 본문',
      '현재 Reply 본문',
      'Child 본문',
      'Sibling 본문',
      'Reply+Quote 자체 Content',
      'Source가 없어도 남는 Content',
    ]);
    expect(canvas.queryAllByTestId(/^post-thread-divider-/)).toHaveLength(visiblePosts.length - 2);
    const heading = canvas.getByRole('heading', { name: '게시글' });
    const backButton = canvas.getByRole('button', { name: '뒤로 가기' });

    expect(heading.parentElement?.getBoundingClientRect().height).toBe(64);
    expect(backButton.getBoundingClientRect().height).toBe(44);
    expect(heading.parentElement).toContainElement(backButton);
    expect(heading.parentElement?.parentElement).toHaveStyle({ position: 'sticky', top: '0px' });
    expect(canvas.queryByText(/님에게 답글$/)).not.toBeInTheDocument();
    expect(
      window.getComputedStyle(
        within(canvas.getByTestId('post-thread-item-route-root')).getByRole('article'),
      ).borderBottomWidth,
    ).toBe('0px');
    expect(canvas.getByText('Reply+Quote 자체 Content')).toBeVisible();
    const reactionButton = await canvas.findByRole('button', { name: '❤️ 반응 2개' });
    expect(reactionButton).toBeVisible();
    const currentRow = canvas.getByTestId('post-thread-current-route-current');
    const currentActionBar = within(currentRow).getByRole('toolbar', { name: '액션 바' });
    const currentMore = within(currentActionBar).getByRole('button', { name: '더 보기' });
    await userEvent.click(currentMore);
    await userEvent.click(
      within(await screen.findByRole('menu', { name: '더 보기 메뉴' })).getByRole('menuitem', {
        name: '링크 복사',
      }),
    );
    await waitFor(() =>
      expect(getCopiedStrings()).toContain(
        `${storyShareOrigin()}/${routeCurrentPost.profile.relativeHandle}/${routeCurrentPost.id}`,
      ),
    );
    expect(currentMore).toHaveAttribute('aria-expanded', 'false');
    expect(canvas.queryByTestId('post-thread-divider-route-current')).toBeNull();
    const currentEngagement = within(currentRow).getByTestId('post-layout-engagement');
    const currentAvatar = currentRow.querySelector<HTMLElement>('[aria-label$="프로필 이미지"]');
    expect(currentAvatar).not.toBeNull();
    const currentAvatarBounds = currentAvatar!.getBoundingClientRect();
    const currentBodyBounds = canvas.getByText('현재 Reply 본문').getBoundingClientRect();
    expect(currentAvatarBounds.width).toBeCloseTo(48, 0);
    expect(currentAvatarBounds.height).toBeCloseTo(48, 0);
    expect(currentBodyBounds.left).toBeCloseTo(currentAvatarBounds.left, 0);
    expect(currentActionBar.getBoundingClientRect().left).toBeCloseTo(currentAvatarBounds.left, 0);
    expect(currentActionBar.getBoundingClientRect().right).toBeCloseTo(currentBodyBounds.right, 0);
    expect(currentEngagement.getBoundingClientRect().left).toBeCloseTo(currentBodyBounds.left, 0);
    expect(currentEngagement.getBoundingClientRect().right).toBeCloseTo(currentBodyBounds.right, 0);
    const currentActionBarFrame = currentActionBar.parentElement!;
    expect(
      (currentActionBarFrame.previousElementSibling as HTMLElement).getBoundingClientRect().height,
    ).toBe(1);
    expect(
      (currentActionBarFrame.nextElementSibling as HTMLElement).getBoundingClientRect().height,
    ).toBe(1);
    expect(currentAvatarBounds.top - currentRow.getBoundingClientRect().top).toBeCloseTo(16, 0);
    expect(
      (currentActionBarFrame.previousElementSibling as HTMLElement).getBoundingClientRect().top -
        reactionButton.getBoundingClientRect().bottom,
    ).toBeCloseTo(4, 0);
    expect(
      currentRow.getBoundingClientRect().bottom - currentEngagement.getBoundingClientRect().bottom,
    ).toBeCloseTo(4, 0);
    const ancestorQuote = within(canvas.getByTestId('post-thread-item-route-parent'));
    expect(ancestorQuote.getAllByText('Source 본문')).toHaveLength(1);
    expect(ancestorQuote.getAllByTestId('source-post-preview')).toHaveLength(1);
    expect(
      Math.abs(
        reactionButton.getBoundingClientRect().left -
          canvas.getByText('현재 Reply 본문').getBoundingClientRect().left,
      ),
    ).toBeLessThanOrEqual(1);
    expect(
      ancestorQuote.getByTestId('source-post-preview').getBoundingClientRect().left,
    ).toBeGreaterThanOrEqual(
      canvas
        .getByTestId('post-thread-connector-route-root-route-parent-before')
        .getBoundingClientRect().right,
    );
    const connectorClearance = (
      rowId: string,
      beforeConnectorId: string,
      afterConnectorId: string,
    ) => {
      const row = canvas.getByTestId(rowId);
      const avatar = row.querySelector<HTMLElement>('[aria-label$="프로필 이미지"]');
      const before = canvas.getByTestId(beforeConnectorId);
      const after = canvas.getByTestId(afterConnectorId);

      expect(avatar).not.toBeNull();

      return {
        after: Math.round(
          after.getBoundingClientRect().top - avatar!.getBoundingClientRect().bottom,
        ),
        before: Math.round(
          avatar!.getBoundingClientRect().top - before.getBoundingClientRect().bottom,
        ),
      };
    };
    const currentBefore = canvas.getByTestId(
      'post-thread-connector-route-parent-route-current-before',
    );
    expect(Math.round(currentAvatarBounds.top - currentBefore.getBoundingClientRect().bottom)).toBe(
      4,
    );
    expect(
      canvas.queryByTestId('post-thread-connector-route-current-route-child-after'),
    ).toBeNull();
    expect(
      canvas.queryByTestId('post-thread-connector-route-current-route-child-before'),
    ).toBeNull();
    expect(
      connectorClearance(
        'post-thread-item-route-parent',
        'post-thread-connector-route-root-route-parent-before',
        'post-thread-connector-route-parent-route-current-after',
      ),
    ).toEqual({ after: 4, before: 4 });
    const descendantQuote = within(canvas.getByTestId('post-thread-item-route-reply-quote'));
    expect(descendantQuote.getAllByText('Source 본문')).toHaveLength(1);
    expect(descendantQuote.getAllByTestId('source-post-preview')).toHaveLength(1);
    expect(canvas.queryByTestId('post-thread-source-route-source')).not.toBeInTheDocument();
    expect(canvas.queryByTestId('post-thread-source-route-source-null')).not.toBeInTheDocument();
    expect(canvas.getByText('Source가 없어도 남는 Content')).toBeVisible();
    expect(
      canvas.queryByTestId('post-thread-connector-route-current-route-child-after'),
    ).toBeNull();
    expect(
      canvas.queryByTestId('post-thread-connector-route-child-route-sibling-after'),
    ).toBeNull();
    await userEvent.click(canvas.getByText('Child 본문'));
    expect(canvas.getByTestId('current-story-pathname')).toHaveTextContent('/@kosmo/route-child');
    await userEvent.click(descendantQuote.getByTestId('source-post-body'));
    expect(canvas.getByTestId('current-story-pathname')).toHaveTextContent('/@kosmo/route-source');
  },
  render: () => (
    <>
      <Text testID="current-story-pathname">{usePathname()}</Text>
      <PostDetailScreen />
    </>
  ),
};

export const MobilePostDetailThreadRoute: Story = {
  ...PostDetailThreadRoute,
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByTestId('post-thread');
    const heading = canvas.getByRole('heading', { name: '게시글' });
    const menuButton = canvas.getByRole('button', { name: '메뉴 열기' });
    expect(heading).toBeVisible();
    expect(menuButton).toBeVisible();
    expect(heading.parentElement?.getBoundingClientRect().height).toBe(64);
    expect(
      menuButton.getBoundingClientRect().left - heading.parentElement!.getBoundingClientRect().left,
    ).toBe(16);
  },
};

export const PostDetailCurrentQuoteSourceNavigation: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostDetailQuery: {
          data: {
            currentSession: null,
            node: {
              ...withReactionViewerState(quotePost),
              reactionCounts: [],
              replyAncestors: [],
              replyDescendants: {
                edges: [],
                pageInfo: { endCursor: null, hasNextPage: false },
              },
            },
          },
        },
      },
    },
    router: {
      params: {
        postId: quotePost.id,
        profileHandle: quotePost.profile.relativeHandle,
      },
      pathname: `/${quotePost.profile.relativeHandle}/${quotePost.id}`,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const currentQuote = within(await canvas.findByTestId('post-thread-current-post-quote'));
    const outerAvatar = currentQuote.getByLabelText(`${repostAuthor.displayName} 프로필 이미지`);
    const sourceAvatar = within(currentQuote.getByTestId('source-post-preview')).getByLabelText(
      `${sourceAuthor.displayName} 프로필 이미지`,
    );

    expect(canvas.queryAllByTestId(/^post-thread-divider-/)).toHaveLength(0);
    expect(currentQuote.getAllByTestId('source-post-preview')).toHaveLength(1);
    expect(outerAvatar.querySelector('img')).toHaveAttribute('src', repostAuthorAvatarUrl);
    expect(sourceAvatar.querySelector('img')).toHaveAttribute('src', sourceAuthorAvatarUrl);
    expect(
      currentQuote.queryByRole('link', { name: `${repostAuthor.displayName}의 게시글 보기` }),
    ).not.toBeInTheDocument();
    expect(currentQuote.queryByTestId('post-timestamp')).not.toBeInTheDocument();
    expect(
      currentQuote
        .queryByText('이 원문에 덧붙이는 인용자의 본문입니다.')
        ?.closest(`a[href="/${quotePost.profile.relativeHandle}/${quotePost.id}"]`),
    ).toBeNull();

    await userEvent.click(
      currentQuote.getByRole('link', { name: `${sourceAuthor.displayName} 프로필 보기` }),
    );
    expect(canvas.getByTestId('current-story-pathname')).toHaveTextContent(
      `/${sourceAuthor.relativeHandle}`,
    );

    await userEvent.click(currentQuote.getByRole('link', { name: '원문 게시글 보기' }));
    expect(canvas.getByTestId('current-story-pathname')).toHaveTextContent(
      `/${sourceAuthor.relativeHandle}/${sourcePost.id}`,
    );

    await userEvent.click(currentQuote.getByTestId('source-post-body'));
    expect(canvas.getByTestId('current-story-pathname')).toHaveTextContent(
      `/${sourceAuthor.relativeHandle}/${sourcePost.id}`,
    );
  },
  render: () => (
    <>
      <Text testID="current-story-pathname">{usePathname()}</Text>
      <PostDetailScreen />
    </>
  ),
};

export const PureRepostDetailCanonicalizesToSource: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostDetailQuery: {
          data: {
            currentSession: null,
            node: {
              ...withReactionViewerState(pureRepost),
              reactionCounts: [],
              replyAncestors: [],
              replyDescendants: {
                edges: [],
                pageInfo: { endCursor: null, hasNextPage: false },
              },
            },
          },
        },
      },
    },
    router: {
      params: {
        postId: pureRepost.id,
        profileHandle: pureRepost.profile.relativeHandle,
      },
      pathname: `/${pureRepost.profile.relativeHandle}/${pureRepost.id}`,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByTestId('current-story-pathname')).toHaveTextContent(
        '/@source@remote.example/post-source',
      );
    });
    expect(canvas.queryByTestId('post-thread')).not.toBeInTheDocument();
  },
  render: () => (
    <>
      <Text testID="current-story-pathname">{usePathname()}</Text>
      <PostDetailScreen />
    </>
  ),
};

export const PostDetailThreadUnavailableAncestorBoundary: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: {
    relay: {
      operationResponses: {
        PostDetailQuery: {
          data: {
            currentSession: null,
            node: {
              ...routeBoundaryCurrentPostWithoutReactions,
              replyAncestors: [routeVisibleParentPost],
              replyDescendants: { edges: [], pageInfo: { endCursor: null, hasNextPage: false } },
            },
          },
        },
      },
    },
    router: {
      params: {
        postId: routeBoundaryCurrentPost.id,
        profileHandle: routeBoundaryCurrentPost.profile.relativeHandle,
      },
      pathname: `/${routeBoundaryCurrentPost.profile.relativeHandle}/${routeBoundaryCurrentPost.id}`,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const thread = await canvas.findByTestId('post-thread');
    const parentBody = within(thread).getByText('조회 가능한 직접 Parent');
    const currentBody = within(thread).getByText('경계 Current 본문');
    expectVisibleContentInOrder([parentBody, currentBody]);
    const header = canvas.getByTestId('post-detail-scroll').children[0] as HTMLElement;
    const current = within(thread).getByRole('article', { current: true });
    expect(current).toHaveTextContent('경계 Current 본문');
    await waitFor(() =>
      expect(
        Math.abs(current.getBoundingClientRect().top - header.getBoundingClientRect().bottom),
      ).toBeLessThanOrEqual(1),
    );
    expect(canvas.queryByText('숨겨진 답글')).not.toBeInTheDocument();
    expect(canvas.queryByText('조회할 수 없는 상위 Post')).not.toBeInTheDocument();
  },
  render: () => <PostDetailScreen />,
};

export const PostDetailReplyTargetedRefetch: Story = {
  parameters: {
    relay: {
      mutationRequestObserver: postComposerMutationRequestObserver,
      queryRequestObserver: (request: RequestParameters, variables: Variables) => {
        if (request.name === 'PostDetailQuery') {
          postDetailQueryRequestObserver(request, variables);
        }
      },
      operationResponses: {
        ...profileSelectionSessionResponses({
          currentSession: defaultSession.currentSession,
          me: { ...defaultSession.me, profiles: [defaultStoryProfile, composerProfile] },
        }),
        PostComposerCreatePostMutation: (_selectedProfileId: string | null, variables: Variables) =>
          acceptedCreatePostResponse(variables as PostComposerCreatePostMutation$variables),
        PostDetailQuery: {
          data: {
            currentSession: {
              __typename: 'Session',
              id: 'session',
              selectedProfile: composerProfile,
            },
            node: {
              ...routeCurrentPostWithoutReactions,
              replyAncestors: [],
              replyDescendants: {
                edges: [],
                pageInfo: { endCursor: null, hasNextPage: false },
              },
            },
          },
        },
      },
    },
    router: {
      params: {
        postId: routeCurrentPost.id,
        profileHandle: routeCurrentPost.profile.relativeHandle,
      },
      pathname: `/${routeCurrentPost.profile.relativeHandle}/${routeCurrentPost.id}`,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = await canvas.findByRole('button', { name: '답글' });
    await userEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    const body = within(dialog).getByRole('textbox', { name: '답글 본문' });
    await userEvent.type(body, '현재 상세에 반영할 Reply');
    const detailQueryCountBeforeSubmit = postDetailQueryRequestObserver.mock.calls.length;
    expect(detailQueryCountBeforeSubmit).toBeGreaterThan(0);
    await userEvent.click(within(dialog).getByRole('button', { name: '답글 게시' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '답글 쓰기' })).toBeNull());
    expect(canvas.queryByText('targeted refetch로 반영된 새 Reply')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(postDetailQueryRequestObserver).toHaveBeenCalledTimes(detailQueryCountBeforeSubmit);
    expect(postComposerMutationRequestObserver).toHaveBeenCalledOnce();
    const submittedInput = postComposerMutationRequestObserver.mock.calls[0]?.[1]
      .input as PostComposerCreatePostInput &
      Readonly<{ replyParentId: string; visibility: string }>;
    expect(submittedInput).toMatchObject({
      actorProfileId: composerProfile.id,
      bodyText: '@kosmo 현재 상세에 반영할 Reply',
      media: [],
      replyParentId: routeCurrentPost.id,
      sensitiveMedia: false,
      visibility: 'UNLISTED',
    });
    expect(submittedInput).not.toHaveProperty('repostSourceId');
    const success = await screen.findByRole('alert');
    expect(success).toHaveTextContent('게시 요청을 접수했어요');
    expect(trackAnalytics).toHaveBeenCalledTimes(1);
    expect(trackAnalytics).toHaveBeenCalledWith('post_created', {
      ai_prohibit_image_count: 0,
      selected_profile_id: composerProfile.id,
      visibility: 'UNLISTED',
    });
  },
  render: () => <PostDetailScreen />,
};

export const PostDetailThreadShortContentAutoFills: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostDetailQuery: {
          data: {
            currentSession: null,
            node: {
              ...routeCurrentPostWithoutReactions,
              replyAncestors: [],
              replyDescendants: {
                edges: [{ cursor: paginationInitialReply.id, node: paginationInitialReply }],
                pageInfo: { endCursor: paginationInitialReply.id, hasNextPage: true },
              },
            },
          },
        },
      },
      paginationResponses: [
        {
          data: {
            node: {
              ...routeCurrentPostWithoutReactions,
              replyAncestors: [],
              replyDescendants: {
                edges: [{ cursor: paginationFirstNextReply.id, node: paginationFirstNextReply }],
                pageInfo: { endCursor: null, hasNextPage: false },
              },
            },
          },
        },
      ],
    },
    router: {
      params: {
        postId: routeCurrentPost.id,
        profileHandle: routeCurrentPost.profile.relativeHandle,
      },
      pathname: `/${routeCurrentPost.profile.relativeHandle}/${routeCurrentPost.id}`,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.findByText('첫 다음 page Reply')).resolves.toBeVisible();
  },
  render: () => <PostDetailScreen />,
};

export const PostDetailThreadDocumentScrollLoadsOnce: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostDetailQuery: {
          data: {
            currentSession: null,
            node: {
              ...routeCurrentPostWithoutReactions,
              replyAncestors: [],
              replyDescendants: {
                edges: paginationInitialReplies.map((node) => ({ cursor: node.id, node })),
                pageInfo: {
                  endCursor: paginationInitialReplies.at(-1)?.id ?? null,
                  hasNextPage: true,
                },
              },
            },
          },
        },
      },
      paginationResponses: [
        {
          data: {
            node: {
              ...routeCurrentPostWithoutReactions,
              replyAncestors: [],
              replyDescendants: {
                edges: [{ cursor: paginationFirstNextReply.id, node: paginationFirstNextReply }],
                pageInfo: { endCursor: null, hasNextPage: false },
              },
            },
          },
        },
        {
          data: {
            node: {
              ...routeCurrentPostWithoutReactions,
              replyAncestors: [],
              replyDescendants: {
                edges: [
                  { cursor: paginationDuplicateNextReply.id, node: paginationDuplicateNextReply },
                ],
                pageInfo: { endCursor: null, hasNextPage: false },
              },
            },
          },
        },
      ],
    },
    router: {
      params: {
        postId: routeCurrentPost.id,
        profileHandle: routeCurrentPost.profile.relativeHandle,
      },
      pathname: `/${routeCurrentPost.profile.relativeHandle}/${routeCurrentPost.id}`,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const storyWindow = canvasElement.ownerDocument.defaultView!;
    storyWindow.scrollTo(0, storyWindow.document.documentElement.scrollHeight);
    storyWindow.dispatchEvent(new Event('scroll'));
    storyWindow.dispatchEvent(new Event('scroll'));
    await expect(canvas.findByText('첫 다음 page Reply')).resolves.toBeVisible();
    expect(canvas.queryByText('중복 요청이면 나타나는 Reply')).not.toBeInTheDocument();
    storyWindow.dispatchEvent(new Event('scroll'));
    storyWindow.dispatchEvent(new Event('resize'));
    await waitFor(() => {
      expect(canvas.queryByText('중복 요청이면 나타나는 Reply')).not.toBeInTheDocument();
    });
  },
  render: () => <PostDetailScreen />,
};

export const PostDetailThreadPageLoading: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostDetailQuery: {
          data: {
            currentSession: defaultSession.currentSession,
            node: {
              ...routeCurrentPostWithoutReactions,
              replyAncestors: [],
              replyDescendants: {
                edges: paginationInitialReplies.map((node) => ({ cursor: node.id, node })),
                pageInfo: {
                  endCursor: paginationInitialReplies.at(-1)?.id ?? null,
                  hasNextPage: true,
                },
              },
            },
          },
        },
      },
      paginationLoading: true,
    },
    router: {
      params: {
        postId: routeCurrentPost.id,
        profileHandle: routeCurrentPost.profile.relativeHandle,
      },
      pathname: `/${routeCurrentPost.profile.relativeHandle}/${routeCurrentPost.id}`,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const storyWindow = canvasElement.ownerDocument.defaultView!;
    storyWindow.scrollTo(0, storyWindow.document.documentElement.scrollHeight);
    storyWindow.dispatchEvent(new Event('scroll'));
    const loadingText = await canvas.findByText('답글을 더 불러오는 중입니다.');
    expect(loadingText).toHaveAttribute('aria-live', 'polite');
    expect(canvas.getByText(/기존 Reply 20/)).toBeVisible();
  },
  render: () => <PostDetailScreen />,
};

export const PostDetailThreadPageFailureRetries: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostDetailQuery: {
          data: {
            currentSession: defaultSession.currentSession,
            node: {
              ...routeCurrentPostWithoutReactions,
              replyAncestors: [],
              replyDescendants: {
                edges: paginationInitialReplies.map((node) => ({ cursor: node.id, node })),
                pageInfo: {
                  endCursor: paginationInitialReplies.at(-1)?.id ?? null,
                  hasNextPage: true,
                },
              },
            },
          },
        },
      },
      paginationResponses: [
        { error: '다음 Reply page를 불러오지 못했습니다.' },
        {
          data: {
            node: {
              ...routeCurrentPostWithoutReactions,
              replyAncestors: [],
              replyDescendants: {
                edges: [{ cursor: paginationRetryReply.id, node: paginationRetryReply }],
                pageInfo: { endCursor: null, hasNextPage: false },
              },
            },
          },
        },
      ],
    },
    router: {
      params: {
        postId: routeCurrentPost.id,
        profileHandle: routeCurrentPost.profile.relativeHandle,
      },
      pathname: `/${routeCurrentPost.profile.relativeHandle}/${routeCurrentPost.id}`,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const storyWindow = canvasElement.ownerDocument.defaultView!;
    storyWindow.scrollTo(0, storyWindow.document.documentElement.scrollHeight);
    storyWindow.dispatchEvent(new Event('scroll'));
    await expect(canvas.findByRole('alert')).resolves.toHaveTextContent(
      '답글을 더 불러오지 못했어요',
    );
    expect(canvas.getByText(/기존 Reply 20/)).toBeVisible();
    const retryButton = canvas.getByRole('button', { name: '답글 다시 불러오기' });
    expect(retryButton.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await userEvent.click(retryButton);
    await expect(canvas.findByText('재시도로 추가된 Reply')).resolves.toBeVisible();
    expect(canvas.queryByRole('alert')).not.toBeInTheDocument();
  },
  render: () => <PostDetailScreen />,
};

function PostDetailThreadIdentityFailureStory() {
  const [identity, setIdentity] = useState('actor-a:0');
  const data = useLazyLoadQuery<PostDetailThreadIdentityStoryQuery>(
    PostDetailThreadIdentityStoryQuery,
    { postId: routeCurrentPost.id },
  );
  const post = data.node?.__typename === 'Post' ? data.node.thread : null;

  if (!post) {
    throw new Error('Missing Post detail thread identity story fixture.');
  }

  const threadProps = { header: <Text>게시글</Text>, identity, post };

  return (
    <>
      <Pressable
        accessibilityLabel="다른 actor query로 전환"
        accessibilityRole="button"
        onPress={() => setIdentity('actor-b:0')}
      >
        <Text>다른 actor query로 전환</Text>
      </Pressable>
      <PostDetailThread {...threadProps} mediaViewerHost={PostMediaViewerHostProvider} />
    </>
  );
}

function PostDetailThreadReplyOwnerStory() {
  const data = useLazyLoadQuery<PostDetailThreadIdentityStoryQuery>(
    PostDetailThreadIdentityStoryQuery,
    { postId: routeCurrentPost.id },
  );
  const replyProfile = usePostsStoryData().replyComposerProfile;
  const post = data.node?.__typename === 'Post' ? data.node.thread : null;

  if (!post) {
    throw new Error('Missing Post detail thread Reply owner story fixture.');
  }

  return (
    <PostDetailThread
      header={<Text>게시글</Text>}
      identity="reply-owner:0"
      mediaViewerHost={PostMediaViewerHostProvider}
      post={post}
      replyProfile={replyProfile}
    />
  );
}

export const PostDetailThreadPageFailureIdentityReset: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostDetailThreadIdentityStoryQuery: {
          data: {
            node: {
              ...routeCurrentPostWithoutReactions,
              replyAncestors: [],
              replyDescendants: {
                edges: paginationInitialReplies.map((node) => ({ cursor: node.id, node })),
                pageInfo: {
                  endCursor: paginationInitialReplies.at(-1)?.id ?? null,
                  hasNextPage: true,
                },
              },
            },
          },
        },
      },
      paginationResponses: [{ error: '다음 Reply page를 불러오지 못했습니다.' }],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const storyWindow = canvasElement.ownerDocument.defaultView!;
    storyWindow.scrollTo(0, storyWindow.document.documentElement.scrollHeight);
    storyWindow.dispatchEvent(new Event('scroll'));
    await expect(canvas.findByRole('alert')).resolves.toHaveTextContent(
      '답글을 더 불러오지 못했어요',
    );
    await userEvent.click(canvas.getByRole('button', { name: '다른 actor query로 전환' }));
    await waitFor(() => {
      expect(canvas.queryByRole('alert')).toBeNull();
    });
  },
  render: () => <PostDetailThreadIdentityFailureStory />,
};

export const PostDetailThreadReplyOwnerIntegration: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostDetailThreadIdentityStoryQuery: {
          data: {
            node: {
              ...routeCurrentPostWithoutReactions,
              replyAncestors: [routeVisibleParentPost],
              replyDescendants: {
                edges: [{ cursor: routeChildPost.id, node: routeChildPost }],
                pageInfo: { endCursor: null, hasNextPage: false },
              },
            },
          },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const replyButtons = canvas.getAllByRole('button', { name: '답글' });
    expect(replyButtons).toHaveLength(3);
    const currentRow = canvas.getByTestId('post-thread-current-route-current');
    const currentEngagement = within(currentRow).getByTestId('post-layout-engagement');
    const currentActionBarFrame = within(currentRow).getByRole('toolbar', {
      name: '액션 바',
    }).parentElement!;
    const currentMetadata = currentEngagement.previousElementSibling as HTMLElement;
    expect(canvas.queryByTestId('post-thread-divider-route-current')).toBeNull();
    expect(canvas.queryByRole('textbox', { name: '답글 본문' })).toBeNull();
    expect(within(currentRow).queryByRole('button', { name: /반응 \d+개/ })).toBeNull();
    expect(
      (currentActionBarFrame.previousElementSibling as HTMLElement).getBoundingClientRect().top -
        currentMetadata.getBoundingClientRect().bottom,
    ).toBeCloseTo(8, 0);
    expect(
      currentRow.getBoundingClientRect().bottom - currentEngagement.getBoundingClientRect().bottom,
    ).toBeCloseTo(4, 0);

    await userEvent.click(replyButtons[0]!);
    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    expect(within(dialog).getAllByRole('textbox', { name: '답글 본문' })).toHaveLength(1);
    expect(
      replyButtons.filter((button) => button.getAttribute('aria-expanded') === 'true'),
    ).toEqual([replyButtons[0]]);

    const parentRow = canvas.getByTestId('post-thread-item-route-visible-parent');
    const parentConnector = canvas.getByTestId(
      'post-thread-connector-route-visible-parent-route-current-after',
    );
    expect(within(parentRow).queryByRole('textbox', { name: '답글 본문' })).toBeNull();
    expect(parentConnector).toBeVisible();

    const body = within(dialog).getByRole('textbox', { name: '답글 본문' });
    await userEvent.type(body, '첫 Parent draft');
    await userEvent.click(replyButtons[1]!);
    const confirm = await screen.findByRole('alertdialog', {
      name: '답글 작성을 취소할까요?',
    });
    expect(body).toHaveValue('@kosmo 첫 Parent draft');
    expect(
      replyButtons.filter((button) => button.getAttribute('aria-expanded') === 'true'),
    ).toEqual([replyButtons[0]]);

    const continueButton = within(confirm).getByRole('button', { name: '계속 작성' });
    const discardButton = within(confirm).getByRole('button', { name: '작성 취소' });
    await waitFor(() => expect(continueButton).toHaveFocus());
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    expect(discardButton).toHaveFocus();
    await userEvent.keyboard('{Tab}');
    expect(continueButton).toHaveFocus();
    await userEvent.click(continueButton);
    expect(screen.queryByRole('alertdialog', { name: '답글 작성을 취소할까요?' })).toBeNull();
    expect(body).toHaveValue('@kosmo 첫 Parent draft');
    await waitFor(() => expect(body).toHaveFocus());

    await userEvent.click(replyButtons[1]!);
    await userEvent.click(
      within(await screen.findByRole('alertdialog', { name: '답글 작성을 취소할까요?' })).getByRole(
        'button',
        { name: '작성 취소' },
      ),
    );
    const nextDialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    await waitFor(() =>
      expect(within(nextDialog).getByRole('textbox', { name: '답글 본문' })).toHaveValue('@kosmo '),
    );
    expect(
      replyButtons.filter((button) => button.getAttribute('aria-expanded') === 'true'),
    ).toEqual([replyButtons[1]]);

    await userEvent.click(replyButtons[1]!);
    await userEvent.click(
      within(await screen.findByRole('alertdialog', { name: '답글 작성을 취소할까요?' })).getByRole(
        'button',
        { name: '작성 취소' },
      ),
    );
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '답글 쓰기' })).toBeNull());
    expect(replyButtons[1]).toHaveFocus();
  },
  render: () => <PostDetailThreadReplyOwnerStory />,
};

export const ComposerDefault: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const avatar = canvas.getByLabelText('코스모 작가 프로필 이미지');
    const body = canvas.getByRole('textbox', { name: '게시글 본문' });
    expect(avatar.querySelector('img')).toHaveAttribute('src', composerAvatarUrl);
    expect(body).not.toHaveAttribute('maxlength');
    await userEvent.click(body);
    expect(body).toHaveFocus();
    expect(getComputedStyle(body).outlineStyle).not.toBe('none');
  },
  render: () => <ComposerStory />,
};

export const ProductionComposerAdapterSuccess: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostsProductionComposerAdapterStoryQuery: {
          data: { composerProfile, homeTimeline },
        },
        PostComposerCreatePostMutation: (_selectedProfileId: string | null, variables: Variables) =>
          acceptedCreatePostResponse(variables as PostComposerCreatePostMutation$variables),
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '게시글 본문' });

    await userEvent.type(body, 'Production presentation 제출 본문');
    await userEvent.click(canvas.getByRole('button', { name: '게시' }));

    await waitFor(() =>
      expect(canvas.getByRole('textbox', { name: '게시글 본문' })).toHaveValue(''),
    );
    expect(canvas.getByTestId('production-composer-accepted-count')).toHaveTextContent('1');
  },
  render: () => <ProductionComposerAdapterStory />,
};

export const ProductionComposerAdapterFailure: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostsProductionComposerAdapterStoryQuery: {
          data: { composerProfile, homeTimeline },
        },
        PostComposerCreatePostMutation: {
          data: { createPost: null },
          errors: [
            {
              message: '게시글 본문을 확인해 주세요.',
              extensions: { code: 'VALIDATION' },
            },
          ],
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '게시글 본문' });

    await userEvent.type(body, '실패 뒤 보존할 본문');
    await userEvent.click(canvas.getByRole('button', { name: '게시' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '게시 요청을 접수하지 못했어요. 내용을 확인하고 다시 시도해 주세요.',
    );
    expect(within(canvas.getByTestId('post-composer-editor')).queryByRole('alert')).toBeNull();
    expect(body).toHaveValue('실패 뒤 보존할 본문');
    expect(canvas.getByTestId('production-composer-accepted-count')).toHaveTextContent('0');
  },
  render: () => <ProductionComposerAdapterStory />,
};

export const ProductionComposerMediaEditorFocus: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostsProductionComposerAdapterStoryQuery: {
          data: { composerProfile, homeTimeline },
        },
        PostComposerCompleteMediaUploadMutation: {
          data: { completeMediaUpload: { media: { id: 'media-focus', state: 'READY' } } },
        },
        PostComposerIssueMediaUploadUrlMutation: {
          data: {
            issueMediaUploadUrl: {
              media: { id: 'media-focus' },
              uploadUrl: 'https://upload.example/focus',
            },
          },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const { originalFetch } = installImageUploadFetch(
      async () => new Response(null, { status: 200 }),
    );
    setNextImagePickerResult({
      assets: [createComposerPickerAsset('focus.svg')],
      canceled: false,
    });

    try {
      await userEvent.click(canvas.getByRole('button', { name: '이미지 추가, 4개 더 선택 가능' }));
      await canvas.findByLabelText('첨부 이미지 1, 업로드 완료');
      await userEvent.click(canvas.getByRole('button', { name: '첨부 이미지 1 편집' }));
      await userEvent.click(canvas.getByRole('button', { name: '미디어 편집에서 뒤로' }));
      await waitFor(() =>
        expect(canvas.getByRole('textbox', { name: '게시글 본문' })).toHaveFocus(),
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
  render: () => <ProductionComposerAdapterStory />,
};

export const ProductionComposerDefaultVisibilityUpdate: Story = {
  ...ProductionComposerAdapterSuccess,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const dispatchBeforeUnload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event;
    };

    expect(dispatchBeforeUnload().defaultPrevented).toBe(false);
    await userEvent.click(
      canvas.getByRole('button', { name: '설정에서 기본 공개 범위를 PUBLIC(으)로 저장' }),
    );
    await waitFor(() =>
      expect(canvas.getByRole('button', { name: '공개 범위: 공개' })).toBeVisible(),
    );
    expect(dispatchBeforeUnload().defaultPrevented).toBe(false);

    await userEvent.type(canvas.getByRole('textbox', { name: '게시글 본문' }), '보존할 draft');
    await waitFor(() => expect(dispatchBeforeUnload().defaultPrevented).toBe(true));
    await userEvent.click(
      canvas.getByRole('button', { name: '설정에서 기본 공개 범위를 FOLLOWERS(으)로 저장' }),
    );
    expect(canvas.getByRole('button', { name: '공개 범위: 공개' })).toBeVisible();
    expect(dispatchBeforeUnload().defaultPrevented).toBe(true);
  },
  render: () => <ProductionComposerDefaultVisibilityUpdateStory />,
};

export const ContentWarningReveal: Story = {
  render: () => <ContentWarningRevealStory />,
};

export const PostMediaProtectionStates: Story = {
  render: () => <PostMediaProtectionStory />,
};

export const ContentWarningRevealInteraction: Story = {
  ...ContentWarningReveal,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.queryByText(/가림 해제 뒤 표시되는/)).not.toBeInTheDocument();
    expect(canvas.queryByRole('link', { name: '#원문, 게시글 보기' })).not.toBeInTheDocument();
    expect(canvas.queryByTestId('post-media-gallery')).not.toBeInTheDocument();

    const toggle = canvas.getByRole('button', {
      name: /민감한 내용이 포함되어 있습니다\., 본문 · 이미지 1개, 보기/,
    });
    const toggleLabel = within(toggle).getByText('보기');
    const toggleBox = toggle.getBoundingClientRect();
    const toggleLabelBox = toggleLabel.getBoundingClientRect();
    expect(
      Math.abs(
        toggleBox.top + toggleBox.height / 2 - (toggleLabelBox.top + toggleLabelBox.height / 2),
      ),
    ).toBeLessThanOrEqual(1);
    toggle.focus();
    expect(toggle).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    const body = canvas.getByText(/가림 해제 뒤 표시되는/);
    expect(body).toBeVisible();
    expect(body).toHaveTextContent('가림 해제 뒤 표시되는 #원문 본문입니다.');
    expect(canvas.getByRole('link', { name: '#원문, 게시글 보기' })).toHaveAttribute(
      'href',
      '/hashtags/[hashtagId]/posts',
    );
    const gallery = canvas.getByTestId('post-media-gallery');
    expect(gallery).toBeVisible();

    await userEvent.keyboard('{Enter}');
    expect(canvas.queryByText(/가림 해제 뒤 표시되는/)).not.toBeInTheDocument();
    expect(canvas.queryByRole('link', { name: '#원문, 게시글 보기' })).not.toBeInTheDocument();
    expect(canvas.queryByTestId('post-media-gallery')).not.toBeInTheDocument();
  },
};

export const ContentWarningSourcePreviewReveal: Story = {
  render: () => <ContentWarningSourcePreviewStory />,
};

export const ContentWarningSourcePreviewRevealInteraction: Story = {
  ...ContentWarningSourcePreviewReveal,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(
      canvas.queryByText('가림 해제 뒤 표시되는 원문 프리뷰 본문입니다.'),
    ).not.toBeInTheDocument();
    expect(canvas.queryByTestId('post-media-gallery')).not.toBeInTheDocument();

    await userEvent.click(
      canvas.getByRole('button', { name: /원문 프리뷰 경고, 본문 · 이미지 1개, 보기/ }),
    );

    expect(canvas.getByText('가림 해제 뒤 표시되는 원문 프리뷰 본문입니다.')).toBeVisible();
    expect(canvas.getByTestId('post-media-gallery')).toBeVisible();
    expect(canvas.getByLabelText('가림 해제 뒤 표시되는 원문 프리뷰 이미지')).toBeVisible();
  },
};

export const ContentWarningProductionConsumersShareRevealState: Story = {
  render: () => <ContentWarningConsumerIntegrationStory />,
};

export const ContentWarningProductionConsumersShareRevealStateInteraction: Story = {
  ...ContentWarningProductionConsumersShareRevealState,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const listSurface = within(canvas.getByTestId('content-warning-list-surface'));
    const layoutSurface = within(canvas.getByTestId('content-warning-layout-surface'));
    const detailPath = `/${contentWarningPost.profile.relativeHandle}/${contentWarningPost.id}`;
    expect(canvas.queryByText(contentWarningPost.content!.bodyText)).not.toBeInTheDocument();

    const row = listSurface.getByTestId('post-list-standard-row');
    const pathname = canvas.getByTestId('content-warning-list-pathname');
    const initialPath = pathname.textContent;
    const card = listSurface.getByTestId('post-list-item-card');
    expect(getComputedStyle(card).cursor).toBe('pointer');
    expect(getComputedStyle(row).cursor).toBe('pointer');
    await waitFor(() => expect(card.getBoundingClientRect().height).toBeGreaterThan(0));
    const cardBounds = card.getBoundingClientRect();
    const cardCoords = (x: number) => ({
      clientX: x,
      clientY: cardBounds.top + 2,
      pageX: x + window.scrollX,
      pageY: cardBounds.top + 2 + window.scrollY,
    });
    const cardStart = cardCoords(cardBounds.left + 2);
    await userEvent.pointer([
      { keys: '[MouseLeft>]', target: card, coords: cardStart },
      { target: card, coords: cardCoords(cardBounds.left + 40) },
      { target: card, coords: cardStart },
      { keys: '[/MouseLeft]', target: card, coords: cardStart },
    ]);
    expect(pathname.textContent).toBe(initialPath);

    // Drive RN Web's real responder with coordinates on the empty avatar column.
    await waitFor(() => expect(row.getBoundingClientRect().height).toBeGreaterThan(0));
    const bounds = row.getBoundingClientRect();
    // userEvent defaults pageX/Y to zero rather than deriving them from clientX/Y.
    const coords = (clientX: number) => ({
      clientX,
      clientY: bounds.bottom - 2,
      pageX: clientX + window.scrollX,
      pageY: bounds.bottom - 2 + window.scrollY,
    });
    const start = coords(bounds.left + 2);
    await userEvent.pointer([
      { keys: '[MouseLeft>]', target: row, coords: start },
      { target: row, coords: coords(bounds.left + 40) },
      { target: row, coords: start },
      { keys: '[/MouseLeft]', target: row, coords: start },
    ]);
    expect(pathname.textContent).toBe(initialPath);

    await userEvent.pointer([
      { keys: '[MouseLeft>]', target: row, coords: start },
      { target: canvasElement, coords: coords(bounds.left - 2) },
      {
        keys: '[/MouseLeft]',
        target: canvasElement,
        coords: coords(bounds.left - 2),
      },
    ]);
    expect(pathname.textContent).toBe(initialPath);
    expect(canvas.queryByText(contentWarningPost.content!.bodyText)).not.toBeInTheDocument();

    await userEvent.pointer([
      { keys: '[MouseLeft>]', target: row, coords: start },
      { keys: '[/MouseLeft]', target: row, coords: start },
    ]);
    expect(canvas.getByTestId('content-warning-list-pathname')).toHaveTextContent(detailPath);
    expect(canvas.queryByText(contentWarningPost.content!.bodyText)).not.toBeInTheDocument();
    expect(
      listSurface.getByRole('button', {
        name: /실제 Post 소비자 통합 검증 경고, 본문, 보기/,
      }),
    ).toBeVisible();

    await userEvent.click(
      listSurface.getByRole('button', {
        name: /실제 Post 소비자 통합 검증 경고, 본문, 보기/,
      }),
    );
    expect(canvas.getAllByText(contentWarningPost.content!.bodyText)).toHaveLength(2);
    expect(canvas.getByTestId('content-warning-list-pathname')).toHaveTextContent(detailPath);
    expect(
      layoutSurface.getByRole('button', {
        name: /실제 Post 소비자 통합 검증 경고, 본문, 다시 가리기/,
      }),
    ).toBeVisible();

    await userEvent.click(
      layoutSurface.getByRole('button', {
        name: /실제 Post 소비자 통합 검증 경고, 본문, 다시 가리기/,
      }),
    );
    expect(canvas.queryByText(contentWarningPost.content!.bodyText)).not.toBeInTheDocument();
    expect(canvas.getByTestId('content-warning-list-pathname')).toHaveTextContent(detailPath);
    expect(
      listSurface.getByRole('button', { name: /실제 Post 소비자 통합 검증 경고, 본문, 보기/ }),
    ).toBeVisible();
  },
};

export const ContentWarningCardPressableFeedbackInteraction: Story = {
  ...ContentWarningProductionConsumersShareRevealState,
  parameters: { controls: { disable: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const listSurface = canvas.getByTestId('content-warning-list-surface');
    const card = within(listSurface).getByTestId('post-list-item-card');
    const feedback = within(card).getByTestId('post-list-item-feedback');
    const warning = within(card).getByRole('button', {
      name: /실제 Post 소비자 통합 검증 경고, 본문, 보기/,
    });
    const pointerUser = userEvent.setup();

    const restingCardColor = getComputedStyle(feedback).backgroundColor;
    const warningFeedback = within(warning).getByTestId('post-content-warning-feedback');
    const restingWarningFeedback = getComputedStyle(warningFeedback).backgroundColor;

    await pointerUser.hover(warning);
    await pointerUser.pointer({ keys: '[MouseLeft>]', target: warning });
    await waitFor(() =>
      expect(warningFeedback).toHaveStyle({ backgroundColor: colors.light.statePressed }),
    );
    await waitFor(() => expect(feedback).toHaveStyle({ backgroundColor: colors.light.stateHover }));
    await pointerUser.pointer({ target: document.body });
    await pointerUser.pointer({ keys: '[/MouseLeft]', target: document.body });
    expect(warning).toHaveAttribute('aria-expanded', 'false');
    expect(
      within(listSurface).queryByText(contentWarningPost.content!.bodyText),
    ).not.toBeInTheDocument();
    await waitFor(() => {
      expect(getComputedStyle(feedback).backgroundColor).toBe(restingCardColor);
      expect(getComputedStyle(warningFeedback).backgroundColor).toBe(restingWarningFeedback);
    });

    await userEvent.hover(card);
    await waitFor(() => expect(feedback).toHaveStyle({ backgroundColor: colors.light.stateHover }));
    await userEvent.hover(warning);
    await waitFor(() => expect(feedback).toHaveStyle({ backgroundColor: colors.light.stateHover }));
    await userEvent.unhover(card);
    await waitFor(() => expect(getComputedStyle(feedback).backgroundColor).toBe(restingCardColor));

    await userEvent.hover(warning);
    await waitFor(() =>
      expect(warningFeedback).toHaveStyle({ backgroundColor: colors.light.stateHover }),
    );
    await waitFor(() => expect(feedback).toHaveStyle({ backgroundColor: colors.light.stateHover }));

    await userEvent.unhover(warning);
    await waitFor(() => expect(getComputedStyle(feedback).backgroundColor).toBe(restingCardColor));

    await dispatchPointerBoundary(warning, 'enter', 'pen', 82);
    await waitFor(() => expect(feedback).toHaveStyle({ backgroundColor: colors.light.stateHover }));
    await dispatchPointerBoundary(warning, 'leave', 'pen', 82);
    await waitFor(() => expect(getComputedStyle(feedback).backgroundColor).toBe(restingCardColor));
    await dispatchPointerBoundary(warning, 'enter', 'touch', 83);
    expect(getComputedStyle(feedback).backgroundColor).toBe(restingCardColor);
    await dispatchPointerBoundary(warning, 'leave', 'touch', 83);

    await pointerUser.hover(card);
    await pointerUser.pointer({ keys: '[MouseLeft>]', target: card });
    await waitFor(() =>
      expect(feedback).toHaveStyle({ backgroundColor: colors.light.statePressedSubtle }),
    );
    await pointerUser.pointer({ keys: '[/MouseLeft]', target: card });
    await waitFor(() => expect(feedback).toHaveStyle({ backgroundColor: colors.light.stateHover }));
    await userEvent.unhover(card);
    expect(getComputedStyle(feedback).backgroundColor).toBe(restingCardColor);

    const row = within(card).getByTestId('post-list-standard-row');
    const bounds = row.getBoundingClientRect();
    const coords = {
      clientX: bounds.left + 2,
      clientY: bounds.bottom - 2,
      pageX: bounds.left + 2 + window.scrollX,
      pageY: bounds.bottom - 2 + window.scrollY,
    };
    await pointerUser.pointer({ keys: '[MouseLeft>]', target: row, coords });
    await waitFor(() =>
      expect(feedback).toHaveStyle({ backgroundColor: colors.light.statePressedSubtle }),
    );
    await pointerUser.pointer({ keys: '[/MouseLeft]', target: row, coords });
    await userEvent.unhover(card);
    await waitFor(() => expect(getComputedStyle(feedback).backgroundColor).toBe(restingCardColor));

    const touch = new Touch({ identifier: 1171, target: row, ...coords });
    const dispatchTouch = (type: string, active: boolean) => {
      row.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          changedTouches: [touch],
          targetTouches: active ? [touch] : [],
          touches: active ? [touch] : [],
        }),
      );
    };
    for (const end of ['touchcancel', 'touchend']) {
      dispatchTouch('touchstart', true);
      await waitFor(() =>
        expect(feedback).toHaveStyle({ backgroundColor: colors.light.statePressedSubtle }),
      );
      dispatchTouch(end, false);
      await waitFor(() =>
        expect(getComputedStyle(feedback).backgroundColor).toBe(restingCardColor),
      );
    }

    warning.focus();
    await userEvent.keyboard('{Enter}');
    expect(within(listSurface).getByText(contentWarningPost.content!.bodyText)).toBeVisible();
    dispatchTouch('touchstart', true);
    await waitFor(() =>
      expect(feedback).toHaveStyle({ backgroundColor: colors.light.statePressedSubtle }),
    );
    dispatchTouch('touchcancel', false);
    await waitFor(() => expect(getComputedStyle(feedback).backgroundColor).toBe(restingCardColor));
  },
};

export const ContentWarningQuoteIndependentLifecycle: Story = {
  render: () => <ContentWarningQuoteIndependentLifecycleStory />,
};

export const ContentWarningQuoteIndependentLifecycleInteraction: Story = {
  ...ContentWarningQuoteIndependentLifecycle,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const listSurface = within(canvas.getByTestId('content-warning-quote-list-surface'));
    const layoutSurface = within(canvas.getByTestId('content-warning-quote-layout-surface'));
    const outerBody = '인용 게시글의 가림 해제 뒤 표시되는 본문입니다.';
    const sourceBody = '인용 원문의 가림 해제 뒤 표시되는 본문입니다.';
    const outerWarning = /인용 게시글 바깥 경고, 본문, 보기/;
    const sourceWarning = /인용 원문 자체 경고, 본문, 보기/;
    const sourcePreview = listSurface.getByTestId('source-post-preview');
    const sourceWarningButton = listSurface.getByRole('button', { name: sourceWarning });
    const sourcePreviewLink = within(sourcePreview).getByRole('link', {
      name: '원문 게시글 보기',
    });

    const quoteBackground = listSurface.getByTestId('post-source-presentation');
    const cardFeedback = listSurface.getByTestId('post-list-item-feedback');
    const restingFeedback = getComputedStyle(cardFeedback).backgroundColor;
    const quoteBounds = quoteBackground.getBoundingClientRect();
    const quoteCoords = (x: number) => ({
      clientX: x,
      clientY: quoteBounds.top + 2,
      pageX: x + window.scrollX,
      pageY: quoteBounds.top + 2 + window.scrollY,
    });
    const quotePointer = userEvent.setup();
    await quotePointer.hover(quoteBackground);
    await waitFor(() =>
      expect(cardFeedback).toHaveStyle({ backgroundColor: colors.light.stateHover }),
    );
    await quotePointer.pointer({
      keys: '[MouseLeft>]',
      target: quoteBackground,
      coords: quoteCoords(quoteBounds.left + 2),
    });
    await waitFor(() =>
      expect(cardFeedback).toHaveStyle({ backgroundColor: colors.light.statePressedSubtle }),
    );
    await quotePointer.pointer({
      target: quoteBackground,
      coords: quoteCoords(quoteBounds.left + 32),
    });
    await waitFor(() =>
      expect(cardFeedback).toHaveStyle({ backgroundColor: colors.light.stateHover }),
    );
    await quotePointer.pointer({
      keys: '[/MouseLeft]',
      target: quoteBackground,
      coords: quoteCoords(quoteBounds.left + 2),
    });
    await quotePointer.unhover(quoteBackground);
    await waitFor(() =>
      expect(getComputedStyle(cardFeedback).backgroundColor).toBe(restingFeedback),
    );

    expect(listSurface.getByTestId('source-post-preview')).toBeVisible();
    expect(listSurface.getByRole('button', { name: outerWarning })).toBeVisible();
    expect(listSurface.getByRole('button', { name: sourceWarning })).toBeVisible();
    expect(listSurface.queryByText(outerBody)).not.toBeInTheDocument();
    expect(listSurface.queryByText(sourceBody)).not.toBeInTheDocument();
    expect(layoutSurface.queryByText(outerBody)).not.toBeInTheDocument();
    expect(layoutSurface.queryByText(sourceBody)).not.toBeInTheDocument();

    const sourceWarningFeedback = within(sourceWarningButton).getByTestId(
      'post-content-warning-feedback',
    );
    expect(sourcePreviewLink).toBeVisible();

    await userEvent.hover(sourceWarningButton);
    await waitFor(() =>
      expect(sourceWarningFeedback).toHaveStyle({ backgroundColor: colors.light.stateHover }),
    );

    await userEvent.unhover(sourceWarningButton);

    await userEvent.click(listSurface.getByRole('button', { name: outerWarning }));
    expect(listSurface.getByText(outerBody)).toBeVisible();
    expect(listSurface.queryByText(sourceBody)).not.toBeInTheDocument();
    expect(layoutSurface.getByText(outerBody)).toBeVisible();
    expect(layoutSurface.queryByText(sourceBody)).not.toBeInTheDocument();

    await userEvent.click(listSurface.getByRole('button', { name: sourceWarning }));
    expect(listSurface.getByText(sourceBody)).toBeVisible();
    expect(layoutSurface.getByText(sourceBody)).toBeVisible();

    await userEvent.click(
      listSurface.getByRole('button', { name: /인용 게시글 바깥 경고, 본문, 다시 가리기/ }),
    );
    expect(listSurface.queryByText(outerBody)).not.toBeInTheDocument();
    expect(listSurface.getByTestId('source-post-preview')).toBeVisible();
    expect(listSurface.getByText(sourceBody)).toBeVisible();
    expect(layoutSurface.queryByText(outerBody)).not.toBeInTheDocument();
    expect(layoutSurface.getByText(sourceBody)).toBeVisible();

    await userEvent.click(
      listSurface.getByRole('button', { name: /인용 원문 자체 경고, 본문, 다시 가리기/ }),
    );
    expect(listSurface.queryByText(outerBody)).not.toBeInTheDocument();
    expect(listSurface.queryByText(sourceBody)).not.toBeInTheDocument();
    expect(layoutSurface.queryByText(outerBody)).not.toBeInTheDocument();
    expect(layoutSurface.queryByText(sourceBody)).not.toBeInTheDocument();
  },
};

export const ComposerMediaStates: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByLabelText('첨부 이미지 1, 업로드 중')).toHaveStyle({
      borderWidth: '0px',
    });
    expect(canvas.getByRole('progressbar', { name: '첨부 이미지 1 업로드 중' })).toBeVisible();
    expect(canvas.queryByText('업로드 중…')).not.toBeInTheDocument();
    expect(canvas.getByLabelText('첨부 이미지 2, 업로드 완료')).toBeVisible();
    expect(canvas.getByLabelText('첨부 이미지 3, 업로드 실패')).toBeVisible();
    expect(canvas.queryByRole('alert')).toBeNull();
    const remove = canvas.getByRole('button', { name: '첨부 이미지 1 제거' });
    const removeVisual = remove.firstElementChild as HTMLElement | null;
    const preview = remove.parentElement;
    const removeBounds = remove.getBoundingClientRect();
    const removeVisualBounds = removeVisual?.getBoundingClientRect();
    const previewBounds = preview?.getBoundingClientRect();
    expect(remove).toBeVisible();
    expect(removeBounds.width).toBe(32);
    expect(removeBounds.height).toBe(32);
    expect(removeVisualBounds?.width).toBe(32);
    expect(removeVisualBounds?.height).toBe(32);
    expect(removeBounds.left).toBe(removeVisualBounds?.left);
    expect(removeBounds.top).toBe(removeVisualBounds?.top);
    expect(removeBounds.top - (previewBounds?.top ?? 0)).toBe(4);
    expect((previewBounds?.right ?? 0) - removeBounds.right).toBe(4);
    expect(canvas.getByRole('textbox', { name: '첨부 이미지 2 대체 텍스트' })).toHaveValue(
      '회색 이미지의 대체 텍스트',
    );
    expect(canvas.getByRole('switch', { name: '민감한 이미지로 표시' })).toBeChecked();
    await userEvent.click(canvas.getByLabelText('3번째 이미지 업로드 다시 시도'));
    expect(canvas.getByLabelText('첨부 이미지 3, 업로드 중')).toBeVisible();
  },
  render: () => <ComposerMediaStatesStory />,
};

export const ComposerMediaUploadInteraction: Story = {
  parameters: {
    relay: {
      mutationRequestObserver: (request: RequestParameters, variables: Variables) => {
        if (request.name === 'PostComposerCreatePostMutation') {
          postComposerMutationRequestObserver(request, variables);
        }
      },
      operationResponses: {
        PostComposerCompleteMediaUploadMutation: {
          sequence: [1, 2, 3, 4].map((index) => ({
            data: { completeMediaUpload: { media: { id: `media-${index}`, state: 'READY' } } },
          })),
        },
        PostComposerIssueMediaUploadUrlMutation: {
          sequence: [1, 2, 3, 4].map((index) => ({
            data: {
              issueMediaUploadUrl: {
                media: { id: `media-${index}` },
                uploadUrl: `https://upload.example/${index}`,
              },
            },
          })),
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const { originalFetch } = installImageUploadFetch(
      async () => new Response(null, { status: 200 }),
    );

    let finishSelection!: (result: {
      assets: (typeof composerMediaAsset)[];
      canceled: false;
    }) => void;
    setNextImagePickerResult(
      new Promise((resolve) => {
        finishSelection = resolve;
      }),
    );

    try {
      const add = canvas.getByRole('button', { name: '이미지 추가, 4개 더 선택 가능' });
      expect(canvas.queryByText('이미지 추가')).not.toBeInTheDocument();
      expect(add).toHaveStyle({ height: '32px', width: '32px' });
      await userEvent.click(add);
      await userEvent.click(add);
      expect(getImagePickerLaunchCount()).toBe(1);

      finishSelection({
        assets: [1, 2, 3, 4, 5].map((index) => createComposerPickerAsset(`image-${index}.svg`)),
        canceled: false,
      });

      await waitFor(() => {
        expect(canvas.getAllByLabelText(/첨부 이미지 \d, 업로드 완료/)).toHaveLength(4);
      });
      expect(canvas.queryByRole('button', { name: '이미지 추가, 0개 더 선택 가능' })).toBeNull();

      await userEvent.click(canvas.getByRole('button', { name: '첨부 이미지 1 대체 텍스트 편집' }));
      await userEvent.type(canvas.getByRole('textbox', { name: '이미지 설명' }), '첫 번째 이미지');
      await userEvent.click(canvas.getByRole('button', { name: '완료' }));
      await userEvent.click(canvas.getByRole('button', { name: '첨부 이미지 1 편집' }));
      await userEvent.click(canvas.getByRole('tab', { name: '민감도' }));
      await userEvent.click(canvas.getByRole('switch', { name: '민감한 이미지' }));
      await userEvent.click(canvas.getByRole('button', { name: '완료' }));
      await userEvent.click(canvas.getByRole('button', { name: '게시' }));

      await waitFor(() => {
        expect(canvas.queryByLabelText('첨부 이미지 1, 업로드 완료')).not.toBeInTheDocument();
      });
      expect(
        canvas.queryByRole('switch', { name: '민감한 이미지로 표시' }),
      ).not.toBeInTheDocument();
      expect(postComposerMutationRequestObserver).toHaveBeenCalledOnce();
      const submittedInput = postComposerMutationRequestObserver.mock.calls[0]?.[1]
        .input as PostComposerCreatePostInput & Readonly<{ visibility: string }>;
      expect(submittedInput).toMatchObject({
        actorProfileId: composerProfile.id,
        bodyText: '',
        media: [
          {
            altText: '첫 번째 이미지',
            applyAiProhibitFilter: false,
            mediaId: 'media-1',
          },
          ...['media-2', 'media-3', 'media-4'].map((mediaId) => ({
            altText: null,
            applyAiProhibitFilter: false,
            mediaId,
          })),
        ],
        sensitiveMedia: true,
        visibility: 'UNLISTED',
      });
      expect(submittedInput).not.toHaveProperty('contentWarning');
      expect(submittedInput).not.toHaveProperty('mentions');
      expect(submittedInput).not.toHaveProperty('replyParentId');
      expect(submittedInput).not.toHaveProperty('repostSourceId');
      await expect(screen.findByRole('alert')).resolves.toHaveTextContent('게시 요청을 접수했어요');
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
  render: () => <ComposerStory />,
};

export const ComposerMediaUploadFailureToast: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostComposerIssueMediaUploadUrlMutation: { error: 'media upload failed' },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    setNextImagePickerResult({
      assets: [createComposerPickerAsset('failed-upload.svg')],
      canceled: false,
    });

    await userEvent.click(canvas.getByRole('button', { name: '이미지 추가, 4개 더 선택 가능' }));

    expect(await canvas.findByLabelText('첨부 이미지 1, 업로드 실패')).toBeVisible();
    expect(canvas.getByRole('button', { name: '1번째 이미지 업로드 다시 시도' })).toBeVisible();
    expect(within(canvas.getByTestId('post-composer-editor')).queryByRole('alert')).toBeNull();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '1번째 이미지 업로드를 시작하지 못했어요. 잠시 후 다시 시도해 주세요.',
    );
  },
  render: () => <ComposerStory />,
};

export const ComposerBeforeUnloadContract: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostComposerCompleteMediaUploadMutation: {
          data: {
            completeMediaUpload: {
              media: { id: 'media-before-unload', state: 'READY' },
            },
          },
        },
        PostComposerIssueMediaUploadUrlMutation: {
          data: {
            issueMediaUploadUrl: {
              media: { id: 'media-before-unload' },
              uploadUrl: 'https://upload.example/before-unload',
            },
          },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '게시글 본문' });
    let finishUpload!: (response: Response) => void;
    let putCount = 0;
    const { originalFetch } = installImageUploadFetch(async () => {
      putCount += 1;
      if (putCount === 1) {
        return new Promise<Response>((resolve) => {
          finishUpload = resolve;
        });
      }
      return new Response(null, { status: 200 });
    });
    const dispatchBeforeUnload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event;
    };

    setNextImagePickerResult({
      assets: [createComposerPickerAsset('before-unload-uploading.svg')],
      canceled: false,
    });

    try {
      expect(dispatchBeforeUnload().defaultPrevented).toBe(false);

      await userEvent.type(body, '새로고침 전에 보호할 draft');
      await waitFor(() => expect(dispatchBeforeUnload().defaultPrevented).toBe(true));

      await userEvent.clear(body);
      await waitFor(() => expect(dispatchBeforeUnload().defaultPrevented).toBe(false));

      await userEvent.click(canvas.getByRole('button', { name: '이미지 추가, 4개 더 선택 가능' }));
      await waitFor(() => {
        expect(canvas.getByLabelText('첨부 이미지 1, 업로드 중')).toBeVisible();
      });
      await waitFor(() => expect(putCount).toBe(1));
      expect(dispatchBeforeUnload().defaultPrevented).toBe(true);

      finishUpload(new Response(null, { status: 500 }));
      await waitFor(() => {
        expect(canvas.getByLabelText('첨부 이미지 1, 업로드 실패')).toBeVisible();
      });
      expect(canvas.getByLabelText('1번째 이미지 업로드 다시 시도')).toBeVisible();
      expect(dispatchBeforeUnload().defaultPrevented).toBe(true);

      await userEvent.click(canvas.getByLabelText('1번째 이미지 업로드 다시 시도'));
      await waitFor(() => {
        expect(canvas.getByLabelText('첨부 이미지 1, 업로드 완료')).toBeVisible();
      });
      expect(dispatchBeforeUnload().defaultPrevented).toBe(true);

      await userEvent.click(canvas.getByRole('button', { name: '첨부 이미지 1 제거' }));
      await waitFor(() => {
        expect(canvas.queryByLabelText('첨부 이미지 1, 업로드 완료')).not.toBeInTheDocument();
      });
      await waitFor(() => expect(dispatchBeforeUnload().defaultPrevented).toBe(false));
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
  render: () => <ComposerRailMediaFocusStory />,
};

export const ComposerClipboardPasteInteraction: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostComposerCompleteMediaUploadMutation: {
          sequence: [1, 2, 3, 4].map((index) => ({
            data: {
              completeMediaUpload: { media: { id: `media-clipboard-${index}`, state: 'READY' } },
            },
          })),
        },
        PostComposerIssueMediaUploadUrlMutation: {
          sequence: [1, 2, 3, 4].map((index) => ({
            data: {
              issueMediaUploadUrl: {
                media: { id: `media-clipboard-${index}` },
                uploadUrl: `https://upload.example/clipboard/${index}`,
              },
            },
          })),
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '게시글 본문' });
    const { originalFetch, upload } = installImageUploadFetch(
      async () => new Response(null, { status: 200 }),
    );
    const clipboardImageOne = createComposerMediaFile('one.svg');
    const clipboardImageTwo = createComposerMediaFile('two.svg');

    try {
      await userEvent.type(body, '기존 본문');

      let rejectSelection!: (reason: Error) => void;
      setNextImagePickerResult(
        new Promise((_resolve, reject) => {
          rejectSelection = reject;
        }),
      );
      await userEvent.click(canvas.getByRole('button', { name: '이미지 추가, 4개 더 선택 가능' }));
      rejectSelection(new Error('picker failed'));
      await expect(screen.findByRole('alert')).resolves.toHaveTextContent(
        '이미지를 선택하지 못했습니다.',
      );
      expect(within(canvas.getByTestId('post-composer-editor')).queryByRole('alert')).toBeNull();

      const clipboardData = new DataTransfer();
      clipboardData.items.add(clipboardImageOne);
      clipboardData.items.add(clipboardImageTwo);
      clipboardData.setData('text/plain', '이 텍스트는 본문에 들어가면 안 됩니다.');
      const pasteEvent = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData,
      });
      body.dispatchEvent(pasteEvent);

      expect(pasteEvent.defaultPrevented).toBe(true);
      expect(body).toHaveValue('기존 본문');
      await waitFor(() => {
        expect(canvas.getByLabelText('첨부 이미지 2, 업로드 완료')).toBeVisible();
      });
      expect(within(canvas.getByTestId('post-composer-editor')).queryByRole('alert')).toBeNull();

      setNextImagePickerResult({
        assets: [
          createComposerPickerAsset('picker-first.svg'),
          createComposerPickerAsset('picker-second.svg'),
        ],
        canceled: false,
      });
      await userEvent.click(canvas.getByRole('button', { name: '이미지 추가, 2개 더 선택 가능' }));
      await waitFor(() => {
        expect(canvas.getByLabelText('첨부 이미지 4, 업로드 완료')).toBeVisible();
      });
      expect(getImagePickerLaunchCount()).toBe(2);
      expect(upload).toHaveBeenCalledTimes(4);
      expect(canvas.queryByRole('button', { name: '이미지 추가, 0개 더 선택 가능' })).toBeNull();

      expect(canvas.getAllByLabelText(/첨부 이미지 \d, 업로드 완료/)).toHaveLength(4);

      const ignoredOverflowData = new DataTransfer();
      ignoredOverflowData.items.add(createComposerMediaFile('overflow.svg'));
      const ignoredOverflowPaste = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: ignoredOverflowData,
      });
      body.dispatchEvent(ignoredOverflowPaste);
      expect(ignoredOverflowPaste.defaultPrevented).toBe(true);
      expect(upload).toHaveBeenCalledTimes(4);
      expect(canvas.getByLabelText('첨부 이미지 4, 업로드 완료')).toBeVisible();

      await userEvent.click(body);
      await userEvent.paste('https://example.com/post');
      expect(body).toHaveValue('기존 본문https://example.com/post');
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
  render: () => <ComposerStory />,
};

function ComposerClipboardScopeStory() {
  const data = usePostsStoryData();

  return (
    <Catalog>
      <View testID="primary-composer">
        <PostComposerController profile={data.composerProfile} />
      </View>
      <View testID="secondary-composer">
        <PostComposerController profile={data.alternateComposerProfile} />
      </View>
    </Catalog>
  );
}

export const ComposerClipboardFailureAndScopeInteraction: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostComposerCompleteMediaUploadMutation: {
          sequence: [1, 2].map((index) => ({
            data: {
              completeMediaUpload: {
                media: { id: `media-clipboard-scope-${index}`, state: 'READY' },
              },
            },
          })),
        },
        PostComposerIssueMediaUploadUrlMutation: {
          sequence: [
            { error: 'clipboard upload failed' },
            { error: 'clipboard upload failed' },
            {
              data: {
                issueMediaUploadUrl: {
                  media: { id: 'media-clipboard-scope-retry' },
                  uploadUrl: 'https://upload.example/clipboard-scope/retry',
                },
              },
            },
            {
              data: {
                issueMediaUploadUrl: {
                  media: { id: 'media-clipboard-scope-secondary' },
                  uploadUrl: 'https://upload.example/clipboard-scope/secondary',
                },
              },
            },
          ],
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const primary = within(canvas.getByTestId('primary-composer'));
    const secondary = within(canvas.getByTestId('secondary-composer'));
    const { originalFetch, upload } = installImageUploadFetch(
      async () => new Response(null, { status: 200 }),
    );

    try {
      const primaryPasteData = new DataTransfer();
      primaryPasteData.items.add(createComposerMediaFile('failed-one.svg'));
      primaryPasteData.items.add(createComposerMediaFile('failed-two.svg'));
      const primaryPaste = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: primaryPasteData,
      });
      primary.getByRole('textbox', { name: '게시글 본문' }).dispatchEvent(primaryPaste);

      expect(primaryPaste.defaultPrevented).toBe(true);
      const failedFirst = await primary.findByLabelText('첨부 이미지 1, 업로드 실패');
      const failedSecond = await primary.findByLabelText('첨부 이미지 2, 업로드 실패');
      await userEvent.click(
        within(failedFirst).getByRole('button', { name: '1번째 이미지 업로드 다시 시도' }),
      );
      await waitFor(() => {
        expect(primary.getByLabelText('첨부 이미지 1, 업로드 완료')).toBeVisible();
      });
      await userEvent.click(
        within(failedSecond).getByRole('button', { name: '첨부 이미지 2 제거' }),
      );
      await waitFor(() => {
        expect(primary.queryByLabelText('첨부 이미지 2, 업로드 실패')).not.toBeInTheDocument();
      });

      const secondaryPasteData = new DataTransfer();
      secondaryPasteData.items.add(createComposerMediaFile('secondary.svg'));
      const secondaryPaste = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: secondaryPasteData,
      });
      secondary.getByRole('textbox', { name: '게시글 본문' }).dispatchEvent(secondaryPaste);
      expect(secondaryPaste.defaultPrevented).toBe(true);
      await waitFor(() => {
        expect(secondary.getByLabelText('첨부 이미지 1, 업로드 완료')).toBeVisible();
      });
      expect(primary.getByLabelText('첨부 이미지 1, 업로드 완료')).toBeVisible();
      expect(upload).toHaveBeenCalledTimes(2);

      const outsideEditor = document.createElement('textarea');
      document.body.append(outsideEditor);
      try {
        const outsidePasteData = new DataTransfer();
        outsidePasteData.items.add(createComposerMediaFile('outside.svg'));
        outsideEditor.dispatchEvent(
          new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: outsidePasteData,
          }),
        );
        expect(upload).toHaveBeenCalledTimes(2);
        expect(primary.getAllByLabelText(/첨부 이미지 \d, 업로드 완료/)).toHaveLength(1);
        expect(secondary.getAllByLabelText(/첨부 이미지 \d, 업로드 완료/)).toHaveLength(1);
      } finally {
        outsideEditor.remove();
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
  render: () => <ComposerClipboardScopeStory />,
};

export const ComposerFileDropInteraction: Story = {
  parameters: {
    relay: {
      mutationLoading: true,
      mutationRequestObserver: (request: RequestParameters, variables: Variables) => {
        if (request.name === 'PostComposerIssueMediaUploadUrlMutation') {
          composerFileDropIssueMutationObserver(request, variables);
        } else if (request.name === 'PostComposerCreatePostMutation') {
          composerFileDropCreatePostMutationObserver(request, variables);
        }
      },
      operationResponses: {
        PostComposerCompleteMediaUploadMutation: {
          sequence: [1, 2, 3, 4].map((index) => ({
            data: {
              completeMediaUpload: {
                media: { id: `media-file-drop-${index}`, state: 'READY' },
              },
            },
          })),
        },
        PostComposerCreatePostMutation: () => undefined,
        PostComposerIssueMediaUploadUrlMutation: {
          sequence: [1, 2, 3, 4].map((index) => ({
            data: {
              issueMediaUploadUrl: {
                media: { id: `media-file-drop-${index}` },
                uploadUrl: `https://upload.example/file-drop/${index}`,
              },
            },
          })),
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '게시글 본문' });
    const dropTarget = canvas.getByRole('button', { name: 'Composer 확장' });
    const expectedFileNames = [
      'drop-first.svg',
      'drop-second.svg',
      'drop-third.svg',
      'drop-fourth.svg',
    ];
    const filePreviewNames: string[] = [];
    const originalCreateObjectURL = URL.createObjectURL;
    const createObjectURL = URL.createObjectURL.bind(URL);
    const { originalFetch, upload } = installImageUploadFetch(
      async () => new Response(null, { status: 200 }),
    );
    URL.createObjectURL = (file) => {
      const uri = createObjectURL(file);
      if (file instanceof File) {
        filePreviewNames.push(file.name);
      }
      return uri;
    };
    const dragEvent = (type: 'dragover' | 'drop', dataTransfer: DataTransfer) =>
      new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer });
    composerFileDropIssueMutationObserver.mockClear();
    composerFileDropCreatePostMutationObserver.mockClear();

    try {
      await userEvent.type(body, '드롭 뒤에도 유지할 본문');

      const outside = document.createElement('div');
      document.body.append(outside);
      try {
        const outsideData = new DataTransfer();
        outsideData.items.add(createComposerMediaFile('outside-drop.svg'));
        const outsideDragOver = dragEvent('dragover', outsideData);
        outside.dispatchEvent(outsideDragOver);
        const outsideDrop = dragEvent('drop', outsideData);
        outside.dispatchEvent(outsideDrop);
        expect(outsideDragOver.defaultPrevented).toBe(false);
        expect(outsideDrop.defaultPrevented).toBe(false);
        expect(composerFileDropIssueMutationObserver).not.toHaveBeenCalled();
      } finally {
        outside.remove();
      }

      const textData = new DataTransfer();
      textData.items.add(new File(['plain file'], 'notes.txt', { type: 'text/plain' }));
      textData.setData('text/plain', 'ordinary text');
      const textDragOver = dragEvent('dragover', textData);
      dropTarget.dispatchEvent(textDragOver);
      const textDrop = dragEvent('drop', textData);
      dropTarget.dispatchEvent(textDrop);
      expect(textDragOver.defaultPrevented).toBe(false);
      expect(textDrop.defaultPrevented).toBe(false);
      expect(body).toHaveValue('드롭 뒤에도 유지할 본문');
      expect(composerFileDropIssueMutationObserver).not.toHaveBeenCalled();

      const droppedData = new DataTransfer();
      expectedFileNames.forEach((fileName) =>
        droppedData.items.add(createComposerMediaFile(fileName)),
      );
      droppedData.items.add(new File(['plain file'], 'ignored.txt', { type: 'text/plain' }));
      droppedData.items.add(createComposerMediaFile('drop-overflow.svg'));
      droppedData.setData('text/plain', 'ordinary text');
      const dragOver = dragEvent('dragover', droppedData);
      dropTarget.dispatchEvent(dragOver);
      expect(dragOver.defaultPrevented).toBe(true);

      const drop = dragEvent('drop', droppedData);
      dropTarget.dispatchEvent(drop);
      expect(drop.defaultPrevented).toBe(true);
      expect(body).toHaveValue('드롭 뒤에도 유지할 본문');

      await waitFor(() => {
        expect(canvas.getByLabelText('첨부 이미지 4, 업로드 완료')).toBeVisible();
        expect(composerFileDropIssueMutationObserver).toHaveBeenCalledTimes(4);
        expect(upload).toHaveBeenCalledTimes(4);
      });
      expect(filePreviewNames).toEqual(expectedFileNames);
      expect(canvas.getAllByLabelText(/첨부 이미지 \d, 업로드 완료/)).toHaveLength(4);
      expect(canvas.queryByLabelText('첨부 이미지 5, 업로드 중')).toBeNull();

      const fullDropData = new DataTransfer();
      fullDropData.items.add(createComposerMediaFile('full-drop.svg'));
      const fullDrop = dragEvent('drop', fullDropData);
      dropTarget.dispatchEvent(fullDrop);
      expect(fullDrop.defaultPrevented).toBe(true);
      expect(composerFileDropIssueMutationObserver).toHaveBeenCalledTimes(4);
      expect(upload).toHaveBeenCalledTimes(4);
      expect(filePreviewNames).toEqual(expectedFileNames);
      expect(canvas.getAllByLabelText(/첨부 이미지 \d, 업로드 완료/)).toHaveLength(4);

      await userEvent.click(canvas.getByRole('button', { name: '첨부 이미지 4 제거' }));
      await waitFor(() => {
        expect(canvas.getAllByLabelText(/첨부 이미지 \d, 업로드 완료/)).toHaveLength(3);
      });
      expect(canvas.getByRole('button', { name: '이미지 추가, 1개 더 선택 가능' })).toBeVisible();

      await userEvent.click(canvas.getByRole('button', { name: '게시' }));
      await expect(canvas.getByRole('button', { name: '게시' })).toBeDisabled();
      await expect(canvas.findByLabelText('게시 처리 중')).resolves.toBeVisible();
      expect(composerFileDropCreatePostMutationObserver).toHaveBeenCalledTimes(1);

      const disabledDropData = new DataTransfer();
      disabledDropData.items.add(createComposerMediaFile('disabled-drop.svg'));
      const disabledDrop = dragEvent('drop', disabledDropData);
      dropTarget.dispatchEvent(disabledDrop);
      expect(disabledDrop.defaultPrevented).toBe(true);
      expect(composerFileDropIssueMutationObserver).toHaveBeenCalledTimes(4);
      expect(upload).toHaveBeenCalledTimes(4);
      expect(filePreviewNames).toEqual(expectedFileNames);
      expect(canvas.getAllByLabelText(/첨부 이미지 \d, 업로드 완료/)).toHaveLength(3);
    } finally {
      globalThis.fetch = originalFetch;
      URL.createObjectURL = originalCreateObjectURL;
    }
  },
  render: () => <ComposerStory />,
};

export const ComposerPickerResultAfterUnmount: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostComposerCompleteMediaUploadMutation: {
          data: { completeMediaUpload: { media: { id: 'media-after-unmount', state: 'READY' } } },
        },
        PostComposerIssueMediaUploadUrlMutation: {
          data: {
            issueMediaUploadUrl: {
              media: { id: 'media-after-unmount' },
              uploadUrl: 'https://upload.example/after-unmount',
            },
          },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const { originalFetch, upload } = installImageUploadFetch(
      async () => new Response(null, { status: 200 }),
    );

    let finishSelection!: (result: {
      assets: (typeof composerMediaAsset)[];
      canceled: false;
    }) => void;
    setNextImagePickerResult(
      new Promise((resolve) => {
        finishSelection = resolve;
      }),
    );

    try {
      await userEvent.click(canvas.getByRole('button', { name: '이미지 추가, 4개 더 선택 가능' }));
      await userEvent.click(canvas.getByRole('button', { name: 'Composer 닫기' }));

      finishSelection({ assets: [composerMediaAsset], canceled: false });
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(getImagePickerLaunchCount()).toBe(1);
      expect(upload).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
  render: () => <ComposerPickerUnmountStory />,
};

export const ComposerSubmitting: Story = {
  parameters: {
    relay: {
      mutationLoading: true,
      operationResponses: { PostComposerCreatePostMutation: () => undefined },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole('textbox', { name: '게시글 본문' }), '제출 중 상태');
    await userEvent.click(canvas.getByRole('button', { name: '게시' }));
    await expect(canvas.getByRole('button', { name: '게시' })).toBeDisabled();
    await expect(canvas.findByLabelText('게시 처리 중')).resolves.toBeVisible();
  },
  render: () => <ComposerStory />,
};

export const ComposerVisibilityAndSubmitInteraction: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: { relay: { mutationRequestObserver: postComposerMutationRequestObserver } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // 공개 범위 메뉴는 Dropdown 포털이라 canvas 밖에 그려질 수 있다.
    const page = within(canvasElement.ownerDocument.body);
    const body = canvas.getByRole('textbox', { name: '게시글 본문' });
    const visibilityButton = canvas.getByRole('button', { name: '공개 범위: 조용한 공개' });
    const bodyTop = body.getBoundingClientRect().top;
    const triggerWidth = visibilityButton.getBoundingClientRect().width;
    expect(visibilityButton.getBoundingClientRect().height).toBe(40);
    await userEvent.type(body, '스토리에서 작성한 게시글입니다.');
    await userEvent.click(visibilityButton);

    let menu = await page.findByRole('listbox', { name: '공개 범위 선택' });
    // listbox는 Surface 테두리 안쪽의 스크롤 영역이라 메뉴 상자는 부모 요소로 잰다.
    const menuRect = menu.parentElement!.getBoundingClientRect();
    const viewportWidth = canvasElement.ownerDocument.defaultView?.innerWidth;
    expect(viewportWidth).toBeDefined();
    expect(menuRect.width).toBe(280);
    expect(menuRect.width).toBeGreaterThan(triggerWidth);
    expect(menuRect.left).toBeGreaterThanOrEqual(0);
    expect(menuRect.right).toBeLessThanOrEqual(viewportWidth!);
    expect(body.getBoundingClientRect().top).toBe(bodyTop);
    expect(menu).toBeVisible();
    await userEvent.click(body);
    await waitFor(() => {
      expect(page.queryByRole('listbox', { name: '공개 범위 선택' })).not.toBeInTheDocument();
    });

    await userEvent.click(canvas.getByRole('button', { name: '공개 범위: 조용한 공개' }));
    menu = await page.findByRole('listbox', { name: '공개 범위 선택' });
    await userEvent.click(within(menu).getByRole('option', { name: /^공개/ }));
    await waitFor(() => {
      expect(page.queryByRole('listbox', { name: '공개 범위 선택' })).not.toBeInTheDocument();
    });
    await expect(canvas.getByRole('button', { name: '공개 범위: 공개' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: '게시' }));
    await waitFor(() =>
      expect(canvas.getByRole('textbox', { name: '게시글 본문' })).toHaveValue(''),
    );
    expect(canvas.getByRole('button', { name: '공개 범위: 조용한 공개' })).toBeVisible();
    expect(postComposerMutationRequestObserver).toHaveBeenCalledOnce();
    const submittedInput = postComposerMutationRequestObserver.mock.calls[0]?.[1]
      .input as PostComposerCreatePostInput & Readonly<{ visibility: string }>;
    expect(submittedInput).toMatchObject({
      actorProfileId: composerProfile.id,
      bodyText: '스토리에서 작성한 게시글입니다.',
      media: [],
      sensitiveMedia: false,
      visibility: 'PUBLIC',
    });
    expect(submittedInput).not.toHaveProperty('mentions');
    expect(submittedInput).not.toHaveProperty('replyParentId');
    expect(submittedInput).not.toHaveProperty('repostSourceId');
    expect(trackAnalytics).toHaveBeenCalledTimes(1);
    expect(trackAnalytics).toHaveBeenCalledWith('post_created', {
      ai_prohibit_image_count: 0,
      selected_profile_id: composerProfile.id,
      visibility: 'PUBLIC',
    });
  },
  render: () => <ComposerStory />,
};

export const ComposerKeyboardSubmitInteraction: Story = {
  parameters: { relay: { mutationRequestObserver: postComposerMutationRequestObserver } },
  play: async ({ canvasElement }) => {
    const getBody = () => {
      const form = canvasElement.querySelector('form');
      if (!form) {
        throw new Error('Composer form is missing');
      }
      return within(form).getByRole('textbox', { name: '게시글 본문' });
    };

    await userEvent.type(getBody(), 'modifier 없는 Enter는 줄바꿈으로 남습니다.');
    await userEvent.keyboard('{Enter}');
    await waitFor(() =>
      expect(getBody()).toHaveValue('modifier 없는 Enter는 줄바꿈으로 남습니다.\n'),
    );

    await userEvent.type(getBody(), 'Command+Enter로 제출한 게시글입니다.');
    await userEvent.keyboard('{Meta>}{Enter}{/Meta}');
    await waitFor(() => expect(getBody()).toHaveValue(''));
    await waitFor(() => expect(postComposerMutationRequestObserver).toHaveBeenCalledTimes(1));

    await userEvent.type(getBody(), 'Control+Enter로 제출한 게시글입니다.');
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    await waitFor(() => expect(getBody()).toHaveValue(''));
    await waitFor(() => expect(postComposerMutationRequestObserver).toHaveBeenCalledTimes(2));
    const firstInput = postComposerMutationRequestObserver.mock.calls[0]?.[1]
      .input as PostComposerCreatePostInput & Readonly<{ visibility: string }>;
    const secondInput = postComposerMutationRequestObserver.mock.calls[1]?.[1]
      .input as PostComposerCreatePostInput & Readonly<{ visibility: string }>;
    expect(firstInput).toMatchObject({
      actorProfileId: composerProfile.id,
      bodyText: 'modifier 없는 Enter는 줄바꿈으로 남습니다.\nCommand+Enter로 제출한 게시글입니다.',
      media: [],
      sensitiveMedia: false,
      visibility: 'UNLISTED',
    });
    expect(secondInput).toMatchObject({
      actorProfileId: composerProfile.id,
      bodyText: 'Control+Enter로 제출한 게시글입니다.',
      media: [],
      sensitiveMedia: false,
      visibility: 'UNLISTED',
    });
    expect(firstInput).not.toHaveProperty('mentions');
    expect(secondInput).not.toHaveProperty('mentions');
    expect(firstInput).not.toHaveProperty('replyParentId');
    expect(secondInput).not.toHaveProperty('replyParentId');
    expect(firstInput).not.toHaveProperty('repostSourceId');
    expect(secondInput).not.toHaveProperty('repostSourceId');
  },
  render: () => <ComposerStory />,
};

export const ComposerProfileDefaultVisibilitySeed: Story = {
  parameters: {
    relay: {
      data: { ...postsStoryRelayData, composerProfile: composerPublicProfile },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // 공개 범위 메뉴는 Dropdown 포털이라 canvas 밖에 그려질 수 있다.
    const page = within(canvasElement.ownerDocument.body);
    expect(canvas.getByRole('button', { name: '공개 범위: 공개' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: '공개 범위: 공개' }));
    const menu = await page.findByRole('listbox', { name: '공개 범위 선택' });
    expect(within(menu).getAllByRole('option')).toHaveLength(4);
  },
  render: () => <ComposerStory />,
};

export const ComposerUnavailableProfileDefaultFallsBackToUnlisted: Story = {
  parameters: {
    relay: {
      data: { ...postsStoryRelayData, composerProfile: composerUnavailableProfile },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('button', { name: '공개 범위: 조용한 공개' })).toBeVisible();
  },
  render: () => <ComposerStory />,
};

export const ComposerVisibilityFocusLifecycle: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // 공개 범위 메뉴는 Dropdown 포털이라 canvas 밖에 그려질 수 있다.
    const page = within(canvasElement.ownerDocument.body);
    const body = canvas.getByRole('textbox', { name: '게시글 본문' });
    const trigger = canvas.getByRole('button', { name: '공개 범위: 조용한 공개' });
    const editorSurface = canvas.getByTestId('post-composer-editor');
    const baselineBorderColor = getComputedStyle(editorSurface).borderColor;

    const pressTouch = async (target: Element) => {
      const rect = target.getBoundingClientRect();
      await userEvent.pointer({
        coords: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
        keys: '[TouchA]',
        target,
      });
    };
    const cancelTouch = async (target: Element) => {
      const rect = target.getBoundingClientRect();
      await userEvent.pointer({
        coords: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
        keys: '[TouchA>]',
        target,
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      await userEvent.pointer({
        coords: { x: rect.left - 32, y: rect.top - 32 },
        target: canvasElement,
      });
      await userEvent.pointer({
        coords: { x: rect.left - 32, y: rect.top - 32 },
        keys: '[/TouchA]',
        target: canvasElement,
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
    };

    await userEvent.type(body, '터치 경로에서 포커스 상태를 확인합니다.');
    expect(body).toHaveFocus();
    const focusedBorderColor = getComputedStyle(editorSurface).borderColor;
    expect(focusedBorderColor).not.toBe(baselineBorderColor);

    await cancelTouch(trigger);
    expect(page.queryByRole('listbox', { name: '공개 범위 선택' })).not.toBeInTheDocument();
    expect(body).toHaveFocus();
    expect(getComputedStyle(editorSurface).borderColor).toBe(focusedBorderColor);

    await pressTouch(trigger);

    const menu = await page.findByRole('listbox', { name: '공개 범위 선택' });
    expect(body).not.toHaveFocus();
    await waitFor(() =>
      expect(within(menu).getByRole('option', { name: /^조용한 공개/ })).toHaveFocus(),
    );
    expect(getComputedStyle(editorSurface).borderColor).toBe(baselineBorderColor);
    await pressTouch(within(menu).getByRole('option', { name: /^공개/ }));
    await waitFor(() =>
      expect(page.queryByRole('listbox', { name: '공개 범위 선택' })).not.toBeInTheDocument(),
    );
    expect(body).not.toHaveFocus();
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(getComputedStyle(editorSurface).borderColor).toBe(baselineBorderColor);
  },
  render: () => <ComposerStory />,
};

export const ComposerVisibilityKeyboardFocusLifecycle: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // 공개 범위 메뉴는 Dropdown 포털이라 canvas 밖에 그려질 수 있다.
    const page = within(canvasElement.ownerDocument.body);
    const body = canvas.getByRole('textbox', { name: '게시글 본문' });
    const trigger = canvas.getByRole('button', { name: '공개 범위: 조용한 공개' });
    const editorSurface = canvas.getByTestId('post-composer-editor');
    const baselineBorderColor = getComputedStyle(editorSurface).borderColor;

    await userEvent.type(body, '키보드 경로에서 포커스 상태를 확인합니다.');
    expect(body).toHaveFocus();
    expect(getComputedStyle(editorSurface).borderColor).not.toBe(baselineBorderColor);

    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    expect(canvas.getByRole('button', { name: 'Composer 확장' })).toHaveFocus();
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    expect(trigger).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    const keyboardMenu = await page.findByRole('listbox', { name: '공개 범위 선택' });
    const keyboardOption = within(keyboardMenu).getByRole('option', {
      name: /^조용한 공개/,
    });
    expect(keyboardOption).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() =>
      expect(page.queryByRole('listbox', { name: '공개 범위 선택' })).not.toBeInTheDocument(),
    );
    expect(body).not.toHaveFocus();
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(getComputedStyle(editorSurface).borderColor).toBe(baselineBorderColor);
  },
  render: () => <ComposerStory />,
};

export const ComposerErrorInteraction: Story = {
  parameters: {
    relay: {
      operationResponses: {
        PostComposerCreatePostMutation: {
          data: { createPost: null },
          errors: [{ message: '게시글 본문을 확인해 주세요.', extensions: { code: 'VALIDATION' } }],
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByRole('textbox', { name: '게시글 본문' }),
      '오류 상태를 확인합니다.',
    );
    await userEvent.click(canvas.getByRole('button', { name: '게시' }));
    await expect(screen.findByRole('alert')).resolves.toHaveTextContent(
      '게시 요청을 접수하지 못했어요. 내용을 확인하고 다시 시도해 주세요.',
    );
    expect(within(canvas.getByTestId('post-composer-editor')).queryByRole('alert')).toBeNull();
    expect(canvas.getByRole('textbox', { name: '게시글 본문' })).toHaveAttribute(
      'aria-invalid',
      'false',
    );
    expect(trackAnalytics).not.toHaveBeenCalled();
  },
  render: () => <ComposerStory />,
};

export const ComposerPartialGraphQLErrorCompletesCommittedPost: Story = {
  name: 'Composer partial GraphQL error with accepted request',
  parameters: {
    relay: {
      operationResponses: {
        PostComposerCreatePostMutation: (
          _selectedProfileId: string | null,
          variables: Variables,
        ) => ({
          ...acceptedCreatePostResponse(variables as PostComposerCreatePostMutation$variables),
          errors: [
            {
              message: 'nullable loader 조회에 실패했습니다.',
              path: ['createPost', 'request', 'post'],
            },
          ],
        }),
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '게시글 본문' });
    await userEvent.type(body, '부분 오류에도 생성된 게시글입니다.');
    await userEvent.click(canvas.getByRole('button', { name: '게시' }));
    await waitFor(() =>
      expect(canvas.getByRole('textbox', { name: '게시글 본문' })).toHaveValue(''),
    );
    await expect(screen.findByRole('alert')).resolves.toHaveTextContent('게시 요청을 접수했어요');
    expect(trackAnalytics).toHaveBeenCalledTimes(1);
    expect(trackAnalytics).toHaveBeenCalledWith('post_created', {
      ai_prohibit_image_count: 0,
      selected_profile_id: composerProfile.id,
      visibility: 'UNLISTED',
    });
  },
  render: () => <ComposerStory />,
};

export const ComposerGraphQLErrorWithoutCommittedPostPreservesInput: Story = {
  parameters: {
    relay: {
      mutationRequestObserver: postComposerMutationRequestObserver,
      operationResponses: {
        PostComposerCreatePostMutation: {
          data: { createPost: null },
          errors: [{ message: '본문 형식이 올바르지 않습니다.' }],
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '게시글 본문' });
    await userEvent.type(body, '생성되지 않으면 보존할 본문입니다.');
    await userEvent.click(canvas.getByRole('button', { name: '게시' }));
    await expect(screen.findByRole('alert')).resolves.toHaveTextContent(
      '게시 요청을 접수하지 못했어요. 내용을 확인하고 다시 시도해 주세요.',
    );
    expect(body).toHaveValue('생성되지 않으면 보존할 본문입니다.');
    expect(postComposerMutationRequestObserver).toHaveBeenCalledTimes(1);
    const originalInput = postComposerMutationRequestObserver.mock.calls[0]?.[1]
      .input as PostComposerCreatePostInput & Readonly<{ visibility: string }>;
    expect(originalInput).toMatchObject({
      actorProfileId: composerProfile.id,
      bodyText: '생성되지 않으면 보존할 본문입니다.',
      media: [],
      sensitiveMedia: false,
      visibility: 'UNLISTED',
    });
    expect(originalInput).not.toHaveProperty('requestId');
    expect(originalInput).not.toHaveProperty('replyParentId');
    expect(originalInput).not.toHaveProperty('repostSourceId');
    expect(trackAnalytics).not.toHaveBeenCalled();
  },
  render: () => <ComposerStory />,
};

export const ComposerReplyGraphQLErrorWithoutCommittedPostPreservesInput: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  parameters: {
    relay: {
      mutationRequestObserver: postComposerMutationRequestObserver,
      operationResponses: {
        PostComposerCreatePostMutation: {
          data: { createPost: null },
          errors: [{ message: '본문 형식이 올바르지 않습니다.' }],
        },
      },
    },
  },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    const body = within(dialog).getByRole('textbox', { name: '답글 본문' });
    await userEvent.type(body, '오류가 나도 보존할 답글입니다.');
    await userEvent.click(within(dialog).getByRole('button', { name: '답글 게시' }));
    await expect(screen.findByRole('alert')).resolves.toHaveTextContent(
      '게시 요청을 접수하지 못했어요. 내용을 확인하고 다시 시도해 주세요.',
    );
    expect(body).toHaveValue('@kosmo 오류가 나도 보존할 답글입니다.');
    expect(postComposerMutationRequestObserver).toHaveBeenCalledTimes(1);
    const originalInput = postComposerMutationRequestObserver.mock.calls[0]?.[1]
      .input as PostComposerCreatePostInput &
      Readonly<{ replyParentId: string; visibility: string }>;
    expect(originalInput).toMatchObject({
      actorProfileId: composerProfile.id,
      bodyText: '@kosmo 오류가 나도 보존할 답글입니다.',
      media: [],
      replyParentId: shortPost.id,
      sensitiveMedia: false,
      visibility: 'UNLISTED',
    });
    expect(originalInput).not.toHaveProperty('requestId');
    expect(originalInput).not.toHaveProperty('repostSourceId');
    expect(trackAnalytics).not.toHaveBeenCalled();
  },
  render: () => <ReplyModalPresentationStory />,
};

export const ComposerReplyMutationContract: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // 공개 범위 메뉴는 Dropdown 포털이라 canvas 밖에 그려질 수 있다.
    const page = within(canvasElement.ownerDocument.body);
    const body = canvas.getByRole('textbox', { name: '답글 본문' });

    await userEvent.click(canvas.getByRole('button', { name: '공개 범위: 조용한 공개' }));
    const menu = await page.findByRole('listbox', { name: '공개 범위 선택' });
    await userEvent.click(within(menu).getByRole('option', { name: /^팔로워만/ }));
    await userEvent.type(body, '부모 게시물에 작성한 답글입니다.');
    await userEvent.click(canvas.getByRole('button', { name: '답글 게시' }));

    await waitFor(() =>
      expect(canvas.getByTestId('reply-composer-accepted-count')).toHaveTextContent('1'),
    );
    const requests = JSON.parse(
      canvas.getByTestId('reply-composer-request-log').textContent ?? '[]',
    ) as ReplyComposerRequest[];
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      actorProfileId: composerProfile.id,
      bodyText: '부모 게시물에 작성한 답글입니다.',
      media: [],
      replyParentId: 'post-parent',
      sensitiveMedia: false,
      visibility: 'FOLLOWERS',
    });
    expect(requests[0]).not.toHaveProperty('contentWarning');
    expect(requests[0]).not.toHaveProperty('mentions');
    expect(requests[0]).not.toHaveProperty('repostSourceId');
    expect(canvas.getByRole('textbox', { name: '답글 본문' })).toHaveValue('');
    expect(canvas.getByRole('button', { name: '공개 범위: 조용한 공개' })).toBeVisible();
  },
  render: () => <ReplyComposerContractStory />,
};

export const ComposerReplyProfileDefaultVisibilitySeed: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // 공개 범위 메뉴는 Dropdown 포털이라 canvas 밖에 그려질 수 있다.
    const page = within(canvasElement.ownerDocument.body);
    expect(canvas.getByRole('button', { name: '공개 범위: 조용한 공개' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: '공개 범위: 조용한 공개' }));
    const menu = await page.findByRole('listbox', { name: '공개 범위 선택' });
    expect(within(menu).getAllByRole('option')).toHaveLength(4);
  },
  render: () => <ReplyComposerContractStory defaultPostVisibility="PUBLIC" />,
};

export const ComposerReplyMediaMutationContract: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const { originalFetch, upload } = installImageUploadFetch(
      async () => new Response(null, { status: 200 }),
    );
    setNextImagePickerResult({
      assets: [createComposerPickerAsset('reply-image.svg')],
      canceled: false,
    });

    try {
      await userEvent.click(canvas.getByRole('button', { name: '이미지 추가, 4개 더 선택 가능' }));
      await waitFor(() => {
        expect(canvas.getByLabelText('첨부 이미지 1, 업로드 완료')).toBeVisible();
      });
      await userEvent.click(canvas.getByRole('button', { name: '첨부 이미지 1 대체 텍스트 편집' }));
      await userEvent.type(canvas.getByRole('textbox', { name: '이미지 설명' }), '답글 이미지');
      await userEvent.click(canvas.getByRole('button', { name: '완료' }));
      await userEvent.click(canvas.getByRole('button', { name: '첨부 이미지 1 편집' }));
      await userEvent.click(canvas.getByRole('tab', { name: '민감도' }));
      await userEvent.click(canvas.getByRole('switch', { name: '민감한 이미지' }));
      await userEvent.click(canvas.getByRole('button', { name: '완료' }));
      await userEvent.click(canvas.getByRole('button', { name: '답글 게시' }));

      await waitFor(() =>
        expect(canvas.getByTestId('reply-composer-accepted-count')).toHaveTextContent('1'),
      );
      const requests = JSON.parse(
        canvas.getByTestId('reply-composer-request-log').textContent ?? '[]',
      ) as ReplyComposerRequest[];
      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({
        actorProfileId: composerProfile.id,
        bodyText: '',
        media: [
          {
            altText: '답글 이미지',
            applyAiProhibitFilter: false,
            mediaId: 'media-reply-story-1',
          },
        ],
        replyParentId: 'post-parent',
        sensitiveMedia: true,
        visibility: 'UNLISTED',
      });
      expect(requests[0]).not.toHaveProperty('contentWarning');
      expect(requests[0]).not.toHaveProperty('mentions');
      expect(requests[0]).not.toHaveProperty('repostSourceId');
      expect(upload).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
  render: () => <ReplyComposerContractStory />,
};

export const ComposerReplyMediaFailureLifecycle: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    let finishFirstUpload!: (response: Response) => void;
    let uploadCount = 0;
    const { originalFetch } = installImageUploadFetch(async () => {
      uploadCount += 1;
      if (uploadCount === 1) {
        return new Promise<Response>((resolve) => {
          finishFirstUpload = resolve;
        });
      }
      return new Response(null, { status: 200 });
    });
    setNextImagePickerResult({
      assets: [createComposerPickerAsset('reply-image-failure.svg')],
      canceled: false,
    });

    try {
      await userEvent.click(canvas.getByRole('button', { name: '이미지 추가, 4개 더 선택 가능' }));
      await waitFor(() => {
        expect(canvas.getByLabelText('첨부 이미지 1, 업로드 중')).toBeVisible();
      });
      expect(canvas.getByRole('button', { name: '답글 게시' })).toBeDisabled();

      await waitFor(() => expect(typeof finishFirstUpload).toBe('function'));
      finishFirstUpload(new Response(null, { status: 500 }));
      await waitFor(() => {
        expect(canvas.getByLabelText('첨부 이미지 1, 업로드 실패')).toBeVisible();
      });
      expect(canvas.getByRole('button', { name: '답글 게시' })).toBeDisabled();

      await userEvent.click(canvas.getByLabelText('1번째 이미지 업로드 다시 시도'));
      await waitFor(() => {
        expect(canvas.getByLabelText('첨부 이미지 1, 업로드 완료')).toBeVisible();
      });
      await waitFor(() => {
        expect(canvas.getByRole('button', { name: '답글 게시' })).toBeEnabled();
      });

      await userEvent.click(canvas.getByRole('button', { name: '첨부 이미지 1 제거' }));
      expect(canvas.getByRole('button', { name: '답글 게시' })).toBeDisabled();
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
  render: () => <ReplyComposerContractStory />,
};

export const ComposerReplyMediaContextIsolation: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    let finishUpload!: (response: Response) => void;
    const { originalFetch, upload } = installImageUploadFetch(
      () =>
        new Promise<Response>((resolve) => {
          finishUpload = resolve;
        }),
    );
    setNextImagePickerResult({
      assets: [createComposerPickerAsset('reply-image-context.svg')],
      canceled: false,
    });

    try {
      await userEvent.click(canvas.getByRole('button', { name: '이미지 추가, 4개 더 선택 가능' }));
      await waitFor(() => {
        expect(canvas.getByLabelText('첨부 이미지 1, 업로드 중')).toBeVisible();
      });

      await userEvent.click(canvas.getByRole('button', { name: '다른 Parent로 전환' }));
      expect(canvas.queryByLabelText('첨부 이미지 1, 업로드 중')).toBeNull();
      expect(canvas.getByRole('button', { name: '이미지 추가, 4개 더 선택 가능' })).toBeVisible();
      expect(canvas.getByRole('button', { name: '답글 게시' })).toBeDisabled();

      finishUpload(new Response(null, { status: 200 }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(canvas.queryByLabelText('첨부 이미지 1, 업로드 완료')).toBeNull();
      expect(canvas.getByRole('button', { name: '이미지 추가, 4개 더 선택 가능' })).toBeVisible();
      expect(upload).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
  render: () => <ReplyComposerContextIsolationStory />,
};

export const ComposerReplyContextIsolation: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '답글 본문' });

    await userEvent.type(body, '이전 Parent의 늦은 답글');
    await userEvent.click(canvas.getByRole('button', { name: '답글 게시' }));
    await waitFor(() => {
      const requests = JSON.parse(
        canvas.getByTestId('reply-context-request-log').textContent ?? '[]',
      ) as ReplyComposerRequest[];
      expect(requests).toHaveLength(1);
    });
    const originalInput = (
      JSON.parse(
        canvas.getByTestId('reply-context-request-log').textContent ?? '[]',
      ) as ReplyComposerRequest[]
    )[0]!;
    expect(originalInput).toMatchObject({
      actorProfileId: composerProfile.id,
      bodyText: '이전 Parent의 늦은 답글',
      media: [],
      replyParentId: 'post-parent-a',
      sensitiveMedia: false,
      visibility: 'UNLISTED',
    });
    expect(originalInput).not.toHaveProperty('requestId');
    await userEvent.click(canvas.getByRole('button', { name: '다른 Parent로 전환' }));

    await waitFor(() =>
      expect(canvas.getByTestId('reply-context-first-committed-body')).toHaveTextContent('""'),
    );
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(canvas.getByTestId('reply-context-accepted-count')).toHaveTextContent('0');
    let currentBody = await canvas.findByRole('textbox', { name: '답글 본문' });
    expect(currentBody).toHaveValue('');
    expect(
      JSON.parse(canvas.getByTestId('reply-context-request-log').textContent ?? '[]'),
    ).toHaveLength(1);

    await userEvent.type(currentBody, '새 Parent의 답글');
    await userEvent.click(canvas.getByRole('button', { name: '답글 게시' }));
    await waitFor(() => {
      const requests = JSON.parse(
        canvas.getByTestId('reply-context-request-log').textContent ?? '[]',
      ) as ReplyComposerRequest[];
      expect(requests).toHaveLength(2);
    });
    const currentInput = (
      JSON.parse(
        canvas.getByTestId('reply-context-request-log').textContent ?? '[]',
      ) as ReplyComposerRequest[]
    )[1]!;
    expect(currentInput).toMatchObject({
      actorProfileId: alternateComposerProfile.id,
      bodyText: '새 Parent의 답글',
      replyParentId: 'post-parent-b',
    });
    expect(currentInput).not.toHaveProperty('requestId');

    await waitFor(() =>
      expect(canvas.getByTestId('reply-context-accepted-count')).toHaveTextContent('1'),
    );
    currentBody = await canvas.findByRole('textbox', { name: '답글 본문' });
    await waitFor(() =>
      expect(canvas.getByTestId('reply-context-first-committed-body')).toHaveTextContent('""'),
    );
    expect(currentBody).toHaveValue('');
    await userEvent.type(currentBody, '새 Parent의 답글');
    expect(currentBody).toHaveValue('새 Parent의 답글');
  },
  render: () => <ReplyComposerContextIsolationStory />,
};

export const ComposerReplyEnvironmentIsolation: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const oldBody = await screen.findByRole('textbox', { name: '답글 본문' });

    await userEvent.type(oldBody, '이전 Environment의 늦은 답글');
    await userEvent.click(screen.getByRole('button', { name: '답글 게시' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Relay Environment 교체' }));

    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(canvas.getByTestId('reply-environment-close-log')).toHaveTextContent('0');
    const currentBody = await screen.findByRole('textbox', { name: '답글 본문' });
    await waitFor(() =>
      expect(canvas.getByTestId('reply-environment-first-committed-state')).toHaveTextContent(
        JSON.stringify({ body: '@kosmo ', closeDisabled: false }),
      ),
    );
    expect(currentBody).toHaveValue('@kosmo ');
    await userEvent.type(currentBody, '새 Environment의 답글');
    expect(currentBody).toHaveValue('@kosmo 새 Environment의 답글');
    expect(canvas.getByTestId('reply-environment-close-log')).toHaveTextContent('0');
  },
  render: () => <ReplyComposerEnvironmentIsolationStory />,
};

export const ComposerReplyEnvironmentMediaIsolation: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    let finishUpload!: (response: Response) => void;
    const { originalFetch } = installImageUploadFetch(
      () =>
        new Promise<Response>((resolve) => {
          finishUpload = resolve;
        }),
    );
    setNextImagePickerResult({
      assets: [createComposerPickerAsset('reply-image-environment.svg')],
      canceled: false,
    });

    try {
      await userEvent.click(screen.getByRole('button', { name: '이미지 추가, 4개 더 선택 가능' }));
      await waitFor(() => {
        expect(screen.getByLabelText('첨부 이미지 1, 업로드 중')).toBeVisible();
      });

      await userEvent.click(canvas.getByRole('button', { name: 'Relay Environment 교체' }));
      await waitFor(() =>
        expect(canvas.getByTestId('reply-environment-first-committed-state')).toHaveTextContent(
          JSON.stringify({ body: '@kosmo ', closeDisabled: false }),
        ),
      );
      expect(screen.queryByLabelText('첨부 이미지 1, 업로드 중')).toBeNull();
      expect(screen.getByRole('button', { name: '이미지 추가, 4개 더 선택 가능' })).toBeVisible();

      finishUpload(new Response(null, { status: 200 }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(screen.queryByLabelText('첨부 이미지 1, 업로드 완료')).toBeNull();
      expect(screen.getByRole('button', { name: '답글 게시' })).toBeEnabled();
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
  render: () => <ReplyComposerEnvironmentIsolationStory />,
};

export const ReplyModalMediaUploadDirtyClose: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  parameters: {
    relay: {
      operationResponses: {
        PostComposerCompleteMediaUploadMutation: {
          data: {
            completeMediaUpload: {
              media: { id: 'media-reply-dirty-close', state: 'READY' },
            },
          },
        },
        PostComposerIssueMediaUploadUrlMutation: {
          data: {
            issueMediaUploadUrl: {
              media: { id: 'media-reply-dirty-close' },
              uploadUrl: 'https://upload.example/reply-dirty-close',
            },
          },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    let finishUpload!: (response: Response) => void;
    const { originalFetch } = installImageUploadFetch(
      () =>
        new Promise<Response>((resolve) => {
          finishUpload = resolve;
        }),
    );
    setNextImagePickerResult({
      assets: [createComposerPickerAsset('reply-image-dirty-close.svg')],
      canceled: false,
    });

    try {
      const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
      await userEvent.click(
        within(dialog).getByRole('button', { name: '이미지 추가, 4개 더 선택 가능' }),
      );
      await waitFor(() => {
        expect(within(dialog).getByLabelText('첨부 이미지 1, 업로드 중')).toBeVisible();
      });
      expect(within(dialog).getByRole('button', { name: '답글 게시' })).toBeDisabled();

      await userEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
      const confirm = await screen.findByRole('alertdialog', {
        name: '답글 작성을 취소할까요?',
      });
      await userEvent.click(within(confirm).getByRole('button', { name: '작성 취소' }));
      expect(canvas.getByTestId('reply-modal-open-state')).toHaveTextContent('closed');

      finishUpload(new Response(null, { status: 200 }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(canvas.getByTestId('reply-modal-open-state')).toHaveTextContent('closed');
      expect(screen.queryByRole('dialog', { name: '답글 쓰기' })).toBeNull();
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
  render: () => <ReplyModalPresentationStory />,
};

export const ReplyModalComposerMediaEditorGeometry: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMediaEditor768' } },
  parameters: {
    relay: {
      operationResponses: {
        PostComposerCompleteMediaUploadMutation: {
          data: {
            completeMediaUpload: {
              media: { id: 'media-reply-editor-geometry', state: 'READY' },
            },
          },
        },
        PostComposerIssueMediaUploadUrlMutation: {
          data: {
            issueMediaUploadUrl: {
              media: { id: 'media-reply-editor-geometry' },
              uploadUrl: 'https://upload.example/reply-editor-geometry',
            },
          },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const storyWindow = canvasElement.ownerDocument.defaultView;
    const visualViewport = storyWindow?.visualViewport;
    if (!storyWindow || !visualViewport) {
      throw new Error('Reply media editor story requires visualViewport.');
    }
    const originalHeightDescriptor = Object.getOwnPropertyDescriptor(visualViewport, 'height');
    const { originalFetch } = installImageUploadFetch(
      async () => new Response(null, { status: 200 }),
    );
    setNextImagePickerResult({
      assets: [createComposerPickerAsset('reply-editor-geometry.svg')],
      canceled: false,
    });

    try {
      const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
      const surface = within(dialog).getByTestId('reply-composer-dialog-surface');
      const body = within(dialog).getByRole('textbox', { name: '답글 본문' });

      Object.defineProperty(visualViewport, 'height', { configurable: true, value: 844 });
      visualViewport.dispatchEvent(new storyWindow.Event('resize'));
      await waitFor(() => expect(surface.getBoundingClientRect().top).toBeCloseTo(48, 0));
      await userEvent.click(body);
      await userEvent.paste(
        Array.from({ length: 40 }, (_, index) => `긴 답글 줄 ${index + 1}`).join('\n'),
      );
      await waitFor(() => {
        const bounds = surface.getBoundingClientRect();
        expect(bounds.top).toBeCloseTo(48, 0);
        expect(bounds.height).toBeCloseTo(748, 0);
      });
      expect(surface.getBoundingClientRect().width).toBe(600);
      await userEvent.click(
        within(dialog).getByRole('button', { name: '이미지 추가, 4개 더 선택 가능' }),
      );
      await expect(
        within(dialog).findByLabelText('첨부 이미지 1, 업로드 완료'),
      ).resolves.toBeVisible();

      await userEvent.click(within(dialog).getByRole('button', { name: '첨부 이미지 1 편집' }));
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      await waitFor(() => {
        expect(surface.getBoundingClientRect().width).toBe(720);
        expect(surface.getBoundingClientRect().height).toBe(678);
      });
      expect(surface.getBoundingClientRect().top).toBeCloseTo(48, 0);
      const complete = within(dialog).getByRole('button', { name: '완료' });
      expect(complete.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        surface.getBoundingClientRect().bottom,
      );

      Object.defineProperty(visualViewport, 'height', { configurable: true, value: 640 });
      visualViewport.dispatchEvent(new storyWindow.Event('resize'));
      await waitFor(() => {
        const bounds = surface.getBoundingClientRect();
        expect(bounds.top).toBeCloseTo(48, 0);
        expect(bounds.height).toBeCloseTo(544, 0);
      });
      expect(complete).toBeVisible();
      expect(complete.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        surface.getBoundingClientRect().bottom,
      );

      Object.defineProperty(visualViewport, 'height', { configurable: true, value: 844 });
      visualViewport.dispatchEvent(new storyWindow.Event('resize'));
      await waitFor(() => expect(surface.getBoundingClientRect().height).toBe(678));
      await userEvent.click(within(dialog).getByRole('button', { name: '미디어 편집에서 뒤로' }));
      await waitFor(() => expect(surface.getBoundingClientRect().width).toBe(600));

      await userEvent.click(within(dialog).getByRole('button', { name: '첨부 이미지 1 편집' }));
      await waitFor(() => expect(surface.getBoundingClientRect().width).toBe(720));
      await userEvent.click(within(dialog).getByRole('button', { name: '완료' }));
      await waitFor(() => expect(surface.getBoundingClientRect().width).toBe(600));
    } finally {
      if (originalHeightDescriptor) {
        Object.defineProperty(visualViewport, 'height', originalHeightDescriptor);
      } else {
        Reflect.deleteProperty(visualViewport, 'height');
      }
      visualViewport.dispatchEvent(new storyWindow.Event('resize'));
      globalThis.fetch = originalFetch;
      resetImagePickerMock();
    }
  },
  render: () => <ReplyModalPresentationStory />,
};

export const ReplyModalPresentation: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });

    expect(within(dialog).getByRole('heading', { name: '글쓰기' })).toBeVisible();
    const close = within(dialog).getByRole('button', { name: '닫기' });
    expect(close).toBeVisible();
    expect(close.getBoundingClientRect().width).toBe(36);
    expect(close.getBoundingClientRect().height).toBe(36);
    expect(within(dialog).getByText('짧은 본문 한 줄.')).toBeVisible();
    const initialBody = within(dialog).getByRole('textbox', { name: '답글 본문' });
    expect(initialBody).toBeVisible();
    expect(initialBody).toHaveAccessibleDescription('남은 글자 수 494자');
    expect(initialBody).toHaveValue('@kosmo ');
    expect(within(dialog).getByRole('button', { name: '공개 범위: 조용한 공개' })).toBeVisible();
    expect(within(dialog).getByText('494')).toBeVisible();
    const submit = within(dialog).getByRole('button', { name: '답글 게시' });
    expect(submit).toBeEnabled();
    expect(within(dialog).queryByRole('toolbar', { name: '액션 바' })).toBeNull();
    const composerScroll = within(dialog).getByTestId('post-composer-scroll');
    const replyParent = within(dialog).getByTestId('reply-parent');
    expect(within(dialog).getAllByTestId('post-composer-scroll')).toHaveLength(1);
    expect(composerScroll).toContainElement(replyParent);
    expect(composerScroll).toContainElement(initialBody);
    expect(composerScroll).not.toContainElement(within(dialog).getByTestId('post-composer-footer'));
    expect(getComputedStyle(replyParent).borderBottomWidth).toBe('0px');
    const connector = within(dialog).getByTestId('reply-parent-thread-connector');
    const [parentAvatar, composerAvatar] = within(dialog).getAllByLabelText(/프로필 이미지$/);
    const connectorBounds = connector.getBoundingClientRect();
    const parentAvatarBounds = parentAvatar!.getBoundingClientRect();
    const composerAvatarBounds = composerAvatar!.getBoundingClientRect();
    expect(getComputedStyle(connector).width).toBe('2px');
    expect(
      Math.abs(
        connectorBounds.left +
          connectorBounds.width / 2 -
          (parentAvatarBounds.left + parentAvatarBounds.width / 2),
      ),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(
        connectorBounds.left +
          connectorBounds.width / 2 -
          (composerAvatarBounds.left + composerAvatarBounds.width / 2),
      ),
    ).toBeLessThanOrEqual(1);
    expect(connectorBounds.top - parentAvatarBounds.bottom).toBeCloseTo(4, 0);
    expect(composerAvatarBounds.top - connectorBounds.bottom).toBeCloseTo(4, 0);
    expect(connectorBounds.height).toBeGreaterThan(0);
    const editor = within(dialog).getByTestId('post-composer-editor');
    expect(Number(getComputedStyle(replyParent).zIndex)).toBeGreaterThan(
      Number(getComputedStyle(editor).zIndex),
    );
    const modalSurface = within(dialog).getByTestId('reply-composer-dialog-surface');
    expect(modalSurface.getBoundingClientRect().width).toBe(600);
    const initialModalHeight = modalSurface.getBoundingClientRect().height;
    expect(initialModalHeight).toBeLessThan(720);
    expect(initialModalHeight).toBeLessThanOrEqual(window.innerHeight * 0.85 + 1);

    const visibilityButton = within(dialog).getByRole('button', { name: '공개 범위: 조용한 공개' });
    expect(composerScroll).not.toContainElement(visibilityButton);
    await userEvent.click(visibilityButton);
    const visibilityMenu = await within(dialog).findByRole('listbox', { name: '공개 범위 선택' });
    expect(visibilityMenu).toBeVisible();
    const visibilityButtonBounds = visibilityButton.getBoundingClientRect();
    const visibilityMenuBounds = visibilityMenu.parentElement!.getBoundingClientRect();
    expect(visibilityMenuBounds.bottom).toBeLessThanOrEqual(visibilityButtonBounds.top);
    expect(visibilityMenuBounds.top).toBeGreaterThanOrEqual(
      modalSurface.getBoundingClientRect().top,
    );
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(within(dialog).queryByRole('listbox', { name: '공개 범위 선택' })).toBeNull();
    });
    expect(dialog).toBeVisible();
    expect(screen.queryByRole('alertdialog', { name: '답글 작성을 취소할까요?' })).toBeNull();
    expect(visibilityButton).toHaveFocus();

    await userEvent.click(visibilityButton);
    await userEvent.click(
      within(await within(dialog).findByRole('listbox', { name: '공개 범위 선택' })).getByRole(
        'option',
        { name: /^공개/ },
      ),
    );
    expect(within(dialog).getByRole('button', { name: '공개 범위: 공개' })).toBeVisible();

    await userEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    const initialDiscardConfirm = await screen.findByRole('alertdialog', {
      name: '답글 작성을 취소할까요?',
    });
    await userEvent.click(within(initialDiscardConfirm).getByRole('button', { name: '작성 취소' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '답글 쓰기' })).toBeNull());
    expect(canvas.getByTestId('reply-modal-open-state')).toHaveTextContent('closed');

    const reopen = canvas.getByRole('button', { name: 'Reply modal 다시 열기' });
    await userEvent.click(reopen);
    const reopenedDialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    const body = within(reopenedDialog).getByRole('textbox', { name: '답글 본문' });
    await userEvent.type(body, '작성 중인 답글');
    await userEvent.click(within(reopenedDialog).getByRole('button', { name: '닫기' }));

    const confirm = await screen.findByRole('alertdialog', {
      name: '답글 작성을 취소할까요?',
    });
    expect(body).toHaveValue('@kosmo 작성 중인 답글');
    const continueButton = within(confirm).getByRole('button', { name: '계속 작성' });
    const discardButton = within(confirm).getByRole('button', { name: '작성 취소' });
    await waitFor(() => expect(continueButton).toHaveFocus());
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    expect(discardButton).toHaveFocus();
    await userEvent.keyboard('{Tab}');
    expect(continueButton).toHaveFocus();
    await userEvent.click(continueButton);
    expect(screen.queryByRole('alertdialog', { name: '답글 작성을 취소할까요?' })).toBeNull();
    expect(body).toHaveValue('@kosmo 작성 중인 답글');
    await waitFor(() => expect(body).toHaveFocus());

    const reopenedSurface = within(reopenedDialog).getByTestId('reply-composer-dialog-surface');
    const reopenedTitle = within(reopenedDialog).getByRole('heading', { name: '글쓰기' });
    const titleTop = reopenedTitle.getBoundingClientRect().top;
    const shortContentTop = reopenedSurface.getBoundingClientRect().top;
    expect(shortContentTop).toBeCloseTo(48, 0);
    await userEvent.paste('\n긴 본문'.repeat(40));
    await waitFor(() =>
      expect(
        within(reopenedDialog).getByTestId('post-composer-scroll').scrollHeight,
      ).toBeGreaterThan(within(reopenedDialog).getByTestId('post-composer-scroll').clientHeight),
    );
    reopenedSurface.scrollTop = 70;
    expect(reopenedSurface.getBoundingClientRect().top).toBeCloseTo(shortContentTop, 0);
    expect(reopenedSurface.scrollTop).toBe(0);
    expect(reopenedTitle.getBoundingClientRect().top).toBe(titleTop);

    await userEvent.click(within(reopenedDialog).getByRole('button', { name: '닫기' }));
    await userEvent.click(
      within(await screen.findByRole('alertdialog', { name: '답글 작성을 취소할까요?' })).getByRole(
        'button',
        { name: '작성 취소' },
      ),
    );
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '답글 쓰기' })).toBeNull());
    expect(reopen).toHaveFocus();
  },
  render: () => <ReplyModalPresentationStory />,
};

export const ReplyModalResponsiveFocusLifecycle: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  play: async ({ canvasElement }) => {
    const storyWindow = canvasElement.ownerDocument.defaultView;
    if (!storyWindow) {
      throw new Error('Reply modal responsive story requires a browser window.');
    }

    const visualViewport = storyWindow.visualViewport;
    if (!visualViewport) {
      throw new Error('Reply modal responsive story requires visualViewport.');
    }
    const originalWidthDescriptor = Object.getOwnPropertyDescriptor(visualViewport, 'width');
    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    const body = within(dialog).getByRole('textbox', { name: '답글 본문' });
    await waitFor(() => expect(body).toHaveFocus());

    try {
      Object.defineProperty(visualViewport, 'width', { configurable: true, value: 767 });
      visualViewport.dispatchEvent(new Event('resize'));
      await waitFor(() =>
        expect(
          getComputedStyle(
            within(screen.getByRole('dialog', { name: '답글 쓰기' })).getByTestId(
              'reply-composer-dialog-surface',
            ),
          ).borderRadius,
        ).toBe('0px'),
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(
        within(screen.getByRole('dialog', { name: '답글 쓰기' })).getByRole('textbox', {
          name: '답글 본문',
        }),
      ).toHaveFocus();
    } finally {
      if (originalWidthDescriptor) {
        Object.defineProperty(visualViewport, 'width', originalWidthDescriptor);
      } else {
        Reflect.deleteProperty(visualViewport, 'width');
      }
      visualViewport.dispatchEvent(new Event('resize'));
    }
  },
  render: () => <ReplyModalPresentationStory />,
};

export const ReplyFullscreenVisibleViewport: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  play: async ({ canvasElement }) => {
    const storyWindow = canvasElement.ownerDocument.defaultView;
    if (!storyWindow) {
      throw new Error('Reply fullscreen viewport story requires a browser window.');
    }
    const visualViewport = storyWindow.visualViewport;
    if (!visualViewport) {
      throw new Error('Reply fullscreen viewport story requires visualViewport.');
    }
    const originalHeightDescriptor = Object.getOwnPropertyDescriptor(visualViewport, 'height');
    const originalOffsetTopDescriptor = Object.getOwnPropertyDescriptor(
      visualViewport,
      'offsetTop',
    );
    const originalHeight = visualViewport.height;
    const originalOffsetTop = visualViewport.offsetTop;
    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    const body = within(dialog).getByRole('textbox', { name: '답글 본문' }) as HTMLTextAreaElement;
    const backdrop = screen.getByTestId('reply-composer-backdrop');
    const surface = within(dialog).getByTestId('reply-composer-dialog-surface');
    const footer = within(dialog).getByTestId('mobile-composer-footer');

    try {
      await waitFor(() => expect(body).toHaveFocus());
      Object.defineProperty(visualViewport, 'height', { configurable: true, value: 360 });
      visualViewport.dispatchEvent(new storyWindow.Event('resize'));
      await waitFor(() => {
        const bounds = backdrop.getBoundingClientRect();
        expect(bounds.top).toBeCloseTo(originalOffsetTop, 0);
        expect(bounds.height).toBeCloseTo(360, 0);
      });
      expect(surface.getBoundingClientRect().top).toBeCloseTo(originalOffsetTop, 0);
      expect(surface.getBoundingClientRect().height).toBeCloseTo(360, 0);
      expect(footer.getBoundingClientRect().bottom).toBeLessThanOrEqual(originalOffsetTop + 361);

      Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, value: 40 });
      visualViewport.dispatchEvent(new storyWindow.Event('scroll'));
      await waitFor(() => expect(backdrop.getBoundingClientRect().top).toBeCloseTo(40, 0));
      expect(backdrop.getBoundingClientRect().height).toBeCloseTo(360, 0);
      expect(surface.getBoundingClientRect().top).toBeCloseTo(40, 0);
      expect(surface.getBoundingClientRect().height).toBeCloseTo(360, 0);
      expect(footer.getBoundingClientRect().bottom).toBeLessThanOrEqual(401);

      // Synthetic input does not trigger native caret scrolling; real keyboard QA covers that behavior.
      await userEvent.clear(body);
      for (let line = 1; line <= 16; line += 1) {
        await userEvent.type(body, `작성 줄 ${line}`);
        await userEvent.keyboard('{Enter}');
      }
      await userEvent.type(body, 'caret 끝');
      expect(body.selectionStart).toBe(body.value.length);
      await waitFor(() => {
        expect(backdrop.getBoundingClientRect().top).toBeCloseTo(40, 0);
        expect(backdrop.getBoundingClientRect().height).toBeCloseTo(360, 0);
        expect(surface.getBoundingClientRect().top).toBeCloseTo(40, 0);
        expect(surface.getBoundingClientRect().height).toBeCloseTo(360, 0);
        expect(footer.getBoundingClientRect().bottom).toBeLessThanOrEqual(401);
      });

      Object.defineProperty(visualViewport, 'height', {
        configurable: true,
        value: originalHeight,
      });
      Object.defineProperty(visualViewport, 'offsetTop', {
        configurable: true,
        value: originalOffsetTop,
      });
      visualViewport.dispatchEvent(new storyWindow.Event('resize'));
      await waitFor(() => {
        const bounds = backdrop.getBoundingClientRect();
        expect(bounds.top).toBeCloseTo(originalOffsetTop, 0);
        expect(bounds.height).toBeCloseTo(originalHeight, 0);
      });
      expect(surface.getBoundingClientRect().top).toBeCloseTo(originalOffsetTop, 0);
      expect(surface.getBoundingClientRect().height).toBeCloseTo(originalHeight, 0);
      expect(footer.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        originalOffsetTop + originalHeight + 1,
      );
    } finally {
      if (originalHeightDescriptor) {
        Object.defineProperty(visualViewport, 'height', originalHeightDescriptor);
      } else {
        Reflect.deleteProperty(visualViewport, 'height');
      }
      if (originalOffsetTopDescriptor) {
        Object.defineProperty(visualViewport, 'offsetTop', originalOffsetTopDescriptor);
      } else {
        Reflect.deleteProperty(visualViewport, 'offsetTop');
      }
      visualViewport.dispatchEvent(new storyWindow.Event('resize'));
    }
  },
  render: () => <ReplyModalPresentationStory />,
};

export const ReplyModalBackdropDismissInteraction: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    const body = within(dialog).getByRole('textbox', { name: '답글 본문' });
    await waitFor(() => expect(body).toHaveFocus());
    await userEvent.type(body, '배경을 눌러도 유지할 답글');

    await userEvent.click(screen.getByTestId('reply-composer-backdrop'));
    const confirm = await screen.findByRole('alertdialog', {
      name: '답글 작성을 취소할까요?',
    });
    expect(body).toHaveValue('@kosmo 배경을 눌러도 유지할 답글');

    await userEvent.click(within(confirm).getByRole('button', { name: '계속 작성' }));
    await waitFor(() => expect(body).toHaveFocus());
    expect(body).toHaveValue('@kosmo 배경을 눌러도 유지할 답글');
  },
  render: () => <ReplyModalPresentationStory />,
};

// Direct native keyboard QA opens this fixture without running the simulated viewport interaction above.
export const ReplyFullscreenKeyboardFixture: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  render: () => <ReplyModalPresentationStory />,
};

export const ReplyListSurfaceIntegration: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const replyButtons = canvas.getAllByRole('button', { name: '답글' });

    expect(replyButtons[0]).toBeEnabled();
    expect(replyButtons.some((button) => button.hasAttribute('disabled'))).toBe(true);
    await userEvent.click(replyButtons[0]!);

    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    expect(within(dialog).getByText('짧은 본문 한 줄.')).toBeVisible();
    expect(replyButtons[0]).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    const confirm = await screen.findByRole('alertdialog', {
      name: '답글 작성을 취소할까요?',
    });
    await userEvent.click(within(confirm).getByRole('button', { name: '작성 취소' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '답글 쓰기' })).toBeNull());
    expect(replyButtons[0]).toHaveFocus();
    expect(replyButtons[0]).toHaveAttribute('aria-expanded', 'false');
  },
  render: () => <ReplyListSurfaceStory />,
};

export const QuoteModalFailureLifecycle: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  parameters: {
    relay: {
      operationResponses: {
        PostComposerCreatePostMutation: {
          data: { createPost: null },
          errors: [{ message: '인용 본문을 확인해 주세요.', extensions: { code: 'VALIDATION' } }],
        },
      },
      mutationRequestObserver: quoteMutationRequestObserver,
    },
  },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: '인용 게시글 쓰기' });
    const source = within(dialog).getByTestId('source-post-preview');
    const body = within(dialog).getByRole('textbox', { name: '인용 게시글 본문' });
    const editor = within(dialog).getByTestId('post-composer-editor');
    const footer = within(dialog).getByTestId('post-composer-footer');
    expect(body.compareDocumentPosition(source) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(getComputedStyle(footer).borderBottomLeftRadius).toBe(
      getComputedStyle(editor).borderBottomLeftRadius,
    );
    expect(getComputedStyle(footer).borderBottomRightRadius).toBe(
      getComputedStyle(editor).borderBottomRightRadius,
    );
    const initialBodyBounds = body.getBoundingClientRect();
    const initialSourceTop = source.getBoundingClientRect().top;
    expect(initialBodyBounds.height).toBeLessThanOrEqual(60);
    expect(initialSourceTop - initialBodyBounds.bottom).toBeLessThanOrEqual(16);
    const quoteSurface = within(dialog).getByTestId('quote-composer-dialog-surface');
    const visibilityButtons = within(dialog).getAllByRole('button', {
      name: '공개 범위: 조용한 공개',
    });
    expect(visibilityButtons).toHaveLength(1);
    const visibilityButton = visibilityButtons[0]!;
    const quoteSubmit = within(dialog).getByRole('button', { name: '인용 게시' });
    const quoteSurfaceBounds = quoteSurface.getBoundingClientRect();
    expect(quoteSubmit.getBoundingClientRect().right).toBeGreaterThan(
      quoteSurfaceBounds.left + quoteSurfaceBounds.width / 2,
    );
    await userEvent.click(visibilityButton);
    let visibilityMenu = await within(dialog).findByRole('listbox', {
      name: '공개 범위 선택',
    });
    const visibilityMenuBounds = visibilityMenu.parentElement!.getBoundingClientRect();
    const visibilityButtonBounds = visibilityButton.getBoundingClientRect();
    expect(visibilityMenuBounds.bottom).toBeLessThanOrEqual(visibilityButtonBounds.top);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(within(dialog).queryByRole('listbox', { name: '공개 범위 선택' })).toBeNull();
    });
    expect(visibilityButton).toHaveFocus();
    await userEvent.click(visibilityButton);
    visibilityMenu = await within(dialog).findByRole('listbox', { name: '공개 범위 선택' });
    await userEvent.click(within(visibilityMenu).getByRole('option', { name: /^공개/ }));
    expect(within(dialog).getByRole('button', { name: '공개 범위: 공개' })).toBeVisible();

    await userEvent.click(within(dialog).getByRole('button', { name: '공개 범위: 공개' }));
    visibilityMenu = await within(dialog).findByRole('listbox', { name: '공개 범위 선택' });
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{Enter}');
    const followersVisibilityButton = within(dialog).getByRole('button', {
      name: '공개 범위: 팔로워만',
    });
    await waitFor(() => expect(followersVisibilityButton).toHaveFocus());
    expect(followersVisibilityButton).toBeVisible();

    await userEvent.click(followersVisibilityButton);
    await within(dialog).findByRole('listbox', { name: '공개 범위 선택' });
    await userEvent.click(source);
    await waitFor(() => {
      expect(within(dialog).queryByRole('listbox', { name: '공개 범위 선택' })).toBeNull();
    });
    expect(followersVisibilityButton).toHaveAttribute('aria-expanded', 'false');
    await userEvent.type(body, '실패 뒤 유지할 인용{Enter}둘째 줄{Enter}셋째 줄');
    await waitFor(() =>
      expect(source.getBoundingClientRect().top).toBeGreaterThan(initialSourceTop),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: '인용 게시' }));

    await expect(within(dialog).findByRole('alert')).resolves.toHaveTextContent(
      '게시 요청을 접수하지 못했어요. 내용을 확인하고 다시 시도해 주세요.',
    );
    expect(quoteMutationRequestObserver).toHaveBeenCalledTimes(1);
    expect(quoteMutationRequestObserver).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.objectContaining({
        input: expect.objectContaining({
          repostSourceId: shortPost.id,
          visibility: 'FOLLOWERS',
          admissionId: expect.stringMatching(/^\d+:[0-9a-f-]{36}$/),
        }),
      }),
    );
    const firstAdmissionId = (
      quoteMutationRequestObserver.mock.calls[0]?.[1] as
        | { input?: { admissionId?: string } }
        | undefined
    )?.input?.admissionId;
    expect(firstAdmissionId).toMatch(/^\d+:[0-9a-f-]{36}$/);
    expect(body).toHaveValue('실패 뒤 유지할 인용\n둘째 줄\n셋째 줄');
    expect(source).toBeVisible();
    expect(within(source).getByText('짧은 본문 한 줄.')).toBeVisible();
    const retry = within(dialog).getByRole('button', { name: '인용 게시' });
    expect(retry).toBeEnabled();
    await userEvent.click(retry);
    await waitFor(() => expect(quoteMutationRequestObserver).toHaveBeenCalledTimes(2));
    expect(quoteMutationRequestObserver).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      expect.objectContaining({
        input: expect.objectContaining({
          repostSourceId: shortPost.id,
          visibility: 'FOLLOWERS',
          admissionId: firstAdmissionId,
        }),
      }),
    );
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      '게시 요청을 접수하지 못했어요. 내용을 확인하고 다시 시도해 주세요.',
    );
    expect(body).toHaveValue('실패 뒤 유지할 인용\n둘째 줄\n셋째 줄');
    expect(within(dialog).getByRole('button', { name: '공개 범위: 팔로워만' })).toBeVisible();
    expect(source).toBeVisible();
  },
  render: () => <ReplyModalPresentationStory mode="quote" />,
};

export const QuoteModalOverflowScrollContract: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: '인용 게시글 쓰기' });
    const body = within(dialog).getByRole('textbox', { name: '인용 게시글 본문' });
    const surface = within(dialog).getByTestId('quote-composer-dialog-surface');
    const scroll = within(dialog).getByTestId('post-composer-scroll');
    const footer = within(dialog).getByTestId('post-composer-footer');
    const initialModalTop = surface.getBoundingClientRect().top;
    expect(initialModalTop).toBeCloseTo(48, 0);

    await userEvent.type(body, '\n긴 본문'.repeat(40));
    await waitFor(() => expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight));
    expect(surface.getBoundingClientRect().top).toBeCloseTo(initialModalTop, 0);
    expect(surface.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(window.innerHeight - 64);
    expect(surface.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight - 48);
    expect(footer.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      surface.getBoundingClientRect().bottom,
    );
    scroll.scrollTop = scroll.scrollHeight;
    expect(scroll.scrollTop).toBeGreaterThan(0);
  },
  render: () => <ReplyModalPresentationStory mode="quote" />,
};

export const QuoteModalNullFailureLifecycle: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  parameters: {
    relay: {
      operationResponses: {
        PostComposerCreatePostMutation: {
          data: { createPost: null },
          errors: [{ message: '인용 본문 형식이 올바르지 않습니다.' }],
        },
      },
      mutationRequestObserver: quoteMutationRequestObserver,
    },
  },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: '인용 게시글 쓰기' });
    const source = within(dialog).getByTestId('source-post-preview');
    const body = within(dialog).getByRole('textbox', { name: '인용 게시글 본문' });
    await userEvent.type(body, 'null 응답 뒤 유지할 인용');
    await userEvent.click(within(dialog).getByRole('button', { name: '인용 게시' }));

    await expect(screen.findByRole('alert')).resolves.toHaveTextContent(
      '인용 게시 결과를 확인하지 못했습니다. 같은 내용으로 다시 시도해 주세요.',
    );
    expect(quoteMutationRequestObserver).toHaveBeenCalledTimes(1);
    expect(body).toHaveValue('null 응답 뒤 유지할 인용');
    const originalInput = quoteMutationRequestObserver.mock.calls[0]?.[1]
      .input as PostComposerCreatePostInput &
      Readonly<{ repostSourceId: string; visibility: string }>;
    expect(originalInput).toMatchObject({
      actorProfileId: composerProfile.id,
      bodyText: 'null 응답 뒤 유지할 인용',
      media: [],
      repostSourceId: shortPost.id,
      sensitiveMedia: false,
      visibility: 'UNLISTED',
    });
    expect(originalInput).not.toHaveProperty('requestId');
    expect(originalInput).not.toHaveProperty('replyParentId');
    expect(trackAnalytics).not.toHaveBeenCalled();
    expect(source).toBeVisible();
    expect(within(source).getByText('짧은 본문 한 줄.')).toBeVisible();
    const retry = within(dialog).getByRole('button', { name: '인용 게시' });
    expect(retry).toBeEnabled();
    await userEvent.click(retry);
    await waitFor(() => expect(quoteMutationRequestObserver).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('alert')).toHaveTextContent(
      '인용 게시 결과를 확인하지 못했습니다. 같은 내용으로 다시 시도해 주세요.',
    );
    expect(body).toHaveValue('null 응답 뒤 유지할 인용');
    expect(source).toBeVisible();
  },
  render: () => <ReplyModalPresentationStory mode="quote" />,
};

export const ReplyModalPendingLifecycle: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  parameters: {
    relay: {
      mutationLoading: true,
      operationResponses: { PostComposerCreatePostMutation: () => undefined },
    },
  },
  play: async ({ canvasElement }) => {
    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    const body = within(dialog).getByRole('textbox', { name: '답글 본문' });
    await userEvent.type(body, '제출 중인 답글');
    await userEvent.click(within(dialog).getByRole('button', { name: '답글 게시' }));

    expect(within(dialog).getByRole('button', { name: '게시 중' })).toBeDisabled();
    expect(within(dialog).getByLabelText('게시 중 처리 중')).toBeVisible();
    expect(body).toHaveAttribute('readonly');
    expect(within(dialog).getByRole('button', { name: '공개 범위: 조용한 공개' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: '닫기' })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: '답글 쓰기' })).toBeVisible();
    expect(screen.queryByRole('alertdialog', { name: '답글 작성을 취소할까요?' })).toBeNull();
    expect(canvasElement.ownerDocument.body.style.overflow).toBe('hidden');
  },
  render: () => <ReplyModalPresentationStory />,
};

export const ReplyDetailModalPendingLifecycle: Story = {
  parameters: {
    relay: {
      mutationLoading: true,
      operationResponses: {
        PostComposerCreatePostMutation: () => undefined,
        PostDetailThreadIdentityStoryQuery: {
          data: {
            node: {
              ...routeCurrentPostWithoutReactions,
              replyAncestors: [routeVisibleParentPost],
              replyDescendants: {
                edges: [{ cursor: routeChildPost.id, node: routeChildPost }],
                pageInfo: { endCursor: null, hasNextPage: false },
              },
            },
          },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const replyButtons = canvas.getAllByRole('button', { name: '답글' });
    await userEvent.click(replyButtons[0]!);
    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    const body = within(dialog).getByRole('textbox', { name: '답글 본문' });
    await userEvent.type(body, '제출 중인 상세 답글');
    await userEvent.click(within(dialog).getByRole('button', { name: '답글 게시' }));

    expect(within(dialog).getByRole('button', { name: '게시 중' })).toBeDisabled();
    expect(within(dialog).getByLabelText('게시 중 처리 중')).toBeVisible();
    await userEvent.click(replyButtons[1]!);
    expect(within(dialog).getByRole('textbox', { name: '답글 본문' })).toBe(body);
    expect(body).toHaveValue('@kosmo 제출 중인 상세 답글');
    expect(
      replyButtons.filter((button) => button.getAttribute('aria-expanded') === 'true'),
    ).toEqual([replyButtons[0]]);

    await userEvent.click(replyButtons[0]!);
    expect(screen.getByRole('dialog', { name: '답글 쓰기' })).toBeVisible();
    expect(within(dialog).getByRole('textbox', { name: '답글 본문' })).toBe(body);
    expect(screen.queryByRole('alertdialog', { name: '답글 작성을 취소할까요?' })).toBeNull();
  },
  render: () => <PostDetailThreadReplyOwnerStory />,
};

export const ReplyModalFailureLifecycle: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  parameters: {
    relay: {
      operationResponses: {
        PostComposerCreatePostMutation: {
          data: { createPost: null },
          errors: [{ message: '답글 본문을 확인해 주세요.', extensions: { code: 'VALIDATION' } }],
        },
      },
    },
  },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    const body = within(dialog).getByRole('textbox', { name: '답글 본문' });
    await userEvent.type(body, '실패 뒤 유지할 답글');
    await userEvent.click(within(dialog).getByRole('button', { name: '답글 게시' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '게시 요청을 접수하지 못했어요. 내용을 확인하고 다시 시도해 주세요.',
    );
    expect(within(dialog).getByText('짧은 본문 한 줄.')).toBeVisible();
    expect(body).toHaveValue('@kosmo 실패 뒤 유지할 답글');
    expect(within(dialog).getByRole('button', { name: '답글 게시' })).toBeEnabled();
  },
  render: () => <ReplyModalPresentationStory />,
};

export const ReplyListSurfaceSuccessLifecycle: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  parameters: { relay: { mutationRequestObserver: postComposerMutationRequestObserver } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getAllByRole('button', { name: '답글' })[0]!;
    await userEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: '답글 본문' }),
      '목록에서 작성한 답글',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: '답글 게시' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '답글 쓰기' })).toBeNull());
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    const success = await screen.findByRole('alert');
    expect(success).toHaveTextContent('게시 요청을 접수했어요');
    expect(within(success).queryByRole('button', { name: '보기' })).not.toBeInTheDocument();
    expect(canvas.queryByText('목록에서 작성한 답글')).not.toBeInTheDocument();
    expect(canvas.getByTestId('reply-success-pathname')).toHaveTextContent('/@kosmo/post-1');
    expect(postComposerMutationRequestObserver).toHaveBeenCalledOnce();
    const submittedInput = postComposerMutationRequestObserver.mock.calls[0]?.[1]
      .input as PostComposerCreatePostInput &
      Readonly<{ replyParentId: string; visibility: string }>;
    expect(submittedInput).toMatchObject({
      actorProfileId: composerProfile.id,
      bodyText: '@kosmo 목록에서 작성한 답글',
      media: [],
      replyParentId: shortPost.id,
      sensitiveMedia: false,
      visibility: 'UNLISTED',
    });
    expect(submittedInput).not.toHaveProperty('contentWarning');
    expect(submittedInput).not.toHaveProperty('mentions');
    expect(submittedInput).not.toHaveProperty('repostSourceId');
    expect(trackAnalytics).toHaveBeenCalledTimes(1);
    expect(trackAnalytics).toHaveBeenCalledWith('post_created', {
      ai_prohibit_image_count: 0,
      selected_profile_id: composerProfile.id,
      visibility: 'UNLISTED',
    });
  },
  render: () => <ReplyListSurfaceStory />,
};

export const ReplyFullscreenPresentation: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  play: async ({ canvasElement }) => {
    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    const surface = within(dialog).getByTestId('reply-composer-dialog-surface');
    const shell = within(dialog).getByTestId('mobile-fullscreen-composer-candidate');
    const scroll = within(dialog).getByTestId('mobile-fullscreen-composer-scroll');
    const connector = within(dialog).getByTestId('reply-parent-thread-connector');
    const parent = within(dialog).getByTestId('reply-parent');
    const body = within(dialog).getByRole('textbox', { name: '답글 본문' });
    const title = within(dialog).getByText('글쓰기');
    const visibility = within(dialog).getByRole('button', { name: '공개 범위: 조용한 공개' });
    const footer = within(dialog).getByTestId('mobile-composer-footer');
    const bounds = surface.getBoundingClientRect();
    const documentElement = canvasElement.ownerDocument.documentElement;

    expect(bounds.width).toBe(documentElement.clientWidth);
    expect(bounds.height).toBe(documentElement.clientHeight);
    expect(getComputedStyle(surface).borderRadius).toBe('0px');
    // 트리거 위 구분선이 형제 요소라 트리거 윗면은 행 윗면보다 구분선 두께만큼 아래다.
    expect(connector.getBoundingClientRect().bottom).toBeCloseTo(
      visibility.parentElement!.getBoundingClientRect().top,
      0,
    );
    await userEvent.type(body, '짧은 답글');
    expect(body.getBoundingClientRect().height).toBeGreaterThan(200);
    await userEvent.clear(body);

    await userEvent.type(body, '\n긴 답글'.repeat(40));
    await waitFor(() => expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight));

    const initialParentTop = parent.getBoundingClientRect().top;
    const initialTitleTop = title.getBoundingClientRect().top;
    const initialVisibilityTop = visibility.getBoundingClientRect().top;
    const initialFooterBottom = footer.getBoundingClientRect().bottom;
    const surfaceBounds = surface.getBoundingClientRect();

    shell.scrollTop = shell.scrollHeight;
    expect(shell.scrollTop).toBe(0);
    expect(title.getBoundingClientRect().top).toBeGreaterThanOrEqual(surfaceBounds.top);
    expect(visibility.getBoundingClientRect().top).toBeGreaterThanOrEqual(surfaceBounds.top);
    expect(footer.getBoundingClientRect().bottom).toBeLessThanOrEqual(surfaceBounds.bottom);

    scroll.scrollTop = scroll.scrollHeight;

    expect(scroll.scrollTop).toBeGreaterThan(0);
    expect(parent.getBoundingClientRect().top).toBeLessThan(initialParentTop);
    expect(body.scrollTop).toBe(0);
    expect(body.scrollHeight).toBeLessThanOrEqual(body.clientHeight + 1);
    expect(title.getBoundingClientRect().top).toBe(initialTitleTop);
    expect(visibility.getBoundingClientRect().top).toBeLessThan(initialVisibilityTop);
    expect(footer.getBoundingClientRect().bottom).toBe(initialFooterBottom);
  },
  render: () => <ReplyModalPresentationStory />,
};

export const ReplyQuoteParentPresentation: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    const parentAvatar = within(dialog).getByLabelText(`${repostAuthor.displayName} 프로필 이미지`);
    const sourceAvatar = within(dialog).getByLabelText(`${sourceAuthor.displayName} 프로필 이미지`);
    await waitFor(() => {
      expect(parentAvatar.querySelector('img')).toHaveAttribute('src', repostAuthorAvatarUrl);
      expect(sourceAvatar.querySelector('img')).toHaveAttribute('src', sourceAuthorAvatarUrl);
    });
    expect(within(dialog).getByTestId('reply-parent')).toHaveTextContent('안전한 외부 링크');
    expect(within(dialog).queryByRole('link')).toBeNull();
    const source = within(dialog).getByTestId('source-post-preview');
    expect(source).toBeVisible();
    expect(within(source).getByTestId('source-post-body')).toHaveTextContent('안전한 외부 링크');
    expect(within(source).queryByRole('link')).toBeNull();
    expect(getComputedStyle(source).borderStyle).toBe('solid');
  },
  render: () => <ReplyModalPresentationStory parentId={linkedSourceQuote.id} />,
};

export const QuoteComposerKeepsSourceWarningSeparate: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: '인용 게시글 쓰기' });
    const source = within(dialog).getByTestId('source-post-preview');

    expect(within(source).getByText('원문 프리뷰 경고')).toBeVisible();
    expect(within(source).queryByText('가림 해제 뒤 표시되는 원문 프리뷰 본문입니다.')).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: '콘텐츠 경고 켜기' }));
    expect(within(dialog).getByRole('textbox', { name: '콘텐츠 경고' })).toHaveValue('');
    expect(within(dialog).getByRole('button', { name: '인용 게시' })).toBeDisabled();
  },
  render: () => (
    <ReplyModalPresentationStory mode="quote" parentId={contentWarningSourcePreviewPost.id} />
  ),
};

export const ReplyMediaParentPresentation: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    const parentElement = within(dialog).getByTestId('reply-parent');
    const parent = within(parentElement);
    expect(parentElement).toHaveTextContent('document text');
    expect(parent.getByTestId('post-media-gallery')).toBeVisible();
    expect(parent.getByTestId('post-media-image-media-story')).toBeVisible();
    expect(parent.queryByRole('button', { name: '민감한 이미지 표시' })).toBeNull();
    expect(parent.queryByRole('button', { name: /이미지 다시 시도/ })).toBeNull();
  },
  render: () => <ReplyModalPresentationStory parentId={mediaTextPost.id} />,
};

export const ReplySensitiveMediaParentPresentation: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: '답글 쓰기' });
    const parent = within(within(dialog).getByTestId('reply-parent'));
    expect(parent.getByTestId('post-media-sensitive')).toBeVisible();
    expect(parent.queryByTestId('post-media-gallery')).toBeNull();
    expect(parent.queryByRole('button', { name: '민감한 이미지 표시' })).toBeNull();
  },
  render: () => <ReplyModalPresentationStory parentId={mediaOnlyPost.id} />,
};

function reactionSummaryNavigationStory(postId: string, expectedPath: string): Story {
  return {
    render: () => <ProductionPostListItemStory postId={postId} presentation="wide" />,
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      const pathname = canvas.getByTestId('presentation-story-pathname');
      const initialPath = pathname.textContent;
      await checkReactionSummaryExcludedTouches(canvasElement, () => {
        expect(pathname.textContent).toBe(initialPath);
      });
      for (const fraction of [0, 0.5, 1]) {
        await tapReactionSummaryWhitespace(canvasElement, fraction);
        expect(pathname.textContent).toBe(expectedPath);
      }
      await userEvent.click(canvas.getByRole('link', { name: /반응한 프로필 보기/ }));
      expect(pathname.textContent).toBe(`${expectedPath}/reactions`);
    },
  };
}

export const ReactionSummaryPostNavigation: Story = {
  ...reactionSummaryNavigationStory('short', '/@kosmo/short'),
};
export const ReactionSummaryQuoteNavigation: Story = {
  ...reactionSummaryNavigationStory('post-quote', '/@reposter/post-quote'),
};
export const ReactionSummaryRepostNavigation: Story = {
  ...reactionSummaryNavigationStory('post-repost', '/@source@remote.example/post-source'),
};

function actionBarNavigationStory(postId: string, expectedPath: string): Story {
  return {
    render: () => <ProductionPostListItemStory postId={postId} presentation="wide" />,
    parameters: {
      router: { onNavigate: actionBarNavigationObserver },
      relay: {
        operationResponses: {
          PostBookmarkActionCreateBookmarkMutation: {
            data: {
              createBookmark: {
                bookmark: {
                  __typename: 'Bookmark',
                  id: 'action-bar-bookmark',
                  post: {
                    __typename: 'Post',
                    id: expectedPath.split('/').at(-1),
                    viewerBookmark: { __typename: 'Bookmark', id: 'action-bar-bookmark' },
                  },
                },
              },
            },
          },
        },
      },
    },
    play: async ({ canvasElement }) => {
      await within(canvasElement).findByRole('toolbar', { name: '액션 바' });
      actionBarNavigationObserver.mockClear();
      await checkActionBarCancelledPresses(canvasElement, () => {
        expect(actionBarNavigationObserver).not.toHaveBeenCalled();
      });
      let count = 0;
      await checkActionBarWhitespace(canvasElement, () => {
        expect(actionBarNavigationObserver).toHaveBeenCalledTimes(++count);
        expect(actionBarNavigationObserver).toHaveBeenLastCalledWith(expectedPath);
      });
      const toolbar = within(canvasElement).getByRole('toolbar', { name: '액션 바' });
      for (const name of ['reply', 'repost', 'reaction', 'more']) {
        const button = within(toolbar).getByTestId(`post-action-${name}`);
        const blocked = button.getAttribute('aria-disabled') === 'true';
        const bounds = button.getBoundingClientRect();
        // Includes the transparent target above the 28px visual row and count's right edge.
        await pressActionBarPoint(canvasElement, { x: bounds.right - 1, y: bounds.top + 1 });
        if (!blocked) {
          await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'true'));
          await userEvent.keyboard('{Escape}');
          if (name === 'reply') {
            const confirm = await screen.findByRole('alertdialog', {
              name: '답글 작성을 취소할까요?',
            });
            await userEvent.click(within(confirm).getByRole('button', { name: '작성 취소' }));
            await waitFor(() =>
              expect(screen.queryByRole('dialog', { name: '답글 쓰기' })).toBeNull(),
            );
          }
          await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'false'));
          await waitFor(() => expect(button).toHaveFocus());
        }
        expect(actionBarNavigationObserver).toHaveBeenCalledTimes(count);
      }
      const bookmark = within(toolbar).getByTestId('post-action-bookmark');
      await userEvent.click(bookmark);
      await waitFor(() => expect(bookmark).toHaveAttribute('aria-pressed', 'true'));
      expect(actionBarNavigationObserver).toHaveBeenCalledTimes(count);
    },
  };
}

function authorNavigationStory(surfacePost: StoryPost, width = 600): Story {
  const onNavigate = fn();
  return {
    render: () => (
      <RouterMockProvider onNavigate={onNavigate}>
        <View style={{ alignSelf: 'center', maxWidth: '100%', width }}>
          <ProductionPostListItemStory postId={surfacePost.id} presentation="mobile" />
        </View>
      </RouterMockProvider>
    ),
    play: async ({ canvasElement }) => {
      await canvasElement.ownerDocument.fonts.ready;
      const user = userEvent.setup();
      const canvas = within(canvasElement);
      const card = canvas.getByTestId('post-list-item-card');
      const pathname = canvas.getByTestId('presentation-story-pathname');
      const primary = surfacePost.content ? surfacePost : surfacePost.repostSource!;
      const targets = primary.repostSource ? [primary, primary.repostSource] : [primary];
      const tap = async (x: number, y: number, expectedPath: string, drag = false) => {
        const target = canvasElement.ownerDocument.elementFromPoint(x, y);
        expect(target).not.toBeNull();
        expect(card.contains(target)).toBe(true);
        onNavigate.mockClear();
        const before = pathname.textContent;
        const coords = {
          clientX: x,
          clientY: y,
          pageX: x + window.scrollX,
          pageY: y + window.scrollY,
        };
        await user.pointer([
          { keys: '[MouseLeft>]', target: target!, coords },
          ...(drag
            ? [
                {
                  target: target!,
                  coords: { ...coords, clientY: y + 30, pageY: coords.pageY + 30 },
                },
                { target: target!, coords },
              ]
            : []),
          { keys: '[/MouseLeft]', target: target!, coords },
        ]);
        await waitFor(() => {
          expect(pathname.textContent).toBe(drag ? before : expectedPath);
          expect(onNavigate).toHaveBeenCalledTimes(drag ? 0 : 1);
        });
      };
      for (const targetPost of targets) {
        const name = within(card).getByText(targetPost.profile.displayName);
        const handle = within(card).getByText(targetPost.profile.relativeHandle);
        const link = name.closest('a')!;
        expect(link).not.toBeNull();
        link.scrollIntoView({ block: 'center' });
        const profilePath = `/${targetPost.profile.relativeHandle}`;
        const detailPath = `${profilePath}/${targetPost.id}`;
        expect(link).toHaveAttribute('href', profilePath);
        const bounds = link.getBoundingClientRect();
        expect(bounds.width).toBeGreaterThan(0);
        const nameBounds = name.getBoundingClientRect();
        const handleBounds = handle.getBoundingClientRect();
        const renderedWidth = (text: HTMLElement) => {
          const range = document.createRange();
          range.selectNodeContents(text);
          return Math.min(range.getBoundingClientRect().width, text.getBoundingClientRect().width);
        };
        const textRight = nameBounds.left + Math.max(renderedWidth(name), renderedWidth(handle));
        expect(Math.abs(bounds.right - textRight)).toBeLessThan(2);
        expect(bounds.right).toBeLessThan(card.getBoundingClientRect().right);
        for (const rowBounds of [nameBounds, handleBounds]) {
          await tap(bounds.right - 1, rowBounds.top + rowBounds.height / 2, profilePath);
          await tap(bounds.right + 2, rowBounds.top + rowBounds.height / 2, detailPath);
        }
        if (targetPost !== primary || (surfacePost.content && !surfacePost.replyParent)) {
          await tap(nameBounds.left + 2, nameBounds.top - 2, profilePath);
        }
        await tap(bounds.right + 2, nameBounds.top + nameBounds.height / 2, detailPath, true);
        const avatar = within(card).getByLabelText(
          `${targetPost.profile.displayName || targetPost.profile.handle} 프로필 이미지`,
        );
        const avatarBounds = avatar.getBoundingClientRect();
        await tap(
          avatarBounds.left + avatarBounds.width / 2,
          avatarBounds.top + avatarBounds.height / 2,
          profilePath,
        );
        const timestamp = [...card.querySelectorAll('a')].find(
          (anchor) => anchor.getAttribute('href') === detailPath,
        )!;
        expect(timestamp).not.toBeUndefined();
        const timeBounds = timestamp.getBoundingClientRect();
        await tap(
          timeBounds.left + timeBounds.width / 2,
          timeBounds.top + timeBounds.height / 2,
          detailPath,
        );
        onNavigate.mockClear();
        link.focus();
        await user.keyboard('{Enter}');
        expect(pathname.textContent).toBe(profilePath);
        expect(onNavigate).toHaveBeenCalledTimes(1);
        onNavigate.mockClear();
        await user.keyboard('{Control>}');
        await user.click(link);
        await user.keyboard('{/Control}');
        expect(pathname.textContent).toBe(profilePath);
        expect(onNavigate).not.toHaveBeenCalled();
      }
      if (!surfacePost.content) {
        const attribution = within(card).getByRole('link', {
          name: `${surfacePost.profile.displayName} 프로필 보기`,
        });
        onNavigate.mockClear();
        await user.click(attribution);
        expect(pathname.textContent).toBe(`/${surfacePost.profile.relativeHandle}`);
        expect(onNavigate).toHaveBeenCalledTimes(1);
      }
    },
  };
}

export const ActionBarPostNavigation: Story = actionBarNavigationStory('short', '/@kosmo/short');
export const ActionBarQuoteNavigation: Story = actionBarNavigationStory(
  'post-quote',
  '/@reposter/post-quote',
);
export const ActionBarRepostNavigation: Story = actionBarNavigationStory(
  'post-repost',
  '/@source@remote.example/post-source',
);
export const ActionBarRepostOfQuoteNavigation: Story = actionBarNavigationStory(
  'post-repost-of-quote',
  '/@source@remote.example/post-source-quote',
);

export const ActionBarPendingNavigation: Story = {
  ...ActionBarPostNavigation,
  parameters: {
    router: { onNavigate: actionBarNavigationObserver },
    relay: { mutationLoading: true },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bookmark = await canvas.findByTestId('post-action-bookmark');
    bookmark.scrollIntoView({ block: 'center' });
    await userEvent.click(bookmark);
    await waitFor(() => expect(bookmark).toHaveAttribute('aria-busy', 'true'));
    actionBarNavigationObserver.mockClear();
    const bounds = bookmark.getBoundingClientRect();
    for (const point of [
      { x: bounds.left + 1, y: bounds.top + 1 },
      { x: (bounds.left + bounds.right) / 2, y: (bounds.top + bounds.bottom) / 2 },
    ]) {
      await pressActionBarPoint(canvasElement, point);
      expect(actionBarNavigationObserver).not.toHaveBeenCalled();
    }
    const slot = canvas.getByTestId('post-action-bookmark-slot').getBoundingClientRect();
    await pressActionBarPoint(canvasElement, { x: slot.left + 1, y: (slot.top + slot.bottom) / 2 });
    expect(actionBarNavigationObserver).toHaveBeenCalledTimes(1);
    expect(actionBarNavigationObserver).toHaveBeenLastCalledWith('/@kosmo/short');
    expect(bookmark).toHaveAttribute('aria-busy', 'true');
  },
};

export const ActionBarThreadNavigation: Story = {
  ...PostDetailThreadRoute,
  parameters: {
    ...PostDetailThreadRoute.parameters,
    router: {
      ...PostDetailThreadRoute.parameters?.router,
      onNavigate: actionBarNavigationObserver,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByTestId('post-thread');
    const header = canvas.getByTestId('post-detail-scroll').children[0] as HTMLElement;
    const current = canvas.getByTestId('post-thread-current-route-current');
    await waitFor(() =>
      expect(
        Math.abs(current.getBoundingClientRect().top - header.getBoundingClientRect().bottom),
      ).toBeLessThanOrEqual(1),
    );
    // Ancestor navigation starts with user scrolling, which releases the initial current-row anchor.
    canvas
      .getByTestId('post-thread')
      .dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -1 }));
    actionBarNavigationObserver.mockClear();
    await checkActionBarScrollCancelledPress(
      canvas.getByTestId('post-thread-item-route-root'),
      () => expect(actionBarNavigationObserver).not.toHaveBeenCalled(),
    );
    const routeFocus = canvas
      .getByTestId('post-detail-scroll')
      .closest<HTMLElement>('[tabindex="-1"]')!;
    let count = 0;
    for (const [rowId, postId] of [
      ['post-thread-item-route-root', 'route-root'],
      ['post-thread-item-route-parent', 'route-parent'],
      ['post-thread-current-route-current', 'route-current'],
      ['post-thread-item-route-child', 'route-child'],
      ['post-thread-item-route-reply-quote', 'route-reply-quote'],
    ]) {
      const row = canvas.getByTestId(rowId!);
      // A pointer click must survive focus moving from the screen ancestor to its background host.
      routeFocus.focus({ preventScroll: true });
      expect(routeFocus).toHaveFocus();
      await checkActionBarWhitespace(row, () => {
        expect(actionBarNavigationObserver).toHaveBeenCalledTimes(++count);
        expect(actionBarNavigationObserver).toHaveBeenLastCalledWith(`/@kosmo/${postId}`);
      });
    }
    const toolbar = within(current).getByRole('toolbar', { name: '액션 바' });
    toolbar.parentElement!.focus({ preventScroll: true });
    // Background hosts stay outside the sequential Tab order between existing actions.
    for (const action of ['reply', 'repost', 'reaction', 'bookmark', 'more']) {
      await userEvent.tab();
      expect(within(current).getByTestId(`post-action-${action}`)).toHaveFocus();
    }
    expect(actionBarNavigationObserver).toHaveBeenCalledTimes(count);
  },
};
export const AuthorNavigationLongName: Story = authorNavigationStory(authorBoundaryPosts[0]!);
export const AuthorNavigationLongHandle: Story = authorNavigationStory(authorBoundaryPosts[1]!);
export const AuthorNavigationShort: Story = authorNavigationStory(authorBoundaryPosts[2]!, 390);
export const AuthorNavigationTruncated: Story = authorNavigationStory(authorBoundaryPosts[3]!, 320);
export const AuthorNavigationQuote: Story = authorNavigationStory(quotePost);
export const AuthorNavigationRepost: Story = authorNavigationStory(pureRepost);
export const AuthorNavigationRepostOfQuote: Story = authorNavigationStory(pureRepostOfQuote);
