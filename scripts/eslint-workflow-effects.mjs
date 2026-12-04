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

export default [
  {
    files: ['apps/worker/src/workflows/**/*.ts'],
    linterOptions: { noInlineConfig: true },
    rules: {
      'no-restricted-syntax': ['error', settleEffects, legacyWorkflowIdRead],
    },
  },
  {
    files: ['apps/worker/src/workflows/child.ts'],
    rules: {
      'no-restricted-syntax': ['error', settleEffects],
    },
  },
];
