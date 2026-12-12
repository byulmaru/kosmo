import './fonts.css';
import './preview.css';

import { Suspense } from 'react';
import { I18nextProvider } from 'react-i18next';
import { Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useArgs } from 'storybook/preview-api';
import { sb } from 'storybook/test';
import { deleteSelectedProfile } from '@/auth/selectedProfileStorage';
import { FeatureFlagsContext } from '@/components/FeatureFlagsContext';
import { PostContentWarningRevealProvider } from '@/components/post/PostContentWarningRevealContext';
import { ToastProvider } from '@/components/ui/ToastProvider';
import { createI18n, isLocale, SOURCE_LOCALE, SUPPORTED_LOCALES } from '@/i18n';
import { ThemeProvider, useTheme } from '@/theme/ThemeProvider';
import { RouterMockProvider } from './mocks/expo-router';
import { RelayStoryProvider } from './mocks/react-relay';
import { StoryArgsUpdaterContext } from './StoryArgsUpdater';
import type { Preview } from '@storybook/react-vite';
import type { PropsWithChildren } from 'react';
import type { Locale } from '@/i18n';

// Storybook does not load the BFF channel script.
Object.assign(globalThis, { __KOSMO_CHANNEL__: 'dev' });

sb.mock(import('../src/analytics/client.web.ts'), { spy: true });
sb.mock(import('../src/auth/webLogin.ts'), { spy: true });
sb.mock(import('../src/buildVersion.ts'), { spy: true });
sb.mock(import('../src/observability/sentry.web.ts'), { spy: true });

// locale마다 instance를 하나만 만들어 story가 다시 그려져도 번역 상태를 재사용한다.
// 전역 instance를 바꾸면 이미 마운트된 story가 렌더 중에 갱신되므로 Provider로 주입한다.
const i18nByLocale = new Map<Locale, ReturnType<typeof createI18n>>();
const getI18n = (locale: Locale) => {
  let instance = i18nByLocale.get(locale);
  if (!instance) {
    instance = createI18n(locale);
    i18nByLocale.set(locale, instance);
  }
  return instance;
};

