import assert from 'node:assert/strict';
import { before, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ElementType } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type * as ToastProviderModule from './ToastProvider';

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let entered = false;
const PressableHost = 'Pressable' as unknown as ElementType;
const TextHost = 'Text' as unknown as ElementType;

mockModule('react-native', {
  Animated: { View: 'AnimatedView' },
  Platform: { OS: 'web' },
  Pressable: PressableHost,
  StyleSheet: { absoluteFill: {}, create: <T>(styles: T) => styles },
  Text: 'Text',
  useWindowDimensions: () => ({ width: 1400 }),
  View: 'View',
});
mockModule('react-native-safe-area-context', { useSafeAreaInsets: () => ({ bottom: 0 }) });
mockModule('@/theme/ThemeProvider', {
  useElevation: () => ({ floating: {} }),
  useTheme: () => ({}),
});
mockModule('@/theme/tokens', {
  breakpoints: { compact: 768 },
  radius: { 12: 12 },
  space: { 4: 4, 8: 8, 12: 12, 16: 16 },
  textStyles: { uiCopyM: {}, uiLabelM: {} },
});
mockModule('@/theme/useOverlayMotion', {
  useToastMotion: (visible: boolean) => ({
    entered: visible && entered,
    mounted: visible,
    progress: { interpolate: () => 0 },
  }),
});

let toastProviderModule: typeof ToastProviderModule | undefined;

before(async () => {
  toastProviderModule = await import('./ToastProvider');
});

test('다른 토스트가 잠시 표시된 뒤 지속 재시도 토스트를 복원하고 정리할 수 있다', async () => {
  assert.ok(toastProviderModule);
  const { ToastProvider, useToast } = toastProviderModule;
  let api: ReturnType<typeof useToast> | undefined;
  function Harness() {
    api = useToast();
    return null;
  }
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(createElement(ToastProvider, null, createElement(Harness)));
  });
  const hasMessage = (message: string) =>
    renderer.root.findAllByType(TextHost).some((node) => node.props.children === message);

  let dismissPersistent: (() => void) | undefined;
  let dismissTemporary: (() => void) | undefined;
  await act(async () => {
    dismissPersistent = api?.showToast('페이지 재시도', {
      action: { label: '다시 시도', onPress: () => undefined },
      persistent: true,
      tone: 'danger',
    });
    dismissTemporary = api?.showToast('북마크 실패', { tone: 'danger' });
  });
  assert.equal(hasMessage('북마크 실패'), true);
  await act(async () => dismissTemporary?.());
  assert.equal(hasMessage('페이지 재시도'), true);
  await act(async () => dismissPersistent?.());
  assert.equal(hasMessage('페이지 재시도'), false);

  await act(async () => {
    dismissPersistent = api?.showToast('이전 화면 재시도', { persistent: true, tone: 'danger' });
    dismissTemporary = api?.showToast('다른 알림', { tone: 'info' });
  });
  await act(async () => dismissPersistent?.());
  await act(async () => dismissTemporary?.());
  assert.equal(hasMessage('이전 화면 재시도'), false);
  assert.equal(hasMessage('다른 알림'), false);
  await act(async () => renderer.unmount());
});

