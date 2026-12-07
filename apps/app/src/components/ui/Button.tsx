import { Fragment, isValidElement, useEffect, useRef } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion, useTheme } from '@/theme/ThemeProvider';
import { borderWidths, motion, radius, space, textStyles } from '@/theme/tokens';
import { LoadingIndicator } from './LoadingIndicator';
import { useAnimatedColorTransition } from './useAnimatedColorTransition';
import type { PropsWithChildren, ReactNode, Ref } from 'react';
import type {
  PressableProps,
  PressableStateCallbackType,
  StyleProp,
  ViewStyle,
} from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';

type ButtonTone = 'primary' | 'secondary' | 'danger' | 'ghost';

type ButtonProps = PropsWithChildren<
  Omit<PressableProps, 'style'> & {
    /** 같은 행에서 이어 붙는 조각. 이어지는 쪽 모서리는 0, 바깥쪽 모서리는 radius[8]이다. */
    attached?: 'start' | 'end';
    controlRef?: Ref<View>;
    /** web 포커스 링 위치. `inset`은 테두리 안쪽에 그린다. */
    focusRing?: 'default' | 'inset';
    loading?: boolean;
    loadingText?: string;
    shape?: 'default' | 'pill';
    size?: 'compact' | 'default' | 'large';
    style?:
      | StyleProp<LayoutStyle>
      | ((state: PressableStateCallbackType) => StyleProp<LayoutStyle>);
    tone?: ButtonTone;
  }
>;

type ButtonRadius = Pick<
  ViewStyle,
  | 'borderRadius'
  | 'borderBottomLeftRadius'
  | 'borderBottomRightRadius'
  | 'borderTopLeftRadius'
  | 'borderTopRightRadius'
>;

type ButtonVisualProps = {
  accessibilityLabel?: string;
  children: ReactNode;
  disabled?: boolean;
  hovered: boolean;
  loading: boolean;
  loadingText?: string;
  pressed: boolean;
  radius: ButtonRadius;
  size: 'compact' | 'default' | 'large';
  tone: ButtonTone;
};

function isTextContent(children: ReactNode): boolean {
  if (children === null || children === undefined || typeof children === 'boolean') {
    return true;
  }
  if (typeof children === 'string' || typeof children === 'number') {
    return true;
  }
  if (Array.isArray(children)) {
    return children.every(isTextContent);
  }
  if (isValidElement<{ children?: ReactNode }>(children)) {
    return (
      children.type === Text ||
      (children.type === Fragment && isTextContent(children.props.children))
    );
  }
  return false;
}

