import { normalizePostContentPlainText } from '@kosmo/core/post-content';
import { postBodyMaxLength } from '@kosmo/core/validation/post-policy';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, Keyboard, Platform, StyleSheet, View } from 'react-native';
import { graphql, useFragment, useMutation, useRelayEnvironment } from 'react-relay';
import { QueryRenderer } from 'react-relay/legacy';
import { commitLocalUpdate } from 'relay-runtime';
import { trackAnalytics } from '@/analytics/client';
import { useFeatureFlag } from '@/components/FeatureFlagsContext';
import { ProfileNameBlock } from '@/components/profile/ProfileNameBlock';
import { Avatar } from '@/components/ui/Avatar';
import { Form } from '@/components/ui/Form';
import { useToast } from '@/components/ui/ToastProvider';
import { useRelayEnvironmentGeneration } from '@/relay/RelayEnvironmentBoundary';
import { useSession } from '@/session/SessionProvider';
import { spacing } from '@/theme/tokens';
import { ComposerMediaEditor } from './ComposerMediaEditor';
import { MobileFullscreenComposerShellCandidate, PostComposer } from './PostComposer';
import { createPostComposerAdmissionId } from './postComposerAdmission';
import {
  emptyPostComposerMediaValue,
  PostComposerMediaControls,
} from './PostComposerMediaControls';
import { PostComposerProfileSwitcher } from './PostComposerProfileSwitcher';
import {
  appendPostComposerHashtag,
  createPostComposerContextKey,
  createPostComposerMutationInput,
  createPostEditMutationInput,
  findPostComposerMentionQuery,
  normalizePostComposerMentionDraft,
  replacePostComposerMentionQuery,
  resolvePostComposerVisibility,
  updatePostComposerDraftBody,
  updatePostComposerDraftSelection,
  updatePostComposerMentionRanges,
} from './postComposerState';
import {
  prependPostRequestToLoadedProfileRequests,
  removePostRequestFromLoadedProfileRequests,
} from './postRequestCache';
import type { PostVisibility } from '@kosmo/core/enums';
import type { ReactNode, RefObject } from 'react';
import type { TextInput } from 'react-native';
import type { PostComposer_profile$key } from './__generated__/PostComposer_profile.graphql';
import type { PostComposerCreatePostMutation } from './__generated__/PostComposerCreatePostMutation.graphql';
import type { PostComposerMentionSuggestionsQuery } from './__generated__/PostComposerMentionSuggestionsQuery.graphql';
import type { ComposerMediaEditorTool } from './ComposerMediaEditor';
import type { PostComposerMode, PostComposerVisibility } from './PostComposer';
import type {
  PostComposerExistingMedia,
  PostComposerMediaValue,
} from './PostComposerMediaControls';
import type { PostComposerProfileRef } from './PostComposerProfileSwitcher';
import type {
  PostComposerDraft,
  PostComposerMentionCandidate,
  PostComposerMentionCandidateResults,
  PostComposerMentionQuery,
  PostComposerMentionSearchState,
  PostComposerTextSelection,
  PostEditMediaInput,
  PostEditMutationInput,
} from './postComposerState';

type Visibility = PostComposerVisibility;
export type PostComposerCreatedPost = Readonly<{ id: string }>;

const submitFailureMessage = '게시 요청을 접수하지 못했어요. 내용을 확인하고 다시 시도해 주세요.';

function postRequestSubmissionError(error: unknown): { code: string; field?: string } | null {
  if (typeof error !== 'object' || error === null || !('extensions' in error)) {
    return null;
  }
  const extensions = error.extensions;
  if (typeof extensions !== 'object' || extensions === null || !('code' in extensions)) {
    return null;
  }
  return {
    code: String(extensions.code),
    ...('field' in extensions && typeof extensions.field === 'string'
      ? { field: extensions.field }
      : {}),
  };
}
const editSubmitFailureMessage = '게시글을 수정하지 못했어요. 내용을 확인하고 다시 시도해 주세요.';
const editMediaProcessingMessage = '이미지를 준비하고 있어요. 잠시 뒤 다시 수정해 주세요.';
const quoteSubmitUncertainMessage =
  '인용 게시 결과를 확인하지 못했습니다. 같은 내용으로 다시 시도해 주세요.';
const quoteAdmissionConflictMessage =
  '인용 게시 시도가 만료되었거나 내용이 바뀌어 다시 게시할 수 없습니다. 현재 인용을 폐기하고 새로 작성해 주세요.';

type PostComposerMutationError = Readonly<{
  message: string;
  extensions?: Readonly<{
    code?: unknown;
    field?: unknown;
  }>;
}>;

