import { Platform, StyleSheet, View } from 'react-native';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { PressableSurface } from '@/components/ui/PressableSurface';
import type { Href } from 'expo-router';
import type { ReactElement } from 'react';
import type { PressableSurfaceProps } from '@/components/ui/PressableSurface';
import type { LayoutStyle } from '@/theme/layoutStyle';

export function NotificationKindRail({
  accessibilityLabel,
  children,
  disabled = false,
  href,
  iconTestID,
  onActivate,
  pending = false,
  testID,
}: {
  accessibilityLabel: string;
  children: ReactElement;
  disabled?: boolean;
  href: Href;
  iconTestID?: string;
  onActivate?: () => void;
  pending?: boolean;
  testID?: string;
}) {
  return (
    <NotificationLinkTarget
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      href={href}
      onActivate={onActivate}
      pending={pending}
      style={styles.rail}
      testID={testID}
    >
      <View
        aria-hidden
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.icon}
        testID={iconTestID}
      >
        {children}
      </View>
    </NotificationLinkTarget>
  );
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
  rail: { alignSelf: 'stretch', flexShrink: 0, width: 48 },
  icon: { alignItems: 'center', flexShrink: 0, height: 48, justifyContent: 'center', width: 48 },
});
