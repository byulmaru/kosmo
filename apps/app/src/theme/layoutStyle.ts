import type { TextStyle, ViewStyle } from 'react-native';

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
