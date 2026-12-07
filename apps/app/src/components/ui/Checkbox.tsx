import { Check } from 'lucide-react-native';
import { useContext, useEffect, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion, useTheme } from '@/theme/ThemeProvider';
import { borderWidths, iconSizes, radius } from '@/theme/tokens';
import { FieldContext } from './Field';
import { INTERACTION_TARGET_SIZE } from './interactionTarget';
import { useAnimatedColorTransition } from './useAnimatedColorTransition';
import type { ViewStyle } from 'react-native';

export type CheckboxValue = boolean | 'mixed';

export type CheckboxProps = {
  // Field 안에서는 생략하면 Field 라벨을 접근성 이름으로 쓴다.
  accessibilityLabel?: string;
  checked: CheckboxValue;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
};

type WebCheckboxProps = {
  'aria-describedby': string | undefined;
  'aria-invalid': boolean | undefined;
  'aria-checked': CheckboxValue;
  'aria-disabled': boolean;
  onKeyDown: (event: { key: string; preventDefault: () => void; repeat: boolean }) => void;
  onPointerDown: () => void;
  role: 'checkbox';
};

type CheckboxVisualProps = {
  checked: CheckboxValue;
  disabled: boolean;
  focusVisible: boolean;
  hovered: boolean;
  pressed: boolean;
};

function CheckboxVisual({
  checked,
  disabled,
  focusVisible,
  hovered,
  pressed,
}: CheckboxVisualProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const interaction = pressed || hovered;
  const activeColor = disabled
    ? theme.actionPrimaryDisabled
    : pressed
      ? theme.actionPrimaryPressed
      : hovered
        ? theme.actionPrimaryHover
        : theme.actionPrimaryBase;
  const backgroundColor =
    checked === false
      ? disabled
        ? theme.stateDisabledSurface
        : theme.backgroundSurface
      : activeColor;
  const animatedBackground = useAnimatedColorTransition({
    color: backgroundColor,
    interactionKey: pressed ? 'pressed' : hovered ? 'hovered' : 'idle',
    instantKey: theme,
    reducedMotion,
    role: disabled ? 'instant' : interaction ? 'interaction' : 'selection',
    selectionKey: checked,
  });
  const borderColor =
    checked === false ? (disabled ? theme.borderDisabled : theme.borderStrong) : 'transparent';
  const animatedBorder = useAnimatedColorTransition({
    color: borderColor,
    instantKey: theme,
    reducedMotion,
    role: disabled ? 'instant' : 'selection',
  });
  const interactionColor = useAnimatedColorTransition({
    color:
      !disabled && interaction ? (pressed ? theme.statePressed : theme.stateHover) : 'transparent',
    instantKey: theme,
    reducedMotion,
    role: disabled ? 'instant' : interaction ? 'interaction' : 'selection',
  });
  return (
    <View style={styles.visual}>
      {focusVisible ? (
        <View style={[styles.focusRing, { borderColor: theme.stateFocusRing }]} />
      ) : null}
      {!disabled ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.stateLayer, { backgroundColor: interactionColor } as unknown as ViewStyle]}
        />
      ) : null}
      <Animated.View
        style={[
          styles.indicator,
          {
            backgroundColor: animatedBackground,
            borderColor: animatedBorder,
          } as unknown as ViewStyle,
        ]}
      >
        {checked === true ? (
          <Check
            color={disabled ? theme.actionPrimaryOnDisabled : theme.actionPrimaryOnBase}
            size={iconSizes[20]}
            strokeWidth={2}
          />
        ) : checked === 'mixed' ? (
          <View
            style={[
              styles.mixed,
              {
                backgroundColor: disabled
                  ? theme.actionPrimaryOnDisabled
                  : theme.actionPrimaryOnBase,
              },
            ]}
          />
        ) : null}
      </Animated.View>
    </View>
  );
}

export function Checkbox({
  accessibilityLabel,
  checked,
  disabled = false,
  onCheckedChange,
}: CheckboxProps) {
  const [focusVisible, setFocusVisible] = useState(false);
  const web = Platform.OS === 'web';
  const field = useContext(FieldContext);
  const isDisabled = disabled || (field?.disabled ?? false);
  const registerToggle = field?.registerToggle;
  const toggle = () => {
    if (!isDisabled) {
      onCheckedChange(checked !== true);
    }
  };

  // Field 밖의 체크박스는 접근 이름이 없으면 스크린리더가 이름 없이 읽으므로 개발 중에 알린다.
  useEffect(() => {
    const isDev = (globalThis as typeof globalThis & { __DEV__?: unknown }).__DEV__ === true;
    if (isDev && !field && accessibilityLabel === undefined) {
      console.warn('Checkbox outside Field needs accessibilityLabel.');
    }
  }, [accessibilityLabel, field]);

  // Field 라벨을 누르면 이 체크박스를 토글한다. 비활성이면 라벨 누르기도 무시해야 해서 등록 시점에 막는다.
  useEffect(() => {
    if (!registerToggle) {
      return;
    }
    registerToggle(() => {
      if (!isDisabled) {
        onCheckedChange(checked !== true);
      }
    });
    return () => registerToggle(null);
  }, [checked, isDisabled, onCheckedChange, registerToggle]);

  return (
    <Pressable
      accessibilityHint={field?.hint}
      accessibilityLabel={accessibilityLabel ?? field?.label}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled: isDisabled }}
      disabled={isDisabled}
      onBlur={() => setFocusVisible(false)}
      onFocus={(event) => {
        const target = event.currentTarget as unknown as {
          matches?: (selector: string) => boolean;
        };
        setFocusVisible(!web || Boolean(target.matches?.(':focus-visible')));
      }}
      onPress={toggle}
      style={[styles.root, { height: INTERACTION_TARGET_SIZE, width: INTERACTION_TARGET_SIZE }]}
      {...(web
        ? ({
            'aria-checked': checked,
            'aria-describedby': field?.describedBy,
            'aria-invalid': field?.invalid ? true : undefined,
            'aria-disabled': isDisabled,
            onKeyDown: (event) => {
              if (event.key === ' ' || event.key === 'Spacebar') {
                event.preventDefault();
                if (!event.repeat) {
                  toggle();
                }
              }
            },
            onPointerDown: () => setFocusVisible(false),
            role: 'checkbox',
          } as WebCheckboxProps)
        : undefined)}
    >
      {(state) => {
        const hovered = web && Boolean((state as { hovered?: boolean }).hovered);
        return (
          <CheckboxVisual
            checked={checked}
            disabled={isDisabled}
            focusVisible={focusVisible}
            hovered={hovered}
            pressed={state.pressed}
          />
        );
      }}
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
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  stateLayer: {
    bottom: 0,
    borderRadius: radius[8],
    left: 0,
    pointerEvents: 'none',
    position: 'absolute',
    right: 0,
    top: 0,
  },
  focusRing: {
    borderRadius: radius[8],
    borderWidth: borderWidths[2],
    bottom: 2,
    left: 2,
    pointerEvents: 'none',
    position: 'absolute',
    right: 2,
    top: 2,
  } as ViewStyle,
  indicator: {
    alignItems: 'center',
    borderWidth: borderWidths[1],
    borderRadius: radius[4],
    height: iconSizes[20],
    justifyContent: 'center',
    pointerEvents: 'none',
    width: iconSizes[20],
  },
  mixed: {
    borderRadius: radius.full,
    height: 2,
    width: 10,
  },
});
