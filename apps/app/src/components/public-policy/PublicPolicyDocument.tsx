import { Link, Stack } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { Href } from 'expo-router';
import type { PropsWithChildren, ReactNode } from 'react';

export type PublicPolicy = 'account-deletion' | 'child-safety' | 'privacy';

export function PublicPolicyDocument({
  children,
  currentPolicy,
  effectiveDate,
  testID,
  title,
}: PropsWithChildren<{
  currentPolicy: PublicPolicy;
  effectiveDate: string;
  testID: string;
  title: string;
}>) {
  const theme = useTheme();

  return (
    <ScrollView
      contentContainerStyle={[styles.root, { backgroundColor: theme.backgroundCanvas }]}
      testID={testID}
    >
      <Stack.Screen options={{ title }} />
      <View style={styles.article}>
        <NavigationLink href={'/' as Href}>
          <PressableSurface accessibilityRole="link" style={styles.linkControl}>
            <Text tone="link" variant="copyM">
              KOSMO로 돌아가기
            </Text>
          </PressableSurface>
        </NavigationLink>
        <Text variant="headingM">{title}</Text>
        <Text style={styles.effectiveDate} tone="secondary" variant="copyM">
          시행일: {effectiveDate}
        </Text>
        <PolicyNavigation currentPolicy={currentPolicy} />
        {children}
      </View>
    </ScrollView>
  );
}

function PolicyNavigation({ currentPolicy }: { currentPolicy: PublicPolicy }) {
  return (
    <View accessibilityLabel="정책 문서" role="navigation" style={styles.policyNavigation}>
      {currentPolicy !== 'privacy' ? (
        <NavigationLink href={'/privacy' as Href}>
          <PressableSurface
            accessibilityLabel="개인정보 처리방침"
            accessibilityRole="link"
            style={styles.linkControl}
          >
            <Text tone="link" variant="copyM">
              개인정보 처리방침
            </Text>
          </PressableSurface>
        </NavigationLink>
      ) : null}
      {currentPolicy !== 'account-deletion' ? (
        <NavigationLink href={'/account-deletion' as Href}>
          <PressableSurface
            accessibilityLabel="계정 삭제 안내"
            accessibilityRole="link"
            style={styles.linkControl}
          >
            <Text tone="link" variant="copyM">
              계정 삭제 안내
            </Text>
          </PressableSurface>
        </NavigationLink>
      ) : null}
      {currentPolicy !== 'child-safety' ? (
        <NavigationLink href={'/child-safety' as Href}>
          <PressableSurface
            accessibilityLabel="아동 안전 정책"
            accessibilityRole="link"
            style={styles.linkControl}
          >
            <Text tone="link" variant="copyM">
              아동 안전 정책
            </Text>
          </PressableSurface>
        </NavigationLink>
      ) : null}
    </View>
  );
}

export function PolicySection({ children, title }: PropsWithChildren<{ title: string }>) {
  return (
    <View style={styles.section}>
      <Text variant="headingS">{title}</Text>
      {children}
    </View>
  );
}

export function PolicyParagraph({ children }: { children: ReactNode }) {
  return (
    <Text tone="secondary" variant="copyL">
      {children}
    </Text>
  );
}

export function PolicyEmailLink() {
  return (
    <Link asChild href={'mailto:hello@byulmaru.co' as Href}>
      <PressableSurface
        accessibilityLabel="hello@byulmaru.co로 이메일 보내기"
        accessibilityRole="link"
        style={styles.linkControl}
      >
        <Text tone="link" variant="copyL">
          hello@byulmaru.co
        </Text>
      </PressableSurface>
    </Link>
  );
}

export function PolicyBullet({ children }: { children: ReactNode }) {
  return (
    <View style={styles.bulletRow}>
      <Text tone="secondary" variant="copyL">
        •
      </Text>
      <Text style={styles.bulletText} tone="secondary" variant="copyL">
        {children}
      </Text>
    </View>
  );
}

export function PolicyCard({ children, title }: PropsWithChildren<{ title: string }>) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.backgroundSurface, borderColor: theme.borderDefault },
      ]}
    >
      <Text accessibilityRole="header" aria-level={2} variant="labelL">
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flexGrow: 1, paddingHorizontal: space[16], paddingVertical: space[48] },
  article: { alignSelf: 'center', maxWidth: 840, width: '100%' },
  linkControl: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 48 },
  effectiveDate: { marginBottom: space[24], marginTop: space[8] },
  policyNavigation: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space[12],
    marginBottom: space[16],
  },
  section: { gap: space[12], marginTop: space[48] },
  card: { borderRadius: radius[12], borderWidth: 1, gap: space[8], padding: space[16] },
  bulletRow: { alignItems: 'flex-start', flexDirection: 'row', gap: space[8] },
  bulletText: { flex: 1 },
});
