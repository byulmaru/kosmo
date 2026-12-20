import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

export const dragActivationDelayMs = 250;

export const dragCancelDistancePx = 8;
export const dragScale = 1.05;

export const dropAnimationMs = 160;

export type MediaReorderItemProps = {
  readonly accessibilityLabel: string;
  readonly children: ReactNode;
  readonly count: number;
  readonly disabled: boolean;
  readonly index: number;
  readonly itemKey: string;
  readonly onMove?: (key: string, toIndex: number) => void;
  readonly step: number;
  readonly style: StyleProp<ViewStyle>;
};

export function resolveMediaDropIndex(
  index: number,
  count: number,
  translationX: number,
  step: number,
): number {
  'worklet';
  const offset = Math.max(-index, Math.min(count - 1 - index, Math.round(translationX / step)));
  return index + offset;
}

export function getMediaReorderShift(
  index: number,
  fromIndex: number,
  targetIndex: number,
  step: number,
): number {
  'worklet';
  if (index === fromIndex) {
    return 0;
  }
  if (fromIndex < targetIndex && index > fromIndex && index <= targetIndex) {
    return -step;
  }
  if (targetIndex < fromIndex && index >= targetIndex && index < fromIndex) {
    return step;
  }
  return 0;
}

export function getMediaDropResidual(
  index: number,
  target: number,
  translationX: number,
  step: number,
): number {
  'worklet';
  return translationX - (target - index) * step;
}
