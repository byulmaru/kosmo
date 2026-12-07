import { useRef } from 'react';
import { Platform } from 'react-native';
import { ConfirmationContent } from '../ui/ConfirmationContent';
import { ModalSheet } from '../ui/ModalSheet';
import type { RefObject } from 'react';
import type { View } from 'react-native';

type FocusableRef = RefObject<{ focus: () => void } | null>;

type ProfileEditDiscardDialogProps = {
  onContinue: () => void;
  onDiscard: () => void;
  returnFocusRef?: FocusableRef;
  visible: boolean;
};

export function ProfileEditDiscardDialog({
  onContinue,
  onDiscard,
  returnFocusRef,
  visible,
}: ProfileEditDiscardDialogProps) {
  const continueRef = useRef<View>(null);

  return (
    <ModalSheet
      onClose={onContinue}
      onDismiss={Platform.OS === 'web' ? () => returnFocusRef?.current?.focus() : undefined}
      onShow={() => continueRef.current?.focus()}
      title="변경사항을 버릴까요?"
      visible={visible}
    >
      <ConfirmationContent
        cancelLabel="계속 편집"
        cancelRef={continueRef}
        confirmLabel="버리기"
        message="저장하지 않은 변경사항이 사라져요."
        onCancel={onContinue}
        onConfirm={onDiscard}
        tone="danger"
      />
    </ModalSheet>
  );
}
