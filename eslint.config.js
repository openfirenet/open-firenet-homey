const javascript = require('@eslint/js');
const typescript = require('typescript-eslint');

module.exports = [
  { ignores: ['.homeybuild/**', '.testbuild/**', '.idea/**'] },
  {
    ...javascript.configs.recommended,
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'commonjs',
    },
  },
  ...typescript.configs.recommended.map((config) => ({
    ...config,
    files: ['**/*.{ts,mts}'],
  })),
  {
    files: ['**/*.{ts,mts}'],
    languageOptions: { parserOptions: { project: './tsconfig.test.json' } },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-require-imports': [
        'error',
        { allowAsImport: true },
      ],
    },
  },
];
