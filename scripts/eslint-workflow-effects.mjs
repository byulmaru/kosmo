import { builtinModules } from 'node:module';

const promiseAllSettledCall =
  "CallExpression[callee.type='MemberExpression'][callee.object.name='Promise']:matches([callee.property.name='allSettled'], [callee.property.value='allSettled'])";

const settleEffects = {
  selector: `ExpressionStatement > ${promiseAllSettledCall}, ExpressionStatement > :matches(AwaitExpression, UnaryExpression[operator='void']) > ${promiseAllSettledCall}`,
  message: 'Use settleEffects() for Workflow effects or inspect the settlement results.',
};

const legacyWorkflowIdRead = {
  selector:
    "MemberExpression:matches([computed=false][property.name='legacyWorkflowIdFromArgs'], [computed=true][property.value='legacyWorkflowIdFromArgs'])",
  message: 'Start the child through withHashedWorkflowIdPatch().',
};

// Temporal runs Workflow code in a deterministic sandbox. Database access and Node APIs must go
// through Activities, so only type-only imports of these modules are allowed.
const nodeBuiltinGroups = builtinModules.flatMap((name) => [name, `${name}/**`]);
const restrictedWorkflowImports = {
  group: [
    '@kosmo/core/db',
    '@kosmo/core/db/**',
    'drizzle-orm',
    'drizzle-orm/**',
    'node:*',
    'node:**',
    ...nodeBuiltinGroups,
  ],
  allowTypeImports: true,
  message:
    'Workflow code runs in the deterministic Temporal sandbox; use an Activity for database or Node access. Type-only imports are allowed.',
};

// workflows/index.ts is the Worker bundle entrypoint and may only re-export Workflows.
const workflowIndexReexportOnly = {
  selector: 'Program > :not(ExportNamedDeclaration[source], ExportAllDeclaration)',
  message: 'workflows/index.ts may only re-export Workflows; move logic into a module.',
};

export default [
  {
    files: ['apps/worker/src/workflows/**/*.ts'],
    linterOptions: { noInlineConfig: true },
    rules: {
      'no-restricted-imports': ['error', { patterns: [restrictedWorkflowImports] }],
      'no-restricted-syntax': ['error', settleEffects, legacyWorkflowIdRead],
    },
  },
  {
    files: ['apps/worker/src/workflows/child.ts'],
    rules: {
      'no-restricted-syntax': ['error', settleEffects],
    },
  },
  {
    files: ['apps/worker/src/workflows/index.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        settleEffects,
        legacyWorkflowIdRead,
        workflowIndexReexportOnly,
      ],
    },
  },
];