const hasQuoteAdmissionError = (
  errors: readonly PostComposerMutationError[] | null | undefined,
): boolean =>
  Boolean(
    errors?.some(({ extensions, message }) => {
      const code = extensions?.code;
      if (code !== 'VALIDATION' && code !== 'CONFLICT') {
        return false;
      }
      return extensions?.field === 'admissionId' || /\badmission(?:\s+id|id)?\b/i.test(message);
    }),
  );

const PostComposerFragment = graphql`
  fragment PostComposer_profile on Profile {
    id
    private {
      defaultPostVisibility
    }
    displayName
    relativeHandle
    avatar {
      id
      url
    }
    ...ProfileNameBlock_profile
  }
`;

const CreatePostMutation = graphql`
  mutation PostComposerCreatePostMutation($input: CreatePostInput!) {
    createPost(input: $input) {
      post {
        id
      }
      request {
        id
        post {
          id
        }
        requestId
        status
        ...PostRequestCard_request
      }
    }
  }
`;

const PostComposerMentionSuggestionsQuery = graphql`
  query PostComposerMentionSuggestionsQuery($actorProfileId: ID!, $query: String!) {
    searchProfiles(
      actorProfileId: $actorProfileId
      first: 10
      query: $query
      resolveRemote: false
    ) {
      edges {
        node {
          id
          relativeHandle
          displayName
          avatar {
            id
            url
          }
        }
      }
    }
  }
`;

type PostComposerBaseProps = {
  beforeEditor?: ReactNode;
  children?: ReactNode;
  contextGuard?: RefObject<number>;
  editorRef?: RefObject<TextInput | null>;
  expanded?: boolean;
  expandControlRef?: RefObject<View | null>;
  focusOnMount?: boolean;
  initialBodyText?: string;
  initialContentWarning?: string | null;
  initialMedia?: readonly PostComposerExistingMedia[];
  initialSensitiveMedia?: boolean;
  mentionCandidates?: PostComposerMentionCandidateResults;
  onPostCreated?: (post: PostComposerCreatedPost) => void;
  onPostRequestAccepted?: () => void;
  onSubmitEdit?: (input: PostEditMutationInput) => Promise<void>;
  onSubmittingChange?: (submitting: boolean) => void;
  prefill?: { hashtag: string; id: number };
  profile: PostComposer_profile$key;
  profiles?: readonly PostComposerProfileRef[];
  renderSurface?: (props: { form: ReactNode; mediaEditorOpen: boolean }) => ReactNode;
  registerNativeBackHandler?: (handler: (() => void) | null) => void;
};

type PostComposerPresentationProps =
  | {
      onExpand?: never;
      onRequestClose?: () => void;
      presentation?: undefined;
      replyContext?: never;
    }
  | {
      onExpand: () => void;
      onRequestClose: () => void;
      presentation: 'rail';
      replyContext?: never;
    }
  | {
      onExpand?: never;
      onRequestClose: () => void;
      presentation: 'mobile' | 'overlay';
      replyContext?: ReactNode;
    };

type PostComposerRelationshipProps =
  | {
      editPostId?: never;
      replyParentId: string;
      replyParentVisibility: PostVisibility | '%future added value';
      repostSourceId?: never;
    }
  | {
      editPostId?: never;
      replyParentId?: never;
      replyParentVisibility?: never;
      repostSourceId: string;
    }
  | {
      editPostId: string;
      replyParentId?: never;
      replyParentVisibility?: never;
      repostSourceId?: never;
    }
  | {
      editPostId?: never;
      replyParentId?: never;
      replyParentVisibility?: never;
      repostSourceId?: never;
    };

export type PostComposerControllerProps = PostComposerBaseProps &
  PostComposerPresentationProps &
  PostComposerRelationshipProps;

