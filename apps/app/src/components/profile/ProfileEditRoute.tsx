import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { graphql, useLazyLoadQuery, useMutation } from 'react-relay';
import { trackAnalytics } from '@/analytics/client';
import { uploadImage as uploadImageAsset } from '@/components/media/imageUpload';
import { asImageUploadError, ImageUploadGraphQLError } from '@/components/media/imageUploadErrors';
import { StateView } from '@/components/ui/StateView';
import { useToast } from '@/components/ui/ToastProvider';
import { useRelayEnvironmentGeneration } from '@/relay/RelayEnvironmentBoundary';
import { ProfileEditDiscardDialog } from './ProfileEditDiscardDialog';
import { ProfileEditHeader } from './ProfileEditHeader';
import {
  completeProfileEditImageUpload,
  createProfileEditRouteImage,
  failProfileEditImageUpload,
  profileEditImageInput,
  releaseProfileEditImagePreview,
  removeProfileEditImage,
  replaceProfileEditImage,
  retryProfileEditImageUpload,
} from './profileEditMedia';
import { ProfileEditScreen } from './ProfileEditScreen';
import { isProfileEditDraftDirty } from './profileEditState';
import { useProfileEditNavigationGuard } from './useProfileEditNavigationGuard';
import type { Href } from 'expo-router';
import type { Text } from 'react-native';
import type { ProfileEditRouteCompleteMediaUploadMutation } from './__generated__/ProfileEditRouteCompleteMediaUploadMutation.graphql';
import type { ProfileEditRouteIssueMediaUploadUrlMutation } from './__generated__/ProfileEditRouteIssueMediaUploadUrlMutation.graphql';
import type { ProfileEditRouteQuery } from './__generated__/ProfileEditRouteQuery.graphql';
import type { ProfileEditRouteUpdateProfileMutation } from './__generated__/ProfileEditRouteUpdateProfileMutation.graphql';
import type { ProfileEditRouteImage } from './profileEditMedia';
import type {
  ProfileEditDraft,
  ProfileEditFieldErrors,
  ProfileEditSubmitState,
} from './profileEditState';

type ImageField = 'avatar' | 'header';

function profileTagValidationError(errors: ReadonlyArray<unknown> | null | undefined) {
  for (const error of errors ?? []) {
    if (!error || typeof error !== 'object') {
      continue;
    }
    const { extensions, message } = error as { extensions?: unknown; message?: unknown };
    if (!extensions || typeof extensions !== 'object' || typeof message !== 'string') {
      continue;
    }
    const { code, field } = extensions as { code?: unknown; field?: unknown };
    if (
      code === 'VALIDATION' &&
      typeof field === 'string' &&
      (field === 'tags' || field.startsWith('tags.'))
    ) {
      return message;
    }
  }
  return undefined;
}

function areTagsEqual(left: ReadonlyArray<string>, right: ReadonlyArray<string>) {
  return left.length === right.length && left.every((tag, index) => tag === right[index]);
}

const query = graphql`
  query ProfileEditRouteQuery {
    currentSession {
      selectedProfile {
        id
        relativeHandle
        displayName
        bio
        instance {
          kind
        }
        viewerState {
          membership {
            role
          }
        }
        tags {
          id
          name
        }
        avatar {
          id
          url
        }
        header {
          id
          url
        }
      }
    }
  }
`;

const issueMediaUploadUrlMutation = graphql`
  mutation ProfileEditRouteIssueMediaUploadUrlMutation {
    issueMediaUploadUrl {
      media {
        id
      }
      uploadUrl
    }
  }
`;

const completeMediaUploadMutation = graphql`
  mutation ProfileEditRouteCompleteMediaUploadMutation($input: CompleteMediaUploadInput!) {
    completeMediaUpload(input: $input) {
      media {
        id
        state
      }
    }
  }
`;

const updateProfileMutation = graphql`
  mutation ProfileEditRouteUpdateProfileMutation($input: UpdateProfileInput!) {
    updateProfile(input: $input) {
      profile {
        id
        relativeHandle
        displayName
        bio
        tags {
          id
          name
        }
        avatar {
          id
          url
        }
        header {
          id
          url
        }
      }
    }
  }
`;

type SelectedProfile = NonNullable<
  NonNullable<ProfileEditRouteQuery['response']['currentSession']>['selectedProfile']
>;
type EditableProfile = Omit<SelectedProfile, 'displayName' | 'tags'> & {
  displayName: NonNullable<SelectedProfile['displayName']>;
  tags: NonNullable<SelectedProfile['tags']>;
};

function isEditableProfile(
  profile: SelectedProfile | null | undefined,
): profile is EditableProfile {
  return (
    profile?.instance?.kind === 'LOCAL' &&
    profile.viewerState?.membership?.role === 'OWNER' &&
    profile.displayName != null &&
    profile.tags != null
  );
}

