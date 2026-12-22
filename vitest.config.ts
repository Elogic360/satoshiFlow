import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: [
            'packages/**/src/**/*.test.ts',
            'packages/**/tests/**/*.test.ts',
            'apps/**/src/**/*.test.ts',
          ],
          exclude: [
            '**/node_modules/**',
            '**/dist/**',
            '**/dist-ts/**',
            'apps/checkout/**',
            'apps/dashboard/**',
          ],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'integration',
          include: [
            'packages/**/tests/**/*.integration.test.ts',
            'apps/**/tests/**/*.integration.test.ts',
          ],
          environment: 'node',
          passWithNoTests: true,
        },
      },
      {
        test: {
          name: 'regtest',
          include: ['tests/regtest/**/*.regtest.test.ts'],
          environment: 'node',
          passWithNoTests: true,
          testTimeout: 120_000,
        },
      },
    ],
  },
});
