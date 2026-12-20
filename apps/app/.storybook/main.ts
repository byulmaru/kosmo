import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { relayVitePlugin } from './relay-vite-plugin.ts';
import type { StorybookConfig } from '@storybook/react-vite';
import type { Plugin } from 'vite';

const require = createRequire(import.meta.url);
const sourceDirectory = fileURLToPath(new URL('../src/', import.meta.url));
const storybookAllowedHost = process.env.STORYBOOK_ALLOWED_HOST;

// Dependency optimization runs outside the build plugin pipeline, so the same exact-path removal is registered there.
// expo-modules-core's package entry (build/index.js) side-effect imports the built ts-declarations/global.js, whose
// named imports are type-only and have no runtime exports; the src path is kept for source-based resolution.
// revisit these SDK-internal paths after Expo upgrades.
const stripExpoModulesCoreGlobalTypes = (_source: string, id: string) => {
  const normalizedId = id.replaceAll('\\', '/').split('?', 1)[0] ?? '';
  if (
    normalizedId.endsWith('/expo-modules-core/src/ts-declarations/global.ts') ||
    normalizedId.endsWith('/expo-modules-core/build/ts-declarations/global.js')
  ) {
    return { code: '', map: null };
  }
  return undefined;
};

const expoModulesCoreGlobalTypesPlugin: Plugin = {
  name: 'storybook-expo-modules-core-global-types',
  apply: 'build',
  enforce: 'pre',
  transform: stripExpoModulesCoreGlobalTypes,
};

const expoModulesCoreGlobalTypesOptimizerPlugin = {
  name: 'storybook-expo-modules-core-global-types-optimizer',
  transform: {
    order: 'pre' as const,
    handler: stripExpoModulesCoreGlobalTypes,
  },
};

const config: StorybookConfig = {
  addons: ['@storybook/addon-a11y', '@storybook/addon-vitest'],
  core: {
    disableTelemetry: true,
    ...(storybookAllowedHost ? { allowedHosts: [storybookAllowedHost] } : {}),
  },
  framework: { name: '@storybook/react-vite', options: {} },
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  viteFinal: (viteConfig) => ({
    ...viteConfig,
    define: {
      ...viteConfig.define,
      'process.env.EXPO_PUBLIC_SENTRY_RELEASE': 'undefined',
    },
    publicDir: false,
    plugins: [relayVitePlugin(), expoModulesCoreGlobalTypesPlugin, ...(viteConfig.plugins ?? [])],
    optimizeDeps: {
      ...viteConfig.optimizeDeps,
      rolldownOptions: {
        ...viteConfig.optimizeDeps?.rolldownOptions,
        plugins: [
          expoModulesCoreGlobalTypesOptimizerPlugin,
          ...(viteConfig.optimizeDeps?.rolldownOptions?.plugins
            ? [viteConfig.optimizeDeps.rolldownOptions.plugins]
            : []),
        ],
      },
    },
    resolve: {
      ...viteConfig.resolve,
      alias: [
        {
          find: /^\.\/PostActionBar$/,
          replacement: fileURLToPath(new URL('./mocks/profilePinActionBar.tsx', import.meta.url)),
        },
        { find: /^react-native$/, replacement: require.resolve('react-native-web') },
        {
          find: /^react-native-svg$/,
          replacement: require.resolve('react-native-svg/lib/module/elements.web.js'),
        },
        {
          find: /^expo-router$/,
          replacement: fileURLToPath(new URL('./mocks/expo-router.tsx', import.meta.url)),
        },
        {
          find: /^expo-router\/build\/global-state\/internalNavigationEvents$/,
          replacement: fileURLToPath(
            new URL('./mocks/expo-router-internal-navigation-events.ts', import.meta.url),
          ),
        },
        {
          find: /^expo-secure-store$/,
          replacement: fileURLToPath(new URL('./mocks/expo-secure-store.ts', import.meta.url)),
        },
        {
          find: /^@\/components\/post\/postClipboard$/,
          replacement: fileURLToPath(new URL('./mocks/postClipboard.ts', import.meta.url)),
        },
        {
          find: /^expo-image$/,
          replacement: fileURLToPath(new URL('./mocks/expo-image.tsx', import.meta.url)),
        },
        {
          find: /^expo-image-picker$/,
          replacement: fileURLToPath(new URL('./mocks/expo-image-picker.ts', import.meta.url)),
        },
        {
          find: /^expo-image-manipulator$/,
          replacement: fileURLToPath(new URL('./mocks/expo-image-manipulator.ts', import.meta.url)),
        },
        {
          find: /^@react-native\/assets-registry\/registry$/,
          replacement: fileURLToPath(
            new URL('./mocks/react-native-assets-registry.ts', import.meta.url),
          ),
        },
        {
          find: /^react-native-safe-area-context$/,
          replacement: fileURLToPath(new URL('./mocks/safe-area-context.tsx', import.meta.url)),
        },
        { find: /^@\//, replacement: sourceDirectory },
        ...(Array.isArray(viteConfig.resolve?.alias) ? viteConfig.resolve.alias : []),
      ],
      extensions: [
        '.web.mjs',
        '.web.js',
        '.web.mts',
        '.web.ts',
        '.web.jsx',
        '.web.tsx',
        '.mjs',
        '.js',
        '.mts',
        '.ts',
        '.jsx',
        '.tsx',
        '.json',
      ],
    },
  }),
};

export default config;
