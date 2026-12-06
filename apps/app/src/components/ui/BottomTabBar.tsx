import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion, useTheme } from '@/theme/ThemeProvider';
import { borderWidths, motion, radius, space, textStyles } from '@/theme/tokens';
import { Avatar } from './Avatar';
import { Badge } from './Badge';
import { BottomTabBarIcon } from './BottomTabBarIcon';
import {
  getBottomTabBarContentHeight,
  getUnreadNotificationAccessibilityLabel,
} from './navigationChrome';
import { useAnimatedColorTransition } from './useAnimatedColorTransition';
import type { ReactElement, ReactNode, RefObject } from 'react';
import type { View as NativeView, ViewStyle } from 'react-native';
import type {
  BottomTabBarProps,
  BottomTabBarRenderControlProps,
  BottomTabDestination,
  NavigationChromePlatform,
  NavigationProfile,
} from './navigationChrome';
import type { AnimatedColorValue } from './useAnimatedColorTransition';

const items = [
  { destination: 'home', label: '홈' },
  { destination: 'search', label: '검색' },
  { destination: 'compose', label: '글쓰기' },
  { destination: 'notifications', label: '알림' },
  { destination: 'profile', label: '프로필' },
] as const;

type BottomTabBarItemProps = {
  composeDisabled: boolean;
  contentHeight: number;
  controlRef?: RefObject<NativeView | null>;
  destination: BottomTabDestination;
  label: string;
  onNavigate: (destination: BottomTabDestination) => void;
  platform: NavigationChromePlatform;
  profile: NavigationProfile | null;
  renderControl?: (props: BottomTabBarRenderControlProps) => ReactElement;
  selected: boolean;
  unreadNotificationCount: number | null;
};

function BottomTabVisual({
  children,
  destination,
  disabled,
  hovered,
  pressed,
}: {
  children: ReactNode;
  destination: BottomTabDestination;
  disabled: boolean;
  hovered: boolean;
  pressed: boolean;
}) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const animatedColor = useAnimatedColorTransition({
    color: disabled
      ? 'transparent'
      : pressed
        ? theme.statePressed
        : hovered
          ? theme.stateHover
          : 'transparent',
    instantKey: theme,
    reducedMotion,
    role: disabled ? 'instant' : 'interaction',
  });
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    scale.stopAnimation();
    if (reducedMotion || disabled) {
      scale.setValue(1);
      return;
    }
    const animation = Animated.timing(scale, {
      duration: motion.duration.fast,
      easing: Easing.bezier(...motion.easingPoints.standard),
      toValue: pressed ? 0.98 : 1,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [disabled, pressed, reducedMotion, scale]);
  return (
    <Animated.View
      style={[styles.visual, reducedMotion || disabled ? undefined : { transform: [{ scale }] }]}
      testID={`bottom-tab-${destination}-visual`}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: animatedColor, borderRadius: radius.full } as unknown as ViewStyle,
        ]}
      />
      {children}
    </Animated.View>
  );
}

