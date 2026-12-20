const restrictedSyntax = (restrictions) => ({
  meta: { type: 'problem', schema: [] },
  create(context) {
    return Object.fromEntries(
      restrictions.map(({ selector, message }) => [
        selector,
        (node) => context.report({ node, message }),
      ]),
    );
  },
});

const plugin = {
  rules: {
    'graphql-nullable-default': restrictedSyntax([
      {
        selector: "Property[key.name='nullable'] > Literal.value[raw='false']",
        message:
          'GraphQL fields are non-null by default. Remove `nullable: false`; write only `nullable: true`.',
      },
    ]),
    'unique-violation-helper': restrictedSyntax([
      {
        selector: "Literal[value='23505'][raw!='23505'], TemplateElement[value.cooked='23505']",
        message:
          'Use `isUniqueViolation` from `@kosmo/core/db` instead of comparing the PostgreSQL error code.',
      },
    ]),
    'story-fragment-key-cast': restrictedSyntax([
      {
        selector: String.raw`TSAsExpression > TSTypeReference.typeAnnotation[typeName.name=/\$key$/]`,
        message:
          'Build the fragment ref from a Relay mock environment and payload instead of casting a raw object to a `$key` type.',
      },
    ]),
    'activity-pick-allowlist': restrictedSyntax([
      {
        // 막는 대상은 Activity 이름을 Pick에 다시 적는 것이므로 typeof activities만 본다.
        selector:
          "TSTypeReference[typeName.name='Pick'] > TSTypeParameterInstantiation > TSTypeQuery:first-child[exprName.name='activities']",
        message:
          'Use `proxyActivities<typeof activities>()` and destructure the Activities you call. A `Pick` allowlist is not an isolation boundary; split Worker registries or task queues instead.',
      },
    ]),
    'app-slack-env': restrictedSyntax([
      {
        selector:
          "MemberExpression[object.object.name='process'][object.property.name='env']:matches([property.name=/^SLACK_/], [property.value=/^SLACK_/])",
        message:
          'Only the API server reads Slack credentials. Do not read `SLACK_*` variables in the app bundle.',
      },
      {
        selector:
          "VariableDeclarator[init.object.name='process'][init.property.name='env'] > ObjectPattern > Property[key.name=/^SLACK_/]",
        message:
          'Only the API server reads Slack credentials. Do not read `SLACK_*` variables in the app bundle.',
      },
    ]),
  },
};

export const drizzleRelationRestrictions = {
  paths: [
    {
      name: 'drizzle-orm',
      importNames: ['relations', 'defineRelations', 'defineRelationsPart'],
      allowTypeImports: true,
      message:
        'The project does not use the relational query API. Declare foreign keys with `.references()` in `packages/core/db/tables.ts`.',
    },
  ],
  patterns: [
    {
      regex: '^drizzle-orm/_?relations$',
      allowTypeImports: true,
      message:
        'The project does not use the relational query API. Declare foreign keys with `.references()` in `packages/core/db/tables.ts`.',
    },
  ],
};

const editorRuntimeRestriction = {
  regex: '^(@tiptap/|prosemirror-)',
  allowTypeImports: true,
  message:
    'Keep TipTap and ProseMirror runtime out of the app bundle. Render the native-safe JSON projection; type-only imports are allowed.',
};

const expoImageRestriction = {
  name: 'expo-image',
  allowTypeImports: true,
  message:
    'Import Image from @/lib/RemoteImage so binaries without the ExpoImage module keep working.',
};

const appRestrictions = {
  ...drizzleRelationRestrictions,
  patterns: [...drizzleRelationRestrictions.patterns, editorRuntimeRestriction],
};

export default [
  {
    plugins: { 'documented-contracts': plugin },
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', drizzleRelationRestrictions],
    },
  },
  {
    files: ['apps/app/src/**/*.{js,jsx,ts,tsx}'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { ...appRestrictions, paths: [...appRestrictions.paths, expoImageRestriction] },
      ],
    },
  },
  {
    files: ['apps/app/src/lib/RemoteImage*.tsx'],
    rules: { '@typescript-eslint/no-restricted-imports': ['error', appRestrictions] },
  },
  {
    files: ['apps/api/src/graphql/**/*.ts'],
    rules: { 'documented-contracts/graphql-nullable-default': 'error' },
  },
  {
    ignores: ['packages/core/db/**', '**/*.test.{js,mjs,ts,tsx}'],
    rules: { 'documented-contracts/unique-violation-helper': 'error' },
  },
  {
    files: ['**/*.stories.tsx'],
    rules: { 'documented-contracts/story-fragment-key-cast': 'error' },
  },
  {
    files: ['apps/worker/src/**/*.ts'],
    ignores: ['apps/worker/src/**/*.test.ts'],
    rules: { 'documented-contracts/activity-pick-allowlist': 'error' },
  },
  {
    files: ['apps/app/**/*.{js,jsx,ts,tsx}'],
    rules: { 'documented-contracts/app-slack-env': 'error' },
  },
];
