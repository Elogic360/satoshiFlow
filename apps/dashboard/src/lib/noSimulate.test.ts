import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { sourceContainsForbiddenControls } from './noSimulate.js';

const here = dirname(fileURLToPath(import.meta.url));

function walk(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'test') {
        continue;
      }
      files.push(...walk(full));
      continue;
    }
    if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      if (
        full.endsWith('noSimulate.ts') ||
        full.endsWith('noSimulate.test.ts') ||
        full.endsWith('.test.ts') ||
        full.endsWith('.test.tsx')
      ) {
        continue;
      }
      files.push(full);
    }
  }
  return files;
}

describe('noSimulate guardrails', () => {
  it('does not ship simulate/confirm controls in dashboard source', () => {
    const srcRoot = join(here, '..');
    const offenders: Array<{ file: string; hits: string[] }> = [];
    for (const file of walk(srcRoot)) {
      const source = readFileSync(file, 'utf8');
      const hits = sourceContainsForbiddenControls(source);
      if (hits.length > 0) {
        offenders.push({ file, hits });
      }
    }
    expect(offenders).toEqual([]);
  });
});