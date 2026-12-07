import { Link } from 'expo-router';
import { X } from 'lucide-react-native';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { startWebLoginFromPress } from '@/auth/webLogin';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Separator } from '@/components/ui/Separator';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { breakpoints, space, spacing } from '@/theme/tokens';
import { getPublicContentInvitationPlacement } from './publicContentInvitationLayout';
import type { LayoutStyle, TextLayoutStyle } from '@/theme/layoutStyle';

type Props = {
  onDismiss: () => void;
  onLayout: (height: number) => void;
  pinToBottom?: boolean;
  visible: boolean;
};

export function PublicContentInvitation({
  onDismiss,
  onLayout,
  pinToBottom = false,
  visible,
}: Props) {
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const mobile = width < breakpoints.compact;
  const placement = getPublicContentInvitationPlacement({
    height,
    pinToBottom,
    safeAreaBottom: insets.bottom,
    width,
  });

  if (!visible) {
    return null;
  }

  const positionedStyle =
    placement.mode === 'fixed'
      ? ({
          bottom: placement.bottom,
          left: placement.left,
          position: 'fixed',
          right: placement.right,
          zIndex: 40,
        } as unknown as LayoutStyle)
      : styles.flowRoot;

  return (
    <Surface
      accessibilityLabel="가입 안내"
      onLayout={(event) => onLayout(event.nativeEvent.layout.height)}
      role="region"
      style={[
        styles.root,
        positionedStyle,
        pinToBottom && mobile
          ? ({
              paddingBottom: space[12] + insets.bottom,
              paddingLeft: spacing.lg + insets.left,
              paddingRight: spacing.lg + insets.right,
              // Keep every control reachable when reflow makes the fixed panel taller than the viewport.
              maxHeight: '100dvh',
              overflowY: 'auto',
            } as unknown as LayoutStyle)
          : null,
      ]}
      testID="public-content-invitation"
      tone="canvas"
    >
      <Separator style={styles.topSeparator} />
      <View style={styles.content}>
        <View style={styles.header}>
          <Text style={styles.invitationText} variant="copyL">
            {mobile ? null : '지금 가입하고 '}
            <Text variant="labelL">취향이 통하는 사람들</Text>
            {mobile ? '과 함께해요.' : '과 이야기를 나눠보세요.'}
          </Text>
          <IconButton
            accessibilityLabel="가입 안내 닫기"
            onPress={onDismiss}
            style={styles.closeButton}
            size={44}
          >
            <Icon icon={X} size={18} />
          </IconButton>
        </View>
        <View style={styles.actions}>
          <Link asChild href="/login">
            <Button
              onPress={startWebLoginFromPress}
              shape="pill"
              size="large"
              style={styles.ctaButton}
            >
              KOSMO에서 계속하기
            </Button>
          </Link>
          <View style={styles.links}>
            <Link
              asChild
              href="https://byulmaru.co/about-us"
              rel="noopener noreferrer"
              target="_blank"
            >
              <PressableSurface accessibilityRole="link" feedback="none" style={styles.textLink}>
                <Text tone="secondary" variant="copyS">
                  팀 별마루 소개
                </Text>
              </PressableSurface>
            </Link>
            <NavigationLink href="/privacy">
              <PressableSurface accessibilityRole="link" feedback="none" style={styles.textLink}>
                <Text tone="secondary" variant="labelS">
                  개인정보처리방침
                </Text>
              </PressableSurface>
            </NavigationLink>
          </View>
        </View>
      </View>
    </Surface>
  );
}

const styles = StyleSheet.create({
  // 위 구분선은 흐름 밖에 두므로 1px만큼 위 여백을 더해 안쪽 내용 위치와 전체 높이를 그대로 둔다.
  root: {
    paddingBottom: space[12],
    paddingHorizontal: spacing.lg,
    paddingTop: space[12] + 1,
  },
  topSeparator: { left: 0, position: 'absolute', right: 0, top: 0 },
  flowRoot: { position: 'relative', width: '100%' },
  content: { gap: space[8], minWidth: 0 },
  header: { justifyContent: 'center', minHeight: 44, paddingHorizontal: 44 + space[8] },
  // This banner is Web-only: keep Korean words intact and balance wrapped lines.
  invitationText: {
    minWidth: 0,
    textAlign: 'center',
    textWrap: 'balance',
    width: '100%',
    wordBreak: 'keep-all',
  } as TextLayoutStyle,
  closeButton: { position: 'absolute', right: 0, top: 0 },
  actions: { alignItems: 'stretch', gap: space[8], minWidth: 0 },
  ctaButton: { width: '100%' },
  links: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    justifyContent: 'center',
  },
  textLink: { justifyContent: 'center', minHeight: 36, paddingVertical: space[8] },
});