function ButtonVisual({
  accessibilityLabel,
  children,
  disabled,
  hovered,
  loading,
  loadingText,
  pressed,
  radius: buttonRadius,
  size,
  tone,
}: ButtonVisualProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const backgroundColor = disabled
    ? tone === 'ghost'
      ? 'transparent'
      : theme.stateDisabledSurface
    : tone === 'primary'
      ? pressed
        ? theme.actionPrimaryPressed
        : hovered
          ? theme.actionPrimaryHover
          : theme.actionPrimaryBase
      : tone === 'danger'
        ? theme.feedbackDangerBase
        : tone === 'ghost'
          ? pressed
            ? theme.actionSecondaryPressed
            : hovered
              ? theme.actionSecondaryHover
              : 'transparent'
          : pressed
            ? theme.actionSecondaryPressed
            : hovered
              ? theme.actionSecondaryHover
              : theme.actionSecondaryBase;
  const color = disabled
    ? theme.stateDisabledForeground
    : tone === 'primary'
      ? theme.actionPrimaryOnBase
      : tone === 'danger'
        ? theme.feedbackDangerOnBase
        : theme.actionSecondaryOnBase;
  const labelStyle = size === 'large' ? styles.largeLabel : styles.label;
  const animatedBackground = useAnimatedColorTransition({
    color: backgroundColor,
    instantKey: theme,
    reducedMotion,
    role: disabled ? 'instant' : 'interaction',
  });
  const animatedOpacityRef = useRef<Animated.Value | null>(null);
  if (animatedOpacityRef.current === null) {
    animatedOpacityRef.current = new Animated.Value(1);
  }
  const animatedOpacity = animatedOpacityRef.current;
  const dangerFeedback = tone === 'danger' && !disabled;
  const opacity = dangerFeedback && (pressed || hovered) ? 0.9 : 1;

  useEffect(() => {
    animatedOpacity.stopAnimation();
    if (reducedMotion || !dangerFeedback) {
      animatedOpacity.setValue(opacity);
      return;
    }

    const animation = Animated.timing(animatedOpacity, {
      duration: motion.duration.fast,
      easing: Easing.bezier(...motion.easingPoints.standard),
      toValue: opacity,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [animatedOpacity, dangerFeedback, opacity, reducedMotion]);

  return (
    <>
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          buttonRadius,
          {
            backgroundColor: animatedBackground,
            opacity: animatedOpacity,
          } as unknown as ViewStyle,
        ]}
      />
      <Animated.View style={[styles.visual, { opacity: animatedOpacity }]}>
        {loading ? (
          <View style={styles.loadingContent}>
            <LoadingIndicator
              accessibilityLabel={`${accessibilityLabel ?? (typeof children === 'string' ? children : '요청')} 처리 중`}
              color={color}
            />
            {loadingText ? <Text style={[labelStyle, { color }]}>{loadingText}</Text> : null}
          </View>
        ) : isTextContent(children) ? (
          <Text style={[labelStyle, { color }]}>{children}</Text>
        ) : (
          // 아이콘 요소를 Text로 감싸면 줄 높이 때문에 세로 중앙이 어긋나서 visual 컨테이너에 직접 둔다.
          children
        )}
      </Animated.View>
    </>
  );
}

function resolveRadius(shape: 'default' | 'pill', attached: 'start' | 'end' | undefined) {
  if (shape === 'pill') {
    return { borderRadius: radius.full };
  }
  if (attached === 'start') {
    return {
      borderBottomLeftRadius: radius[8],
      borderTopLeftRadius: radius[8],
      borderBottomRightRadius: 0,
      borderTopRightRadius: 0,
    };
  }
  if (attached === 'end') {
    return {
      borderBottomLeftRadius: 0,
      borderTopLeftRadius: 0,
      borderBottomRightRadius: radius[8],
      borderTopRightRadius: radius[8],
    };
  }
  return { borderRadius: radius[8] };
}

export function Button({
  accessibilityLabel,
  accessibilityState,
  attached,
  children,
  controlRef,
  disabled,
  focusRing = 'default',
  loading = false,
  loadingText,
  shape = 'default',
  size = 'default',
  style,
  tone = 'primary',
  ...props
}: ButtonProps) {
  const theme = useTheme();
  const label = accessibilityLabel ?? (typeof children === 'string' ? children : undefined);
  const borderColor = disabled
    ? theme.borderDisabled
    : tone === 'secondary'
      ? theme.actionSecondaryBorder
      : 'transparent';
  // 이어 붙는 조각의 테두리는 바깥 컨테이너가 한 번만 그린다. 그래서 attached는 테두리를 뺀다.
  const hasBorder = tone === 'secondary' && attached === undefined;
  const borderWidth = hasBorder ? borderWidths[1] : borderWidths[0];
  const buttonRadius = resolveRadius(shape, attached);

  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{
        ...accessibilityState,
        busy: loading ? true : accessibilityState?.busy,
        disabled: disabled || loading ? true : accessibilityState?.disabled,
      }}
      disabled={disabled || loading}
      ref={controlRef}
      style={(state) => {
        const webState = state as { focused?: boolean };
        const focused = Platform.OS === 'web' && Boolean(webState.focused);
        const customStyle = typeof style === 'function' ? style(state) : style;
        return [
          styles.root,
          buttonRadius,
          size === 'compact' ? styles.compact : size === 'large' ? styles.large : styles.default,
          {
            borderColor,
            borderWidth,
            ...(focused
              ? ({
                  outlineColor: theme.stateFocusRing,
                  outlineOffset: focusRing === 'inset' ? -borderWidths[1] : 2,
                  outlineStyle: 'solid',
                  outlineWidth: focusRing === 'inset' ? borderWidths[1] : borderWidths[2],
                } as unknown as ViewStyle)
              : undefined),
          },
          customStyle,
        ];
      }}
      {...props}
    >
      {(state) => (
        <ButtonVisual
          accessibilityLabel={label}
          disabled={disabled === true}
          hovered={Platform.OS === 'web' && Boolean((state as { hovered?: boolean }).hovered)}
          loading={loading}
          loadingText={loadingText}
          pressed={state.pressed}
          radius={buttonRadius}
          size={size}
          tone={tone}
        >
          {children}
        </ButtonVisual>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  visual: {
    alignItems: 'center',
    alignSelf: 'stretch',
    flex: 1,
    justifyContent: 'center',
  },
  compact: {
    minHeight: 32,
    minWidth: 72,
    paddingHorizontal: space[12],
    paddingVertical: space[4],
  },
  default: {
    minHeight: 40,
    minWidth: 120,
    paddingHorizontal: space[16],
    paddingVertical: space[8],
  },
  large: {
    minHeight: 48,
    minWidth: 120,
    paddingHorizontal: space[16],
    paddingVertical: space[8],
  },
  label: textStyles.uiLabelM,
  largeLabel: textStyles.uiLabelL,
  loadingContent: { alignItems: 'center', flexDirection: 'row', gap: space[8] },
});
