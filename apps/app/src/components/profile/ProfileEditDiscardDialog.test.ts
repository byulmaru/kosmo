import assert from 'node:assert/strict';
import { afterEach, before, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type { ProfileEditDiscardDialog as ProfileEditDiscardDialogExport } from './ProfileEditDiscardDialog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

mockModule('react-native', { Platform: { OS: 'web' } });
mockModule(new URL('../ui/ModalSheet.tsx', import.meta.url), {
  ModalSheet: ({ children, ...props }: { children?: ReactNode }) =>
    createElement('ModalSheet', props, children),
});
mockModule(new URL('../ui/ConfirmationContent.tsx', import.meta.url), {
  ConfirmationContent: (props: object) => createElement('ConfirmationContent', props),
});

let ProfileEditDiscardDialog: typeof ProfileEditDiscardDialogExport;
let renderer: ReactTestRenderer | null = null;

before(async () => {
  ({ ProfileEditDiscardDialog } = await import('./ProfileEditDiscardDialog'));
});

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
  mock.restoreAll();
});

test('이탈 확인 dialog에서 계속 편집과 버리기를 실행한다', async () => {
  const onContinue = mock.fn();
  const onDiscard = mock.fn();
  await act(async () => {
    renderer = create(
      createElement(ProfileEditDiscardDialog, { onContinue, onDiscard, visible: true }),
    );
  });
  assert.ok(renderer);

  const dialog = renderer.root.findByType('ModalSheet' as never);
  assert.equal(dialog.props.title, '변경사항을 버릴까요?');
  assert.equal(dialog.props.visible, true);
  const content = renderer.root.findByType('ConfirmationContent' as never);
  assert.equal(content.props.cancelLabel, '계속 편집');
  assert.equal(content.props.confirmLabel, '버리기');
  assert.equal(content.props.tone, 'danger');

  await act(async () => content.props.onCancel());
  await act(async () => content.props.onConfirm());
  assert.equal(onContinue.mock.callCount(), 1);
  assert.equal(onDiscard.mock.callCount(), 1);
});

test('배경 탭 같은 닫기 요청은 계속 편집으로 처리한다', async () => {
  const onContinue = mock.fn();
  await act(async () => {
    renderer = create(
      createElement(ProfileEditDiscardDialog, {
        onContinue,
        onDiscard: () => undefined,
        visible: true,
      }),
    );
  });
  assert.ok(renderer);

  const modal = renderer.root.findByType('ModalSheet' as never);
  await act(async () => modal.props.onClose());
  assert.equal(onContinue.mock.callCount(), 1);
});
