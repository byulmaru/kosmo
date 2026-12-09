import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useNavigationGuard } from '@/components/shell/NavigationGuardContext';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { PressableSurface } from '@/components/ui/PressableSurface';
import type { Href } from 'expo-router';
import type { ReactElement, ReactNode } from 'react';
import type { StyleProp } from 'react-native';
import type { PressableSurfaceProps } from '@/components/ui/PressableSurface';
import type { LayoutStyle } from '@/theme/layoutStyle';

export function NotificationKindIcon({
  children,
  testID,
}: {
  children: ReactElement;
  testID?: string;
}) {
  return (
    <View
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.icon}
      testID={testID}
    >
      {children}
    </View>
  );
}

/**
 * Pointer-only target for the row's empty area. Keyboard and screen-reader users reach the same
 * destination through the inner links, so this must never become a focus stop or an a11y element.
 * Inner Pressables claim their own presses, so only presses on empty area reach this handler.
 */
export function NotificationRowTarget({
  children,
  onPress,
  style,
  testID,
}: {
  children: ReactNode;
  onPress?: () => void;
  style: StyleProp<LayoutStyle>;
  testID?: string;
}) {
  return (
    <PressableSurface
      accessible={false}
      feedback="none"
      focusable={false}
      onPress={onPress}
      style={style}
      tabIndex={-1}
      testID={testID}
    >
      {children}
    </PressableSurface>
  );
}

export function useNotificationRowNavigation({
  blocked,
  href,
  onActivate,
}: {
  blocked: boolean;
  href: Href;
  onActivate?: () => void;
}) {
  const router = useRouter();
  const { request } = useNavigationGuard();
  return useCallback(() => {
    if (blocked) {
      return;
    }
    const navigate = () => {
      onActivate?.();
      if (Platform.OS === 'web') {
        router.navigate(href);
      } else {
        router.push(href);
      }
    };
    // 링크와 같은 이탈 확인 가드를 거치며, 가드가 막으면 확인 뒤에 가드가 직접 이동한다.
    if (request(navigate) === false) {
      navigate();
    }
  }, [blocked, href, onActivate, request, router]);
}

export function NotificationLinkTarget({
  accessibilityLabel,
  children,
  disabled = false,
  href,
  onActivate,
  pending = false,
  radius,
  style,
  testID,
}: {
  accessibilityLabel: string;
  children: ReactElement;
  disabled?: boolean;
  href: Href;
  onActivate?: () => void;
  pending?: boolean;
  radius?: PressableSurfaceProps['radius'];
  style: LayoutStyle;
  testID?: string;
}) {
  const blocked = disabled || pending;
  // 행 전체가 hover 덮개를 그리므로 링크마다 hover와 pressed 층을 따로 그리지 않는다.
  const target = (
    <PressableSurface
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="link"
      accessibilityState={{ busy: pending, disabled: blocked }}
      aria-busy={pending}
      aria-disabled={blocked}
      disabled={blocked}
      disabledAppearance="dim"
      feedback="none"
      focusIndicator="inset"
      onPress={blocked ? undefined : onActivate}
      radius={radius}
      style={style}
      testID={testID}
    >
      {children}
    </PressableSurface>
  );

  return blocked ? (
    target
  ) : (
    <NavigationLink href={href} push={Platform.OS !== 'web'}>
      {target}
    </NavigationLink>
  );
}

const styles = StyleSheet.create({
  icon: { alignItems: 'center', flexShrink: 0, height: 48, justifyContent: 'center', width: 48 },
});
