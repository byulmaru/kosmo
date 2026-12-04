import { Temporal } from 'temporal-polyfill';
import type { PostContentBodyDocumentV1 } from '@kosmo/core/post-content';

export type StoryProfile = {
  __typename: 'Profile';
  avatar: { id: string; url: string | null } | null;
  bio: string | null;
  displayName: string;
  defaultPostVisibility: 'FOLLOWERS' | 'PUBLIC' | 'UNLISTED' | null;
  followers: {
    edges: Array<{
      cursor: string;
      node: { __typename: 'ProfileFollow'; follower: StoryProfile | null; id: string };
    }>;
    pageInfo: StoryPageInfo;
  };
  followersCount: number;
  followPolicy: 'APPROVAL_REQUIRED' | 'OPEN';
  following: {
    edges: Array<{
      cursor: string;
      node: { __typename: 'ProfileFollow'; followee: StoryProfile | null; id: string };
    }>;
    pageInfo: StoryPageInfo;
  };
  followingCount: number;
  handle: string;
  header: { id: string; url: string | null } | null;
  id: string;
  instance: { canonicalOrigin?: string | null; kind: 'ACTIVITYPUB' | 'LOCAL' };
  private: { defaultPostVisibility: 'FOLLOWERS' | 'PUBLIC' | 'UNLISTED' } | null;
  pinnedPosts: StoryPost[];
  relativeHandle: string;
  tags: Array<{ id: string; name: string }>;
  unreadNotificationCount: number;
  viewerState: {
    blockedBy?: boolean;
    follow: { follower?: { followingCount: number; id: string } | null; id: string } | null;
    followRequest: { id: string } | null;
    isSelf: boolean;
    profileBlock?: {
      id: string;
      targetProfile: Pick<StoryProfile, 'displayName' | 'id' | 'relativeHandle'>;
    } | null;
    profileMute?: { id: string } | null;
    membership?: { role: 'MEMBER' | 'OWNER' } | null;
  } | null;
};

type StoryPageInfo = {
  endCursor: string | null;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  startCursor: string | null;
};

function pageInfo(hasNextPage = false, endCursor: string | null = null): StoryPageInfo {
  return {
    endCursor,
    hasNextPage,
    hasPreviousPage: false,
    startCursor: null,
  };
}

export function profile(overrides: Partial<StoryProfile> = {}): StoryProfile {
  const defaultPostVisibility =
    overrides.defaultPostVisibility === undefined ? 'UNLISTED' : overrides.defaultPostVisibility;
  const viewerState =
    overrides.viewerState === undefined
      ? {
          blockedBy: false,
          follow: null,
          followRequest: null,
          isSelf: false,
          profileBlock: null,
          profileMute: null,
        }
      : overrides.viewerState === null
        ? null
        : {
            ...overrides.viewerState,
            blockedBy: overrides.viewerState.blockedBy ?? false,
            profileBlock: overrides.viewerState.profileBlock ?? null,
            profileMute: overrides.viewerState.profileMute ?? null,
          };
  return {
    __typename: 'Profile',
    avatar: null,
    bio: '우주와 사람을 잇는 코스모 프로필입니다.',
    displayName: '코스모 작가',
    followers: { edges: [], pageInfo: pageInfo() },
    followersCount: 128,
    followPolicy: 'OPEN',
    following: { edges: [], pageInfo: pageInfo() },
    followingCount: 42,
    handle: 'kosmo',
    header: null,
    id: 'profile-kosmo',
    instance: { canonicalOrigin: null, kind: 'LOCAL' },
    pinnedPosts: [],
    relativeHandle: '@kosmo',
    tags: [],
    unreadNotificationCount: 0,
    ...overrides,
    defaultPostVisibility,
    private:
      overrides.defaultPostVisibility === undefined
        ? (overrides.private ?? (defaultPostVisibility === null ? null : { defaultPostVisibility }))
        : defaultPostVisibility === null
          ? null
          : { defaultPostVisibility },
    viewerState,
  };
}

export type StoryPostReference = {
  __typename: 'Post';
  id: string;
};

export type StoryReplyParentReference = StoryPostReference & {
  profile: StoryProfile;
};

