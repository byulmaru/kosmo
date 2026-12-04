import { XIcon } from 'lucide-react-native';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRelayEnvironment } from 'react-relay';
import { useNavigationGuard } from '@/components/shell/NavigationGuardContext';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { ModalOverlay } from '@/components/ui/ModalOverlay';
import { ModalSheetHost } from '@/components/ui/ModalSheetHost';
import { OverlayBackdrop, useOverlayLifecycle } from '@/components/ui/Overlay';
import { ToastProvider, useToast } from '@/components/ui/ToastProvider';
import { useSafeAreaPadding } from '@/components/ui/useSafeAreaPadding';
import { requestStoreReview } from '@/lib/storeReview';
import { useRelayEnvironmentGeneration } from '@/relay/RelayEnvironmentBoundary';
import { useElevation, useTheme } from '@/theme/ThemeProvider';
import { fontFamilies, layoutRecipes, radii, spacing, typography } from '@/theme/tokens';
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
  setHasUnsavedChanges: (hasUnsavedChanges: boolean) => void;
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
  const theme = useTheme();
  const elevation = useElevation();
  const { register: registerNavigationGuard } = useNavigationGuard();
  const { showToast } = useToast();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [submitting, setSubmitting] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(true);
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
  const safeAreaStyle = useSafeAreaPadding(presentation === 'fullscreen' ? 0 : spacing.lg);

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
      if (!hasUnsavedChanges) {
        closeImmediately(onClosed);
        return;
      }
      closeAfterDiscardRef.current = onClosed;
      setDiscardConfirmOpen(true);
    },
    [closeImmediately, discardConfirmOpen, hasUnsavedChanges, submitting],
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
    <View style={[styles.confirmBackdrop, { backgroundColor: theme.overlayScrim }]}>
      <View
        accessibilityLabel={discardTitle}
        accessibilityViewIsModal
        onAccessibilityEscape={continueEditing}
        ref={discardConfirmRef}
        role="alertdialog"
        style={[
          styles.confirm,
          elevation.overlay,
          { backgroundColor: theme.backgroundElevated, borderColor: theme.borderDefault },
        ]}
      >
        <Text
          accessibilityRole="header"
          style={[styles.confirmTitle, { color: theme.foregroundPrimary }]}
        >
          {discardTitle}
        </Text>
        <Text style={[styles.confirmDescription, { color: theme.foregroundSecondary }]}>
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
      </View>
    </View>
  ) : null;

  const closeControlSize = Platform.OS === 'ios' ? 44 : Platform.OS === 'android' ? 48 : 36;

  const renderSurface: ComposerRenderSurface = ({ form, mediaEditorOpen }) => (
    <View
      accessible={false}
      accessibilityViewIsModal
      onAccessibilityEscape={requestNativeBack}
      ref={dialogRef}
      style={[
        styles.dialog,
        elevation.overlay,
        presentation === 'fullscreen' ? styles.fullscreen : styles.modal,
        Platform.OS === 'web' && presentation === 'modal' ? styles.webModal : null,
        mediaEditorOpen && Platform.OS === 'web' && presentation === 'modal'
          ? styles.webMediaEditorDialog
          : null,
        {
          backgroundColor: theme.backgroundElevated,
          borderColor: theme.borderDefault,
        },
      ]}
      testID={dialogTestID}
    >
      <View style={styles.contentFrame}>
        <View
          accessibilityElementsHidden={discardConfirmOpen}
          aria-hidden={discardConfirmOpen || undefined}
          importantForAccessibility={discardConfirmOpen ? 'no-hide-descendants' : 'auto'}
          style={[styles.main, discardConfirmOpen ? styles.mainBlocked : null]}
        >
          {presentation === 'modal' ? (
            <View style={[styles.header, { borderColor: theme.borderDefault }]}>
              <Text
                accessibilityRole="header"
                style={[styles.title, { color: theme.foregroundPrimary }]}
              >
                {title}
              </Text>
              <IconButton
                accessibilityLabel="닫기"
                disabled={submitting}
                hitSlop={4}
                onPress={() => requestClose()}
                style={[
                  styles.closeButton,
                  {
                    height: closeControlSize,
                    transform: [{ translateY: -closeControlSize / 2 }],
                    width: closeControlSize,
                  },
                ]}
                targetSize={closeControlSize}
                visualSize={closeControlSize}
                visualStyle={styles.close}
              >
                <XIcon color={theme.foregroundPrimary} size={20} strokeWidth={2} />
              </IconButton>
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
    </View>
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
    setHasUnsavedChanges,
    setSubmitting,
    showToast,
  };

  const content = (
    <ToastProvider>
      <View
        accessible={false}
        style={[
          styles.backdrop,
          presentation === 'fullscreen' ? styles.fullscreenBackdrop : null,
          Platform.OS === 'web' && presentation === 'modal' ? styles.webModalBackdrop : null,
          safeAreaStyle,
          { backgroundColor: theme.overlayScrim },
        ]}
      >
        {Platform.OS === 'web' ? (
          <OverlayBackdrop
            onRequestClose={handleOverlayRequestClose}
            style={StyleSheet.absoluteFill}
            testID={backdropTestID}
          />
        ) : null}
        {children(controls)}
      </View>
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

const styles = StyleSheet.create({
  backdrop: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: spacing.lg,
  },
  webModalBackdrop: { justifyContent: 'flex-start' },
  fullscreenBackdrop: { padding: 0 },
  dialog: {
    borderWidth: 1,
    maxHeight: '85dvh' as never,
    overflow: 'hidden',
  },
  modal: {
    borderRadius: radii.lg,
    maxHeight: 'min(720px, 85dvh)' as never,
    width: 600,
  },
  webModal: {
    marginTop: spacing.xxl,
    maxHeight: 'calc(100% - 64px)' as never,
    overflow: 'clip' as never,
  },
  webMediaEditorDialog: {
    height: 678,
    maxWidth: 'min(920px, calc(100vw - 48px))' as never,
    width: '100%',
  },
  fullscreen: {
    borderRadius: 0,
    borderWidth: 0,
    height: '100%',
    maxHeight: '100%',
    width: '100%',
  },
  contentFrame: { flex: 1, minHeight: 0, width: '100%' },
  main: { flex: 1, minHeight: 0, width: '100%' },
  mainBlocked: { pointerEvents: 'none' },
  composerFrame: { flex: 1, minHeight: 0 },
  header: {
    alignItems: 'center',
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    minHeight: 56,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    position: 'relative',
    width: '100%',
  },
  title: { fontFamily: fontFamilies.ui, fontWeight: '800', ...typography.lg },
  closeButton: { position: 'absolute', right: spacing.lg, top: '50%' },
  close: { alignItems: 'center', justifyContent: 'center' },
  confirmBackdrop: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    zIndex: 100,
  },
  confirm: {
    borderRadius: radii.lg,
    borderWidth: 1,
    gap: spacing.md,
    maxWidth: 420,
    padding: spacing.xl,
    width: '100%',
  },
  confirmTitle: { fontFamily: fontFamilies.ui, fontWeight: '800', ...typography.lg },
  confirmDescription: { fontFamily: fontFamilies.ui, ...typography.sm },
  confirmActions: { ...layoutRecipes.dialogActions },
});
