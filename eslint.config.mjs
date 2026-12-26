import js from '@eslint/js';
import eslintReact from '@eslint-react/eslint-plugin';
import prettier from 'eslint-config-prettier';
import importPlugin from 'eslint-plugin-import';
import simpleImportSortPlugin from 'eslint-plugin-simple-import-sort';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import ts from 'typescript-eslint';
import documentedContracts, {
  drizzleRelationRestrictions,
} from './scripts/eslint-documented-contracts.mjs';
import uiContract from './scripts/eslint-ui-contract.mjs';
import workflowEffects from './scripts/eslint-workflow-effects.mjs';

const directive = new RegExp(
  [
    String.raw`eslint-(?:disable(?:-next-line|-line)?|enable)(?=\s|$)`,
    String.raw`eslint\s+[\w@/-]+\s*:`,
    String.raw`@ts-(?:expect-error|ignore|nocheck|check)\b`,
    String.raw`svelte-ignore\s`,
    String.raw`prettier-ignore\b`,
    String.raw`nosemgrep\b`,
    String.raw`(?:shortcut|ponytail):\s+\S`,
    String.raw`\*?\s*(?:\*\s*)?@deprecated\b`,
  ]
    .map((pattern) => `^\\s*${pattern}`)
    .join('|'),
);
const bypassesRule = /local\/no-new-comments|^\s*eslint-disable(?:-next-line|-line)?\s*(?:--|$)/;

const appSourceFiles = ['apps/app/src/**/*.{js,jsx,ts,tsx}'];
const appTestFiles = ['apps/app/src/**/*.{test,stories}.{js,jsx,ts,tsx}'];
const appFixtureFiles = [...appTestFiles, 'apps/app/src/stories/**'];

const reactChildProps = [
  "MemberExpression[object.type='MemberExpression'][object.object.type='MemberExpression']",
  ":matches([computed=false][property.name='props'], [computed=true][property.value='props'])",
  ":matches([object.computed=false][object.property.name='children'], [object.computed=true][object.property.value='children'])",
  ":matches([object.object.computed=false][object.object.property.name='props'], [object.object.computed=true][object.object.property.value='props'])",
].join('');

const mapCallback =
  "CallExpression[callee.property.name='map'][callee.computed=false] > :matches(ArrowFunctionExpression.arguments, FunctionExpression.arguments)";
const testIdRead =
  "CallExpression[callee.property.name='getAttribute'][callee.computed=false] > Literal.arguments[value='data-testid']";
const mappedTestId = [
  `${mapCallback} > ${testIdRead}`,
  `${mapCallback} > BlockStatement.body > ReturnStatement.body > ${testIdRead}`,
].join(', ');

const appTestSyntax = [
  {
    selector: reactChildProps,
    message:
      'Interact with the rendered control or check the observable boundary instead of reading props through React children.',
  },
  {
    selector: mappedTestId,
    message: 'Use test IDs to locate elements. Verify their content, state, or rendered order.',
  },
];

