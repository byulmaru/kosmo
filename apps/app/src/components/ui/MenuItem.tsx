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
  // listbox에서 포커스가 입력창에 있고 aria-activedescendant로 가리키는 활성 옵션은 선택 표시(selected)와 별개로 선택 상태를 알린다.
  'aria-selected'?: boolean;
  description?: string;
  disabled?: boolean;
  divider?: boolean;
  // 첫 항목이 메뉴 표면의 안쪽 여백까지 누름 영역을 넓힌다. menuitem에서만 쓴다.
  extendedHitArea?: boolean;
  highlighted?: boolean;
  leading?: ReactNode;
  onPress?: PressableProps['onPress'];
  // popover는 웹 팝오버 메뉴(copyM), sheet는 하단 시트와 목록 상자(copyL)의 제목 크기를 쓴다.
  presentation?: 'popover' | 'sheet';
  radius?: keyof typeof radiusTokens;
  ref?: Ref<View>;
  role?: 'menuitem' | 'option';
  selected?: boolean;
  style?: StyleProp<LayoutStyle>;
  title: string;
  tone?: 'default' | 'danger';
  // 좁은 목록 상자에서 이름과 핸들처럼 한 줄로 보여야 하는 항목은 넘치면 말줄임한다.
  truncate?: boolean;
  trailing?: ReactNode;
};

// actionMenuSurface의 padding(space[4])과 테두리 두께만큼이다. 첫 메뉴 항목의 누름 영역을 표면 가장자리까지 넓힌다.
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

// 덮개는 테두리 바깥 가장자리까지 덮어야 한다. option은 테두리가 선택 여부와 무관하게 있고,
// 안쪽에 그리면 배경이 행 경계보다 테두리 두께만큼 짧아진다. 선택 표시는 호버 색에 덮이지 않는다.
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

// 메뉴 항목과 목록 상자 옵션이 쓰는 행이다. 설정 목록 같은 일반 행은 ListItem을 쓴다.
// 웹에서는 RNW가 role prop을 DOM role로 그대로 옮기고, 옵션 상태는 aria-selected와 aria-disabled로 전달한다.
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
  // menuitem은 배경이 행 경계에 맞아야 해서 덮개를 바깥으로 늘리지 않는다.
  const borderInset = option ? borderWidths[1] : 0;
  // 위쪽 구분선은 테두리로 그린다. 절대 위치 막대로 두면 항목 안쪽 여백이 1px 넓어져 글자 위치가 달라진다.
  const topDivider = divider && !option;

  // 웹에서는 role prop이 DOM role이 되므로 accessibilityRole을 비운다.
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
          // menuitem은 브라우저 기본 포커스 링을 쓴다. 메뉴 안에서 테마 링을 따로 그리면 가장자리까지 넓어진다.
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
  // listRow가 주는 paddingHorizontal과 paddingVertical이 padding 단축 속성보다 우선하므로 두 축을 직접 준다.
  option: {
    borderColor: 'transparent',
    borderWidth: borderWidths[1],
    gap: 0,
    minHeight: 48,
    paddingHorizontal: space[12] - borderWidths[1],
    paddingVertical: space[12] - borderWidths[1],
  },
  // 웹 메뉴 항목 높이와 여백은 호출부가 style로 낮춘다. 여기서는 시트 메뉴 기준을 둔다.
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
  // 메뉴 제목은 왼쪽 정렬로 고정한다. 웹 메뉴가 이전부터 이 정렬을 썼다.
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
