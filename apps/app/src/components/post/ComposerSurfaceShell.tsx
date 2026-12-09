import { XIcon } from 'lucide-react-native';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRelayEnvironment } from 'react-relay';
import { useNavigationGuard } from '@/components/shell/NavigationGuardContext';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { ModalOverlay } from '@/components/ui/ModalOverlay';
import { ModalSheetHost } from '@/components/ui/ModalSheetHost';
import { OverlayBackdrop, useOverlayLifecycle } from '@/components/ui/Overlay';
import { OverlayPortalProvider } from '@/components/ui/OverlayPortal';
import { Separator } from '@/components/ui/Separator';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { ToastProvider, useToast } from '@/components/ui/ToastProvider';
import { useSafeAreaPadding } from '@/components/ui/useSafeAreaPadding';
import { requestStoreReview } from '@/lib/storeReview';
import { useRelayEnvironmentGeneration } from '@/relay/RelayEnvironmentBoundary';
import { borderWidths, layoutRecipes, space } from '@/theme/tokens';
import { getReplySurfacePresentation } from './replySurface';
import type { ForwardedRef, ReactNode, RefObject } from 'react';
import type { TextInput, View as NativeView } from 'react-native';
import type { OverlayCloseReason } from '@/components/ui/Overlay';
import type { PostComposerCreatedPost } from './PostComposerController';

type ToastShower = ReturnType<typeof useToast>['showToast'];
type ComposerRenderSurface = (props: { form: ReactNode; mediaEditorOpen: boolean }) => ReactNode;

export type ComposerSurfaceHandle = {
  requestClose: (onClosed?: () => void) => void;
};

export type ComposerSurfaceControls = Readonly<{
  close: () => void;
  contextGuard: RefObject<number>;
  editorRef: RefObject<TextInput | null>;
  handlePostCreated: (
    post: PostComposerCreatedPost,
    onFinished: (post: PostComposerCreatedPost) => void,
  ) => void;
  presentation: ReturnType<typeof getReplySurfacePresentation>;
  registerNativeBackHandler: (handler: (() => void) | null) => void;
  renderSurface: ComposerRenderSurface;
  requestClose: () => void;
  setSubmitting: (submitting: boolean) => void;
  showToast: ToastShower;
}>;

type ComposerSurfaceShellProps = {
  backdropTestID: string;
  children: (controls: ComposerSurfaceControls) => ReactNode;
  dialogLabel: string;
  dialogTestID: string;
  discardDescription: string;
  discardTitle: string;
  identity: string;
  onRequestClose: (willContinue?: boolean) => void;
  open: boolean;
  title: string;
  triggerRef?: RefObject<NativeView | null>;
};

export const ComposerSurfaceShell = forwardRef<ComposerSurfaceHandle, ComposerSurfaceShellProps>(
  function ComposerSurfaceShell(props, ref) {
    const environment = useRelayEnvironment();
    const environmentGenerationRef = useRelayEnvironmentGeneration();
    const environmentRef = useRef(environment);
    const identityRef = useRef(props.identity);
    const contextGuard = useRef(0);

    if (!environmentGenerationRef && environmentRef.current !== environment) {
      environmentRef.current = environment;
      contextGuard.current += 1;
    }
    if (identityRef.current !== props.identity) {
      identityRef.current = props.identity;
      contextGuard.current += 1;
    }

    return (
      <ComposerSurfaceContents
        {...props}
        contextGuard={contextGuard}
        key={`${contextGuard.current}:${environmentGenerationRef?.current ?? 0}`}
        surfaceRef={ref}
      />
    );
  },
);

type ComposerSurfaceContentsProps = ComposerSurfaceShellProps & {
  contextGuard: RefObject<number>;
  surfaceRef: ForwardedRef<ComposerSurfaceHandle>;
};

type PendingCreatedPost = Readonly<{
  onFinished: (post: PostComposerCreatedPost) => void;
  post: PostComposerCreatedPost;
}>;

