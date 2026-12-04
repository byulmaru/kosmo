import js from '@eslint/js';
import eslintReact from '@eslint-react/eslint-plugin';
import prettier from 'eslint-config-prettier';
import importPlugin from 'eslint-plugin-import';
import simpleImportSortPlugin from 'eslint-plugin-simple-import-sort';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import ts from 'typescript-eslint';
import documentedContracts from './scripts/eslint-documented-contracts.mjs';
import uiContract from './scripts/eslint-ui-contract.mjs';
import workflowEffects from './scripts/eslint-workflow-effects.mjs';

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

// Existing canonical SVG geometry/asset owners keep file-level value-import access; this does not approve new geometry.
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

// Repo memory rules enforced as lint errors. Flat config replaces a rule key per file set, so
// no-restricted-syntax/no-restricted-imports below either use disjoint file sets or repeat the
// selectors that already apply to those files. Import bans use the typescript-eslint variant,
// and property bans use no-restricted-properties, so they never replace the icon/workflow entries.
const repoTestOrFixtureFiles = [
  '**/*.{test,spec,e2e,stories}.{js,jsx,ts,tsx,mjs}',
  '**/stories/**',
  '**/fixtures/**',
  'apps/web/e2e/**',
];
const uniqueViolationSyntax = {
  selector: "Literal[value='23505']",
  message:
    'Use isUniqueViolation from @kosmo/core/db instead of comparing the PostgreSQL unique violation code directly.',
};
const graphqlNullableSyntax = {
  selector: "Property[key.name='nullable'][value.value=false]",
  message: 'Non-null is the Pothos default; omit nullable: false.',
};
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
const drizzleRelationsPath = {
  name: 'drizzle-orm',
  importNames: ['relations'],
  message:
    'Do not define Drizzle relation schemas; use explicit select/from/join and .references() FKs.',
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

const repoRules = [
  // 1. packages/core entry-point imports
  {
    files: ['packages/core/**/*.{test,spec}.{js,jsx,ts,tsx,mjs}'],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', corePackageImports],
    },
  },
  {
    files: ['packages/core/**'],
    ignores: repoTestOrFixtureFiles,
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          ...corePackageImports,
          paths: [drizzleRelationsPath],
        },
      ],
    },
  },
  // 4. relations import outside core and tests
  {
    files: repoSourceFiles,
    ignores: [...repoNonTestIgnores, 'packages/core/**'],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', { paths: [drizzleRelationsPath] }],
    },
  },
  // 2. GraphQL schema rules (non-test, apps/api/src/graphql)
  {
    files: ['apps/api/src/graphql/**/*.{ts,tsx}'],
    ignores: [...repoNonTestIgnores, 'apps/api/src/graphql/enums.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        uniqueViolationSyntax,
        graphqlNullableSyntax,
        graphqlRawIdInputSyntax,
        graphqlEnumTypeSyntax,
      ],
    },
  },
  {
    files: ['apps/api/src/graphql/enums.ts'],
    ignores: repoNonTestIgnores,
    rules: {
      'no-restricted-syntax': [
        'error',
        uniqueViolationSyntax,
        graphqlNullableSyntax,
        graphqlRawIdInputSyntax,
      ],
    },
  },
  // 3. unique-violation literal in apps/app/src (keeps the icon SVG selector)
  {
    files: ['apps/app/src/**/*.{js,jsx,ts,tsx}'],
    ignores: repoNonTestIgnores,
    rules: {
      'no-restricted-syntax': ['error', intrinsicSvgSyntax, uniqueViolationSyntax],
    },
  },
  // 3. unique-violation literal in other non-test code
  {
    files: repoSourceFiles,
    ignores: [
      ...repoNonTestIgnores,
      'apps/app/src/**',
      'apps/api/src/graphql/**',
      'apps/worker/src/workflows/**',
      'packages/core/db/utils.ts',
    ],
    rules: {
      'no-restricted-syntax': ['error', uniqueViolationSyntax],
    },
  },
  // 4 + 5. no-restricted-properties: db.query (non-test) and flush calls (all files)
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
      'no-restricted-syntax': [
        'error',
        {
          selector: reactChildProps,
          message:
            'Interact with the rendered control or check the observable boundary instead of reading props through React children.',
        },
        {
          selector: mappedTestId,
          message:
            'Use test IDs to locate elements. Verify their content, state, or rendered order.',
        },
      ],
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
  ...repoRules,
  ...workflowEffects,
  ...documentedContracts,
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
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.mearie/**',
      '**/.pnpm-store/**',
      '**/.svelte-kit/**',
      '**/build/**',
      '**/storybook-static/**',
    ],
  },
);

export default config;
