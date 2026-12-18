import {
  createContext,
  forwardRef,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StyleSheet } from 'react-native';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
  ScrollView,
} from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useReducedMotion } from '@/theme/ThemeProvider';
import {
  dragActivationDelayMs,
  dragCancelDistancePx,
  dragScale,
  dropAnimationMs,
  getMediaDropResidual,
  getMediaReorderShift,
  resolveMediaDropIndex,
} from './mediaReorder';
import type { ScrollViewProps } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import type { MediaReorderItemProps } from './mediaReorder';

type MediaReorderDragContextValue = {
  readonly fromIndex: SharedValue<number>;
  readonly targetIndex: SharedValue<number>;

  readonly settling: SharedValue<number>;
  readonly settleDrag: () => void;
};

const MediaReorderDragContext = createContext<MediaReorderDragContextValue | null>(null);

function useMediaReorderDrag(): MediaReorderDragContextValue {
  const context = useContext(MediaReorderDragContext);
  if (!context) {
    throw new Error('MediaReorderItem은 MediaReorderGallery 안에서만 쓸 수 있다.');
  }
  return context;
}

const timingConfig = { duration: dropAnimationMs };

export const MediaReorderGallery = forwardRef<ScrollView, ScrollViewProps>(
  function MediaReorderGallery(props, ref) {
    const fromIndex = useSharedValue(-1);
    const targetIndex = useSharedValue(-1);
    const settling = useSharedValue(0);

    const value = useMemo<MediaReorderDragContextValue>(() => {
      const settleDrag = () => {
        settling.value = 1;
        fromIndex.value = -1;
        targetIndex.value = -1;
        requestAnimationFrame(() => {
          settling.value = 0;
        });
      };
      return { fromIndex, settleDrag, settling, targetIndex };
    }, [fromIndex, settling, targetIndex]);

    return (
      <MediaReorderDragContext.Provider value={value}>
        <GestureHandlerRootView style={styles.gestureRoot} unstable_forceActive>
          <ScrollView {...props} ref={ref} />
        </GestureHandlerRootView>
      </MediaReorderDragContext.Provider>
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
  const { fromIndex, settleDrag, settling, targetIndex } = useMediaReorderDrag();
  const canReorder = onMove !== undefined && !disabled && count > 1;
  const translateX = useSharedValue(0);
  const scale = useSharedValue(1);

  const settleSelf = useSharedValue(0);

  const dragging = useSharedValue(0);

  const touchStartX = useSharedValue(0);
  const touchStartY = useSharedValue(0);
  const touchStartedAt = useSharedValue(0);

  const pendingResidual = useRef<number | null>(null);
  const [settleToken, setSettleToken] = useState(0);

  useLayoutEffect(() => {
    const residual = pendingResidual.current;
    if (residual === null) {
      return;
    }
    pendingResidual.current = null;
    settleDrag();
    if (reducedMotion) {
      translateX.value = 0;
      scale.value = 1;
      return;
    }
    settleSelf.value = 1;
    translateX.value = residual;
    translateX.value = withTiming(0, timingConfig, () => {
      settleSelf.value = 0;
    });
    scale.value = withTiming(1, timingConfig);
  }, [reducedMotion, scale, settleDrag, settleSelf, settleToken, translateX]);

  const animatedStyle = useAnimatedStyle(() => {
    if (fromIndex.value === index || settleSelf.value === 1) {
      return {
        transform: [{ translateX: translateX.value }, { scale: scale.value }],
        zIndex: 1,
      };
    }
    const shift = getMediaReorderShift(index, fromIndex.value, targetIndex.value, step);
    const animate = !reducedMotion && settling.value === 0;
    return {
      transform: [{ translateX: animate ? withTiming(shift, timingConfig) : shift }, { scale: 1 }],
      zIndex: 0,
    };
  });

  const gesture = useMemo(() => {
    const commit = (target: number, residual: number) => {
      if (target !== index && onMove) {
        onMove(itemKey, target);
      }
      pendingResidual.current = residual;
      setSettleToken((token) => token + 1);
    };

    return Gesture.Pan()
      .enabled(canReorder)
      .manualActivation(true)
      .onTouchesDown((event) => {
        'worklet';
        const touch = event.changedTouches[0];
        if (!touch) {
          return;
        }
        touchStartX.value = touch.absoluteX;
        touchStartY.value = touch.absoluteY;
        touchStartedAt.value = Date.now();
      })
      .onTouchesMove((event, stateManager) => {
        'worklet';
        if (dragging.value === 1) {
          return;
        }
        const touch = event.changedTouches[0];
        if (!touch) {
          return;
        }
        const translationX = touch.absoluteX - touchStartX.value;
        const translationY = touch.absoluteY - touchStartY.value;
        if (Date.now() - touchStartedAt.value < dragActivationDelayMs) {
          if (Math.hypot(translationX, translationY) > dragCancelDistancePx) {
            stateManager.fail();
          }
          return;
        }

        if (
          Math.abs(translationX) > dragCancelDistancePx &&
          Math.abs(translationX) > Math.abs(translationY)
        ) {
          stateManager.activate();
        }
      })
      .onTouchesUp((_event, stateManager) => {
        'worklet';
        if (dragging.value !== 1) {
          stateManager.fail();
        }
      })
      .onTouchesCancelled((_event, stateManager) => {
        'worklet';
        if (dragging.value !== 1) {
          stateManager.fail();
        }
      })
      .onStart(() => {
        dragging.value = 1;
        scale.value = dragScale;
        fromIndex.value = index;
        targetIndex.value = index;
      })
      .onUpdate((event) => {
        translateX.value = event.translationX;
        targetIndex.value = resolveMediaDropIndex(index, count, event.translationX, step);
      })
      .onEnd((event, success) => {
        if (!success) {
          return;
        }
        const target = resolveMediaDropIndex(index, count, event.translationX, step);
        dragging.value = 0;
        targetIndex.value = target;
        runOnJS(commit)(target, getMediaDropResidual(index, target, event.translationX, step));
      })
      .onFinalize(() => {
        'worklet';
        if (dragging.value !== 1) {
          return;
        }

        dragging.value = 0;
        translateX.value = 0;
        scale.value = 1;
        fromIndex.value = -1;
        targetIndex.value = -1;
        settling.value = 0;
      });
  }, [
    canReorder,
    count,
    dragging,
    fromIndex,
    index,
    itemKey,
    onMove,
    scale,
    settling,
    step,
    targetIndex,
    touchStartX,
    touchStartY,
    touchStartedAt,
    translateX,
  ]);

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View accessibilityLabel={accessibilityLabel} style={[style, animatedStyle]}>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  gestureRoot: { width: '100%' },
});
