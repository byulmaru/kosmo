import { createContext, useContext, useMemo, useRef } from 'react';
import { View } from 'react-native';
import { createPostDetailBackgroundResponder } from './postDetailBackgroundResponder';
import type { ViewProps } from 'react-native';

export const PostDetailBackgroundFeedbackContext = createContext<
  ((pressed: boolean) => void) | undefined
>(undefined);

export function PostDetailBackground({
  onBackgroundPress,
  onLayout,
  onResponderGrant,
  onResponderRelease,
  onResponderTerminate,
  ...props
}: ViewProps & { onBackgroundPress?: () => void }) {
  const setPressed = useContext(PostDetailBackgroundFeedbackContext);
  const sizeRef = useRef({ width: 0, height: 0 });
  const handledRef = useRef(false);
  // Keep host geometry out of React state while preserving resize cancellation in the responder.
  const responder = useMemo(
    () =>
      onBackgroundPress
        ? createPostDetailBackgroundResponder(
            () => {
              handledRef.current = true;
              onBackgroundPress();
            },
            sizeRef,
            setPressed,
          )
        : undefined,
    [onBackgroundPress, setPressed, sizeRef],
  );
  // 웹은 응답자가 눌림을 처리해도 click이 따로 올라가 바깥 Pressable의 onPress를 또 부른다.
  // 이 배경이 실제로 처리한 눌림의 click만 막아 바깥 행 누름이 한 번 더 실행되지 않게 하고,
  // 처리하지 않은 click은 그대로 행까지 올라가게 둔다.
  const webClickGuard = responder
    ? {
        onClick: (event: { stopPropagation: () => void }) => {
          if (handledRef.current) {
            handledRef.current = false;
            event.stopPropagation();
          }
        },
      }
    : undefined;
  const { handleLayout, ...responderProps } = responder ?? {};
  return (
    <View
      {...props}
      {...responderProps}
      {...webClickGuard}
      onResponderGrant={(event) => {
        // 이전 제스처에서 click이 오지 않고 남은 표시가 이번 click을 막지 않게 초기화한다.
        handledRef.current = false;
        responder?.onResponderGrant?.(event);
        onResponderGrant?.(event);
      }}
      onResponderRelease={(event) => {
        responder?.onResponderRelease?.(event);
        onResponderRelease?.(event);
      }}
      onResponderTerminate={(event) => {
        responder?.onResponderTerminate?.(event);
        onResponderTerminate?.(event);
      }}
      onLayout={(event) => {
        if (handleLayout) {
          handleLayout(event);
        } else {
          const { width, height } = event.nativeEvent.layout;
          sizeRef.current = { height, width };
        }
        onLayout?.(event);
      }}
    />
  );
}
