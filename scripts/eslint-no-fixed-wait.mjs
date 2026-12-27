const outsidePollingLoop = ':not(:matches(WhileStatement, DoWhileStatement, ForStatement) *)';
const message =
  'Wait for the state or event under test. Use mock timers or a fake clock when testing elapsed time.';
const selectors = [
  `NewExpression[callee.name='Promise'] CallExpression${outsidePollingLoop}[callee.name='setTimeout']:matches([arguments.0.type='Identifier'][arguments.0.name!=/^reject/], [arguments.0.body.arguments.length=0], [arguments.0.body.body.0.expression.callee.name=/^(r$|resolve)/][arguments.0.body.body.0.expression.arguments.length=0])[arguments.1]:not([arguments.1.value=0])`,
  `AwaitExpression > CallExpression${outsidePollingLoop}[callee.name=/^(delay|sleep)$/]:not([arguments.0.value=0])`,
  `AwaitExpression > CallExpression${outsidePollingLoop}[callee.name='setTimeout'][arguments.0.value>0]`,
];

export default {
  rules: {
    'no-fixed-wait': {
      create: (context) =>
        Object.fromEntries(selectors.map((s) => [s, (node) => context.report({ node, message })])),
    },
  },
};