export type StoryMedia = {
  __typename: 'Media';
  aiProhibitFilterApplied: boolean | null;
  altText: string | null;
  id: string;
  url: string | null;
};

export type StoryPost = {
  __typename: 'Post';
  content: {
    __typename: 'PostContent';
    bodyText: string;
    contentWarning: string | null;
    document: {
      body: PostContentBodyDocumentV1;
      summary: string | null;
      version: 1;
    };
    id: string;
    linkPreview: null;
    media: StoryMedia[] | null;
    mentionedProfiles: StoryProfile[];
  } | null;
  createdAt: string;
  id: string;
  isPinned: boolean;
  lastEditedAt: string | null;
  profile: StoryProfile;
  reactionCounts: Array<{ count: number; type: string }>;
  repostCount: number;
  replyCount: number;
  replyParent: StoryReplyParentReference | null;
  repostSource: StoryPost | null;
  state: 'ACTIVE';
  viewerBookmark: { __typename: 'Bookmark'; id: string } | null;
  viewerRepost: StoryPostReference | null;
  visibility: 'DIRECT' | 'FOLLOWERS' | 'PUBLIC' | 'UNLISTED';
};

export function post({
  bodyDocument,
  bodyText = '코스모에서 전하는 첫 번째 소식입니다.',
  createdAt = Temporal.Now.instant().subtract({ minutes: 5 }).toString(),
  contentWarning = null,
  id = 'post-1',
  isPinned = false,
  lastEditedAt = null,
  media = [],
  profile: author = profile(),
  reactionCounts = [],
  repostCount = 0,
  replyCount = 0,
  replyParent = null,
  repostSource = null,
  viewerRepost = null,
  visibility = 'UNLISTED',
}: {
  bodyDocument?: PostContentBodyDocumentV1;
  bodyText?: string | null;
  createdAt?: string;
  contentWarning?: string | null;
  id?: string;
  isPinned?: boolean;
  lastEditedAt?: string | null;
  media?: Array<
    Omit<StoryMedia, 'aiProhibitFilterApplied'> & {
      aiProhibitFilterApplied?: StoryMedia['aiProhibitFilterApplied'];
    }
  > | null;
  profile?: StoryProfile;
  reactionCounts?: StoryPost['reactionCounts'];
  repostCount?: number;
  replyCount?: number;
  replyParent?: StoryReplyParentReference | null;
  repostSource?: StoryPost | null;
  viewerRepost?: StoryPostReference | null;
  visibility?: StoryPost['visibility'];
} = {}): StoryPost {
  return {
    __typename: 'Post' as const,
    content:
      bodyText === null
        ? null
        : {
            __typename: 'PostContent' as const,
            document: {
              body: bodyDocument ?? storyDocumentFromText(bodyText),
              summary: contentWarning,
              version: 1,
            },
            bodyText,
            contentWarning,
            id: `content-${id}`,
            linkPreview: null,
            media:
              media?.map((item) => ({
                ...item,
                aiProhibitFilterApplied: item.aiProhibitFilterApplied ?? null,
              })) ?? null,
            mentionedProfiles: [],
          },
    createdAt,
    id,
    isPinned,
    lastEditedAt,
    profile: author,
    reactionCounts,
    repostCount,
    replyCount,
    replyParent,
    repostSource,
    state: 'ACTIVE',
    viewerBookmark: null,
    viewerRepost,
    visibility,
  };
}

function storyDocumentFromText(bodyText: string): PostContentBodyDocumentV1 {
  const content = bodyText
    .split('\n')
    .flatMap((line, index) => [
      ...(index > 0 ? ([{ type: 'hard_break' as const }] as const) : []),
      ...(line ? ([{ type: 'text' as const, text: line }] as const) : []),
    ]);

  return {
    type: 'doc',
    content: [{ type: 'paragraph', ...(content.length > 0 ? { content } : {}) }],
  };
}

export function timeline(...posts: StoryPost[]) {
  return {
    __typename: 'PostConnection' as const,
    edges: posts.map((node, index) => ({ cursor: `post-cursor-${index}`, node })),
    pageInfo: pageInfo(),
  };
}

export function profileWithPosts(posts: StoryPost[], overrides: Partial<StoryProfile> = {}) {
  return { ...profile(overrides), posts: timeline(...posts) };
}

