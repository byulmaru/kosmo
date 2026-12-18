import config from './eslint.config.mjs';

const onlyNoNewComments = ([rule]) => [rule, rule === 'local/no-new-comments' ? 'error' : 'off'];

export default config.map(({ rules, ...rest }) => ({
  ...rest,
  ...(rules && { rules: Object.fromEntries(Object.entries(rules).map(onlyNoNewComments)) }),
}));
