import { createContext, useContext, useMemo, useRef, useState } from 'react';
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
  const handledRef = useRef(false);

  const responder = useMemo(
    () =>
      onBackgroundPress
        ? createPostDetailBackgroundResponder(
            () => {
              handledRef.current = true;
              onBackgroundPress();
            },
            size,
            setPressed,
          )
        : undefined,
    [onBackgroundPress, size, setPressed],
  );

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
  return (
    <View
      {...props}
      {...responder}
      {...webClickGuard}
      onResponderGrant={(event) => {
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
        const { width, height } = event.nativeEvent.layout;
        setSize((current) =>
          current.width === width && current.height === height ? current : { width, height },
        );
        onLayout?.(event);
      }}
    />
  );
}
