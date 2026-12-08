import { useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion, useTheme } from '@/theme/ThemeProvider';
import { borderWidths, layoutRecipes, radius as radiusTokens, space } from '@/theme/tokens';
import { Text } from './Text';
import { useAnimatedColorTransition } from './useAnimatedColorTransition';
import type { ReactNode, Ref } from 'react';
import type { PressableProps, StyleProp, ViewStyle } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';

type ListItemVariant = 'row' | 'link';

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
  expanded?: boolean;
  highlighted?: boolean;
  hrefAttrs?: { rel?: string; target?: string };
  itemRole?: 'link';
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

// 목록 행 제목은 보통 굵기다. 크기를 copyM으로 바꿀 때는 이 상수만 고친다.
const titleVariant = 'copyL';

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

// 배경 우선순위는 변형마다 다르다. row는 선택 표시가 호버 색에 덮이지 않는다.
// link는 호버가 선택 배경보다 앞선다.
// 덮개는 테두리 바깥 가장자리까지 덮어야 한다. link 테두리는 선택 여부와 무관하게 있고, 안쪽에 그리면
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
  disabled,
  divider,
  feedback,
  leading,
  title,
  tone,
  trailing,
}: {
  description?: string;
  disabled: boolean;
  divider: boolean;
  feedback: ReactNode;
  leading?: ReactNode;
  title: string;
  tone: 'default' | 'danger';
  trailing?: ReactNode;
}) {
  const theme = useTheme();
  const titleTone = disabled ? 'disabled' : tone === 'danger' ? 'danger' : 'default';

  return (
    <>
      {feedback}
      {leading ? <View style={styles.leading}>{leading}</View> : null}
      <View style={styles.copy}>
        <Text style={styles.text} tone={titleTone} variant={titleVariant}>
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
            { backgroundColor: theme.borderSubtle },
          ]}
        />
      ) : null}
    </>
  );
}

// 호출부 style은 레이아웃만 받는다. 색과 테두리 모양은 variant로, 모서리는 radius로 고른다.
// 웹에서 link 의미는 RNW가 props에서 읽는 aria-current로 전달한다.
export function ListItem({
  busy = false,
  description,
  density = 'default',
  disabled = false,
  divider = false,
  expanded,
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
  const borderRadius = radiusTokens[radius];
  const borderInset = variant === 'row' ? 0 : borderWidths[1];
  const hoverOverSelected = variant === 'link';
  const resolveStyle = (focused: boolean) =>
    StyleSheet.flatten([
      styles.root,
      density === 'compact' ? styles.compact : undefined,
      variant === 'link' ? styles.link : undefined,
      variant === 'link' && density === 'compact' ? styles.linkCompact : undefined,
      { borderRadius },
      style,
      // 행은 잘리는 컨테이너 안에서 가장자리까지 차므로 링을 행 안쪽에 그려야 네 변이 모두 보인다.
      focused
        ? ({
            outlineColor: theme.stateFocusRing,
            outlineOffset: -borderWidths[2],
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
          disabled={disabled}
          divider={divider}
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
          tone={tone}
          trailing={trailing}
        />
      </View>
    );
  }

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
  const accessibilityRole = itemRole === 'link' ? 'link' : 'button';

  return (
    <Pressable
      {...props}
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
              disabled={disabled}
            divider={divider}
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
            leading={leading}
            title={title}
              tone={tone}
            trailing={trailing}
          />
        );
      }}
    </Pressable>
  );
}

// link 테두리는 선택 상태와 무관하게 항상 둔다. 선택 테두리가 켜져도 행 크기가 바뀌지 않게 하려고.
const styles = StyleSheet.create({
  root: {
    ...layoutRecipes.listRow,
    minWidth: 0,
    position: 'relative',
    width: '100%',
  },
  compact: { minHeight: 40, paddingVertical: space[4] },
  // listRow가 주는 paddingHorizontal과 paddingVertical이 padding 단축 속성보다 우선하므로 두 축을 직접 준다.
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
  leading: { flexShrink: 0 },
  copy: { ...layoutRecipes.labelSupportStack, flex: 1, minWidth: 0 },
  text: { flexShrink: 1 },
  trailing: { flexShrink: 0 },
  divider: {
    height: borderWidths[1],
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
  },
});