const preview: Preview = {
  beforeEach: deleteSelectedProfile,
  decorators: [
    (Story) => (
      <FeatureFlagsContext.Provider value={() => true}>
        <Story />
      </FeatureFlagsContext.Provider>
    ),
    (Story, context) => {
      // The story metadata is fixed, so opting in preserves hook order across renders.
      const updateArgs = context.parameters.storyArgsUpdater === true ? useArgs()[1] : null;
      const router = context.parameters.router ?? {};
      const relay = context.parameters.relay ?? {};

      const theme = context.globals.theme === 'dark' ? 'dark' : 'light';
      const reduceMotion = context.globals.reduceMotion === true;
      const locale = isLocale(context.globals.locale) ? context.globals.locale : SOURCE_LOCALE;

      return (
        <StoryArgsUpdaterContext.Provider value={updateArgs}>
          <I18nextProvider i18n={getI18n(locale)}>
            <SafeAreaProvider>
              <ThemeProvider mode={theme} reduceMotion={reduceMotion}>
                <ToastProvider>
                  <PostContentWarningRevealProvider>
                    <RelayStoryProvider
                      actorBoundary={relay.actorBoundary}
                      mutationError={relay.mutationError}
                      mutationGraphQLErrors={relay.mutationGraphQLErrors}
                      mutationLoading={relay.mutationLoading}
                      mutationRequestObserver={relay.mutationRequestObserver}
                      mutationResponse={relay.mutationResponse}
                      paginationError={relay.paginationError}
                      paginationLoading={relay.paginationLoading}
                      paginationRequestObserver={relay.paginationRequestObserver}
                      paginationResponse={relay.paginationResponse}
                      paginationResponses={relay.paginationResponses}
                      operationResponses={relay.operationResponses}
                      queryData={relay.data}
                      queryRequestObserver={relay.queryRequestObserver}
                    >
                      <RouterMockProvider
                        onNavigate={router.onNavigate}
                        params={router.params}
                        pathname={router.pathname}
                        segments={router.segments}
                        slotLabel={router.slotLabel}
                      >
                        <Suspense
                          fallback={
                            <View style={{ padding: 24 }}>
                              <Text>스토리를 불러오는 중입니다.</Text>
                            </View>
                          }
                        >
                          <ThemedStory>
                            <Story />
                          </ThemedStory>
                        </Suspense>
                      </RouterMockProvider>
                    </RelayStoryProvider>
                  </PostContentWarningRevealProvider>
                </ToastProvider>
              </ThemeProvider>
            </SafeAreaProvider>
          </I18nextProvider>
        </StoryArgsUpdaterContext.Provider>
      );
    },
  ],
  globalTypes: {
    locale: {
      description: '화면 문구의 locale을 선택합니다. 기본값은 원문인 ko입니다.',
      name: 'Locale',
      toolbar: {
        icon: 'globe',
        items: SUPPORTED_LOCALES.map((value) => ({ title: value, value })),
      },
    },
    reduceMotion: {
      description: 'OS reduced-motion 상태를 시뮬레이션합니다.',
      name: 'Reduced motion',
      toolbar: {
        icon: 'accessibility',
        items: [
          { title: 'Motion', value: false },
          { title: 'Reduced motion', value: true },
        ],
      },
    },
    theme: {
      description: '공용 primitive의 runtime theme를 선택합니다.',
      name: 'Theme',
      toolbar: {
        icon: 'paintbrush',
        items: [
          { title: 'Light', value: 'light' },
          { title: 'Dark', value: 'dark' },
        ],
      },
    },
  },
  initialGlobals: {
    backgrounds: { value: 'kosmoLight' },
    locale: SOURCE_LOCALE,
    reduceMotion: false,
    theme: 'light',
  },
  parameters: {
    a11y: {
      // Preserve the existing Svelte/Figma #777 secondary-text token in this migration.
      // Its contrast debt is separate from the semantic accessibility parity checked here.
      config: { rules: [{ enabled: false, id: 'color-contrast' }] },
      test: 'error',
    },
    backgrounds: {
      options: {
        kosmoDark: { name: 'KOSMO Dark', value: '#000000' },
        kosmoLight: { name: 'KOSMO Light', value: '#FFFFFF' },
        kosmoSurface: { name: 'KOSMO Surface', value: '#FAFAFB' },
      },
    },
    controls: {
      matchers: { color: /(background|color)$/i, date: /Date$/i },
    },
    layout: 'padded',
    viewport: {
      options: {
        kosmoCompact: {
          name: 'KOSMO compact',
          styles: { height: '900px', width: '900px' },
          type: 'tablet',
        },
        kosmoFull: {
          name: 'KOSMO full',
          styles: { height: '900px', width: '1400px' },
          type: 'desktop',
        },
        kosmoMobile: {
          name: 'KOSMO mobile',
          styles: { height: '844px', width: '390px' },
          type: 'mobile',
        },
        kosmoMediaViewerWide: {
          name: 'KOSMO Media Viewer wide',
          styles: { height: '640px', width: '1024px' },
          type: 'desktop',
        },
        kosmoMediaEditor768: {
          name: 'KOSMO Media Editor 768',
          styles: { height: '900px', width: '768px' },
          type: 'desktop',
        },
        kosmoMediaEditor800: {
          name: 'KOSMO Media Editor 800',
          styles: { height: '900px', width: '800px' },
          type: 'desktop',
        },
        kosmoMediaEditor968: {
          name: 'KOSMO Media Editor 968',
          styles: { height: '900px', width: '968px' },
          type: 'desktop',
        },
        kosmoPickerWide: {
          name: 'KOSMO picker wide',
          styles: { height: '900px', width: '600px' },
          type: 'tablet',
        },
        kosmoProfileCompact: {
          name: 'KOSMO Profile compact',
          styles: { height: '768px', width: '1024px' },
          type: 'tablet',
        },
        kosmoProfileFull: {
          name: 'KOSMO Profile full',
          styles: { height: '900px', width: '1440px' },
          type: 'desktop',
        },
        kosmoProfileIntermediate: {
          name: 'KOSMO Profile intermediate',
          styles: { height: '800px', width: '480px' },
          type: 'mobile',
        },
      },
    },
  },
};

function ThemedStory({ children }: PropsWithChildren) {
  const theme = useTheme();
  return (
    <View
      style={{ backgroundColor: theme.backgroundCanvas, flex: 1, minHeight: '100%', width: '100%' }}
    >
      {children}
    </View>
  );
}

export default preview;
