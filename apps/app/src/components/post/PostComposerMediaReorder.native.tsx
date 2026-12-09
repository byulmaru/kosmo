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
  // 1이면 놓은 뒤 정리 중이라 옆 칸을 애니메이션 없이 제자리로 되돌린다.
  readonly settling: SharedValue<number>;
  readonly settleDrag: () => void;
};

// 옆 칸이 끌기 위치에 맞춰 비켜 가려면 갤러리 하나가 끌기 상태를 공유해야 한다.
const MediaReorderDragContext = createContext<MediaReorderDragContextValue | null>(null);

function useMediaReorderDrag(): MediaReorderDragContextValue {
  const context = useContext(MediaReorderDragContext);
  if (!context) {
    throw new Error('MediaReorderItem은 MediaReorderGallery 안에서만 쓸 수 있다.');
  }
  return context;
}

const timingConfig = { duration: dropAnimationMs };

// 컴포저는 Modal 안에 뜰 수 있고 앱 루트에는 GestureHandlerRootView가 없어서 갤러리마다 로컬로 둔다.
export const MediaReorderGallery = forwardRef<ScrollView, ScrollViewProps>(
  function MediaReorderGallery(props, ref) {
    const fromIndex = useSharedValue(-1);
    const targetIndex = useSharedValue(-1);
    const settling = useSharedValue(0);

    const value = useMemo<MediaReorderDragContextValue>(() => {
      const settleDrag = () => {
        // 순서가 바뀐 렌더가 끝나기 전에 옆 칸이 되돌아가면 한 번 튀므로 한 프레임 동안 애니메이션을 끈다.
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
  // 놓은 뒤 이 항목이 잔여 위치에서 0으로 미끄러지는 동안 1이다. 갤러리의 fromIndex는 그 전에 -1로 바뀌므로 따로 둔다.
  const settleSelf = useSharedValue(0);
  // 끌기가 시작되었는지 나타낸다. onEnd 없이 끝나면 취소이므로 onFinalize에서 되돌린다.
  const dragging = useSharedValue(0);
  // 길게 누르기 판정에 쓰는 손가락 시작 위치와 시각이다. 네이티브 제스처는 시간 필드를 주지 않는다.
  const touchStartX = useSharedValue(0);
  const touchStartY = useSharedValue(0);
  const touchStartedAt = useSharedValue(0);
  // 놓을 때 JS 쪽 순서 변경과 잔여 위치를 한 렌더에 묶기 위해 넘긴다.
  const pendingResidual = useRef<number | null>(null);
  const [settleToken, setSettleToken] = useState(0);

  // 순서가 바뀐 렌더와 같은 커밋에서 잔여 위치를 두어야 화면에 원래 손가락 위치가 잠깐도 보이지 않는다.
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
    // 순서 변경을 알리고 잔여 위치를 넘긴다. 실제 미끄러짐은 렌더 뒤의 layout effect가 맡는다.
    const commit = (target: number, residual: number) => {
      if (target !== index && onMove) {
        onMove(itemKey, target);
      }
      pendingResidual.current = residual;
      setSettleToken((token) => token + 1);
    };

    // 수동 활성화라서 길게 누른 뒤 가로로 움직여야 끌기가 시작되고, 그 전에는 안쪽 버튼이 탭을 받는다.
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
          // 길게 누르기 전에 움직이면 탭이나 스크롤이므로 끌기 후보를 버린다.
          if (Math.hypot(translationX, translationY) > dragCancelDistancePx) {
            stateManager.fail();
          }
          return;
        }
        // 세로 스크롤과 겹치지 않도록 가로 이동이 우세할 때만 끌기를 시작한다.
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
          // onEnd를 거쳐 끝난 드롭은 커밋 뒤의 잔여 위치 애니메이션에 맡긴다.
          return;
        }
        // 끌기 중 비활성화되거나 시스템이 제스처를 취소한 경우다. 드롭 콜백은 부르지 않고 상태만 바로 되돌린다.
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
