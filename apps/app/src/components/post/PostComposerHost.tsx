import { XIcon } from 'lucide-react-native';
import { useCallback, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { ModalOverlay } from '@/components/ui/ModalOverlay';
import { ModalSheetHost } from '@/components/ui/ModalSheetHost';
import { OverlayBackdrop, useOverlayLifecycle } from '@/components/ui/Overlay';
import { OverlayPortal, OverlayPortalProvider } from '@/components/ui/OverlayPortal';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Separator } from '@/components/ui/Separator';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { ToastProvider, useToast } from '@/components/ui/ToastProvider';
import { useSafeAreaPadding } from '@/components/ui/useSafeAreaPadding';
import { requestStoreReview } from '@/lib/storeReview';
import { space } from '@/theme/tokens';
import { PostComposerController } from './PostComposerController';
import type { RefObject } from 'react';
import type { OverlayCloseReason } from '@/components/ui/Overlay';
import type { PostComposer_profile$key } from './__generated__/PostComposer_profile.graphql';
import type { PostComposerProfileRef } from './PostComposerProfileSwitcher';

export type PostComposerHostMode = 'mobile' | 'overlay' | 'rail';
export type PostComposerHostCloseReason = 'created' | 'dismiss';

type PostComposerHostProps = {
  fallbackFocusRef?: RefObject<HTMLElement | null>;
  onRequestClose: (reason: PostComposerHostCloseReason) => void;
  open: boolean;
  profile: PostComposer_profile$key;
  profiles?: readonly PostComposerProfileRef[];
  triggerFocusRef?: RefObject<HTMLElement | null>;
} & ({ mode: 'rail'; onExpand: () => void } | { mode: 'mobile' | 'overlay'; onExpand?: never });

type PostComposerRequestCloseReason = PostComposerHostCloseReason | OverlayCloseReason;

