// `@expo/metro-runtime` MUST be the first import to ensure Fast Refresh works.
import '@expo/metro-runtime';

import { Image } from 'expo-image';
import { App } from 'expo-router/build/qualified-entry';
import { renderRootComponent } from 'expo-router/build/renderRootComponent';
import { createElement } from 'react';
import { Platform } from 'react-native';
import { loadIntlLocale } from './intl';
import { registerIntlLocaleLoader } from './src/i18n/intlLocale';
import { captureReactError } from './src/observability/sentry-native';
import { UnexpectedErrorContext } from './src/observability/UnexpectedErrorContext';

registerIntlLocaleLoader(loadIntlLocale);

if (Platform.OS === 'ios') {
  Image.configureCache({ maxMemoryCost: 32 * 1024 * 1024 });
}

const NativeApp = () =>
  createElement(UnexpectedErrorContext.Provider, { value: captureReactError }, createElement(App));

renderRootComponent(NativeApp);
