import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useElevation, useReducedMotion } from '@/theme/ThemeProvider';
import {
  dragActivationDelayMs,
  dragCancelDistancePx,
  dragScale,
  dropAnimationMs,
  getMediaDropResidual,
  getMediaReorderShift,
  resolveMediaDropIndex,
} from './mediaReorder';
import type { Dispatch, SetStateAction } from 'react';
import type { PointerEvent, ScrollViewProps, ViewStyle } from 'react-native';
import type { MediaReorderItemProps } from './mediaReorder';

type PointerGesture = {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly target: Element | null;
  currentX: number;
  dragging: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
  detach: () => void;
};

type WindowPointer = {
  readonly pointerId: number;
  readonly clientX: number;
  readonly clientY: number;
};

type MediaReorderDrag = {
  readonly fromIndex: number;
  readonly targetIndex: number;
};

// 놓은 뒤 끌던 항목이 새 칸에서 이전 위치로부터 남은 거리만큼 떨어져 있다가 0으로 미끄러진다.
type MediaDropSettle = {
  readonly itemKey: string;
  readonly residual: number;
  readonly animate: boolean;
};

type MediaReorderContextValue = {
  readonly drag: MediaReorderDrag | null;
  readonly setDrag: Dispatch<SetStateAction<MediaReorderDrag | null>>;
};

// 옆 칸들이 끌기 위치에 맞춰 비켜 가려면 갤러리 하나가 끌기 상태를 가지고 아이템에 내려줘야 한다.
const MediaReorderContext = createContext<MediaReorderContextValue>({
  drag: null,
  setDrag: () => undefined,
});

export const MediaReorderGallery = forwardRef<ScrollView, ScrollViewProps>(
  function MediaReorderGallery(props, ref) {
    const [drag, setDrag] = useState<MediaReorderDrag | null>(null);
    const value = useMemo(() => ({ drag, setDrag }), [drag]);

    return (
      <MediaReorderContext.Provider value={value}>
        <ScrollView {...props} ref={ref} />
      </MediaReorderContext.Provider>
    );
  },
);