export function PostComposerController({
  editPostId,
  profile: profileKey,
  profiles = [],
  replyParentId,
  replyParentVisibility,
  repostSourceId,
  ...props
}: PostComposerControllerProps) {
  const environment = useRelayEnvironment();
  const environmentGenerationRef = useRelayEnvironmentGeneration();
  const { accountId } = useSession();
  const currentAccountIdRef = useRef<string | null>(accountId);
  currentAccountIdRef.current = accountId;
  const environmentRef = useRef(environment);
  const contextGenerationRef = useRef(0);
  if (!environmentGenerationRef && environmentRef.current !== environment) {
    environmentRef.current = environment;
    contextGenerationRef.current += 1;
  }

  const profile = useFragment(PostComposerFragment, profileKey);
  const contextKey = createPostComposerContextKey(
    profile.id,
    replyParentId,
    repostSourceId,
    editPostId,
  );
  const contextKeyRef = useRef(contextKey);
  if (contextKeyRef.current !== contextKey) {
    contextKeyRef.current = contextKey;
    contextGenerationRef.current += 1;
  }
  const contentsKey = [contextGenerationRef.current, environmentGenerationRef?.current ?? 0].join(
    ':',
  );
  const contentsCommonProps: PostComposerContentsCommonProps = {
    ...props,
    contextGenerationRef,
    currentAccountIdRef,
    environmentGenerationRef,
    mentionCandidates: props.mentionCandidates,
    profileKey,
    profiles,
  };
  const contentsProps: PostComposerContentsInputProps = editPostId
    ? { ...contentsCommonProps, editPostId }
    : replyParentId
      ? { ...contentsCommonProps, replyParentId, replyParentVisibility }
      : repostSourceId
        ? { ...contentsCommonProps, repostSourceId }
        : contentsCommonProps;

  return <PostComposerContents key={contentsKey} {...contentsProps} accountId={accountId} />;
}

type CurrentAccountIdRef = { current: string | null };

type PostComposerContentsCommonProps = Omit<PostComposerBaseProps, 'profile' | 'profiles'> & {
  contextGenerationRef: RefObject<number>;
  currentAccountIdRef: CurrentAccountIdRef;
  environmentGenerationRef: RefObject<number> | null;
  onExpand?: () => void;
  onRequestClose?: () => void;
  presentation?: 'mobile' | 'overlay' | 'rail';
  profileKey: PostComposer_profile$key;
  profiles: readonly PostComposerProfileRef[];
  replyContext?: ReactNode;
};

type PostComposerContentsRelationshipProps =
  | Extract<PostComposerRelationshipProps, { editPostId: string }>
  | Extract<PostComposerRelationshipProps, { replyParentId: string }>
  | Extract<PostComposerRelationshipProps, { repostSourceId: string }>
  | Extract<PostComposerRelationshipProps, { replyParentId?: never; repostSourceId?: never }>;
type PostComposerContentsInputProps = PostComposerContentsCommonProps &
  PostComposerContentsRelationshipProps;
type PostComposerContentsProps = PostComposerContentsInputProps & { accountId: string | null };

