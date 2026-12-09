import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

// 길게 누른 뒤에만 끌기가 시작되어야 갤러리의 가로 스크롤과 탭이 그대로 동작한다.
export const dragActivationDelayMs = 250;
// 끌기 시작 전 이 거리 이상 움직이면 탭이나 스크롤로 보고 끌기를 취소한다. 웹과 네이티브가 같은 기준을 써야 한다.
export const dragCancelDistancePx = 8;
export const dragScale = 1.05;
// 놓은 뒤 끌던 항목을 새 칸으로 미끄러뜨리는 시간이다. 옆 칸 이동과 맞춰야 중간에 튀지 않는다.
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

// 끌고 있는 항목이 fromIndex에서 targetIndex로 옮겨질 때, 끌지 않는 항목이 비켜 줄 거리다.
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

// 순서를 바로 바꾼 뒤에도 끌던 위치에서 새 칸까지 남은 거리를 돌려준다. 이 값에서 0으로 미끄러지면 화면이 끊기지 않는다.
export function getMediaDropResidual(
  index: number,
  target: number,
  translationX: number,
  step: number,
): number {
  'worklet';
  return translationX - (target - index) * step;
}
