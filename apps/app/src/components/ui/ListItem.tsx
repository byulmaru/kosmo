import { useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion, useTheme } from '@/theme/ThemeProvider';
import { borderWidths, layoutRecipes, radius as radiusTokens, space } from '@/theme/tokens';
import { Text } from './Text';
import { useAnimatedColorTransition } from './useAnimatedColorTransition';
import type { ReactNode, Ref } from 'react';
import type { PressableProps, StyleProp, ViewStyle } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';

type ListItemVariant = 'row' | 'option' | 'link' | 'menuitem';

export type ListItemProps = Omit<
  PressableProps,
  'children' | 'disabled' | 'ref' | 'role' | 'style'
> & {
  'aria-current'?: 'page';
  busy?: boolean;
  description?: string;
  density?: 'default' | 'compact';
  disabled?: boolean;
  divider?: boolean;
  dividerEdge?: 'bottom' | 'top';
  expanded?: boolean;
  // menuitem 첫 항목이 메뉴 표면의 안쪽 여백까지 누름 영역을 넓힌다.
  extendedHitArea?: boolean;
  highlighted?: boolean;
  hrefAttrs?: { rel?: string; target?: string };
  itemRole?: 'link' | 'option';
  leading?: ReactNode;
  radius?: keyof typeof radiusTokens;
  ref?: Ref<View>;
  selected?: boolean;
  style?: StyleProp<LayoutStyle>;
  title: string;
  tone?: 'default' | 'danger';
  trailing?: ReactNode;
  variant?: ListItemVariant;
};

// actionMenuSurface의 padding(space[4])과 테두리 두께만큼이다. 첫 메뉴 항목의 누름 영역을 표면 가장자리까지 넓힌다.
const menuSurfaceInset = space[4] + borderWidths[1];

type FeedbackProps = {
  borderInset: number;
  borderRadius: number;
  disabled: boolean;
  highlighted: boolean;
  hovered: boolean;
  hoverOverSelected: boolean;
  pressed: boolean;
  selected: boolean;
};

