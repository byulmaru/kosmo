import { useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion, useTheme } from '@/theme/ThemeProvider';
import { borderWidths, layoutRecipes, radius as radiusTokens, space } from '@/theme/tokens';
import { Text } from './Text';
import { useAnimatedColorTransition } from './useAnimatedColorTransition';
import type { ReactNode, Ref } from 'react';
import type { PressableProps, StyleProp, ViewStyle } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';

export type MenuItemProps = Omit<
  PressableProps,
  'children' | 'disabled' | 'ref' | 'role' | 'style'
> & {
  busy?: boolean;

  'aria-selected'?: boolean;
  description?: string;
  disabled?: boolean;
  divider?: boolean;

  extendedHitArea?: boolean;
  highlighted?: boolean;
  leading?: ReactNode;
  onPress?: PressableProps['onPress'];

  presentation?: 'popover' | 'sheet';
  radius?: keyof typeof radiusTokens;
  ref?: Ref<View>;
  role?: 'menuitem' | 'option';
  selected?: boolean;
  style?: StyleProp<LayoutStyle>;
  title: string;
  tone?: 'default' | 'danger';

  truncate?: boolean;
  trailing?: ReactNode;
};

const menuSurfaceInset = space[4] + borderWidths[1];

type FeedbackProps = {
  borderInset: number;
  borderRadius: number;
  disabled: boolean;
  highlighted: boolean;
  hovered: boolean;
  pressed: boolean;
  selected: boolean;
};

