import { MediaUsePermission } from '@kosmo/core/media-metadata';
import { forwardRef, useCallback, useEffect, useRef } from 'react';
import { graphql, useFragment, useMutation } from 'react-relay';
import { getDataIDsFromFragment, getFragment } from 'relay-runtime';
import { ComposerSurfaceShell } from './ComposerSurfaceShell';
import { PostComposerController } from './PostComposerController';
import { ReplyComposerSurfaceProfileFragment } from './ReplyComposerSurface';
import type { MediaPublicationRights } from '@kosmo/core/media-metadata';
import type { RefObject } from 'react';
import type { View as NativeView } from 'react-native';
import type { PostEditComposerSurface_post$key } from './__generated__/PostEditComposerSurface_post.graphql';
import type { PostEditComposerSurfaceEditPostMutation } from './__generated__/PostEditComposerSurfaceEditPostMutation.graphql';
import type { ReplyComposerSurface_profile$key } from './__generated__/ReplyComposerSurface_profile.graphql';
import type { ComposerSurfaceControls, ComposerSurfaceHandle } from './ComposerSurfaceShell';
import type { PostEditMutationInput } from './postComposerState';

type RelayMediaRights = Readonly<{
  commercial: string;
  noncommercial: string;
  personal: string;
}>;

// Relay 생성 타입에는 서버 enum 확장용 '%future added value'가 섞이므로, 알려진 값만 이용조건으로 받는다.
const toMediaPublicationRights = (
  rights: RelayMediaRights | null | undefined,
): MediaPublicationRights | null => {
  if (!rights) {
    return null;
  }
  const known = Object.keys(MediaUsePermission);
  const isKnown = (value: string): value is MediaPublicationRights['personal'] =>
    known.includes(value);
  const { commercial, noncommercial, personal } = rights;
  if (!isKnown(commercial) || !isKnown(noncommercial) || !isKnown(personal)) {
    return null;
  }
  return { commercial, noncommercial, personal };
};

type EditPostErrorLike = Readonly<{
  extensions?: Readonly<Record<string, unknown>>;
  message: string;
}>;

const postEditComposerSurfacePostFragment = graphql`
  fragment PostEditComposerSurface_post on Post {
    id
    content @required(action: NONE) {
      bodyText
      contentWarning
      document
      media {
        altText
        id
        rights {
          commercial
          noncommercial
          personal
        }
        thumbhash
        url
      }
    }
  }
`;

const editPostMutation = graphql`
  mutation PostEditComposerSurfaceEditPostMutation($input: EditPostInput!) {
    editPost(input: $input) {
      post {
        id
        content {
          bodyText
          contentWarning
          document
          media {
            altText
            id
            rights {
              commercial
              noncommercial
              personal
            }
            thumbhash
            url
          }
        }
        lastEditedAt
        ...PostBody_post
        ...PostListItem_post
        ...PostLayout_post
      }
    }
  }
`;

const postEditComposerSurfacePostFragmentNode = getFragment(postEditComposerSurfacePostFragment);
const profileFragmentNode = getFragment(ReplyComposerSurfaceProfileFragment);

type PostEditComposerSurfaceProps = {
  onRequestClose: (willContinue?: boolean) => void;
  open: boolean;
  post: PostEditComposerSurface_post$key;
  profile: ReplyComposerSurface_profile$key;
  triggerRef?: RefObject<NativeView | null>;
};

export const PostEditComposerSurface = forwardRef<
  ComposerSurfaceHandle,
  PostEditComposerSurfaceProps
>(function PostEditComposerSurface({ onRequestClose, open, post, profile, triggerRef }, ref) {
  const identity = `${String(getDataIDsFromFragment(postEditComposerSurfacePostFragmentNode, post))}:${String(
    getDataIDsFromFragment(profileFragmentNode, profile),
  )}:edit:${open ? 'open' : 'closed'}`;

  return (
    <ComposerSurfaceShell
      backdropTestID="edit-composer-backdrop"
      dialogLabel="게시글 수정 쓰기"
      dialogTestID="edit-composer-dialog-surface"
      discardDescription="수정 중인 내용은 저장되지 않습니다."
      discardTitle="게시글 수정을 취소할까요?"
      identity={identity}
      onRequestClose={onRequestClose}
      open={open}
      ref={ref}
      title="게시글 수정"
      triggerRef={triggerRef}
    >
      {(controls) => <PostEditComposerBody controls={controls} post={post} profile={profile} />}
    </ComposerSurfaceShell>
  );
});

type PostEditComposerBodyProps = {
  controls: ComposerSurfaceControls;
  post: PostEditComposerSurface_post$key;
  profile: ReplyComposerSurface_profile$key;
};

function PostEditComposerBody({
  controls,
  post: postKey,
  profile: profileKey,
}: PostEditComposerBodyProps) {
  const post = useFragment(postEditComposerSurfacePostFragment, postKey);
  const profile = useFragment(ReplyComposerSurfaceProfileFragment, profileKey);
  const [commitEdit] = useMutation<PostEditComposerSurfaceEditPostMutation>(editPostMutation);
  const { presentation } = controls;
  const unavailableReportedRef = useRef(false);

  useEffect(() => {
    if (post || unavailableReportedRef.current) {
      return;
    }
    unavailableReportedRef.current = true;
    controls.close();
    controls.showToast('게시글을 불러오지 못했어요', { tone: 'danger' });
  }, [controls, post]);

  const onSubmitEdit = useCallback(
    (input: PostEditMutationInput) =>
      new Promise<void>((resolve, reject) => {
        commitEdit({
          onCompleted: (
            response: PostEditComposerSurfaceEditPostMutation['response'],
            errors: ReadonlyArray<EditPostErrorLike> | null | undefined,
          ) => {
            if (!response?.editPost?.post) {
              reject(
                Object.assign(new Error(errors?.[0]?.message ?? '게시글을 수정하지 못했어요.'), {
                  extensions: errors?.[0]?.extensions,
                }),
              );
              return;
            }
            resolve();
          },
          onError: (error: Error & { source?: { errors?: ReadonlyArray<EditPostErrorLike> } }) =>
            reject(
              Object.assign(error, {
                extensions: error.source?.errors?.[0]?.extensions,
              }),
            ),
          variables: { input },
        });
      }),
    [commitEdit],
  );

  if (!post) {
    return null;
  }

  const content = post.content;

  return (
    <PostComposerController
      contextGuard={controls.contextGuard}
      editPostId={post.id}
      editorRef={controls.editorRef}
      focusOnMount
      initialBodyText={content.bodyText}
      initialContentWarning={content.contentWarning ?? null}
      initialMedia={content.media.map((media) => ({
        altText: media.altText,
        mediaId: media.id,
        rights: toMediaPublicationRights(media.rights),
        thumbhash: media.thumbhash,
        url: media.url ?? '',
      }))}
      initialSensitiveMedia={content.document.body.attrs?.sensitiveMedia ?? false}
      onPostRequestAccepted={() => {
        controls.close();
        controls.showToast('게시글을 수정했어요', { tone: 'success' });
      }}
      onRequestClose={() => controls.requestClose()}
      onSubmitEdit={onSubmitEdit}
      onSubmittingChange={controls.setSubmitting}
      presentation={presentation === 'fullscreen' ? 'mobile' : 'overlay'}
      profile={profile.composer}
      registerNativeBackHandler={controls.registerNativeBackHandler}
      renderSurface={controls.renderSurface}
    />
  );
}