export function ProfileEditRoute({ fetchKey }: { fetchKey: string }) {
  const router = useRouter();
  const data = useLazyLoadQuery<ProfileEditRouteQuery>(
    query,
    {},
    { fetchKey, fetchPolicy: 'network-only' },
  );
  const selectedProfile = data.currentSession?.selectedProfile;
  const profile = isEditableProfile(selectedProfile) ? selectedProfile : null;

  if (!profile) {
    const returnHandle = selectedProfile?.relativeHandle;
    const returnHref = (returnHandle ? `/${returnHandle}` : '/') as Href;
    return (
      <>
        <ProfileEditHeader
          onBack={() => (router.canGoBack() ? router.back() : router.replace(returnHref))}
        />
        <StateView
          actionLabel="프로필로 돌아가기"
          onAction={() => router.replace(returnHref)}
          title="이 프로필을 수정할 수 없어요"
        />
      </>
    );
  }

  return <EditableProfileRoute key={profile.id} profile={profile} />;
}

function EditableProfileRoute({ profile }: { profile: EditableProfile }) {
  const router = useRouter();
  const { showToast } = useToast();
  const environmentGenerationRef = useRelayEnvironmentGeneration();
  const initialAvatar = createProfileEditRouteImage(profile.avatar);
  const initialHeader = createProfileEditRouteImage(profile.header);

  const headingRef = useRef<Text>(null);
  const initialValue: ProfileEditDraft = {
    avatar: initialAvatar.presentation,
    bio: profile.bio ?? '',
    displayName: profile.displayName,
    header: initialHeader.presentation,
    tags: profile.tags.map((tag) => tag.name),
  };
  const [avatar, setAvatar] = useState(initialAvatar);
  const [header, setHeader] = useState(initialHeader);
  const avatarRef = useRef(avatar);
  const headerRef = useRef(header);
  const mounted = useRef(true);
  const selecting = useRef(false);
  const [cleanValue, setCleanValue] = useState(initialValue);
  const [value, setValue] = useState(initialValue);
  const [serverErrors, setServerErrors] = useState<ProfileEditFieldErrors>();
  const [submitState, setSubmitState] = useState<ProfileEditSubmitState>({ kind: 'idle' });
  const [commitIssueMediaUploadUrl] = useMutation<ProfileEditRouteIssueMediaUploadUrlMutation>(
    issueMediaUploadUrlMutation,
  );
  const [commitCompleteMediaUpload] = useMutation<ProfileEditRouteCompleteMediaUploadMutation>(
    completeMediaUploadMutation,
  );
  const [commitUpdateProfile] =
    useMutation<ProfileEditRouteUpdateProfileMutation>(updateProfileMutation);
  const { allowNextNavigation, dialogProps } = useProfileEditNavigationGuard({
    dirty: isProfileEditDraftDirty(cleanValue, value),
    saving: submitState.kind === 'saving',
  });

  const updateImage = useCallback(
    (field: ImageField, update: (current: ProfileEditRouteImage) => ProfileEditRouteImage) => {
      const ref = field === 'avatar' ? avatarRef : headerRef;
      const next = update(ref.current);
      ref.current = next;
      if (field === 'avatar') {
        setAvatar(next);
      } else {
        setHeader(next);
      }
      setValue((current) => ({ ...current, [field]: next.presentation }));
      return next;
    },
    [],
  );

  const uploadImage = useCallback(
    async (field: ImageField, routeImage: ProfileEditRouteImage) => {
      const asset = routeImage.asset;
      if (!asset) {
        return;
      }
      const { generation } = routeImage;
      const fieldRef = field === 'avatar' ? avatarRef : headerRef;

      try {
        const mediaId = await uploadImageAsset({
          asset,
          complete: (id) =>
            new Promise<void>((resolve, reject) => {
              commitCompleteMediaUpload({
                variables: { input: { id } },
                onCompleted: (response, errors) => {
                  if (errors?.length) {
                    reject(
                      new ImageUploadGraphQLError(
                        'Profile image upload did not become Ready',
                        errors,
                      ),
                    );
                    return;
                  }
                  if (response.completeMediaUpload.media.state !== 'READY') {
                    reject(new Error('Profile image upload did not become Ready'));
                    return;
                  }
                  resolve();
                },
                onError: reject,
              });
            }),
          isActive: () =>
            mounted.current &&
            fieldRef.current.generation === generation &&
            fieldRef.current.asset === asset,
          issue: () =>
            new Promise((resolve, reject) => {
              commitIssueMediaUploadUrl({
                variables: {},
                onCompleted: (response, errors) => {
                  if (errors?.length) {
                    reject(
                      new ImageUploadGraphQLError('Profile image upload could not start', errors),
                    );
                    return;
                  }
                  resolve({
                    mediaId: response.issueMediaUploadUrl.media.id,
                    uploadUrl: response.issueMediaUploadUrl.uploadUrl,
                  });
                },
                onError: reject,
              });
            }),
        });
        if (mediaId) {
          updateImage(field, (current) =>
            completeProfileEditImageUpload(current, generation, mediaId),
          );
        }
      } catch (error) {
        if (mounted.current) {
          updateImage(field, (current) =>
            failProfileEditImageUpload(
              current,
              generation,
              asImageUploadError(error, 'transfer').failure,
            ),
          );
        }
      }
    },
    [commitCompleteMediaUpload, commitIssueMediaUploadUrl, updateImage],
  );

  const selectImage = useCallback(
    async (field: ImageField) => {
      if (selecting.current) {
        return;
      }
      selecting.current = true;
      try {
        const result = await ImagePicker.launchImageLibraryAsync({
          allowsMultipleSelection: false,
          mediaTypes: ['images'],
        });
        if (!mounted.current || result.canceled || !result.assets[0]) {
          return;
        }

        setServerErrors((current) => (current ? { ...current, [field]: undefined } : current));
        const previous = field === 'avatar' ? avatarRef.current : headerRef.current;
        if (Platform.OS === 'web') {
          releaseProfileEditImagePreview(previous);
        }
        const next = updateImage(field, (current) =>
          replaceProfileEditImage(current, result.assets[0]!),
        );
        void uploadImage(field, next);
      } catch {
        if (mounted.current) {
          showToast('이미지를 선택하지 못했습니다.', { tone: 'danger' });
        }
      } finally {
        selecting.current = false;
      }
    },
    [showToast, updateImage, uploadImage],
  );

  const removeImage = useCallback(
    (field: ImageField) => {
      const previous = field === 'avatar' ? avatarRef.current : headerRef.current;
      if (Platform.OS === 'web') {
        releaseProfileEditImagePreview(previous);
      }
      updateImage(field, removeProfileEditImage);
    },
    [updateImage],
  );

  const retryImage = useCallback(
    (field: ImageField) => {
      const next = updateImage(field, retryProfileEditImageUpload);
      void uploadImage(field, next);
    },
    [updateImage, uploadImage],
  );

  const handleSaveFailure = useCallback(() => {
    setSubmitState({ kind: 'idle' });
    showToast('프로필을 저장하지 못했어요.', { tone: 'danger' });
  }, [showToast]);

  const handleChange = useCallback(
    (next: ProfileEditDraft) => {
      if (!areTagsEqual(value.tags, next.tags)) {
        setServerErrors((current) =>
          current?.tags === undefined ? current : { ...current, tags: undefined },
        );
      }
      setValue(next);
    },
    [value.tags],
  );

  const submit = useCallback(
    (draft: ProfileEditDraft) => {
      const avatarId = profileEditImageInput(avatarRef.current);
      const headerId = profileEditImageInput(headerRef.current);
      setServerErrors(undefined);
      setSubmitState({ kind: 'saving' });
      const requestGeneration = environmentGenerationRef?.current;
      commitUpdateProfile({
        variables: {
          input: {
            ...(avatarId === undefined ? {} : { avatarId }),
            bio: draft.bio.trim() || null,
            displayName: draft.displayName,
            ...(headerId === undefined ? {} : { headerId }),
            tags: [...draft.tags],
          },
        },
        onCompleted: (response, errors) => {
          if (errors?.length) {
            const tagsError = profileTagValidationError(errors);
            if (tagsError) {
              setServerErrors({ tags: tagsError });
              setSubmitState({ kind: 'idle' });
              return;
            }
            handleSaveFailure();
            return;
          }
          const savedDraft = {
            ...draft,
            tags: response.updateProfile.profile.tags?.map((tag) => tag.name) ?? draft.tags,
          };
          setValue(savedDraft);
          setCleanValue(savedDraft);
          setSubmitState({ kind: 'idle' });
          if (
            response.updateProfile.profile.id === profile.id &&
            environmentGenerationRef?.current === requestGeneration
          ) {
            trackAnalytics('profile_updated', {});
          }
          allowNextNavigation(() => {
            try {
              router.replace(`/${response.updateProfile.profile.relativeHandle}` as Href);
            } catch {}
          });
        },
        onError: handleSaveFailure,
      });
    },
    [
      allowNextNavigation,
      commitUpdateProfile,
      environmentGenerationRef,
      handleSaveFailure,
      profile.id,
      router,
    ],
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (Platform.OS === 'web') {
        releaseProfileEditImagePreview(avatarRef.current);
        releaseProfileEditImagePreview(headerRef.current);
      }
    };
  }, []);

  return (
    <>
      <ProfileEditScreen
        headingRef={headingRef}
        initialValue={cleanValue}
        onAvatarEdit={() => selectImage('avatar')}
        onAvatarRemove={() => removeImage('avatar')}
        onAvatarRetry={() => retryImage('avatar')}
        onBack={() =>
          router.canGoBack() ? router.back() : router.replace(`/${profile.relativeHandle}` as Href)
        }
        onChange={handleChange}
        onHeaderEdit={() => selectImage('header')}
        onHeaderRemove={() => removeImage('header')}
        onHeaderRetry={() => retryImage('header')}
        onSubmit={submit}
        serverErrors={serverErrors}
        submitState={submitState}
        value={{ ...value, avatar: avatar.presentation, header: header.presentation }}
      />
      <ProfileEditDiscardDialog {...dialogProps} returnFocusRef={headingRef} />
    </>
  );
}