test('실패 토스트 도중 도착한 지속 재시도는 기존 표시 시간이 끝난 뒤 복원된다', async () => {
  assert.ok(toastProviderModule);
  const { ToastProvider, useToast } = toastProviderModule;
  let api: ReturnType<typeof useToast> | undefined;
  function Harness() {
    api = useToast();
    return null;
  }
  mock.timers.enable({ apis: ['setTimeout'] });
  entered = true;
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(createElement(ToastProvider, null, createElement(Harness)));
    });
    const hasMessage = (message: string) =>
      renderer!.root.findAllByType(TextHost).some((node) => node.props.children === message);
    await act(async () => {
      api?.showToast('팔로우 실패', { tone: 'danger' });
    });
    await act(async () => mock.timers.tick(1000));
    let dismissPersistent: (() => void) | undefined;
    await act(async () => {
      dismissPersistent = api?.showToast('페이지 재시도', {
        action: { label: '다시 시도', onPress: () => undefined },
        persistent: true,
        tone: 'danger',
      });
    });
    assert.equal(hasMessage('팔로우 실패'), true);
    assert.equal(hasMessage('페이지 재시도'), false);
    await act(async () => mock.timers.tick(1999));
    assert.equal(hasMessage('팔로우 실패'), true);
    await act(async () => mock.timers.tick(1));
    assert.equal(hasMessage('팔로우 실패'), false);
    assert.equal(hasMessage('페이지 재시도'), true);
    await act(async () => mock.timers.tick(3000));
    assert.equal(hasMessage('페이지 재시도'), true);
    await act(async () => dismissPersistent?.());
    assert.equal(hasMessage('페이지 재시도'), false);
  } finally {
    await act(async () => renderer?.unmount());
    mock.timers.reset();
    entered = false;
  }
});

test('복원 전 정리한 지속 재시도는 실패 토스트가 끝나도 다시 나타나지 않는다', async () => {
  assert.ok(toastProviderModule);
  const { ToastProvider, useToast } = toastProviderModule;
  let api: ReturnType<typeof useToast> | undefined;
  function Harness() {
    api = useToast();
    return null;
  }
  mock.timers.enable({ apis: ['setTimeout'] });
  entered = true;
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(createElement(ToastProvider, null, createElement(Harness)));
    });
    await act(async () => {
      api?.showToast('팔로우 실패', { tone: 'danger' });
    });
    await act(async () => mock.timers.tick(1000));
    let dismissPersistent: (() => void) | undefined;
    await act(async () => {
      dismissPersistent = api?.showToast('페이지 재시도', {
        persistent: true,
        tone: 'danger',
      });
    });
    await act(async () => dismissPersistent?.());
    assert.equal(
      renderer!.root.findAllByType(TextHost).some((node) => node.props.children === '팔로우 실패'),
      true,
    );
    await act(async () => mock.timers.tick(2000));
    assert.ok(
      !renderer!.root
        .findAllByType(TextHost)
        .some(({ props }) => ['팔로우 실패', '페이지 재시도'].includes(props.children)),
    );
  } finally {
    await act(async () => renderer?.unmount());
    mock.timers.reset();
    entered = false;
  }
});

test('action toast invokes once and its stale callbacks do not dismiss a replacement', async () => {
  assert.ok(toastProviderModule);
  const { ToastProvider, useToast } = toastProviderModule;
  let api: ReturnType<typeof useToast> | undefined;
  let actionCalls = 0;
  let dismissOriginal: (() => void) | undefined;
  let dismissReplacement: (() => void) | undefined;
  function Harness() {
    api = useToast();
    return null;
  }

  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(createElement(ToastProvider, null, createElement(Harness)));
  });
  await act(async () => {
    dismissOriginal = api?.showToast('다시 시도해 주세요.', {
      action: {
        label: '다시 시도',
        onPress: () => {
          actionCalls++;
          dismissReplacement = api?.showToast('새 알림', { tone: 'info' });
        },
      },
      persistent: true,
      tone: 'danger',
    });
  });

  const action = renderer?.root
    .findAllByType(PressableHost)
    .find((node) => node.props.accessibilityRole === 'button');
  assert.ok(action);
  const onPress = action.props.onPress as () => void;
  await act(async () => {
    onPress();
    onPress();
    dismissOriginal?.();
  });
  assert.equal(actionCalls, 1);
  assert.equal(
    renderer?.root.findAllByType(TextHost).some((node) => node.props.children === '새 알림'),
    true,
  );

  await act(async () => dismissReplacement?.());
  assert.equal(
    renderer?.root.findAllByType(TextHost).some(({ props }) => props.children === '새 알림'),
    false,
  );

  await act(async () => renderer?.unmount());
});
