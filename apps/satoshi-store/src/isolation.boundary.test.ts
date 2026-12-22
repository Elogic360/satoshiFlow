/**
 * Automated architectural boundary: Satoshi Store must never import SatoshiFlow
 * internals (database, Prisma, blockchain, worker, API server modules).
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const storeRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..');

const FORBIDDEN_IMPORT_PATTERNS: RegExp[] = [
  /@satoshiflow\/database/,
  /@satoshiflow\/blockchain/,
  /@satoshiflow\/config/,
  /@satoshiflow\/money/,
  /@satoshiflow\/validation/,
  /@satoshiflow\/shared/,
  /@satoshiflow\/types/,
  /packages\/database/,
  /packages\/blockchain/,
  /apps\/api/,
  /apps\/worker/,
  /from\s+['"][^'"]*prisma[^'"]*['"]/i,
  /require\s*\(\s*['"][^'"]*prisma[^'"]*['"]\s*\)/i,
];

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === 'dist-web-ts' || name === 'dist-ts') {
      continue;
    }
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full, out);
      continue;
    }
    const ext = name.slice(name.lastIndexOf('.'));
    if (SOURCE_EXTENSIONS.has(ext)) {
      out.push(full);
    }
  }
  return out;
}

describe('Satoshi Store architectural isolation', () => {
  it('does not import forbidden SatoshiFlow internals', () => {
    const files = walk(storeRoot);
    expect(files.length).toBeGreaterThan(5);

    const violations: string[] = [];
    for (const file of files) {
      // Allow this test file to mention forbidden strings in the pattern list.
      if (file.endsWith('isolation.boundary.test.ts')) {
        continue;
      }
      const source = readFileSync(file, 'utf8');
      for (const pattern of FORBIDDEN_IMPORT_PATTERNS) {
        if (pattern.test(source)) {
          violations.push(`${relative(storeRoot, file)} matches ${pattern}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('depends on @satoshiflow/sdk-js for platform access', () => {
    const pkg = JSON.parse(readFileSync(join(storeRoot, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.['@satoshiflow/sdk-js']).toBeTruthy();
    expect(pkg.dependencies?.['@satoshiflow/database']).toBeUndefined();
    expect(pkg.dependencies?.['@satoshiflow/blockchain']).toBeUndefined();
  });
});
