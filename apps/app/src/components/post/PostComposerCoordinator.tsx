import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { PropsWithChildren, RefObject } from 'react';
import type { ReplyComposerSurface_profile$key } from './__generated__/ReplyComposerSurface_profile.graphql';
import type { PostComposerCreatedPost } from './PostComposerController';
import type { ReplyComposerSurfaceHandle } from './ReplyComposerSurface';

export type PostComposerOwner = 'detail' | 'list';
export type PostComposerMode = 'edit' | 'quote' | 'reply';

type ActivePostComposer = {
  key: string;
  mode: PostComposerMode;
  owner?: PostComposerOwner;
};

export type PostComposerBinding = {
  expanded: boolean;
  onPostCreated: ((post: PostComposerCreatedPost) => void) | undefined;
  onPress: (owner?: PostComposerOwner) => void;
  onRequestClose: () => void;
  owner: PostComposerOwner;
  profile: ReplyComposerSurface_profile$key | null;
  surfaceRef?: RefObject<ReplyComposerSurfaceHandle | null>;
};

type PostComposerCoordinatorValue = {
  activeComposer: ActivePostComposer | null;
  activeSurfaceRef: RefObject<ReplyComposerSurfaceHandle | null>;
  close: () => void;
  onPostCreated: ((post: PostComposerCreatedPost) => void) | undefined;
  owner: PostComposerOwner;
  press: (key: string, mode: PostComposerMode, owner?: PostComposerOwner) => void;
  profile: ReplyComposerSurface_profile$key | null;
};

type PostComposerCoordinatorProviderProps = PropsWithChildren<{
  onPostCreated?: (post: PostComposerCreatedPost) => void;
  owner: PostComposerOwner;
  profile: ReplyComposerSurface_profile$key | null;
}>;

export const PostComposerCoordinatorContext = createContext<
  PostComposerCoordinatorValue | undefined
>(undefined);

export function PostComposerCoordinatorProvider({
  children,
  onPostCreated,
  owner,
  profile,
}: PostComposerCoordinatorProviderProps) {
  const [activeComposer, setActiveComposer] = useState<ActivePostComposer | null>(null);
  const activeComposerRef = useRef(activeComposer);
  const activeSurfaceRef = useRef<ReplyComposerSurfaceHandle>(null);
  activeComposerRef.current = activeComposer;

  useEffect(() => {
    if (profile === null) {
      setActiveComposer(null);
    }
  }, [profile]);

  const close = useCallback(() => setActiveComposer(null), []);
  const press = useCallback(
    (key: string, mode: PostComposerMode, ownerOverride?: PostComposerOwner) => {
      const nextComposer = { key, mode, owner: ownerOverride };
      const currentComposer = activeComposerRef.current;
      if (currentComposer === null) {
        setActiveComposer(nextComposer);
        return;
      }

      const sameComposer =
        currentComposer.key === nextComposer.key &&
        currentComposer.mode === nextComposer.mode &&
        (currentComposer.owner ?? owner) === (nextComposer.owner ?? owner);
      const activeSurface = activeSurfaceRef.current;
      if (!activeSurface) {
        if (owner === 'list') {
          setActiveComposer(sameComposer ? null : nextComposer);
        }
        return;
      }

      activeSurface.requestClose(sameComposer ? undefined : () => setActiveComposer(nextComposer));
    },
    [owner],
  );
  const value = useMemo<PostComposerCoordinatorValue>(
    () => ({ activeComposer, activeSurfaceRef, close, onPostCreated, owner, press, profile }),
    [activeComposer, close, onPostCreated, owner, press, profile],
  );

  return (
    <PostComposerCoordinatorContext.Provider value={value}>
      {children}
    </PostComposerCoordinatorContext.Provider>
  );
}

export function useOptionalPostComposerBinding(
  key: string,
  mode: PostComposerMode = 'reply',
): PostComposerBinding | null {
  const coordinator = useContext(PostComposerCoordinatorContext);
  if (coordinator === undefined) {
    return null;
  }
  const expanded =
    coordinator.activeComposer?.key === key && coordinator.activeComposer.mode === mode;
  return {
    expanded,
    onPostCreated: coordinator.onPostCreated,
    onPress: (ownerOverride?: PostComposerOwner) => {
      if (coordinator.profile) {
        coordinator.press(key, mode, ownerOverride);
      }
    },
    onRequestClose: coordinator.close,
    owner: expanded ? (coordinator.activeComposer?.owner ?? coordinator.owner) : coordinator.owner,
    profile: coordinator.profile,
    ...(expanded ? { surfaceRef: coordinator.activeSurfaceRef } : {}),
  };
}

export function usePostComposerBinding(
  key: string,
  mode: PostComposerMode = 'reply',
): PostComposerBinding {
  const binding = useOptionalPostComposerBinding(key, mode);
  if (binding === null) {
    throw new Error('Post Composer 표현부에는 PostComposerCoordinatorProvider가 필요합니다.');
  }
  return binding;
}
