import assert from 'node:assert/strict';
import { before, mock, test } from 'node:test';
import { createElement, createRef } from 'react';
import { act, create } from 'react-test-renderer';
import type { ComponentProps, ElementType } from 'react';
import type { Surface as SurfaceExport } from './Surface';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);
const ViewHost = 'View' as unknown as ElementType;

mockModule('react-native', { View: 'View' });
mockModule('@/theme/ThemeProvider', {
  useElevation: () => ({ overlay: { elevation: 8 } }),
  useTheme: () => ({
    backgroundElevated: 'elevated',
    feedbackDangerSubtle: 'danger-subtle',
    feedbackDangerText: 'danger-text',
    overlayScrim: 'scrim-color',
    stateHover: 'hover-color',
  }),
});
mockModule('@/theme/tokens', {
  borderWidths: { 1: 1 },
  radius: { 16: 16 },
  space: { 8: 8 },
});

let Surface: typeof SurfaceExport;

before(async () => {
  ({ Surface } = await import('./Surface'));
});

function renderStyle(props: Partial<ComponentProps<typeof SurfaceExport>>) {
  let renderer!: ReturnType<typeof create>;
  act(() => {
    renderer = create(createElement(Surface, props));
  });
  return Object.assign(
    {},
    ...(renderer.root.findByType(ViewHost).props.style as unknown[]).filter(Boolean),
  ) as Record<string, unknown>;
}

test('scrim tone paints the overlay scrim color', () => {
  assert.equal(renderStyle({ tone: 'scrim' }).backgroundColor, 'scrim-color');
});

test('danger tone and border paint the feedback colors', () => {
  const style = renderStyle({ border: 'danger', tone: 'dangerSubtle' });
  assert.equal(style.backgroundColor, 'danger-subtle');
  assert.equal(style.borderColor, 'danger-text');
});

test('hover tone paints the state hover color', () => {
  assert.equal(renderStyle({ tone: 'hover' }).backgroundColor, 'hover-color');
});

test('right corners round only the right side', () => {
  const style = renderStyle({ corners: 'right', radius: 16 });
  assert.equal(style.borderTopRightRadius, 16);
  assert.equal(style.borderBottomRightRadius, 16);
  assert.equal(style.borderTopLeftRadius, 0);
  assert.equal(style.borderBottomLeftRadius, 0);
  assert.equal(style.borderRadius, undefined);
});

test('default corners keep one radius on every corner', () => {
  const style = renderStyle({ radius: 16 });
  assert.equal(style.borderRadius, 16);
  assert.equal(style.borderTopLeftRadius, undefined);
});

test('forwards the ref to the underlying view', () => {
  const ref = createRef<unknown>();
  const node = { name: 'view-node' };
  act(() => {
    create(createElement(Surface, { ref: ref as never }), { createNodeMock: () => node });
  });
  assert.equal(ref.current, node);
});