function ComposerSurfaceContents({
  backdropTestID,
  children,
  contextGuard,
  dialogLabel,
  dialogTestID,
  discardDescription,
  discardTitle,
  identity,
  onRequestClose,
  open,
  surfaceRef,
  title,
  triggerRef,
}: ComposerSurfaceContentsProps) {
  const { register: registerNavigationGuard } = useNavigationGuard();
  const { showToast } = useToast();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [submitting, setSubmitting] = useState(false);
  const [pendingCreatedPost, setPendingCreatedPost] = useState<PendingCreatedPost | null>(null);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const discardConfirmRef = useRef<NativeView>(null);
  const editorRef = useRef<TextInput>(null);
  const nativeBackHandlerRef = useRef<(() => void) | null>(null);
  const closeAfterDiscardRef = useRef<(() => void) | undefined>(undefined);
  const restoreTriggerFocusRef = useRef(true);
  const replyPlatform =
    Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : ('web' as const);
  const presentation = getReplySurfacePresentation(replyPlatform, width);
  const webOverlayOpen = open && Platform.OS === 'web';
  const safeAreaStyle = useSafeAreaPadding(presentation === 'fullscreen' ? 0 : space[16]);

  useEffect(() => {
    if (open) {
      setSubmitting(false);
      setDiscardConfirmOpen(false);
      closeAfterDiscardRef.current = undefined;
    }
  }, [identity, open]);

  const closeImmediately = useCallback(
    (onClosed?: () => void) => {
      setDiscardConfirmOpen(false);
      closeAfterDiscardRef.current = undefined;
      restoreTriggerFocusRef.current = onClosed === undefined;
      onRequestClose(onClosed !== undefined);
      onClosed?.();
    },
    [onRequestClose],
  );

  const requestClose = useCallback(
    (onClosed?: () => void) => {
      if (submitting || discardConfirmOpen) {
        return;
      }
      closeAfterDiscardRef.current = onClosed;
      setDiscardConfirmOpen(true);
    },
    [closeImmediately, discardConfirmOpen, submitting],
  );
  const continueEditing = useCallback(() => {
    closeAfterDiscardRef.current = undefined;
    setDiscardConfirmOpen(false);
    requestAnimationFrame(() => editorRef.current?.focus());
  }, []);
  const requestNavigation = useCallback(
    (action: () => void) => {
      if (submitting) {
        return true;
      }
      if (nativeBackHandlerRef.current) {
        nativeBackHandlerRef.current();
        return true;
      }
      if (discardConfirmOpen) {
        return true;
      }
      requestClose(action);
      return true;
    },
    [discardConfirmOpen, requestClose, submitting],
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    return registerNavigationGuard(requestNavigation);
  }, [open, registerNavigationGuard, requestNavigation]);

  useImperativeHandle(surfaceRef, () => ({ requestClose }), [requestClose]);

  const requestNativeBack = useCallback(() => {
    if (submitting) {
      return;
    }
    if (discardConfirmOpen) {
      continueEditing();
      return;
    }
    if (nativeBackHandlerRef.current) {
      nativeBackHandlerRef.current();
      return;
    }
    requestClose();
  }, [continueEditing, discardConfirmOpen, requestClose, submitting]);
  const registerNativeBackHandler = useCallback((handler: (() => void) | null) => {
    nativeBackHandlerRef.current = handler;
  }, []);
  const handleOverlayRequestClose = useCallback(
    (reason: OverlayCloseReason) => {
      if (reason === 'escape' && discardConfirmOpen) {
        continueEditing();
        return;
      }
      requestClose();
    },
    [continueEditing, discardConfirmOpen, requestClose],
  );
  const { dialogRef } = useOverlayLifecycle({
    focusScopeRef: discardConfirmOpen ? discardConfirmRef : undefined,
    onRequestClose: handleOverlayRequestClose,
    open: webOverlayOpen,
    shouldRestoreFocus: () => restoreTriggerFocusRef.current,
    triggerFocusRef: triggerRef as unknown as RefObject<HTMLElement | null> | undefined,
  });

  const handlePostCreated = useCallback(
    (post: PostComposerCreatedPost, onFinished: (post: PostComposerCreatedPost) => void) => {
      if (Platform.OS !== 'web') {
        setPendingCreatedPost({ onFinished, post });
        return;
      }
      onFinished(post);
    },
    [],
  );

  const handleNativeModalDismiss = useCallback(() => {
    if (!pendingCreatedPost) {
      return;
    }
    setPendingCreatedPost(null);
    pendingCreatedPost.onFinished(pendingCreatedPost.post);
    void requestStoreReview();
  }, [pendingCreatedPost]);

  useEffect(() => {
    if (!discardConfirmOpen || Platform.OS !== 'web') {
      return;
    }
    const frame = requestAnimationFrame(() => {
      const confirm = discardConfirmRef.current as unknown as HTMLElement | null;
      confirm?.querySelector<HTMLElement>('button:not([disabled])')?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [discardConfirmOpen]);

  if (!open && Platform.OS === 'web') {
    return null;
  }

  const discardConfirm = discardConfirmOpen ? (
    <Surface style={styles.confirmBackdrop} tone="scrim">
      <Surface
        accessibilityLabel={discardTitle}
        accessibilityViewIsModal
        border="default"
        elevation="overlay"
        onAccessibilityEscape={continueEditing}
        padding={24}
        radius={16}
        ref={discardConfirmRef}
        role="alertdialog"
        style={styles.confirm}
        tone="elevated"
      >
        <Text variant="headingS">{discardTitle}</Text>
        <Text tone="secondary" variant="copyM">
          {discardDescription}
        </Text>
        <View style={styles.confirmActions}>
          <Button onPress={continueEditing} tone="secondary">
            계속 작성
          </Button>
          <Button onPress={() => closeImmediately(closeAfterDiscardRef.current)} tone="danger">
            작성 취소
          </Button>
        </View>
      </Surface>
    </Surface>
  ) : null;

  const renderSurface: ComposerRenderSurface = ({ form, mediaEditorOpen }) => (
    <Surface
      accessible={false}
      accessibilityViewIsModal
      border={presentation === 'fullscreen' ? undefined : 'default'}
      elevation="overlay"
      onAccessibilityEscape={requestNativeBack}
      radius={presentation === 'fullscreen' ? undefined : 16}
      ref={dialogRef}
      style={[
        styles.dialog,
        presentation === 'fullscreen' ? styles.fullscreen : styles.modal,
        Platform.OS === 'web' && presentation === 'modal' ? styles.webModal : null,
        mediaEditorOpen && Platform.OS === 'web' && presentation === 'modal'
          ? styles.webMediaEditorDialog
          : null,
      ]}
      testID={dialogTestID}
      tone="elevated"
    >
      {/* 메뉴 포털이 다이얼로그 포커스 범위 안에 있어야 Escape가 메뉴만 닫는다. */}
      <OverlayPortalProvider hostRef={dialogRef}>
        <View style={styles.contentFrame}>
          <View
            accessibilityElementsHidden={discardConfirmOpen}
            aria-hidden={discardConfirmOpen || undefined}
            importantForAccessibility={discardConfirmOpen ? 'no-hide-descendants' : 'auto'}
            style={[styles.main, discardConfirmOpen ? styles.mainBlocked : null]}
          >
            {presentation === 'modal' ? (
              <View>
                <View style={styles.header}>
                  <Text variant="headingS">{title}</Text>
                  <IconButton
                    accessibilityLabel="닫기"
                    disabled={submitting}
                    hitSlop={4}
                    onPress={() => requestClose()}
                    size={closeControlSize}
                    style={styles.closeButton}
                  >
                    <Icon icon={XIcon} size={20} />
                  </IconButton>
                </View>
                <Separator tone="default" />
              </View>
            ) : null}
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'height' : undefined}
              keyboardVerticalOffset={insets.top}
              style={styles.composerFrame}
            >
              {form}
            </KeyboardAvoidingView>
          </View>
          {discardConfirm}
        </View>
      </OverlayPortalProvider>
    </Surface>
  );

  const controls: ComposerSurfaceControls = {
    close: closeImmediately,
    contextGuard,
    editorRef,
    handlePostCreated,
    presentation,
    registerNativeBackHandler,
    renderSurface,
    requestClose,
    setSubmitting,
    showToast,
  };

  const content = (
    <ToastProvider>
      <Surface
        accessible={false}
        style={[
          styles.backdrop,
          presentation === 'fullscreen' ? styles.fullscreenBackdrop : null,
          Platform.OS === 'web' && presentation === 'modal' ? styles.webModalBackdrop : null,
          safeAreaStyle,
        ]}
        tone="scrim"
      >
        {Platform.OS === 'web' ? (
          <OverlayBackdrop
            onRequestClose={handleOverlayRequestClose}
            style={StyleSheet.absoluteFill}
            testID={backdropTestID}
          />
        ) : null}
        {children(controls)}
      </Surface>
    </ToastProvider>
  );

  if (Platform.OS === 'web') {
    return (
      <ModalSheetHost
        accessibilityLabel={dialogLabel}
        animationType="none"
        interactionDisabled={pendingCreatedPost !== null}
        navigationBarTranslucent
        onDismiss={undefined}
        onRequestClose={() => undefined}
        onShow={() => requestAnimationFrame(() => editorRef.current?.focus())}
        role="dialog"
        statusBarTranslucent
        transparent
        visible={pendingCreatedPost === null}
      >
        {content}
      </ModalSheetHost>
    );
  }

  return (
    <ModalOverlay
      accessibilityLabel={dialogLabel}
      dismissDisabled={submitting}
      onDismiss={handleNativeModalDismiss}
      onRequestClose={requestNativeBack}
      onShow={() => requestAnimationFrame(() => editorRef.current?.focus())}
      presentation="fullscreen"
      role="dialog"
      visible={open && pendingCreatedPost === null}
    >
      {open ? content : null}
    </ModalOverlay>
  );
}

const closeControlSize = 36;
const modalHeaderHeight = 56;

const styles = StyleSheet.create({
  backdrop: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: space[16],
  },
  webModalBackdrop: { justifyContent: 'flex-start' },
  fullscreenBackdrop: { padding: 0 },
  dialog: {
    maxHeight: '85dvh' as never,
    overflow: 'hidden',
  },
  modal: {
    maxHeight: 'min(720px, 85dvh)' as never,
    width: 600,
  },
  webModal: {
    marginTop: space[32],
    maxHeight: 'calc(100% - 64px)' as never,
    overflow: 'clip' as never,
  },
  webMediaEditorDialog: {
    height: 678,
    maxWidth: 'min(920px, calc(100vw - 48px))' as never,
    width: '100%',
  },
  fullscreen: {
    height: '100%',
    maxHeight: '100%',
    width: '100%',
  },
  contentFrame: { flex: 1, minHeight: 0, width: '100%' },
  main: { flex: 1, minHeight: 0, width: '100%' },
  mainBlocked: { pointerEvents: 'none' },
  composerFrame: { flex: 1, minHeight: 0 },
  // 아래 구분선 1px이 따로 붙어 전체 높이가 56이 되도록 그만큼 뺀다.
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    minHeight: modalHeaderHeight - borderWidths[1],
    paddingHorizontal: space[16],
    paddingVertical: space[8],
    position: 'relative',
    width: '100%',
  },
  closeButton: {
    position: 'absolute',
    right: space[16],
    top: '50%',
    transform: [{ translateY: -closeControlSize / 2 }],
  },
  confirmBackdrop: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space[16],
    zIndex: 100,
  },
  confirm: {
    gap: space[12],
    maxWidth: 420,
    width: '100%',
  },
  confirmActions: { ...layoutRecipes.dialogActions },
});