export function shellQuery({
  profiles = [profile({ viewerState: { follow: null, followRequest: null, isSelf: true } })],
  selectedProfile = profiles[0] ?? null,
}: {
  profiles?: StoryProfile[];
  selectedProfile?: StoryProfile | null;
} = {}) {
  return {
    currentSession: { id: 'session-story', selectedProfile },
    me: { id: 'account-story', name: '스토리 계정', profiles },
  };
}

// 프로필 선택 mutation 뒤 actor가 바뀌면 session/shell query를 새 selectedProfile로 다시 응답한다.
// 고정 queryData를 쓰면 옛 selectedProfile이 돌아와 SessionProvider가 이전 actor로 되돌린다.
// 선택 가능한 profile이 아니면 undefined를 돌려 기본 queryData를 쓴다.
export function profileSelectionSessionResponses(data: {
  currentSession: { id: string; selectedProfile: StoryProfile | null };
  me: { profiles: StoryProfile[] };
}) {
  const respond = (selectedProfileId: string | null) => {
    const selectedProfile = data.me.profiles.find(
      (candidate) => candidate.id === selectedProfileId,
    );
    if (!selectedProfile) {
      return undefined;
    }
    return {
      data: { ...data, currentSession: { ...data.currentSession, selectedProfile } },
    };
  };
  return { SessionProviderQuery: respond, UniversalShellQuery: respond };
}

type PaginationMetadata = {
  hasNext?: boolean;
};

export function followersProfile(profiles: StoryProfile[], metadata: PaginationMetadata = {}) {
  return {
    ...profile(),
    followers: {
      edges: profiles.map((follower, index) => ({
        cursor: `follower-cursor-${index}`,
        node: { __typename: 'ProfileFollow' as const, follower, id: `follower-edge-${index}` },
      })),
      pageInfo: pageInfo(
        Boolean(metadata.hasNext),
        profiles.length ? `follower-cursor-${profiles.length - 1}` : null,
      ),
    },
  };
}

export function followingProfile(profiles: StoryProfile[], metadata: PaginationMetadata = {}) {
  return {
    ...profile(),
    following: {
      edges: profiles.map((followee, index) => ({
        cursor: `following-cursor-${index}`,
        node: { __typename: 'ProfileFollow' as const, followee, id: `following-edge-${index}` },
      })),
      pageInfo: pageInfo(
        Boolean(metadata.hasNext),
        profiles.length ? `following-cursor-${profiles.length - 1}` : null,
      ),
    },
  };
}

export function followNotification({
  createdAt = Temporal.Now.instant().subtract({ minutes: 5 }).toString(),
  id = 'notification-follow-1',
  profile: relatedProfile = profile(),
  readAt = null,
}: {
  createdAt?: string;
  id?: string;
  profile?: StoryProfile | null;
  readAt?: string | null;
} = {}) {
  return {
    __typename: 'FollowNotification' as const,
    createdAt,
    id,
    profile: relatedProfile,
    readAt,
  };
}

export function followRequestNotification({
  id = 'notification-follow-request-1',
  followRequest: relatedRequest = {
    __typename: 'ProfileFollowRequest' as const,
    id: `profile-follow-request-${id}`,
  },
  createdAt = Temporal.Now.instant().subtract({ minutes: 4 }).toString(),
  profile: relatedProfile = profile(),
  readAt = null,
}: {
  createdAt?: string;
  followRequest?: { __typename: 'ProfileFollowRequest'; id: string } | null;
  id?: string;
  profile?: StoryProfile | null;
  readAt?: string | null;
} = {}) {
  return {
    __typename: 'FollowRequestNotification' as const,
    createdAt,
    followRequest: relatedRequest,
    id,
    profile: relatedProfile,
    readAt,
  };
}

export function reactionNotification({
  createdAt = Temporal.Now.instant().subtract({ minutes: 3 }).toString(),
  id = 'notification-reaction-1',
  post: relatedPost = post(),
  profile: relatedProfile = profile(),
  readAt = null,
  type = '🎉',
}: {
  createdAt?: string;
  id?: string;
  post?: StoryPost | null;
  profile?: StoryProfile | null;
  readAt?: string | null;
  type?: string;
} = {}) {
  return {
    __typename: 'ReactionNotification' as const,
    createdAt,
    id,
    post: relatedPost,
    profile: relatedProfile,
    readAt,
    type,
  };
}

