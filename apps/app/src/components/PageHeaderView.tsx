import { Platform, StyleSheet, View } from 'react-native';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Separator } from '@/components/ui/Separator';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { VisuallyHidden } from '@/components/ui/VisuallyHidden';
import { spacing } from '../theme/tokens';
import { BrandLogo } from './BrandLogo';
import { NavigationLink } from './shell/NavigationLink';
import type { Href } from 'expo-router';
import type { ReactNode, Ref } from 'react';
import type { Text as NativeText } from 'react-native';

export type PageHeaderProps =
  | {
      leading?: ReactNode;
      title: string;
      titleRef?: Ref<NativeText>;
      titleLines?: 1;
      trailing?: ReactNode;
      variant?: 'text';
    }
  | {
      accessibilityLabel: string;
      brandAccessibilityLabel?: string;
      brandCurrent?: boolean;
      brandHref?: Href;
      leading?: ReactNode;
      onBrandCurrentNavigate?: () => void;
      trailing?: ReactNode;
      variant: 'brand';
    }
  | {
      children: ReactNode;
      variant?: 'custom';
    };

export function PageHeaderView(props: PageHeaderProps) {
  const mark = (
    <View
      accessibilityElementsHidden
      accessible={false}
      aria-hidden
      importantForAccessibility="no-hide-descendants"
    >
      <BrandLogo variant="mark" width={38} />
    </View>
  );

  return (
    <Surface style={styles.root} tone="canvas">
      {'children' in props ? (
        props.children
      ) : props.variant === 'brand' ? (
        <>
          <View style={styles.brandActionSlot}>{props.leading}</View>
          <View style={[styles.brand, props.brandHref ? null : styles.staticBrand]}>
            {props.brandHref ? (
              <NavigationLink
                current={props.brandCurrent}
                href={props.brandHref}
                onCurrentNavigate={props.onBrandCurrentNavigate}
              >
                <PressableSurface
                  accessibilityLabel={props.brandAccessibilityLabel ?? props.accessibilityLabel}
                  accessibilityRole="link"
                  style={styles.brandControl}
                >
                  {mark}
                </PressableSurface>
              </NavigationLink>
            ) : (
              mark
            )}
            <VisuallyHidden accessibilityRole="header">{props.accessibilityLabel}</VisuallyHidden>
          </View>
          <View style={styles.brandActionSlot} testID="page-header-trailing-slot">
            {props.trailing}
          </View>
        </>
      ) : (
        <>
          {props.leading ? <View style={styles.leading}>{props.leading}</View> : null}
          {props.title ? (
            <Text
              {...(Platform.OS === 'web' && props.titleRef ? { tabIndex: -1 } : {})}
              accessible={props.titleRef ? true : undefined}
              accessibilityRole="header"
              ellipsizeMode={props.titleLines === 1 ? 'tail' : undefined}
              numberOfLines={props.titleLines}
              ref={props.titleRef}
              style={styles.title}
              variant="headingM"
            >
              {props.title}
            </Text>
          ) : null}
          {props.trailing ? <View style={styles.trailing}>{props.trailing}</View> : null}
        </>
      )}
      <Separator style={styles.divider} />
    </Surface>
  );
}

const styles = StyleSheet.create({
  // 아래 구분선은 헤더 박스 안쪽 맨 아래에 겹쳐 그린다. 예전 borderBottom처럼 박스 높이는 그대로
  // 64이고 콘텐츠 영역만 1px 줄어든다.
  root: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 64,
    paddingBottom: 1,
    paddingHorizontal: spacing.lg,
    position: 'relative',
    width: '100%',
  },
  divider: { bottom: 0, left: 0, pointerEvents: 'none', position: 'absolute', right: 0 },
  leading: {
    alignItems: 'center',
    flexDirection: 'row',
    marginRight: spacing.lg,
    zIndex: 1,
  },
  brandActionSlot: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    width: 44,
    zIndex: 1,
  },
  brand: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    minWidth: 0,
  },
  brandControl: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  staticBrand: {
    pointerEvents: 'none',
  },
  title: {
    flexShrink: 1,
    minWidth: 0,
  },
  trailing: {
    alignItems: 'center',
    flexShrink: 0,
    marginLeft: 'auto',
    zIndex: 1,
  },
});