// 배경 우선순위는 변형마다 다르다. option과 row는 선택 표시가 호버 색에 덮이지 않는다.
// link는 호버가 선택 배경보다 앞선다.
// 덮개는 테두리 바깥 가장자리까지 덮어야 한다. 테두리는 선택 여부와 무관하게 있고, 안쪽에 그리면
// 배경이 행 경계보다 테두리 두께만큼 짧아진다.
function Feedback({
  borderInset,
  borderRadius,
  disabled,
  highlighted,
  hovered,
  hoverOverSelected,
  pressed,
  selected,
}: FeedbackProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const interaction = pressed || highlighted || hovered;
  const interactionWins = hoverOverSelected ? interaction : interaction && !selected;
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

function ListItemContent({
  description,
  dividerEdge,
  disabled,
  divider,
  feedback,
  hitAreaInset,
  leading,
  title,
  titleVariant,
  tone,
  trailing,
  variant,
}: {
  description?: string;
  dividerEdge: 'bottom' | 'top';
  disabled: boolean;
  divider: boolean;
  feedback: ReactNode;
  hitAreaInset?: number;
  leading?: ReactNode;
  title: string;
  titleVariant: 'copyM' | 'labelL';
  tone: 'default' | 'danger';
  trailing?: ReactNode;
  variant: ListItemVariant;
}) {
  const theme = useTheme();
  const titleTone = disabled ? 'disabled' : tone === 'danger' ? 'danger' : 'default';

  return (
    <>
      {feedback}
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
          style={[styles.text, variant === 'menuitem' ? styles.menuitemTitle : undefined]}
          tone={titleTone}
          variant={titleVariant}
        >
          {title}
        </Text>
        {description ? (
          <Text style={styles.text} tone={disabled ? 'disabled' : 'secondary'} variant="copyM">
            {description}
          </Text>
        ) : null}
      </View>
      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
      {divider ? (
        <View
          pointerEvents="none"
          style={[
            styles.divider,
            dividerEdge === 'top' ? styles.dividerTop : styles.dividerBottom,
            { backgroundColor: theme.borderSubtle },
          ]}
        />
      ) : null}
    </>
  );
}

// 호출부 style은 레이아웃만 받는다. 색과 테두리 모양은 variant로, 모서리는 radius로 고른다.
// 웹에서 option과 link 의미는 RNW가 props에서 읽는 aria-selected, aria-disabled, aria-current로 전달한다.
export function ListItem({
  busy = false,
  description,
  density = 'default',
  disabled = false,
  divider = false,
  dividerEdge = 'bottom',
  expanded,
  extendedHitArea,
  highlighted = false,
  itemRole,
  leading,
  onBlur,
  onFocus,
  onPress,
  radius = 0,
  ref,
  selected = false,
  style,
  testID,
  title,
  tone = 'default',
  trailing,
  variant = 'row',
  ...props
}: ListItemProps) {
  const theme = useTheme();
  const [focusVisible, setFocusVisible] = useState(false);
  const web = Platform.OS === 'web';
  // 웹 메뉴는 본문 글꼴(copyM), 그 밖의 메뉴와 행은 강조 라벨(labelL)을 쓴다.
  const titleVariant = variant === 'menuitem' && web ? 'copyM' : 'labelL';
  const hitAreaInset = extendedHitArea ? menuSurfaceInset : undefined;
  const borderRadius = radiusTokens[radius];
  // menuitem은 배경이 행 경계에 맞아야 해서 덮개를 바깥으로 늘리지 않는다.
  const borderInset = variant === 'row' || variant === 'menuitem' ? 0 : borderWidths[1];
  const hoverOverSelected = variant === 'link';
  // 메뉴 위쪽 구분선은 테두리로 그린다. 절대 위치 막대로 두면 항목 안쪽 여백이 1px 넓어져 글자 위치가 달라진다.
  const inlineMenuDivider = variant === 'menuitem' && divider && dividerEdge === 'top';
  const absoluteDivider = divider && !inlineMenuDivider;
  const resolveStyle = (focused: boolean) =>
    StyleSheet.flatten([
      styles.root,
      density === 'compact' ? styles.compact : undefined,
      variant === 'option' ? styles.option : undefined,
      variant === 'menuitem' ? styles.menuitem : undefined,
      inlineMenuDivider
        ? { borderTopColor: theme.borderSubtle, borderTopWidth: borderWidths[1] }
        : undefined,
      variant === 'link' ? styles.link : undefined,
      variant === 'link' && density === 'compact' ? styles.linkCompact : undefined,
      { borderRadius },
      style,
      // menuitem은 브라우저 기본 포커스 링을 쓴다. 메뉴 안에서 테마 링을 따로 그리면 가장자리까지 넓어진다.
      focused && variant !== 'menuitem'
        ? ({
            outlineColor: theme.stateFocusRing,
            outlineOffset: 2,
            outlineStyle: 'solid',
            outlineWidth: borderWidths[2],
          } as ViewStyle)
        : undefined,
    ] as StyleProp<ViewStyle>);

  if (onPress === undefined && itemRole === undefined) {
    return (
      <View style={resolveStyle(false)} testID={testID}>
        <ListItemContent
          description={description}
          dividerEdge={dividerEdge}
          disabled={disabled}
          divider={absoluteDivider}
          feedback={
            <Feedback
              borderInset={borderInset}
              hoverOverSelected={hoverOverSelected}
              borderRadius={borderRadius}
              disabled={disabled}
              highlighted={highlighted}
              hovered={false}
              pressed={false}
              selected={selected}
            />
          }
          leading={leading}
          title={title}
          titleVariant={titleVariant}
          tone={tone}
          trailing={trailing}
          variant={variant}
        />
      </View>
    );
  }

  const optionProps =
    web && itemRole === 'option'
      ? {
          'aria-disabled': disabled,
          'aria-selected': selected,
          role: 'option',
          tabIndex: -1,
        }
      : {};
  // busy가 꺼진 기본 상태는 기존 accessibilityState 모양을 그대로 둔다.
  const busyProps = {
    ...(busy ? { 'aria-busy': true } : {}),
    ...(web && expanded !== undefined ? { 'aria-expanded': expanded } : {}),
  };
  const stateProps = {
    ...(busy ? { busy } : {}),
    disabled,
    ...(expanded === undefined ? {} : { expanded }),
    selected,
  };
  // 웹에서는 RNW가 role prop을 DOM role로 그대로 옮기므로 accessibilityRole을 비운다.
  const menuItemProps = web && variant === 'menuitem' ? { role: 'menuitem' as const } : {};
  const accessibilityRole =
    itemRole === 'link'
      ? 'link'
      : variant === 'menuitem'
        ? web
          ? undefined
          : 'menuitem'
        : web && itemRole === 'option'
          ? undefined
          : 'button';

  return (
    <Pressable
      {...props}
      {...(optionProps as Record<string, unknown>)}
      {...menuItemProps}
      {...(busyProps as Record<string, unknown>)}
      accessibilityRole={accessibilityRole}
      accessibilityState={stateProps}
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
      style={resolveStyle(focusVisible)}
      testID={testID}
    >
      {(state) => {
        const hovered = web && Boolean((state as { hovered?: boolean }).hovered);
        return (
          <ListItemContent
            description={description}
            dividerEdge={dividerEdge}
            disabled={disabled}
            divider={absoluteDivider}
            feedback={
              <Feedback
                borderInset={borderInset}
                hoverOverSelected={hoverOverSelected}
                borderRadius={borderRadius}
                disabled={disabled}
                highlighted={highlighted}
                hovered={hovered}
                pressed={state.pressed}
                selected={selected}
              />
            }
            hitAreaInset={hitAreaInset}
            leading={leading}
            title={title}
            titleVariant={titleVariant}
            tone={tone}
            trailing={trailing}
            variant={variant}
          />
        );
      }}
    </Pressable>
  );
}

// option과 link 테두리는 선택 상태와 무관하게 항상 둔다. 선택 테두리가 켜져도 행 크기가 바뀌지 않게 하려고.
const styles = StyleSheet.create({
  root: {
    ...layoutRecipes.listRow,
    minWidth: 0,
    position: 'relative',
    width: '100%',
  },
  compact: { minHeight: 40, paddingVertical: space[4] },
  // listRow가 주는 paddingHorizontal과 paddingVertical이 padding 단축 속성보다 우선하므로 두 축을 직접 준다.
  option: {
    borderColor: 'transparent',
    borderWidth: borderWidths[1],
    gap: 0,
    minHeight: 48,
    paddingHorizontal: space[12] - borderWidths[1],
    paddingVertical: space[12] - borderWidths[1],
  },
  link: {
    borderColor: 'transparent',
    borderWidth: borderWidths[1],
    paddingHorizontal: space[16] - borderWidths[1],
    paddingTop: space[12] - borderWidths[1],
    paddingBottom: space[12],
  },
  linkCompact: {
    paddingTop: space[4] - borderWidths[1],
    paddingBottom: space[4],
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
  text: { flexShrink: 1 },
  // 메뉴 제목은 왼쪽 정렬로 고정한다. 웹 메뉴가 이전부터 이 정렬을 썼다.
  menuitemTitle: { textAlign: 'left' },
  trailing: { flexShrink: 0 },
  divider: {
    height: borderWidths[1],
    left: 0,
    position: 'absolute',
    right: 0,
  },
  dividerBottom: { bottom: 0 },
  dividerTop: { top: 0 },
});