function BottomTabBarItem({
  contentHeight,
  controlRef,
  destination,
  label,
  onNavigate,
  composeDisabled,
  platform,
  profile,
  renderControl,
  selected,
  unreadNotificationCount,
}: BottomTabBarItemProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const [focusVisible, setFocusVisible] = useState(false);
  const disabled =
    (destination === 'profile' && profile === null) ||
    (destination === 'compose' && composeDisabled);
  const active = selected && !disabled;
  const color = disabled
    ? theme.stateDisabledForeground
    : active
      ? theme.foregroundPrimary
      : theme.foregroundSecondary;
  const web = platform === 'web';
  const accessibilityLabel =
    destination === 'notifications'
      ? getUnreadNotificationAccessibilityLabel(unreadNotificationCount)
      : label;
  const hasUnreadNotifications = Boolean(unreadNotificationCount && unreadNotificationCount > 0);
  const animatedForeground = useAnimatedColorTransition({
    color,
    instantKey: theme,
    reducedMotion,
    role: disabled ? 'instant' : 'selection',
  });

  const control = (
    <Pressable
      aria-current={active ? 'page' : undefined}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected: active }}
      disabled={disabled}
      ref={controlRef}
      onBlur={() => setFocusVisible(false)}
      onFocus={(event) => {
        if (!web) {
          return;
        }
        const target = event.currentTarget as unknown as {
          matches?: (selector: string) => boolean;
        };
        setFocusVisible(Boolean(target.matches?.(':focus-visible')));
      }}
      onPress={renderControl ? undefined : () => onNavigate(destination)}
      style={StyleSheet.flatten([
        styles.item,
        { height: contentHeight, opacity: disabled ? 0.45 : 1 },
        web
          ? ({
              outlineColor: focusVisible ? theme.stateFocusRing : undefined,
              outlineOffset: -2,
              outlineStyle: focusVisible ? 'solid' : 'none',
              outlineWidth: focusVisible ? borderWidths[2] : borderWidths[0],
            } as ViewStyle)
          : undefined,
      ])}
    >
      {(state) => {
        const hovered = web && Boolean((state as { hovered?: boolean }).hovered);
        return (
          <BottomTabVisual
            destination={destination}
            disabled={disabled}
            hovered={hovered}
            pressed={state.pressed}
          >
            <View style={styles.iconFrame}>
              {destination === 'profile' ? (
                <View
                  accessible={false}
                  accessibilityElementsHidden
                  aria-hidden
                  importantForAccessibility="no-hide-descendants"
                >
                  <Avatar
                    imageUri={profile?.imageUri ?? null}
                    label={profile?.label ?? '프로필'}
                    size={24}
                  />
                </View>
              ) : (
                <BottomTabBarIcon
                  color={animatedForeground as AnimatedColorValue}
                  destination={destination}
                  selected={active}
                />
              )}
              {destination === 'notifications' && hasUnreadNotifications ? (
                <View
                  accessible={false}
                  accessibilityElementsHidden
                  aria-hidden
                  importantForAccessibility="no-hide-descendants"
                  style={styles.unread}
                  testID="bottom-tab-unread-indicator"
                >
                  <Badge dot tone="inverse" />
                </View>
              ) : null}
            </View>
            <Animated.Text
              style={[styles.label, { color: animatedForeground as unknown as string }] as never}
            >
              {label}
            </Animated.Text>
          </BottomTabVisual>
        );
      }}
    </Pressable>
  );

  return renderControl
    ? renderControl({ children: control, destination, disabled, selected: active })
    : control;
}

export function BottomTabBar({
  composeControlRef,
  composeDisabled = false,
  currentDestination = null,
  onNavigate,
  platform = 'web',
  profile = null,
  renderControl,
  safeAreaBottom = 0,
  unreadNotificationCount = null,
}: BottomTabBarProps) {
  const theme = useTheme();
  const contentHeight = getBottomTabBarContentHeight(platform);
  const height = contentHeight + (platform === 'web' ? 0 : Math.max(0, safeAreaBottom));

  return (
    <View
      accessibilityLabel="하단 탐색"
      role="navigation"
      style={[
        styles.root,
        {
          backgroundColor: theme.backgroundCanvas,
          borderColor: theme.borderSubtle,
          height,
        },
      ]}
    >
      {items.map(({ destination, label }) => (
        <BottomTabBarItem
          contentHeight={contentHeight}
          composeDisabled={composeDisabled}
          controlRef={destination === 'compose' ? composeControlRef : undefined}
          destination={destination}
          key={destination}
          label={label}
          onNavigate={onNavigate}
          platform={platform}
          profile={profile}
          renderControl={renderControl}
          selected={currentDestination === destination}
          unreadNotificationCount={unreadNotificationCount}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    borderTopWidth: borderWidths[1],
    flexDirection: 'row',
    width: '100%',
  },
  item: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  visual: {
    alignItems: 'center',
    borderRadius: radius.full,
    gap: space[4],
    height: 64,
    justifyContent: 'center',
    position: 'relative',
    width: 64,
  },
  iconFrame: { height: 24, position: 'relative', width: 24 },
  label: { ...textStyles.uiLabelS, lineHeight: 16 },
  unread: {
    height: 8,
    position: 'absolute',
    right: 2,
    top: -1,
    width: 8,
  },
});
