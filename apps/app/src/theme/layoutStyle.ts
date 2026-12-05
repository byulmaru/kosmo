import type { TextStyle, ViewStyle } from 'react-native';

// 기본 컴포넌트가 받는 style은 배치만 정한다. 시각 키는 scripts/eslint-ui-contract.mjs의
// VISUAL_STYLE_KEY와 같은 기준이며, StyleSheet.create로 만든 값도 걸러내도록 never로 막는다.
type VisualStyleKey =
  | 'boxShadow'
  | 'color'
  | 'elevation'
  | 'opacity'
  | 'overlayColor'
  | `background${string}`
  | `border${string}`
  | `experimental_background${string}`
  | `font${string}`
  | `outline${string}`
  | `shadow${string}`
  | `tint${string}`;

type TextOnlyVisualStyleKey =
  | 'includeFontPadding'
  | 'letterSpacing'
  | 'lineHeight'
  | `textDecoration${string}`
  | `textShadow${string}`;

type Without<T, Key extends string> = {
  [K in keyof T as K extends Key ? never : K]: T[K];
} & { [K in Key]?: never };

export type LayoutStyle = Without<ViewStyle, VisualStyleKey>;

export type TextLayoutStyle = Without<TextStyle, VisualStyleKey | TextOnlyVisualStyleKey>;
