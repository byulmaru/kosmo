import assert from 'node:assert/strict';
import { afterEach, before, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { colors } from '@/theme/tokens';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { ProfileNameBlock as ProfileNameBlockExport } from './ProfileNameBlock';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

mockModule('expo-router', { Link: 'Link' });
mockModule('react-native', {
  StyleSheet: { create: <T>(styles: T) => styles },
  Text: 'Text',
  View: 'View',
});
mockModule('react-relay', {
  graphql: () => ({}),
  useFragment: () => ({
    displayName: '아주 긴 표시 이름이 한 줄을 넘을 수 있습니다',
    relativeHandle: '@very-long-relative-handle-that-must-stay-on-one-line',
  }),
});
mockModule('@/theme/ThemeProvider', { useTheme: () => colors.light });
mockModule('@/components/ui/PressableSurface', { PressableSurface: 'PressableSurface' });
const textContent = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textContent).join('');
let ProfileNameBlock: typeof ProfileNameBlockExport;
let renderer: ReactTestRenderer | null = null;

before(async () => {
  ({ ProfileNameBlock } = await import('./ProfileNameBlock'));
});

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
  mock.restoreAll();
});

test('hero는 heading이 아니어도 이름을 보여준다', async () => {
  await act(async () => {
    renderer = create(
      createElement(ProfileNameBlock, { heading: false, profile: {} as never, variant: 'hero' }),
    );
  });

  assert.ok(renderer);
  const name = renderer.root.findAll((node) => (node.type as unknown) === 'Text')[0];
  assert.ok(name);
  assert.equal(name.props.accessibilityRole, undefined);
  assert.equal(textContent(name), '아주 긴 표시 이름이 한 줄을 넘을 수 있습니다');
});
