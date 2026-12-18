export default {
  '*': [
    'eslint --fix --no-warn-ignored --pass-on-unpruned-suppressions',
    'prettier --write --ignore-unknown',
  ],
};
