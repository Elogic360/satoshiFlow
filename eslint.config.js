import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/dist-ts/**',
      '**/coverage/**',
      '**/.turbo/**',
      'apps/api/public/**',
      'apps/checkout/dist/**',
      'apps/dashboard/dist/**',
      // Legacy hand-maintained JS duplicates (TypeScript sources are authoritative)
      'packages/blockchain/src/**/*.js',
      'scripts/**/*.js',
      'pnpm-lock.yaml',
    ],
  },
  {
    files: ['apps/api/server.cjs', 'apps/api/server.js'],
    rules: {
      'no-empty': 'off',
      'no-unused-vars': 'off',
    },
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        {
          prefer: 'type-imports',
          fixStyle: 'inline-type-imports',
        },
      ],
      'no-console': 'off',
    },
  },
  {
    files: ['apps/checkout/src/**/*.{ts,tsx}', 'apps/dashboard/src/**/*.{ts,tsx}'],
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
  },
  {
    files: ['apps/checkout/vite.config.ts', 'apps/dashboard/vite.config.ts', 'apps/checkout/vitest.config.ts', 'apps/dashboard/vitest.config.ts'],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ['**/*.{js,cjs,mjs}'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
    },
  },
);