function PostComposerContents({
  beforeEditor,
  children,
  contextGuard,
  contextGenerationRef,
  currentAccountIdRef,
  editPostId,
  editorRef,
  expanded = true,
  expandControlRef,
  environmentGenerationRef,
  focusOnMount = false,
  initialBodyText,
  initialContentWarning,
  initialMedia,
  initialSensitiveMedia,
  onPostCreated,
  onPostRequestAccepted,
  onSubmitEdit,
  accountId,
  prefill,
  onRequestClose,
  onSubmittingChange,
  onExpand,
  presentation,
  mentionCandidates,
  profileKey,
  profiles,
  replyContext,
  registerNativeBackHandler,
  replyParentId,
  replyParentVisibility,
  repostSourceId,
  renderSurface,
}: PostComposerContentsProps) {
  const mentionSearchEnabled = useFeatureFlag('post-composer-mention-search');
  const environment = useRelayEnvironment();
  const [selectedProfileKey, setSelectedProfileKey] = useState<PostComposerProfileRef | null>(null);
  const globalProfile = useFragment(PostComposerFragment, profileKey);
  const profile = useFragment(PostComposerFragment, selectedProfileKey ?? profileKey);
  const editMode = Boolean(editPostId);
  const storedAltTextByMediaId = new Map(
    (initialMedia ?? []).map((item) => [item.mediaId, item.altText ?? null] as const),
  );
  const replyMode = Boolean(replyParentId);
  const quoteMode = Boolean(repostSourceId);
  const onSelectProfile = useCallback((_id: string, profileRef: PostComposerProfileRef) => {
    setSelectedProfileKey(profileRef);
  }, []);
  const resolvedPresentation = presentation ?? 'overlay';
  const internalEditorRef = useRef<TextInput>(null);
  const editor = editorRef ?? internalEditorRef;
  const dropTargetRef = useRef<View | null>(null);
  const [draft, setDraft] = useState<PostComposerDraft>(() => {
    const initialBody = initialBodyText ?? '';
    const end = initialBody.length;
    const initialDraft: PostComposerDraft = {
      body: initialBody,
      mentionRanges: [],
      previousSelection: { start: end, end },
      selection: { start: end, end },
      selectionToApply: { start: end, end },
    };
    return prefill ? appendPostComposerHashtag(initialDraft, prefill.hashtag) : initialDraft;
  });
  const [appliedPrefillId, setAppliedPrefillId] = useState(prefill?.id);
  if (prefill && prefill.id !== appliedPrefillId) {
    setAppliedPrefillId(prefill.id);
    setDraft((previous) => appendPostComposerHashtag(previous, prefill.hashtag));
  }
  const { body, mentionRanges, selection } = draft;
  const activeMentionQuery = findPostComposerMentionQuery(body, selection.start, selection.end);
  const mentionQuery = activeMentionQuery?.query ?? '';
  const shouldSearchMentions =
    mentionSearchEnabled && mentionCandidates === undefined && mentionQuery.trim().length > 0;
  const onBodyChange = useCallback((nextBody: string) => {
    setDraft((previous) => updatePostComposerDraftBody(previous, nextBody));
  }, []);
  const onSelectionChange = useCallback((nextSelection: PostComposerTextSelection) => {
    setDraft((previous) => updatePostComposerDraftSelection(previous, nextSelection));
  }, []);
  const onBodyReset = useCallback(() => {
    setDraft({
      body: '',
      mentionRanges: [],
      previousSelection: { start: 0, end: 0 },
      selection: { start: 0, end: 0 },
    });
  }, []);
  const selectMention = useCallback(
    (
      candidate: PostComposerMentionCandidate,
      query: PostComposerMentionQuery,
      candidateResults: PostComposerMentionCandidateResults | undefined,
    ) => {
      if (
        candidateResults?.authorProfileId !== profile.id ||
        candidateResults.query !== query.query ||
        !candidateResults.profiles.some(
          (result) =>
            result.id === candidate.id && result.relativeHandle === candidate.relativeHandle,
        )
      ) {
        return;
      }

      setDraft((previous) => {
        const inserted = replacePostComposerMentionQuery(previous.body, query, candidate);
        if (!inserted) {
          return previous;
        }
        const selectionToApply = { start: inserted.range.end + 1, end: inserted.range.end + 1 };
        return {
          body: inserted.body,
          mentionRanges: [
            ...updatePostComposerMentionRanges(
              previous.body,
              inserted.body,
              previous.mentionRanges,
              [{ start: query.start, end: query.end }],
            ),
            inserted.range,
          ].sort((left, right) => left.start - right.start),
          previousSelection: { start: query.start, end: query.start },
          selection: selectionToApply,
          selectionToApply,
        };
      });
    },
    [profile.id],
  );
  const [contentWarning, setContentWarning] = useState(() =>
    normalizePostContentPlainText(initialContentWarning ?? ''),
  );
  const [contentWarningExpanded, setContentWarningExpanded] = useState(
    () => initialContentWarning !== null && initialContentWarning !== undefined,
  );
  const defaultVisibility = resolvePostComposerVisibility(
    profile.private?.defaultPostVisibility,
    replyParentVisibility,
  );
  const [visibility, setVisibility] = useState<Visibility>(() => defaultVisibility);
  const defaultVisibilityRef = useRef(defaultVisibility);
  const visibilityProfileIdRef = useRef(profile.id);
  const [media, setMedia] = useState<PostComposerMediaValue>(emptyPostComposerMediaValue);
  const [mediaEditor, setMediaEditor] = useState<{
    key: string;
    tool: ComposerMediaEditorTool;
  } | null>(null);
  if (!expanded && mediaEditor !== null) {
    setMediaEditor(null);
  }
  const profilePickerDismissRef = useRef<(() => void) | null>(null);
  const [profilePickerOpen, setProfilePickerOpen] = useState(false);
  const onProfilePickerDismissChange = useCallback((dismiss: (() => void) | null) => {
    profilePickerDismissRef.current = dismiss;
    setProfilePickerOpen(dismiss !== null);
  }, []);
  const [mediaGeneration, setMediaGeneration] = useState(0);
  const [commit, commitPending] = useMutation<PostComposerCreatePostMutation>(CreatePostMutation);
  const [editSubmitting, setEditSubmitting] = useState(false);

  const [rightsLockedMediaIds, setRightsLockedMediaIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const submitting = commitPending || editSubmitting;
  const quoteAdmissionIdRef = useRef<string | null>(null);
  const { showToast } = useToast();
  const mountedRef = useRef(true);
  const { bodyText, mentions } = normalizePostComposerMentionDraft(body, mentionRanges);
  const contentWarningText = normalizePostContentPlainText(contentWarning);
  const hasDraftContent =
    bodyText.length > 0 ||
    contentWarningText.length > 0 ||
    media.items.length > 0 ||
    media.hasPendingMedia;
  const hasUnsavedDraft = editMode || hasDraftContent || visibility !== defaultVisibility;
  const remaining = postBodyMaxLength - [...bodyText].length - [...contentWarningText].length;
  const disabled =
    accountId === null ||
    submitting ||
    (bodyText.length === 0 && media.items.length === 0) ||
    media.hasPendingMedia ||
    remaining < 0;
  useEffect(() => {
    if (visibilityProfileIdRef.current !== profile.id) {
      visibilityProfileIdRef.current = profile.id;
      defaultVisibilityRef.current = defaultVisibility;
      return;
    }
    if (hasDraftContent) {
      return;
    }
    const previousDefault = defaultVisibilityRef.current;
    defaultVisibilityRef.current = defaultVisibility;
    setVisibility((current) => (current === previousDefault ? defaultVisibility : current));
  }, [defaultVisibility, hasDraftContent, profile.id]);

  useEffect(() => {
    if (
      Platform.OS !== 'web' ||
      presentation === undefined ||
      !hasUnsavedDraft ||
      typeof window === 'undefined'
    ) {
      return;
    }

    const preventDraftLoss = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', preventDraftLoss);
    return () => window.removeEventListener('beforeunload', preventDraftLoss);
  }, [hasUnsavedDraft, presentation]);

  const closeMediaEditor = useCallback(() => {
    setMediaEditor(null);
    requestAnimationFrame(() => editor.current?.focus());
  }, [editor]);

  useLayoutEffect(() => {
    registerNativeBackHandler?.(
      mediaEditor
        ? closeMediaEditor
        : profilePickerOpen
          ? () => profilePickerDismissRef.current?.()
          : null,
    );
    return () => {
      registerNativeBackHandler?.(null);
    };
  }, [closeMediaEditor, mediaEditor, profilePickerOpen, registerNativeBackHandler]);

  const submit = () => {
    if (disabled) {
      return;
    }
    const submissionOwnerAccountId = accountId;
    const submissionAdmissionId = quoteMode
      ? (quoteAdmissionIdRef.current ??= createPostComposerAdmissionId())
      : undefined;
    const submissionGeneration = contextGenerationRef.current;
    const submissionEnvironmentGeneration = environmentGenerationRef?.current ?? null;
    const submissionGuardGeneration = contextGuard?.current;
    const submittedCreatedCallback = onPostCreated;
    const submittedCallback = onPostRequestAccepted;
    const isCurrentSubmission = () =>
      mountedRef.current &&
      contextGenerationRef.current === submissionGeneration &&
      (environmentGenerationRef?.current ?? null) === submissionEnvironmentGeneration &&
      contextGuard?.current === submissionGuardGeneration &&
      currentAccountIdRef.current === submissionOwnerAccountId;

    if (editPostId) {
      if (!onSubmitEdit) {
        return;
      }
      let editInput: PostEditMutationInput;
      let submittedNewMediaIds: readonly string[] = [];
      try {
        const editMedia = media.getPostRequestMedia();
        submittedNewMediaIds = editMedia
          .filter((item) => !storedAltTextByMediaId.has(item.mediaId))
          .map((item) => item.mediaId);
        editInput = createPostEditMutationInput({
          bodyText,
          contentWarning: contentWarningText,
          media: editMedia.map((item): PostEditMediaInput => {
            const storedAltText = storedAltTextByMediaId.get(item.mediaId);
            return storedAltText !== undefined
              ? { isExisting: true, mediaId: item.mediaId, storedAltText }
              : {
                  altText: item.altText,
                  isExisting: false,
                  mediaId: item.mediaId,
                  ...(item.rights ? { rights: item.rights } : {}),
                };
          }),
          mentions,
          postId: editPostId,
          sensitiveMedia: media.sensitiveMedia,
        });
      } catch {
        if (isCurrentSubmission()) {
          showToast(editSubmitFailureMessage, { tone: 'danger' });
        }
        return;
      }
      setEditSubmitting(true);
      onSubmitEdit(editInput).then(
        () => {
          if (mountedRef.current) {
            setEditSubmitting(false);
          }
          if (!isCurrentSubmission()) {
            return;
          }
          submittedCallback?.();
        },
        (error: unknown) => {
          if (mountedRef.current) {
            setEditSubmitting(false);
          }
          if (isCurrentSubmission()) {
            if (submittedNewMediaIds.length > 0) {
              setRightsLockedMediaIds((current) => new Set([...current, ...submittedNewMediaIds]));
            }
            const message =
              postRequestSubmissionError(error)?.code === 'MEDIA_PROCESSING'
                ? editMediaProcessingMessage
                : editSubmitFailureMessage;
            showToast(message, { tone: 'danger' });
          }
        },
      );
      return;
    }

    let input: PostComposerCreatePostMutation['variables']['input'];
    let aiProhibitImageCount = 0;
    try {
      const submittedMedia = media.getPostRequestMedia();
      aiProhibitImageCount = submittedMedia.filter(
        (item) => item.applyAiProhibitFilter === true,
      ).length;
      input = {
        ...createPostComposerMutationInput(
          bodyText,
          visibility,
          replyParentId,
          contentWarningText,
          repostSourceId,
          mentions,
        ),
        actorProfileId: profile.id,
        media: submittedMedia,
        sensitiveMedia: media.sensitiveMedia,
        ...(submissionAdmissionId ? { admissionId: submissionAdmissionId } : {}),
      };
    } catch {
      if (isCurrentSubmission()) {
        showToast(submitFailureMessage, { tone: 'danger' });
      }
      return;
    }

    commit({
      variables: { input },
      onCompleted: (response, errors) => {
        if (!isCurrentSubmission()) {
          return;
        }
        const createdPost = response?.createPost?.post;
        const acceptedRequest = response?.createPost?.request;
        const publishedRequestPostId =
          acceptedRequest?.status === 'PUBLISHED' ? acceptedRequest.post?.id : undefined;
        const publishedPostId = createdPost?.id ?? publishedRequestPostId;
        if (acceptedRequest?.id || createdPost?.id) {
          trackAnalytics('post_created', {
            ai_prohibit_image_count: aiProhibitImageCount,
            selected_profile_id: profile.id,
            visibility,
          });
          const actorProfileId = input.actorProfileId;
          if (
            acceptedRequest?.id &&
            typeof actorProfileId === 'string' &&
            actorProfileId.length > 0
          ) {
            commitLocalUpdate(environment, (store) => {
              if (acceptedRequest.status === 'PUBLISHED') {
                removePostRequestFromLoadedProfileRequests(
                  store,
                  actorProfileId,
                  acceptedRequest.id,
                );
              } else {
                prependPostRequestToLoadedProfileRequests(
                  store,
                  actorProfileId,
                  acceptedRequest.id,
                );
              }
            });
          }
          quoteAdmissionIdRef.current = null;
          onBodyReset();
          setContentWarning('');
          setContentWarningExpanded(false);
          setMedia(emptyPostComposerMediaValue);
          setMediaGeneration((generation) => generation + 1);
          setSelectedProfileKey(null);
          setVisibility(
            resolvePostComposerVisibility(
              globalProfile.private?.defaultPostVisibility,
              replyParentVisibility,
            ),
          );
          if (publishedPostId && submittedCreatedCallback) {
            submittedCreatedCallback({ id: publishedPostId });
          } else if (publishedPostId) {
            showToast('게시했어요', { tone: 'success' });
            submittedCallback?.();
          } else {
            showToast('게시 요청을 접수했어요', { tone: 'success' });
            submittedCallback?.();
          }
          return;
        }

        const submissionErrors =
          errors?.flatMap((error) => {
            const submissionError = postRequestSubmissionError(error);
            return submissionError ? [submissionError] : [];
          }) ?? [];
        const definiteDenial = submissionErrors.some(({ code }) =>
          [
            'CONFLICT',
            'NOT_FOUND',
            'PERMISSION_DENIED',
            'PROFILE_LIMIT_EXCEEDED',
            'VALIDATION',
          ].includes(code),
        );
        if (definiteDenial) {
          const unavailableMediaIndex = submissionErrors
            .filter(
              (error) =>
                (error.code === 'NOT_FOUND' || error.code === 'VALIDATION') &&
                /^media\.\d+$/.test(error.field ?? ''),
            )
            .map((error) => Number(error.field?.match(/^media\.(\d+)$/)?.[1]))
            .find((index) => Number.isInteger(index) && index >= 0);
          const unavailableMediaId =
            unavailableMediaIndex === undefined
              ? undefined
              : input.media?.[unavailableMediaIndex]?.mediaId;
          if (unavailableMediaId) {
            media.requirePostRequestMediaReselection(unavailableMediaId);
          }
        }

        showToast(
          quoteMode
            ? hasQuoteAdmissionError(errors)
              ? quoteAdmissionConflictMessage
              : definiteDenial
                ? submitFailureMessage
                : quoteSubmitUncertainMessage
            : submitFailureMessage,
          { tone: 'danger' },
        );
      },
      onError: () => {
        if (!isCurrentSubmission()) {
          return;
        }
        showToast(quoteMode ? quoteSubmitUncertainMessage : submitFailureMessage, {
          tone: 'danger',
        });
      },
    });
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      quoteAdmissionIdRef.current = null;
    };
  }, []);

  useEffect(() => {
    onSubmittingChange?.(submitting);
  }, [onSubmittingChange, submitting]);

  useEffect(() => {
    if (!focusOnMount) {
      return;
    }
    const frame = requestAnimationFrame(() => editor.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [focusOnMount, presentation]);

  useEffect(() => {
    if (!focusOnMount || Platform.OS === 'web') {
      return;
    }

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background') {
        Keyboard.dismiss();
      }
    });
    return () => subscription.remove();
  }, [focusOnMount]);

  const productionSurface: PostComposerVisibility = visibility;
  const composerMode: PostComposerMode = editMode
    ? 'edit'
    : quoteMode
      ? 'quote'
      : replyMode
        ? 'reply'
        : 'post';
  const pickerProfiles =
    selectedProfileKey && !profiles.includes(selectedProfileKey)
      ? [...profiles, selectedProfileKey]
      : profiles;

  return (
    <QueryRenderer<PostComposerMentionSuggestionsQuery>
      environment={environment}
      query={shouldSearchMentions ? PostComposerMentionSuggestionsQuery : null}
      variables={{
        actorProfileId: profile.id,
        query: mentionQuery,
      }}
      render={({ error, props: searchData, retry }) => {
        const searchedProfiles = searchData?.searchProfiles?.edges.flatMap((edge) => {
          const candidate = edge?.node;
          return candidate
            ? [
                {
                  avatar: candidate.avatar ? { url: candidate.avatar.url } : candidate.avatar,
                  displayName: candidate.displayName ?? candidate.relativeHandle,
                  id: candidate.id,
                  relativeHandle: candidate.relativeHandle,
                },
              ]
            : [];
        });
        const currentMentionCandidates =
          mentionCandidates ??
          (shouldSearchMentions && activeMentionQuery
            ? {
                authorProfileId: profile.id,
                profiles: searchedProfiles ?? [],
                query: activeMentionQuery.query,
              }
            : undefined);
        const mentionSearchState: PostComposerMentionSearchState | undefined = shouldSearchMentions
          ? error
            ? 'error'
            : searchData === null
              ? 'loading'
              : 'ready'
          : undefined;

        return (
          <PostComposerMediaControls
            actions={null}
            allowMediaAdd
            disabled={submitting}
            dropTargetRef={dropTargetRef}
            editorRef={editor}
            initialExistingMedia={initialMedia}
            initialSensitiveMedia={initialSensitiveMedia}
            key={mediaGeneration}
            profileId={profile.id}
            onValueChange={setMedia}
            render={({
              items,
              onAltTextChange,
              onApplyAiProhibitFilterChange,
              onRightsChange,
              onMediaAction,
              onMediaMove,
              onMediaRemove,
              onMediaRetry,
              onSensitiveMediaChange,
              sensitiveMedia,
            }) => {
              const productionAuthor = (
                <View style={styles.productionAuthor}>
                  {pickerProfiles.length > 1 && !editMode ? (
                    <PostComposerProfileSwitcher
                      disabled={submitting || items.some((item) => item.state === 'uploading')}
                      onDismissChange={onProfilePickerDismissChange}
                      onSelectionSuccess={() =>
                        requestAnimationFrame(() => editor.current?.focus())
                      }
                      onSelectProfile={onSelectProfile}
                      profiles={pickerProfiles}
                      selectedProfileId={profile.id}
                      surface={presentation === 'rail' ? 'rail' : 'overlay'}
                    />
                  ) : (
                    <>
                      <Avatar
                        imageUri={profile.avatar?.url}
                        label={profile.displayName ?? profile.relativeHandle}
                        size={40}
                      />
                      <ProfileNameBlock profile={profile} />
                    </>
                  )}
                </View>
              );
              const mediaEditorContent = mediaEditor ? (
                <ComposerMediaEditor
                  media={items}
                  mobileState={mediaEditor.tool}
                  allowAiProhibitFilter={!editMode}
                  onAltTextChange={onAltTextChange}
                  onApplyAiProhibitFilterChange={onApplyAiProhibitFilterChange}
                  onRightsChange={onRightsChange}
                  onBack={closeMediaEditor}
                  onClose={() => {
                    setMediaEditor(null);
                    onRequestClose?.();
                  }}
                  onDone={closeMediaEditor}
                  onMoveMedia={onMediaMove}
                  onSelectMedia={(key) => setMediaEditor({ key, tool: mediaEditor.tool })}
                  onSensitiveMediaChange={onSensitiveMediaChange}
                  onToolChange={(tool) => setMediaEditor({ key: mediaEditor.key, tool })}
                  presentation={resolvedPresentation === 'mobile' ? 'mobile' : 'web'}
                  selectedKey={mediaEditor.key}
                  rightsLockedMediaIds={rightsLockedMediaIds}
                  sensitiveMedia={sensitiveMedia}
                  tool={mediaEditor.tool}
                />
              ) : null;

              const openMediaEditor = (key: string, tool: ComposerMediaEditorTool) => {
                editor.current?.blur();
                setMediaEditor({ key, tool });
                if (resolvedPresentation === 'rail') {
                  onExpand?.();
                }
              };
              const sharedProductionProps = {
                author: productionAuthor,
                authorProfileId: profile.id,
                body,
                bodyRef: editor,
                children,
                contentWarning,
                contentWarningExpanded,
                expandControlRef,
                items,
                mentionCandidates: currentMentionCandidates,
                mentionSearchState,
                selectionToApply: draft.selectionToApply,
                onRetryMentionSearch:
                  mentionSearchState === 'error' && retry ? () => retry() : undefined,
                onSelectMention: (
                  candidate: PostComposerMentionCandidate,
                  query: PostComposerMentionQuery,
                ) => selectMention(candidate, query, currentMentionCandidates),
                onBodyChange,
                onSelectionChange,
                selection,
                onContentWarningChange: setContentWarning,
                onContentWarningToggle: () => setContentWarningExpanded((expanded) => !expanded),
                onEmojiAction: () => undefined,
                beforeEditor,
                mode: composerMode,
                replyContext,
                onMediaAction,
                onMediaEdit: openMediaEditor,
                onMediaMove,
                onMediaRemove,
                onMediaRetry: (key: string) => {
                  const item = items.find((candidate) => candidate.key === key);
                  if (item) {
                    onMediaRetry(item);
                  }
                },
                onPollAction: () => undefined,
                onSubmit: () => submit(),
                onVisibilityChange: setVisibility,
                remaining,
                sensitiveMedia,
                showEmojiAction: false,
                showMediaAction: items.length < 4,
                showPollAction: false,
                submitting,
                visibility: productionSurface,
              };

              const composerContent =
                resolvedPresentation === 'mobile' ? (
                  <MobileFullscreenComposerShellCandidate
                    {...sharedProductionProps}
                    fillContainer
                    onOverlayClose={onRequestClose!}
                  />
                ) : (
                  <PostComposer
                    {...sharedProductionProps}
                    onExpand={resolvedPresentation === 'rail' ? onExpand! : () => undefined}
                    surface={resolvedPresentation === 'rail' ? 'rail' : 'overlay'}
                  />
                );

              const form = (
                <Form
                  accessibilityLabel={
                    composerMode === 'edit'
                      ? '게시글 수정'
                      : composerMode === 'reply'
                        ? '답글 작성'
                        : composerMode === 'quote'
                          ? '인용 게시글 작성'
                          : '게시글 작성'
                  }
                  onSubmit={() => submit()}
                  style={[
                    presentation !== undefined ? styles.productionForm : styles.standaloneForm,
                    (resolvedPresentation === 'mobile' || mediaEditor !== null) &&
                      styles.surfaceRoot,
                  ]}
                  submitOnModEnter
                >
                  <>
                    <View
                      onTouchStart={
                        Platform.OS !== 'web'
                          ? () => {
                              if (profilePickerOpen) {
                                profilePickerDismissRef.current?.();
                              }
                            }
                          : undefined
                      }
                      accessibilityElementsHidden={mediaEditor !== null}
                      aria-hidden={mediaEditor !== null || undefined}
                      ref={dropTargetRef}
                      style={[
                        presentation !== undefined ? styles.editorScroll : null,
                        resolvedPresentation === 'mobile' && styles.surfaceRoot,
                        mediaEditor !== null && styles.hiddenPresentation,
                      ]}
                    >
                      {composerContent}
                    </View>
                    {mediaEditorContent}
                  </>
                </Form>
              );

              return renderSurface
                ? renderSurface({ form, mediaEditorOpen: mediaEditor !== null })
                : form;
            }}
          />
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  productionForm: { flexShrink: 1, minHeight: 0, width: '100%' },
  standaloneForm: { width: '100%' },
  hiddenPresentation: { display: 'none' },
  productionAuthor: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  surfaceRoot: { flex: 1, minHeight: 0 },
  editorScroll: { flexShrink: 1, minHeight: 0 },
});