export function replyNotification({
  createdAt = Temporal.Now.instant().subtract({ minutes: 2 }).toString(),
  id = 'notification-reply-1',
  post: relatedPost = post(),
  profile: relatedProfile = profile(),
  readAt = null,
}: {
  createdAt?: string;
  id?: string;
  post?: StoryPost | null;
  profile?: StoryProfile | null;
  readAt?: string | null;
} = {}) {
  return {
    __typename: 'ReplyNotification' as const,
    createdAt,
    id,
    post: relatedPost,
    profile: relatedProfile,
    readAt,
  };
}

export function mentionNotification({
  createdAt = Temporal.Now.instant().subtract({ minutes: 2 }).toString(),
  id = 'notification-mention-1',
  post: relatedPost = post(),
  readAt = null,
}: {
  createdAt?: string;
  id?: string;
  post?: StoryPost | null;
  readAt?: string | null;
} = {}) {
  return {
    __typename: 'MentionNotification' as const,
    createdAt,
    id,
    post: relatedPost,
    readAt,
  };
}

export function repostNotification({
  createdAt = Temporal.Now.instant().subtract({ minutes: 2 }).toString(),
  id = 'notification-repost-1',
  post: relatedPost = post(),
  profile: relatedProfile = profile(),
  readAt = null,
}: {
  createdAt?: string;
  id?: string;
  post?: StoryPost | null;
  profile?: StoryProfile | null;
  readAt?: string | null;
} = {}) {
  return {
    __typename: 'RepostNotification' as const,
    createdAt,
    id,
    post: relatedPost,
    profile: relatedProfile,
    readAt,
  };
}

export function quoteNotification({
  createdAt = Temporal.Now.instant().subtract({ minutes: 2 }).toString(),
  id = 'notification-quote-1',
  post: relatedPost = post(),
  readAt = null,
}: {
  createdAt?: string;
  id?: string;
  post?: StoryPost | null;
  readAt?: string | null;
} = {}) {
  return {
    __typename: 'QuoteNotification' as const,
    createdAt,
    id,
    post: relatedPost,
    readAt,
  };
}

export function postEditedNotification({
  createdAt = Temporal.Now.instant().subtract({ minutes: 2 }).toString(),
  id = 'notification-post-edited-1',
  post: relatedPost = post(),
  readAt = null,
}: {
  createdAt?: string;
  id?: string;
  post?: StoryPost | null;
  readAt?: string | null;
} = {}) {
  return {
    __typename: 'PostEditedNotification' as const,
    createdAt,
    id,
    post: relatedPost,
    readAt,
  };
}

export function notificationsProfile(
  notifications: Array<
    | ReturnType<typeof followNotification>
    | ReturnType<typeof followRequestNotification>
    | ReturnType<typeof reactionNotification>
    | ReturnType<typeof mentionNotification>
    | ReturnType<typeof replyNotification>
    | ReturnType<typeof repostNotification>
    | ReturnType<typeof quoteNotification>
    | ReturnType<typeof postEditedNotification>
    | {
        __typename: 'OperationalNotification';
        body: string | null;
        createdAt: string;
        href: string | null;
        id: string;
        readAt: string | null;
        title: string;
      }
  >,
  metadata: PaginationMetadata = {},
  overrides: Partial<StoryProfile> = {},
) {
  return {
    ...profile(overrides),
    notifications: {
      edges: notifications.map((node, index) => ({
        cursor: `notification-cursor-${index}`,
        node,
      })),
      pageInfo: pageInfo(
        Boolean(metadata.hasNext),
        notifications.length ? `notification-cursor-${notifications.length - 1}` : null,
      ),
    },
  };
}

export const longBody =
  '긴 Plain Text 본문도 목록과 상세 화면에서 같은 내용으로 렌더링합니다. '.repeat(8) +
  '\n두 번째 문단의 줄바꿈과 빈 줄도 유지되어야 합니다.\n\n마지막 문단입니다.';
