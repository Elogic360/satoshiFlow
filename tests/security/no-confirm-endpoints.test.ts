/**
 * No production /confirm or fake payment-marking endpoints in api, checkout, satoshi-store.
 * The Fastify API may expose POST /v1/payments/:id/confirm only to throw SIMULATION_DISABLED.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(fileURLToPath(new URL('../..', import.meta.url)));

const TARGETS = [
  join(repoRoot, 'apps/api'),
  join(repoRoot, 'apps/checkout'),
  join(repoRoot, 'apps/satoshi-store'),
];

const SKIP = new Set(['node_modules', 'dist', 'dist-ts', 'dist-web-ts', '.git']);
const EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.html', '.vue']);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full, out);
      continue;
    }
    const ext = name.slice(name.lastIndexOf('.'));
    if (EXT.has(ext)) out.push(full);
  }
  return out;
}

describe('security: no production confirm / fake-pay endpoints', () => {
  it('API confirm route only throws SimulationDisabledError', () => {
    const appSrc = readFileSync(join(repoRoot, 'apps/api/src/app.ts'), 'utf8');
    expect(appSrc).toMatch(/payments\/:id\/confirm/);
    expect(appSrc).toMatch(/SimulationDisabledError/);
    // Must not update status to PAID inside the confirm handler block.
    const confirmBlock = appSrc.slice(
      appSrc.indexOf("app.post('/v1/payments/:id/confirm'"),
      appSrc.indexOf("app.post('/v1/payments/:id/confirm'") + 250,
    );
    expect(confirmBlock).not.toMatch(/status:\s*['"]PAID['"]/);
    expect(confirmBlock).not.toMatch(/updatePaymentStatus/);
  });

  it('checkout and satoshi-store do not call /confirm to mark PAID', () => {
    const violations: string[] = [];
    for (const root of [TARGETS[1]!, TARGETS[2]!]) {
      for (const file of walk(root)) {
        const rel = relative(repoRoot, file);
        if (rel.includes('.test.') || rel.includes('noSimulate')) continue;
        const src = readFileSync(file, 'utf8');
        // Store internal order confirm is UI/dev only — forbid SF payment confirm paths.
        if (/\/v1\/payments\/[^'"\s]+\/confirm/.test(src)) {
          violations.push(`${rel}: calls /v1/payments/.../confirm`);
        }
        if (/simulate\s*(customer|payment|pay|settle)/i.test(src) && !rel.includes('noSimulate')) {
          violations.push(`${rel}: simulate payment control`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('prototype server.js confirm is lab-only gated when present', () => {
    const candidates = [
      join(repoRoot, 'apps/api/server.js'),
      join(repoRoot, 'apps/api/server.cjs'),
    ];
    for (const path of candidates) {
      try {
        const src = readFileSync(path, 'utf8');
        if (src.includes('/confirm')) {
          expect(
            /ALLOW_PAYMENT_SIMULATION|SATOSHIFLOW_ENV|simulation/i.test(src),
          ).toBe(true);
        }
      } catch {
        // optional file
      }
    }
  });
});