const contractStoryFiles = [
  ...[
    'ActionMenu',
    'Avatar',
    'Badge',
    'Banner',
    'BottomSheetSurface',
    'BottomTabBar',
    'Button',
    'Checkbox',
    'ColorPickerPanel',
    'ColorWell',
    'ConfirmationContent',
    'DrawerLayout',
    'Dropdown',
    'Emoji',
    'Field',
    'Form',
    'FormOverlay',
    'Icon',
    'IconButton',
    'ListItem',
    'ListboxOption',
    'LoadingIndicator',
    'MenuItem',
    'ModalOverlay',
    'ModalSheet',
    'MultiSelectCombobox',
    'PressableSurface',
    'Progress',
    'RadioGroup',
    'RouteTabList',
    'SearchToolbar',
    'SegmentedControl',
    'SelectTrigger',
    'Separator',
    'SidebarNavigation',
    'Skeleton',
    'Slider',
    'StateView',
    'Surface',
    'Switch',
    'Tabs',
    'Text',
    'TextField',
    'TextInput',
    'TextLink',
    'TimestampText',
    'ToastProvider',
    'Tooltip',
    'VisuallyHidden',
  ].map((name) => `apps/app/src/stories/components/${name}{,.tests}.stories.tsx`),
  'apps/app/src/stories/patterns/Coachmark{,.tests}.stories.tsx',
];
const storyImplementationSyntax = [
  {
    selector: [
      'MemberExpression[property.name=/^(first|last)(Element)?Child$|^parent(Element|Node)$|^(next|previous)(Element)?Sibling$|^childNodes$/]',
      "MemberExpression[property.name='children'][object.name!=/^(args|props)$/][object.property.name!=/^(args|props)$/]",
    ].join(', '),
    message: 'Find elements by role and accessible name instead of their position in the DOM.',
  },
  {
    selector: [
      "CallExpression[callee.name='getComputedStyle']",
      'MemberExpression[property.name=/^(getComputedStyle|toHaveStyle|toHaveClass)$/]',
    ].join(', '),
    message: 'Check state, callbacks, or reachability instead of style values.',
  },
  {
    selector: ['', 'ChainExpression > ']
      .map(
        (chain) =>
          `CallExpression[callee.property.name=/^(toBe|toEqual|toStrictEqual|toBeCloseTo)$/][callee.object.callee.name='expect'] > MemberExpression.callee > CallExpression.object > ${chain}MemberExpression[property.name=/^(width|height|top|right|bottom|left|x|y|(client|offset)(Width|Height))$/]`,
      )
      .join(', '),
    message:
      'Exact geometry pins the implementation. Check a minimum target size or that content stays reachable.',
  },
];

const svgOwnerFiles = [
  'apps/app/src/components/ui/StateView.tsx',
  'apps/app/src/components/ui/BottomTabBarIcon.tsx',
  'apps/app/src/components/ui/RadioGroup.tsx',
  'apps/app/src/components/ui/ColorPickerPanel.tsx',
  'apps/app/src/components/reaction/ReactionPendingSpinner.tsx',
  'apps/app/src/components/post/PostComposer.tsx',
];
const restrictedLucideCustomApi = {
  group: ['lucide-react-native', 'lucide-react-native/*'],
  importNames: ['createLucideIcon', 'Icon'],
  allowTypeImports: true,
  message:
    'Use an existing Lucide glyph; custom icon factories and Icon renderers are not allowed.',
};
const restrictedSvgImports = {
  group: ['react-native-svg', 'react-native-svg/*'],
  allowTypeImports: true,
  message:
    'Use an existing icon asset or canonical SVG owner; new react-native-svg value imports are not allowed.',
};
const intrinsicSvgSyntax = {
  selector: "JSXOpeningElement[name.name='svg']",
  message:
    'Use an existing icon asset or canonical component; intrinsic SVG drawing is not allowed.',
};
const iconContractRules = {
  'no-restricted-imports': [
    'error',
    {
      patterns: [restrictedSvgImports, restrictedLucideCustomApi],
    },
  ],
  'no-restricted-syntax': ['error', intrinsicSvgSyntax],
};

