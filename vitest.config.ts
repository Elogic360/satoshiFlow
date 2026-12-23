import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = path.dirname(fileURLToPath(import.meta.url));

const workspaceAliases = {
  '@satoshiflow/observability': path.join(root, 'packages/observability/src/index.ts'),
  '@satoshiflow/database': path.join(root, 'packages/database/src/index.ts'),
  '@satoshiflow/blockchain': path.join(root, 'packages/blockchain/src/index.ts'),
  '@satoshiflow/config': path.join(root, 'packages/config/src/index.ts'),
  '@satoshiflow/contracts': path.join(root, 'packages/contracts/src/index.ts'),
  '@satoshiflow/shared': path.join(root, 'packages/shared/src/index.ts'),
  '@satoshiflow/money': path.join(root, 'packages/money/src/index.ts'),
  '@satoshiflow/validation': path.join(root, 'packages/validation/src/index.ts'),
  '@satoshiflow/types': path.join(root, 'packages/types/src/index.ts'),
  '@satoshiflow/sdk-js': path.join(root, 'packages/sdk-js/src/index.ts'),
};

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
        resolve: {
          alias: workspaceAliases,
        },
        test: {
          name: 'security',
          include: ['tests/security/**/*.test.ts'],
          environment: 'node',
          testTimeout: 60_000,
        },
      },
      {
        resolve: {
          alias: workspaceAliases,
        },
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
        resolve: {
          alias: workspaceAliases,
        },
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
