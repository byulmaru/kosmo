import assert from 'node:assert/strict';
import { afterEach, before, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { colors } from '@/theme/tokens';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { TimestampText as TimestampTextExport } from '@/components/ui/TimestampText';
import type { PostEditedMarker as PostEditedMarkerExport } from './PostEditedMarker';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

mockModule('react-native', { Text: 'Text' });
mockModule('@/theme/ThemeProvider', { useTheme: () => colors.light });

let PostEditedMarker: typeof PostEditedMarkerExport;
let TimestampText: typeof TimestampTextExport;
let renderer: ReactTestRenderer | null = null;

before(async () => {
  ({ PostEditedMarker } = await import('./PostEditedMarker'));
  ({ TimestampText } = await import('@/components/ui/TimestampText'));
});

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
});

const flatten = (style: unknown): Record<string, unknown> =>
  Array.isArray(style)
    ? Object.assign({}, ...style.map(flatten))
    : ((style as Record<string, unknown> | null | undefined) ?? {});

const hostText = (root: ReactTestInstance, testID: string): ReactTestInstance => {
  // 합성 컴포넌트(TimestampText, ui Text)에는 style prop이 없으므로 실제로 그려진 host Text를 본다.
  const matches = root.findAll(
    (node) => (node.type as unknown) === 'Text' && node.props.testID === testID,
  );
  assert.equal(matches.length, 1, `host Text with testID ${testID}`);
  return matches[0]!;
};

test('the edited marker keeps the timestamp size and color inside a raw native timestamp', async () => {
  await act(async () => {
    renderer = create(
      createElement(
        TimestampText,
        { testID: 'timestamp' },
        '1시간',
        createElement(PostEditedMarker),
      ),
    );
  });

  const root = renderer!.root;
  const timestamp = flatten(hostText(root, 'timestamp').props.style);
  const marker = flatten(hostText(root, 'post-edited-marker').props.style);
  for (const key of ['color', 'fontSize', 'lineHeight', 'fontFamily', 'fontWeight']) {
    assert.notEqual(timestamp[key], undefined, `timestamp ${key} is rendered`);
    assert.notEqual(marker[key], undefined, `marker ${key} is rendered`);
    assert.equal(marker[key], timestamp[key], key);
  }
});
