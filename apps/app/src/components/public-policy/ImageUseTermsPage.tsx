import {
  MEDIA_USE_ATTRIBUTION_REQUIREMENT,
  MEDIA_USE_ORIGINAL_DESCRIPTION,
  MEDIA_USE_PERMISSION_DESCRIPTIONS,
  MEDIA_USE_PERMISSION_LABELS,
  MEDIA_USE_SCOPE_DESCRIPTIONS,
  MediaUsePermission,
} from '@kosmo/core/media-metadata';
import { ScrollView, StyleSheet, View } from 'react-native';
import { PolicyCard, PolicyParagraph } from '@/components/public-policy/PublicPolicyDocument';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';
import type { MediaPublicationRights } from '@kosmo/core/media-metadata';
import type { Href } from 'expo-router';

const TITLE = 'KOSMO 이미지 이용 조건 v1';
const scopes = [
  'personal',
  'noncommercial',
  'commercial',
] as const satisfies readonly (keyof MediaPublicationRights)[];
const scopeTitles = {
  personal: '개인적 이용',
  noncommercial: '비상업적 이용',
  commercial: '상업적 이용',
} satisfies Record<(typeof scopes)[number], string>;
const permissions = [
  MediaUsePermission.DENY,
  MediaUsePermission.ORIGINAL,
  MediaUsePermission.EDIT,
] as const;

export function ImageUseTermsPage({ rights }: { rights: MediaPublicationRights | null }) {
  return (
    <Surface style={styles.scrollSurface} tone="canvas">
      <ScrollView contentContainerStyle={styles.root}>
        <View style={styles.article}>
          <NavigationLink href={'/' as Href}>
            <PressableSurface
              accessibilityLabel="KOSMO로 돌아가기"
              accessibilityRole="link"
              style={styles.backLinkControl}
            >
              <Text tone="link" variant="copyM">
                KOSMO로 돌아가기
              </Text>
            </PressableSurface>
          </NavigationLink>
          {rights === null ? (
            <Text variant="headingM">유효하지 않은 이미지 이용 조건입니다.</Text>
          ) : (
            <>
              <Text variant="headingM">{TITLE}</Text>
              <View style={styles.cards}>
                {scopes.map((scope) => (
                  <PolicyCard key={scope} title={scopeTitles[scope]}>
                    <PolicyParagraph>{MEDIA_USE_SCOPE_DESCRIPTIONS[scope]}</PolicyParagraph>
                    <Text variant="labelL">{MEDIA_USE_PERMISSION_LABELS[rights[scope]]}</Text>
                  </PolicyCard>
                ))}
              </View>
              <View style={styles.notes}>
                <PolicyCard title="출처 표시">
                  <PolicyParagraph>{MEDIA_USE_ATTRIBUTION_REQUIREMENT}</PolicyParagraph>
                </PolicyCard>
                <PolicyCard title="이용 수준 안내">
                  <View style={styles.definitions}>
                    {permissions.map((permission) => (
                      <View key={permission} style={styles.definition}>
                        <Text variant="labelL">{MEDIA_USE_PERMISSION_LABELS[permission]}</Text>
                        <PolicyParagraph>
                          {MEDIA_USE_PERMISSION_DESCRIPTIONS[permission]}
                        </PolicyParagraph>
                      </View>
                    ))}
                  </View>
                </PolicyCard>
                <PolicyCard title="이미지 변경">
                  <PolicyParagraph>{MEDIA_USE_ORIGINAL_DESCRIPTION}</PolicyParagraph>
                </PolicyCard>
                <PolicyCard title="AI 학습">
                  <PolicyParagraph>
                    AI 모델 학습 목적의 이용은 선택한 조건과 관계없이 허용되지 않습니다.
                  </PolicyParagraph>
                </PolicyCard>
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </Surface>
  );
}

const styles = StyleSheet.create({
  scrollSurface: { flexGrow: 1, flexShrink: 1 },
  root: { flexGrow: 1, paddingHorizontal: space[16], paddingVertical: space[48] },
  article: { alignSelf: 'center', maxWidth: 840, width: '100%' },
  backLinkControl: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 48 },
  cards: { gap: space[16], marginTop: space[32] },
  notes: { gap: space[24], marginTop: space[32] },
  definitions: { gap: space[12] },
  definition: { gap: space[4] },
});
