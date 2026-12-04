import { createContext, useContext } from 'react';
import type { ComponentType, PropsWithChildren, RefObject } from 'react';
import type { View as NativeView } from 'react-native';

export type PostMediaViewerSession = Readonly<{
  mediaOwnerPostId: string;
  onDeleted?: () => void;
  originControl: RefObject<NativeView | null>;
  selectedIndex: number;
  surfacePostId: string;
}>;

export type PostMediaViewerHostComponent = ComponentType<PropsWithChildren>;

type OpenViewer = (session: PostMediaViewerSession) => void;

export const PostMediaViewerHostContext = createContext<OpenViewer | null>(null);

// Navigation inside the viewer must close it before the destination commits; closing on
// actionDispatched lets the Modal focus trap steal focus from the destination heading.
export const PostMediaViewerNavigationCloseContext = createContext<(() => void) | undefined>(
  undefined,
);

export function usePostMediaViewerHost(): OpenViewer {
  const openViewer = useContext(PostMediaViewerHostContext);
  if (!openViewer) {
    throw new Error('Post Media Viewer launcher에는 PostMediaViewerHostProvider가 필요합니다.');
  }
  return openViewer;
}