const repoTestOrFixtureFiles = [
  '**/*.{test,spec,e2e,stories}.{js,jsx,ts,tsx,mjs}',
  '**/stories/**',
  '**/fixtures/**',
  'apps/web/e2e/**',
];
const graphqlRawIdInputSyntax = {
  selector:
    "CallExpression[callee.object.object.name='t'][callee.object.property.name='input'][callee.property.name='id']",
  message:
    'Node identifiers use t.input.globalID({ for: ConcreteNodeRef }); raw t.input.id is not allowed.',
};
const graphqlEnumTypeSyntax = {
  selector: "CallExpression[callee.object.name='builder'][callee.property.name='enumType']",
  message: 'Register GraphQL enums in apps/api/src/graphql/enums.ts only.',
};
const repoPropertyRules = [
  { property: 'flushdb', message: 'Never flush Redis; use unique keys in tests instead.' },
  { property: 'flushall', message: 'Never flush Redis; use unique keys in tests instead.' },
  { property: 'flushDb', message: 'Never flush Redis; use unique keys in tests instead.' },
  { property: 'flushAll', message: 'Never flush Redis; use unique keys in tests instead.' },
];
const dbQueryProperty = {
  object: 'db',
  property: 'query',
  message:
    'The project does not use the relational query API; use db.select() with explicit joins.',
};
const corePackageImports = {
  patterns: [
    {
      group: [
        '@kosmo/api',
        '@kosmo/api/*',
        '@kosmo/web',
        '@kosmo/web/*',
        '@kosmo/app',
        '@kosmo/app/*',
        '@kosmo/worker',
        '@kosmo/worker/*',
        '@kosmo/admin',
        '@kosmo/admin/*',
        '@kosmo/fedify-consumer',
        '@kosmo/fedify-consumer/*',
        'openid-client',
        'openid-client/*',
      ],
      message: 'packages/core must not import entry-point packages or transport/OIDC clients.',
    },
  ],
};
const repoSourceFiles = [
  'apps/**/*.{js,jsx,mjs,cjs,ts,tsx}',
  'packages/**/*.{js,jsx,mjs,cjs,ts,tsx}',
];
const repoNonTestIgnores = [...repoTestOrFixtureFiles];

export const primitivesOnlyFiles = ['apps/app/src/**/*.tsx'];
export const primitivesOnlyIgnores = [
  ...repoTestOrFixtureFiles,
  'apps/app/src/components/ui/**',
  '**/*.type-test.tsx',
  '**/__generated__/**',
];

