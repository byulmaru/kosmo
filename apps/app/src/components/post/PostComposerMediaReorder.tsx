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

type MediaDropSettle = {
  readonly itemKey: string;
  readonly residual: number;
  readonly animate: boolean;
};

type MediaReorderContextValue = {
  readonly drag: MediaReorderDrag | null;
  readonly setDrag: Dispatch<SetStateAction<MediaReorderDrag | null>>;
};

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

  const latestRef = useRef({ count, index, itemKey, onMove, step });
  latestRef.current = { count, index, itemKey, onMove, step };

  const [dragX, setDragX] = useState<number | null>(null);
  const [settle, setSettle] = useState<MediaDropSettle | null>(null);
  const settling = settle !== null && settle.itemKey === itemKey ? settle : null;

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

    if (!canReorder || pointerType === 'touch' || button !== 0) {
      return;
    }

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
        if (Math.hypot(translationX, translationY) > dragCancelDistancePx) {
          cancelGesture();
        }
        return;
      }

      if (
        Math.abs(translationX) > dragCancelDistancePx &&
        Math.abs(translationX) > Math.abs(translationY)
      ) {
        gesture.dragging = true;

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

const styles = StyleSheet.create({
  reorderable: { userSelect: 'none' } as ViewStyle,
});
