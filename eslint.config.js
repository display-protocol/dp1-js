import tseslint from 'typescript-eslint';

export default tseslint.config(
  tseslint.configs.recommended,
  {
    files: ['src/**/*.ts'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        project: './tsconfig.json',
        ecmaVersion: 2022,
        sourceType: 'module',
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      'no-console': 'off',
      eqeqeq: ['error', 'always'],
      'no-debugger': 'error',
      // The package runs in browsers and on Cloudflare Workers as well as Node: nothing under
      // `src/` may import a Node built-in or lean on a Node global. Bytes go through
      // `src/bytes.ts`; the two Node-only capabilities are reached through `src/runtime.ts`.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex:
                '^(node:.*|assert|buffer|child_process|crypto|dns|events|fs|http|https|net|os|path|stream|tls|url|util|zlib)(/.*)?$',
              message:
                'src/ is runtime-neutral: no Node built-ins. Use src/bytes.ts, or src/runtime.ts for a Node-only capability.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'Buffer', message: 'src/ is runtime-neutral: use Uint8Array and src/bytes.ts.' },
        { name: 'process', message: 'src/ is runtime-neutral: go through src/runtime.ts.' },
        { name: 'require', message: 'src/ is runtime-neutral ESM.' },
        { name: '__dirname', message: 'src/ is runtime-neutral ESM.' },
        { name: '__filename', message: 'src/ is runtime-neutral ESM.' },
      ],
    },
  },
  {
    files: ['src/**/*.test.ts', 'tests/**/*.ts'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        project: './tsconfig.json',
        ecmaVersion: 2022,
        sourceType: 'module',
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
    },
  },
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'coverage/**',
      '**/*.js',
      '**/*.cjs',
      '**/*.mjs',
      // Excluded from tsconfig (out of sync with current typings); still run by Vitest
      'tests/parity-extra.test.ts',
    ],
  }
);
