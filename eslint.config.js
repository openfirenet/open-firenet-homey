const javascript = require('@eslint/js');

module.exports = [
  { ignores: ['.homeybuild/**', '.idea/**'] },
  javascript.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'commonjs',
    },
  },
];
