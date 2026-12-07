import assert from 'node:assert/strict';
import { before, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ElementType } from 'react';
import type { DrawerLayout as DrawerLayoutExport } from './DrawerLayout';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);
const DrawerHost = 'Drawer' as unknown as ElementType;

mockModule('react-native-drawer-layout', { Drawer: 'Drawer' });
mockModule('@/theme/ThemeProvider', {
  useElevation: () => ({ overlay: { elevation: 8 } }),
  useTheme: () => ({ backgroundElevated: 'elevated', overlayScrim: 'scrim-color' }),
});
mockModule('@/theme/tokens', { radius: { 16: 16 } });

let DrawerLayout: typeof DrawerLayoutExport;

before(async () => {
  ({ DrawerLayout } = await import('./DrawerLayout'));
});

test('themes the drawer panel and overlay and keeps the caller drawer props', () => {
  const onClose = () => undefined;
  let renderer!: ReturnType<typeof create>;
  act(() => {
    renderer = create(
      createElement(DrawerLayout, {
        children: null,
        drawerWidth: 300,
        onClose,
        onOpen: () => undefined,
        open: true,
        renderDrawerContent: () => null,
      }),
    );
  });
  const drawer = renderer.root.findByType(DrawerHost);
  const panel = Object.assign({}, ...(drawer.props.drawerStyle as object[]));

  assert.equal(drawer.props.open, true);
  assert.equal(drawer.props.onClose, onClose);
  assert.equal(panel.backgroundColor, 'elevated');
  assert.equal(panel.elevation, 8);
  assert.equal(panel.width, 300);
  assert.equal(panel.borderTopRightRadius, 16);
  assert.equal(panel.borderTopLeftRadius, undefined);
  assert.equal(drawer.props.overlayStyle.backgroundColor, 'scrim-color');
});
