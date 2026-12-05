import { createRef } from 'react';
import { StyleSheet } from 'react-native';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Text } from '@/components/ui/Text';
import { TextLink } from '@/components/ui/TextLink';
import type { Text as NativeText, View } from 'react-native';
import type { LayoutStyle, TextLayoutStyle } from '@/theme/layoutStyle';

const sheet = StyleSheet.create({
  layoutOnly: { flex: 1, gap: 8, minHeight: 48, paddingHorizontal: 16 },
  withBackground: { backgroundColor: 'red', flex: 1 },
  withBorder: { borderRadius: 8, borderWidth: 1 },
  withShadow: { boxShadow: '0 2px 8px 0 rgba(0, 0, 0, 0.1)' },
  withTextVisual: { fontSize: 14, textAlign: 'center' },
});

export const layoutStyle: LayoutStyle = sheet.layoutOnly;
export const textAlign: TextLayoutStyle = { textAlign: 'center' };

// @ts-expect-error A StyleSheet value with a background color is not layout-only.
export const background: LayoutStyle = sheet.withBackground;
// @ts-expect-error Border width and radius are visual keys.
export const border: LayoutStyle = sheet.withBorder;
// @ts-expect-error Shadows are visual keys.
export const shadow: LayoutStyle = sheet.withShadow;
// @ts-expect-error Fresh literals with visual keys are rejected too.
export const opacity: LayoutStyle = { opacity: 0.5 };
// @ts-expect-error Font and text color belong to Text variant and tone.
export const font: TextLayoutStyle = sheet.withTextVisual;
// @ts-expect-error Line height belongs to Text variant.
export const lineHeight: TextLayoutStyle = { lineHeight: 20 };
// @ts-expect-error Text decoration belongs to TextLink.
export const decoration: TextLayoutStyle = { textDecorationLine: 'underline' };

const textRef = createRef<NativeText>();
const viewRef = createRef<View>();

export function ComponentsAcceptLayoutStyle() {
  return (
    <PressableSurface
      accessibilityLabel="열기"
      ref={viewRef}
      style={[sheet.layoutOnly, { alignSelf: 'center' }]}
    >
      <Text style={[textAlign, { marginTop: 4 }]}>
        <TextLink ref={textRef} style={{ textAlign: 'right' }}>
          링크
        </TextLink>
      </Text>
    </PressableSurface>
  );
}

export function ComponentsRejectVisualStyle() {
  return (
    <>
      {/* @ts-expect-error PressableSurface owns its background. */}
      <PressableSurface style={{ backgroundColor: 'red' }} />
      {/* @ts-expect-error Text color is chosen by tone. */}
      <Text style={{ color: 'red' }}>색</Text>
      {/* @ts-expect-error Font size is chosen by variant. */}
      <Text style={{ fontSize: 40 }}>크기</Text>
      {/* @ts-expect-error TextLink color is owned by the link tokens. */}
      <TextLink style={{ color: 'red' }}>링크</TextLink>
      {/* @ts-expect-error PressableSurface does not accept function styles. */}
      <PressableSurface style={() => ({ flex: 1 })} />
    </>
  );
}
