import { useRouter } from 'expo-router';
import { ArrowLeftIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { trackAnalytics } from '@/analytics/client';
import { PageHeader } from '@/components/PageHeader';
import { returnToSettingsParent } from '@/components/settings/settingsNavigation';
import { useSettingsDetailHeaderMode } from '@/components/settings/SettingsRouteContext';
import { MobileWebRouteChrome } from '@/components/shell/MobileWebRouteChrome';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { RadioGroup, RadioOption } from '@/components/ui/RadioGroup';
import { RouteScrollContainer } from '@/components/ui/RouteScrollContainer';
import { Text } from '@/components/ui/Text';
import { withActorRoute } from '@/relay/ActorRouteBoundary';
import { themePreferenceOptions } from '@/theme/themePreference';
import { useSetThemePreference, useThemePreference } from '@/theme/ThemePreferenceProvider';
import { layoutRecipes, space } from '@/theme/tokens';
import type { ThemePreference } from '@/theme/themePreference';

function SettingsThemeRoute() {
  const router = useRouter();
  const preference = useThemePreference();
  const setPreference = useSetThemePreference();
  const detailHeaderMode = useSettingsDetailHeaderMode();
  const handlePreferenceChange = (nextPreference: ThemePreference) => {
    setPreference(nextPreference);
    if (nextPreference !== preference) {
      trackAnalytics('theme_changed', { preference: nextPreference });
    }
  };
  const backButton =
    detailHeaderMode === 'back' ? (
      <IconButton
        accessibilityLabel="설정으로 돌아가기"
        onPress={() => returnToSettingsParent('/settings/theme', router)}
        style={styles.backButton}
        size={44}
      >
        <Icon icon={ArrowLeftIcon} size={20} />
      </IconButton>
    ) : undefined;

  return (
    <RouteScrollContainer
      nativeScrollProps={{
        contentContainerStyle: styles.nativeContent,
        style: styles.nativeRoot,
      }}
      webStyle={styles.webRoot}
    >
      <MobileWebRouteChrome>
        <PageHeader leading={backButton} title="화면" />
      </MobileWebRouteChrome>
      <View style={[layoutRecipes.formStack, styles.root]}>
        <Text accessibilityRole="header" variant="labelL">
          테마 설정
        </Text>
        <RadioGroup
          accessibilityLabel="테마 설정"
          onChange={handlePreferenceChange}
          value={preference}
        >
          {themePreferenceOptions.map((option) => (
            <RadioOption key={option.value} option={option} />
          ))}
        </RadioGroup>
        <Text tone="secondary" variant="copyM">
          테마 설정은 이 기기에만 적용되며 다른 기기와 동기화되지 않아요.
        </Text>
      </View>
    </RouteScrollContainer>
  );
}

const styles = StyleSheet.create({
  backButton: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    minHeight: 44,
    width: 44,
  },
  nativeContent: { flexGrow: 1, minWidth: 0, width: '100%' },
  nativeRoot: { flex: 1, minWidth: 0, width: '100%' },
  root: { padding: space[16], width: '100%' },
  webRoot: { minWidth: 0, width: '100%' },
});

export default withActorRoute(SettingsThemeRoute);
