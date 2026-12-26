import assert from 'node:assert/strict';
import { before, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ElementType } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type * as LoadingIndicatorModule from './LoadingIndicator';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TextHost = 'Text' as unknown as ElementType;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);

mockModule('react-native', {
  ActivityIndicator: 'ActivityIndicator',
  Text: TextHost,
});
mockModule('@/theme/ThemeProvider', { useReducedMotion: () => true });

let LoadingIndicator: typeof LoadingIndicatorModule.LoadingIndicator;

before(async () => {
  ({ LoadingIndicator } = await import('./LoadingIndicator'));
});

function render(props: Parameters<typeof LoadingIndicatorModule.LoadingIndicator>[0]) {
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(LoadingIndicator, props));
  });
  assert.ok(renderer);
  return renderer;
}

test('labelled static dots are a native accessibility element unless the caller hides them', () => {
  for (const accessible of [undefined, false]) {
    const renderer = render({ accessibilityLabel: '게시글을 불러오는 중', accessible });
    assert.equal(renderer.root.findByType(TextHost).props.accessible, accessible ?? true);
    act(() => renderer.unmount());
  }
});