function Feedback({
  borderInset,
  borderRadius,
  disabled,
  highlighted,
  hovered,
  pressed,
  selected,
}: FeedbackProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const interaction = pressed || highlighted || hovered;
  const interactionWins = interaction && !selected;
  const backgroundColor = disabled
    ? theme.stateDisabledSurface
    : pressed
      ? theme.statePressed
      : interactionWins
        ? theme.stateHover
        : selected
          ? theme.stateSelectedSurface
          : 'transparent';
  const animatedBackground = useAnimatedColorTransition({
    color: backgroundColor,
    interactionKey: pressed ? 'pressed' : interaction ? 'active-hover' : 'idle',
    instantKey: theme,
    reducedMotion,
    role: disabled ? 'instant' : interactionWins ? 'interaction' : 'selection',
    selectionKey: selected,
  });
  const borderColor = disabled
    ? theme.borderDisabled
    : selected
      ? theme.stateSelectedBorder
      : 'transparent';
  const animatedBorder = useAnimatedColorTransition({
    color: borderColor,
    instantKey: theme,
    reducedMotion,
    role: disabled ? 'instant' : 'selection',
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={
        [
          StyleSheet.absoluteFill,
          {
            backgroundColor: animatedBackground,
            borderColor: animatedBorder,
            borderRadius,
            borderWidth: borderInset > 0 || selected || disabled ? borderWidths[1] : 0,
            bottom: -borderInset,
            left: -borderInset,
            right: -borderInset,
            top: -borderInset,
          },
        ] as unknown as ViewStyle
      }
    />
  );
}

export function MenuItem({
  'aria-selected': ariaSelected,
  busy = false,
  description,
  disabled = false,
  divider = false,
  extendedHitArea,
  highlighted = false,
  leading,
  onBlur,
  onFocus,
  onPress,
  presentation = 'sheet',
  radius = 0,
  ref,
  role = 'menuitem',
  selected = false,
  style,
  testID,
  title,
  tone = 'default',
  truncate = false,
  trailing,
  ...props
}: MenuItemProps) {
  const theme = useTheme();
  const [focusVisible, setFocusVisible] = useState(false);
  const web = Platform.OS === 'web';
  const option = role === 'option';
  const announcedSelected = ariaSelected ?? selected;
  const titleVariant = presentation === 'popover' ? 'copyM' : 'copyL';
  const titleTone = disabled ? 'disabled' : tone === 'danger' ? 'danger' : 'default';
  const hitAreaInset = extendedHitArea && !option ? menuSurfaceInset : undefined;
  const borderRadius = radiusTokens[radius];

  const borderInset = option ? borderWidths[1] : 0;

  const topDivider = divider && !option;

  const webProps = web
    ? option
      ? {
          'aria-disabled': disabled,
          'aria-selected': announcedSelected,
          role: 'option',
          tabIndex: -1,
        }
      : { role: 'menuitem' }
    : {};
  const busyProps = busy ? { 'aria-busy': true } : {};
  const accessibilityRole = web ? undefined : option ? 'button' : 'menuitem';

  return (
    <Pressable
      {...props}
      {...(webProps as Record<string, unknown>)}
      {...(busyProps as Record<string, unknown>)}
      accessibilityRole={accessibilityRole}
      accessibilityState={{ ...(busy ? { busy } : {}), disabled, selected: announcedSelected }}
      disabled={disabled}
      onBlur={(event) => {
        setFocusVisible(false);
        onBlur?.(event);
      }}
      onFocus={(event) => {
        if (web) {
          const target = event.currentTarget as unknown as {
            matches?: (selector: string) => boolean;
          };
          setFocusVisible(Boolean(target.matches?.(':focus-visible')));
        }
        onFocus?.(event);
      }}
      onPointerDown={web ? () => setFocusVisible(false) : undefined}
      onPress={onPress}
      ref={ref}
      style={
        StyleSheet.flatten([
          styles.root,
          option ? styles.option : styles.menuitem,
          topDivider
            ? { borderTopColor: theme.borderSubtle, borderTopWidth: borderWidths[1] }
            : undefined,
          { borderRadius },
          style,

          option && focusVisible
            ? ({
                outlineColor: theme.stateFocusRing,
                outlineOffset: 2,
                outlineStyle: 'solid',
                outlineWidth: borderWidths[2],
              } as ViewStyle)
            : undefined,
        ]) as StyleProp<ViewStyle>
      }
      testID={testID}
    >
      {(state) => {
        const hovered = web && Boolean((state as { hovered?: boolean }).hovered);
        return (
          <>
            <Feedback
              borderInset={borderInset}
              borderRadius={borderRadius}
              disabled={disabled}
              highlighted={highlighted}
              hovered={hovered}
              pressed={state.pressed}
              selected={selected}
            />
            {hitAreaInset === undefined ? null : (
              <View
                accessible={false}
                aria-hidden
                style={[
                  styles.hitArea,
                  {
                    bottom: -hitAreaInset,
                    left: -hitAreaInset,
                    right: -hitAreaInset,
                    top: -hitAreaInset,
                  },
                ]}
              />
            )}
            {leading ? <View style={styles.leading}>{leading}</View> : null}
            <View style={styles.copy}>
              <Text
                numberOfLines={truncate ? 1 : undefined}
                style={styles.title}
                tone={titleTone}
                variant={titleVariant}
              >
                {title}
              </Text>
              {description ? (
                <Text
                  numberOfLines={truncate ? 1 : undefined}
                  style={styles.title}
                  tone={disabled ? 'disabled' : 'secondary'}
                  variant="copyM"
                >
                  {description}
                </Text>
              ) : null}
            </View>
            {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
            {divider && option ? (
              <View
                pointerEvents="none"
                style={[styles.divider, { backgroundColor: theme.borderSubtle }]}
              />
            ) : null}
          </>
        );
      }}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    ...layoutRecipes.listRow,
    minWidth: 0,
    position: 'relative',
    width: '100%',
  },

  option: {
    borderColor: 'transparent',
    borderWidth: borderWidths[1],
    gap: 0,
    minHeight: 48,
    paddingHorizontal: space[12] - borderWidths[1],
    paddingVertical: space[12] - borderWidths[1],
  },

  menuitem: {
    gap: space[8],
    justifyContent: 'flex-start',
    minHeight: 44,
    paddingHorizontal: space[12],
    paddingVertical: space[8],
  },
  hitArea: { position: 'absolute' },
  leading: { flexShrink: 0 },
  copy: { ...layoutRecipes.labelSupportStack, flex: 1, minWidth: 0 },

  title: { flexShrink: 1, textAlign: 'left' },
  trailing: { flexShrink: 0 },
  divider: {
    bottom: 0,
    height: borderWidths[1],
    left: 0,
    position: 'absolute',
    right: 0,
  },
});
