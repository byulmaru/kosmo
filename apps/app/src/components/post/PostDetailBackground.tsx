import { createContext, useContext, useMemo, useState } from 'react';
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
  const [size, setSize] = useState({ width: 0, height: 0 });
  // Keep host geometry across callback changes; keep the gesture across feedback renders.
  const responder = useMemo(
    () =>
      onBackgroundPress
        ? createPostDetailBackgroundResponder(onBackgroundPress, size, setPressed)
        : undefined,
    [onBackgroundPress, size, setPressed],
  );
  // 웹은 응답자가 눌림을 처리해도 click이 따로 올라가 바깥 Pressable의 onPress를 또 부른다.
  // 이 배경이 직접 처리한 눌림이면 click이 바깥으로 새지 않게 막아 한 번만 실행되게 한다.
  const webClickGuard = responder
    ? {
        onClick: (event: {
          currentTarget: unknown;
          stopPropagation: () => void;
          target: unknown;
        }) => {
          if (event.target === event.currentTarget) {
            event.stopPropagation();
          }
        },
      }
    : undefined;
  return (
    <View
      {...props}
      {...responder}
      {...webClickGuard}
      onResponderGrant={(event) => {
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
        const { width, height } = event.nativeEvent.layout;
        setSize((current) =>
          current.width === width && current.height === height ? current : { width, height },
        );
        onLayout?.(event);
      }}
    />
  );
}