export function PostComposerHost({
  fallbackFocusRef,
  mode,
  onExpand,
  onRequestClose,
  open,
  profile,
  profiles,
  triggerFocusRef,
}: PostComposerHostProps) {
  const insets = useSafeAreaInsets();
  const [submitting, setSubmitting] = useState(false);
  const [awaitingNativeDismiss, setAwaitingNativeDismiss] = useState(false);
  const { showToast } = useToast();
  const web = Platform.OS === 'web';
  const nativeMobile = !web && mode === 'mobile';
  const composerSurfaceTone =
    mode === 'rail' ? 'surface' : mode === 'mobile' ? 'canvas' : 'elevated';
  const overlayVisible = mode !== 'rail' && open;
  const nativeModalVisible = overlayVisible && !awaitingNativeDismiss;
  const active = mode === 'rail' || overlayVisible;
  const safeAreaStyle = useSafeAreaPadding(mode === 'mobile' ? 0 : space[16]);
  const expandControlRef = useRef<View>(null);
  const nativeBackHandlerRef = useRef<(() => void) | null>(null);
  const requestClose = useCallback(
    (reason: PostComposerRequestCloseReason = 'dismiss') => {
      if (reason !== 'created' && submitting) {
        return;
      }
      onRequestClose(reason === 'created' ? 'created' : 'dismiss');
    },
    [onRequestClose, submitting],
  );
  const requestNativeBack = useCallback(() => {
    if (submitting) {
      return;
    }
    if (nativeBackHandlerRef.current) {
      nativeBackHandlerRef.current();
      return;
    }
    requestClose('native-back');
  }, [requestClose, submitting]);
  const registerNativeBackHandler = useCallback((handler: (() => void) | null) => {
    nativeBackHandlerRef.current = handler;
  }, []);
  const handleNativePostCreated = useCallback(() => {
    setAwaitingNativeDismiss(true);
  }, []);
  const handleNativeDismiss = useCallback(() => {
    if (!awaitingNativeDismiss) {
      return;
    }
    setAwaitingNativeDismiss(false);
    requestClose('created');
    showToast('게시했어요', { tone: 'success' });
    void requestStoreReview();
  }, [awaitingNativeDismiss, requestClose, showToast]);
  const { dialogRef } = useOverlayLifecycle({
    fallbackFocusRef,
    onRequestClose: requestClose,
    open: overlayVisible,
    preferredFocusRef: expandControlRef,
    triggerFocusRef,
  });

  const header =
    mode === 'overlay' ? (
      <View>
        <View style={styles.header}>
          <Text variant="headingS">글쓰기</Text>
          <IconButton
            accessibilityLabel="글쓰기 닫기"
            disabled={submitting}
            onPress={() => requestClose()}
            size={40}
            style={styles.closeButton}
          >
            <Icon icon={XIcon} size={20} />
          </IconButton>
        </View>
        <Separator />
      </View>
    ) : null;

  const composer = (
    <ToastProvider
      renderToast={
        web && mode !== 'rail'
          ? (toast) => (
              <OverlayPortalProvider hostRef={dialogRef}>
                <OverlayPortal>{toast}</OverlayPortal>
              </OverlayPortalProvider>
            )
          : undefined
      }
    >
      <PostComposerController
        expandControlRef={expandControlRef}
        expanded={overlayVisible}
        focusOnMount={overlayVisible}
        onPostCreated={web ? undefined : handleNativePostCreated}
        onPostRequestAccepted={() => requestClose('created')}
        onSubmittingChange={setSubmitting}
        profile={profile}
        profiles={profiles}
        registerNativeBackHandler={registerNativeBackHandler}
        renderSurface={({ form, mediaEditorOpen }) => {
          const surface = (
            <Surface
              accessibilityLabel={!web && overlayVisible ? '글쓰기' : undefined}
              accessibilityViewIsModal={!web && overlayVisible}
              aria-modal={(!web && overlayVisible) || undefined}
              border={mode === 'overlay' ? 'default' : undefined}
              elevation={mode !== 'rail' && !nativeMobile ? 'overlay' : undefined}
              onAccessibilityEscape={requestNativeBack}
              radius={mode === 'overlay' ? 16 : undefined}
              ref={dialogRef}
              role={!web && overlayVisible ? 'dialog' : undefined}
              style={[
                styles.dialog,
                mode === 'rail'
                  ? styles.railDialog
                  : mode === 'mobile'
                    ? styles.mobileDialog
                    : styles.overlayDialog,
                web && mode === 'overlay' ? styles.webOverlayDialog : null,
                mediaEditorOpen && web && mode === 'overlay' ? styles.mediaEditorDialog : null,
              ]}
              testID={mode === 'rail' ? 'post-composer-rail' : 'post-composer-dialog'}
              tone={composerSurfaceTone}
            >
              <Surface
                radius={mode === 'overlay' ? 16 : undefined}
                style={[
                  styles.clippedSurface,
                  mode === 'mobile' || (mediaEditorOpen && web && mode === 'overlay')
                    ? styles.composerFrameFill
                    : null,
                ]}
              >
                <OverlayPortalProvider hostRef={dialogRef}>
                  {header}
                  <KeyboardAvoidingView
                    behavior="height"
                    keyboardVerticalOffset={insets.top}
                    style={[
                      styles.composerFrame,
                      mode === 'mobile' || (mediaEditorOpen && web && mode === 'overlay')
                        ? styles.composerFrameFill
                        : null,
                    ]}
                  >
                    {form}
                  </KeyboardAvoidingView>
                </OverlayPortalProvider>
              </Surface>
            </Surface>
          );

          if (!web) {
            return surface;
          }

          const host = (
            <Surface
              accessibilityElementsHidden={!active}
              aria-hidden={!active || undefined}
              pointerEvents={active ? 'auto' : 'none'}
              style={[
                mode === 'rail' ? styles.railHost : styles.webOverlayHost,
                mode === 'mobile' ? styles.webMobileHost : null,
                mode !== 'rail' ? safeAreaStyle : null,
                !active ? styles.hiddenHost : null,
              ]}
              tone={mode !== 'rail' ? 'scrim' : undefined}
            >
              {mode !== 'rail' ? (
                <OverlayBackdrop
                  onRequestClose={requestClose}
                  style={StyleSheet.absoluteFill}
                  testID="post-composer-backdrop"
                />
              ) : null}
              {surface}
            </Surface>
          );

          return mode === 'rail' ? (
            host
          ) : (
            <ModalSheetHost
              accessibilityLabel="글쓰기"
              animationType="none"
              interactionDisabled={!overlayVisible}
              role="dialog"
              transparent
              visible={overlayVisible}
            >
              {host}
            </ModalSheetHost>
          );
        }}
        {...(mode === 'rail'
          ? { onExpand, onRequestClose: requestClose, presentation: mode }
          : { onRequestClose: requestClose, presentation: mode })}
      />
    </ToastProvider>
  );

  if (!web) {
    return (
      <ModalOverlay
        accessibilityLabel="글쓰기"
        dismissDisabled={submitting}
        onDismiss={handleNativeDismiss}
        onRequestClose={requestNativeBack}
        presentation="fullscreen"
        iosPresentationStyle={nativeMobile ? 'fullScreen' : 'overFullScreen'}
        role="dialog"
        visible={nativeModalVisible}
      >
        {mode === 'mobile' ? (
          <Surface style={[styles.nativeMobileSurface, safeAreaStyle]} tone="canvas">
            {composer}
          </Surface>
        ) : (
          <Surface style={styles.nativeScrim} tone="scrim">
            <OverlayBackdrop
              onRequestClose={requestClose}
              style={[styles.nativeBackdrop, safeAreaStyle]}
              testID="post-composer-backdrop"
            >
              <PressableSurface
                feedback="none"
                focusable={false}
                onPress={(event) => event.stopPropagation()}
                style={styles.nativeDialogWrap}
              >
                {composer}
              </PressableSurface>
            </OverlayBackdrop>
          </Surface>
        )}
      </ModalOverlay>
    );
  }

  return composer;
}

