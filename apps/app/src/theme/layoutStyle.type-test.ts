import { createRef } from 'react';
import type { Text as NativeText, View } from 'react-native';
import type { PressableSurfaceProps } from '@/components/ui/PressableSurface';
import type { SeparatorProps } from '@/components/ui/Separator';
import type { SurfaceProps } from '@/components/ui/Surface';
import type { TextProps } from '@/components/ui/Text';
import type { TextLinkProps } from '@/components/ui/TextLink';
import type { LayoutStyle, TextLayoutStyle } from '@/theme/layoutStyle';

const layoutOnly = { flex: 1, gap: 8, minHeight: 48, paddingHorizontal: 16 } satisfies LayoutStyle;
const withBackground = { backgroundColor: 'red', flex: 1 };
const withBorder = { borderRadius: 8, borderWidth: 1 };
const withShadow = { boxShadow: '0 2px 8px 0 rgba(0, 0, 0, 0.1)' };
const withTextVisual = { fontSize: 14, textAlign: 'center' };

export const layoutStyle: LayoutStyle = layoutOnly;
export const textAlign: TextLayoutStyle = { textAlign: 'center' };

// @ts-expect-error A value with a background color is not layout-only.
export const background: LayoutStyle = withBackground;
// @ts-expect-error Border width and radius are visual keys.
export const border: LayoutStyle = withBorder;
// @ts-expect-error Shadows are visual keys.
export const shadow: LayoutStyle = withShadow;
// @ts-expect-error Fresh literals with visual keys are rejected too.
export const opacity: LayoutStyle = { opacity: 0.5 };
// @ts-expect-error Font and text color belong to Text variant and tone.
export const font: TextLayoutStyle = withTextVisual;
// @ts-expect-error Line height belongs to Text variant.
export const lineHeight: TextLayoutStyle = { lineHeight: 20 };
// @ts-expect-error Text decoration belongs to TextLink.
export const decoration: TextLayoutStyle = { textDecorationLine: 'underline' };

export const viewRef: PressableSurfaceProps['ref'] = createRef<View>();
export const textRef: TextLinkProps['ref'] = createRef<NativeText>();

export const pressableStyle: PressableSurfaceProps['style'] = [layoutOnly, { alignSelf: 'center' }];
export const textStyle: TextProps['style'] = [textAlign, { marginTop: 4 }];
export const linkStyle: TextLinkProps['style'] = { textAlign: 'right' };

// @ts-expect-error PressableSurface owns its background.
export const pressableBackground: PressableSurfaceProps['style'] = { backgroundColor: 'red' };
// @ts-expect-error Text color is chosen by tone.
export const textColor: TextProps['style'] = { color: 'red' };
// @ts-expect-error Font size is chosen by variant.
export const textFontSize: TextProps['style'] = { fontSize: 40 };
// @ts-expect-error TextLink color is owned by the link tokens.
export const linkColor: TextLinkProps['style'] = { color: 'red' };
// @ts-expect-error PressableSurface does not accept function styles.
export const pressableFunction: PressableSurfaceProps['style'] = () => ({ flex: 1 });

export const surfaceStyle: SurfaceProps['style'] = [layoutOnly, { alignSelf: 'center' }];
export const separatorStyle: SeparatorProps['style'] = { marginVertical: 8 };

// @ts-expect-error Surface owns its background through tone.
export const surfaceBackground: SurfaceProps['style'] = { backgroundColor: 'red' };
// @ts-expect-error Surface owns its border through border.
export const surfaceBorder: SurfaceProps['style'] = withBorder;
// @ts-expect-error Surface owns its shadow through elevation.
export const surfaceShadow: SurfaceProps['style'] = withShadow;
// @ts-expect-error Separator owns its color through tone.
export const separatorColor: SeparatorProps['style'] = { backgroundColor: 'red' };
// @ts-expect-error Separator thickness is a border token.
export const separatorBorder: SeparatorProps['style'] = { borderWidth: 2 };