export function MediaReorderItem({
  accessibilityLabel,
  children,
  count,
  disabled,
  index,
  itemKey,
  onMove,
  step,
  style,
}: MediaReorderItemProps) {
  const reducedMotion = useReducedMotion();
  const elevation = useElevation();
  const { drag, setDrag } = useContext(MediaReorderContext);
  const canReorder = onMove !== undefined && !disabled && count > 1;
  const gestureRef = useRef<PointerGesture | null>(null);
  // 창 이벤트 핸들러가 놓는 순간의 최신 값을 읽도록 렌더마다 갱신한다.
  const latestRef = useRef({ count, index, itemKey, onMove, step });
  latestRef.current = { count, index, itemKey, onMove, step };
  // 끌고 있을 때는 포인터를 따라가는 위치다.
  const [dragX, setDragX] = useState<number | null>(null);
  const [settle, setSettle] = useState<MediaDropSettle | null>(null);
  const settling = settle !== null && settle.itemKey === itemKey ? settle : null;

  // 놓은 직후에는 전환 없이 남은 거리에 두고, 다음 프레임에 전환을 켜서 0으로 보낸다.
  // 같은 프레임에 두 값을 쓰면 브라우저가 중간 위치를 계산하지 않아 전환이 생기지 않는다.
  useLayoutEffect(() => {
    if (settle === null || settle.animate) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      setSettle((current) => (current ? { ...current, animate: true } : current));
    });
    return () => cancelAnimationFrame(frame);
  }, [settle]);

  useEffect(() => {
    if (settle === null || !settle.animate) {
      return;
    }
    const timer = setTimeout(() => setSettle(null), dropAnimationMs);
    return () => clearTimeout(timer);
  }, [settle]);

  // 끌기 중이던 항목을 비활성화하면 드롭 콜백을 부르지 않고 끌기 상태만 지운다.
  const resetDrag = useCallback(() => {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    if (gesture) {
      if (gesture.timer !== undefined) {
        clearTimeout(gesture.timer);
      }
      gesture.detach();
    }

    if (gesture?.dragging) {
      setDragX(null);
      setDrag(null);
    }
  }, [setDrag]);

  useEffect(() => {
    if (!canReorder) {
      resetDrag();
    }
  }, [canReorder, resetDrag]);

  useEffect(() => resetDrag, [resetDrag]);

  const cancelGesture = () => {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    if (!gesture) {
      return;
    }
    if (gesture.timer !== undefined) {
      clearTimeout(gesture.timer);
    }
    gesture.detach();
    if (gesture.dragging) {
      setDragX(null);
      setDrag(null);
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    const { button, clientX, clientY, pointerId, pointerType } = event.nativeEvent;
    // 터치는 미디어 편집 버튼으로 재정렬하므로 여기서는 끌기를 시작하지 않는다.
    if (!canReorder || pointerType === 'touch' || button !== 0) {
      return;
    }
    // 이전 제스처가 창 리스너 없이 남으면 끌기 상태가 굳으므로 먼저 정리한다.
    cancelGesture();
    if (gestureRef.current === null && drag?.fromIndex === index) {
      setDragX(null);
      setDrag(null);
    }

    const gesture: PointerGesture = {
      currentX: clientX,
      dragging: false,
      detach: () => undefined,
      pointerId,
      startX: clientX,
      startY: clientY,
      target: event.currentTarget as unknown as Element | null,
      timer: undefined,
    };

    // 누른 채 움직이지 않으면 안쪽 버튼이 탭을 받아야 하므로 이 시점에는 캡처하지 않는다.
    const onWindowPointerMove = (move: WindowPointer) => {
      if (move.pointerId !== gesture.pointerId || gestureRef.current !== gesture) {
        return;
      }
      gesture.currentX = move.clientX;
      const translationX = move.clientX - gesture.startX;
      const translationY = move.clientY - gesture.startY;
      if (gesture.dragging) {
        const { count: latestCount, index: latestIndex, step: latestStep } = latestRef.current;
        const targetIndex = resolveMediaDropIndex(
          latestIndex,
          latestCount,
          translationX,
          latestStep,
        );
        setDragX(translationX);
        setDrag((current) =>
          current && current.targetIndex !== targetIndex ? { ...current, targetIndex } : current,
        );
        return;
      }
      if (gesture.timer !== undefined) {
        // 길게 누르기 전에 움직이면 탭이나 스크롤이므로 끌기 후보를 버린다.
        if (Math.hypot(translationX, translationY) > dragCancelDistancePx) {
          cancelGesture();
        }
        return;
      }
      // 세로 스크롤과 겹치지 않도록 가로 이동이 우세할 때만 끌기를 시작한다.
      if (
        Math.abs(translationX) > dragCancelDistancePx &&
        Math.abs(translationX) > Math.abs(translationY)
      ) {
        gesture.dragging = true;
        // 포인터가 아이템 밖으로 나가도 이동과 놓기 이벤트를 계속 받기 위해 끌기 시작 시점에만 캡처한다.
        gesture.target?.setPointerCapture?.(gesture.pointerId);
        const { index: latestIndex } = latestRef.current;
        setDragX(translationX);
        setDrag({ fromIndex: latestIndex, targetIndex: latestIndex });
      }
    };

    const onWindowPointerUp = (up: WindowPointer) => {
      if (up.pointerId !== gesture.pointerId || gestureRef.current !== gesture) {
        return;
      }
      if (!gesture.dragging) {
        cancelGesture();
        return;
      }

      gestureRef.current = null;
      gesture.detach();
      const {
        count: latestCount,
        index: latestIndex,
        itemKey: latestKey,
        onMove: latestOnMove,
        step: latestStep,
      } = latestRef.current;
      const translationX = up.clientX - gesture.startX;
      const targetIndex = resolveMediaDropIndex(latestIndex, latestCount, translationX, latestStep);

      // 순서는 놓는 즉시 바꾸고, 시각적 연속성은 남은 거리로 이어 간다.
      if (targetIndex !== latestIndex) {
        latestOnMove?.(latestKey, targetIndex);
      }
      setDragX(null);
      setDrag(null);

      if (reducedMotion) {
        setSettle(null);
        return;
      }
      setSettle({
        animate: false,
        itemKey: latestKey,
        residual: getMediaDropResidual(latestIndex, targetIndex, translationX, latestStep),
      });
    };

    const onWindowPointerCancel = (cancel: WindowPointer) => {
      if (cancel.pointerId !== gesture.pointerId) {
        return;
      }
      cancelGesture();
    };

    gesture.detach = () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerCancel);
    };
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerCancel);

    gesture.timer = setTimeout(() => {
      gesture.timer = undefined;
    }, dragActivationDelayMs);
    gestureRef.current = gesture;
  };

  const isDragged = drag !== null && drag.fromIndex === index;

  let translateX = 0;
  let scale = 1;
  let zIndex = 0;
  if (isDragged) {
    translateX = dragX ?? 0;
    scale = dragScale;
    zIndex = 1;
  } else if (settling) {
    translateX = settling.animate ? 0 : settling.residual;
    zIndex = 1;
  } else if (drag) {
    translateX = getMediaReorderShift(index, drag.fromIndex, drag.targetIndex, step);
  }

  // 포인터를 따라가는 동안과 놓기 직후 잔여 위치를 두는 동안에는 전환을 끈다.
  const transitionOn =
    !reducedMotion && !isDragged && (settling ? settling.animate : drag !== null);
  const transitionStyle = transitionOn
    ? ({
        transitionDuration: `${dropAnimationMs}ms`,
        transitionProperty: 'transform',
        transitionTimingFunction: 'ease-out',
      } as ViewStyle)
    : null;
  const moveStyle: ViewStyle | null =
    drag !== null || settling !== null
      ? {
          transform: [{ translateX }, { scale }],
          zIndex,
        }
      : null;

  return (
    <View
      accessibilityLabel={accessibilityLabel}
      onPointerDown={onPointerDown}
      style={[
        style,
        canReorder ? styles.reorderable : null,
        moveStyle,
        transitionStyle,
        isDragged ? elevation.floating : null,
      ]}
    >
      {children}
    </View>
  );
}

// 끌기 중 브라우저가 이미지나 글자를 드래그 선택하지 않도록 한다. RN ViewStyle 타입에는 userSelect가 없어서 캐스팅한다.
const styles = StyleSheet.create({
  reorderable: { userSelect: 'none' } as ViewStyle,
});