const repoRules = [
  {
    files: ['packages/core/**'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: drizzleRelationRestrictions.paths,
          patterns: [...corePackageImports.patterns, ...drizzleRelationRestrictions.patterns],
        },
      ],
    },
  },

  {
    files: ['apps/api/src/graphql/**/*.{ts,tsx}'],
    ignores: [...repoNonTestIgnores, 'apps/api/src/graphql/enums.ts'],
    rules: {
      'no-restricted-syntax': ['error', graphqlRawIdInputSyntax, graphqlEnumTypeSyntax],
    },
  },
  {
    files: ['apps/api/src/graphql/enums.ts'],
    ignores: repoNonTestIgnores,
    rules: {
      'no-restricted-syntax': ['error', graphqlRawIdInputSyntax],
    },
  },
  {
    files: ['apps/app/src/**/*.{js,jsx,ts,tsx}'],
    ignores: repoNonTestIgnores,
    rules: {
      'no-restricted-syntax': ['error', intrinsicSvgSyntax],
    },
  },

  {
    files: repoSourceFiles,
    ignores: repoTestOrFixtureFiles,
    rules: {
      'no-restricted-properties': ['error', ...repoPropertyRules, dbQueryProperty],
    },
  },
  {
    files: repoTestOrFixtureFiles,
    rules: {
      'no-restricted-properties': ['error', ...repoPropertyRules],
    },
  },
];
const config = ts.config(
  js.configs.recommended,
  ...ts.configs.recommended,
  prettier,
  importPlugin.flatConfigs.recommended,
  importPlugin.flatConfigs.typescript,
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    plugins: {
      '@eslint-react': eslintReact,
      'simple-import-sort': simpleImportSortPlugin,
      'ui-contract': uiContract,
    },
    rules: {
      curly: ['error', 'all'],
      '@typescript-eslint/consistent-type-imports': 'error',
      'import/consistent-type-specifier-style': ['error', 'prefer-top-level'],
      'import/first': 'error',
      'import/named': 'off',
      'import/namespace': 'off',
      'import/newline-after-import': ['error', { considerComments: true }],
      'import/no-duplicates': 'error',
      'import/no-named-default': 'error',
      'import/no-unresolved': 'off',
      'simple-import-sort/exports': 'error',
      'simple-import-sort/imports': [
        'error',
        {
          groups: [
            [String.raw`^\u0000`],
            [
              '^node:',
              String.raw`^@?\w`,
              '^',
              String.raw`^\.`,
              String.raw`^node:.*\u0000$`,
              String.raw`^@?\w.*\u0000$`,
              String.raw`\u0000$`,
              String.raw`^\..*\u0000$`,
            ],
          ],
        },
      ],
      'ui-contract/no-visual-style-overrides': 'error',
    },
  },
  {
    files: appSourceFiles,
    rules: iconContractRules,
  },
  {
    files: primitivesOnlyFiles,
    ignores: primitivesOnlyIgnores,
    rules: {
      'ui-contract/primitives-only': 'error',
    },
  },
  {
    files: svgOwnerFiles,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [restrictedLucideCustomApi],
        },
      ],
    },
  },
  {
    files: appFixtureFiles,
    rules: {
      'no-restricted-imports': 'off',
      'no-restricted-syntax': 'off',
    },
  },
  {
    files: appTestFiles,
    linterOptions: { noInlineConfig: true },
    rules: {
      'no-restricted-syntax': ['error', ...appTestSyntax],
    },
  },
  {
    files: contractStoryFiles,
    rules: {
      'no-restricted-syntax': ['error', ...appTestSyntax, ...storyImplementationSyntax],
    },
  },
  {
    files: ['**/*.{js,ts}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
    },
  },
  {
    files: ['**/*.{jsx,tsx}'],
    rules: {
      '@eslint-react/no-class-component': 'error',
    },
  },
  ...documentedContracts,
  ...repoRules,
  ...workflowEffects,
  {
    files: ['apps/web/e2e/**/*.{js,mjs,ts}'],
    linterOptions: { noInlineConfig: true },
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "MemberExpression:matches([computed=false][property.name='waitForTimeout'], [computed=true][property.value='waitForTimeout'])",
          message:
            'Wait for the relevant request or UI state. Use the Playwright Clock when testing elapsed time.',
        },
      ],
    },
  },
  ...svelte.configs['flat/recommended'],
  {
    files: ['**/*.svelte'],
    languageOptions: {
      parserOptions: {
        parser: ts.parser,
      },
    },
  },
  {
    files: ['**/*.svelte.{js,ts}'],
    languageOptions: {
      parser: ts.parser,
    },
  },
  {
    files: ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts,svelte}'],
    ignores: ['**/__generated__/**'],
    plugins: {
      local: {
        rules: {
          'no-new-comments': {
            meta: { fixable: 'code' },
            create: (context) => ({
              Program() {
                for (const comment of context.sourceCode.getAllComments()) {
                  if (
                    comment.type !== 'Shebang' &&
                    (!directive.test(comment.value) || bypassesRule.test(comment.value))
                  ) {
                    context.report({
                      loc: comment.loc,
                      fix: (fixer) => {
                        const node = context.sourceCode.getNodeByRangeIndex(comment.range[0]);
                        if (node?.type === 'JSXEmptyExpression') {
                          return fixer.remove(node.parent);
                        }
                        const gap =
                          comment.type === 'Line' ? '' : comment.value.includes('\n') ? '\n' : ' ';
                        return fixer.replaceText(comment, gap);
                      },
                      message: 'No new comments. Put the reason in the PR body.',
                    });
                  }
                }
              },
            }),
          },
        },
      },
    },
    rules: { 'local/no-new-comments': 'error' },
  },
  {
    rules: { 'no-empty': ['error', { allowEmptyCatch: true }] },
  },
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.mearie/**',
      '**/.pnpm-store/**',
      '**/.svelte-kit/**',
      '**/build/**',
      '**/storybook-static/**',
      '.claude/**',
      'apps/app/expo-env.d.ts',
    ],
  },
);

export default config;