const styles = StyleSheet.create({
  railHost: { minWidth: 0, width: '100%' },
  webOverlayHost: {
    alignSelf: 'stretch',
    alignItems: 'center',
    flex: 1,
    justifyContent: 'flex-start',
    minHeight: 0,
    padding: space[16],
    zIndex: 100,
  },
  webMobileHost: { alignItems: 'stretch', padding: 0 },
  hiddenHost: { display: 'none' },
  nativeScrim: { flex: 1 },
  nativeBackdrop: { flex: 1, justifyContent: 'center' },
  nativeDialogWrap: { flex: 1, justifyContent: 'center' },
  nativeMobileSurface: { flex: 1 },
  // Only the visual surface clips; dropdown portals stay in the existing dialog focus scope.
  dialog: { minHeight: 0, overflow: 'visible', position: 'relative' },
  clippedSurface: { minHeight: 0, flexShrink: 1, overflow: 'hidden' },
  railDialog: { width: '100%' },
  overlayDialog: {
    marginTop: space[32],
    maxWidth: 640,
    maxHeight: 'calc(100dvh - 96px)' as never,
    width: '100%',
  },
  webOverlayDialog: { maxHeight: 'calc(100% - 64px)' as never },
  mediaEditorDialog: {
    height: 678,
    maxWidth: 'min(920px, calc(100vw - 48px))' as never,
  },
  mobileDialog: { height: '100%', width: '100%' },
  header: {
    alignItems: 'center',
    height: 63,
    justifyContent: 'center',
  },
  closeButton: { position: 'absolute', right: space[16], top: space[12] },
  composerFrame: { flexShrink: 1, minHeight: 0 },
  composerFrameFill: { flex: 1 },
});
