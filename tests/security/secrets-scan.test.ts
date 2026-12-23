/**
 * Zero hardcoded secrets / private keys / macaroons / mnemonics in source & config.
 * Docs may name the forbidden classes; literal secret material must not appear.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(fileURLToPath(new URL('../..', import.meta.url)));

const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-ts',
  'dist-web-ts',
  '.git',
  'coverage',
  '.turbo',
]);

const SOURCE_EXT = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.yml',
  '.yaml',
  '.env',
  '.toml',
]);

/** Literal secret-shaped patterns that must never appear in tracked source. */
const FORBIDDEN: { name: string; pattern: RegExp }[] = [
  {
    name: 'BIP32 xprv',
    pattern: /\bxprv[a-zA-Z0-9]{20,}\b/,
  },
  {
    name: 'BIP32 xpriv typo',
    pattern: /\bxpriv[a-zA-Z0-9]{20,}\b/,
  },
  {
    name: 'embedded admin.macaroon path with hex blob',
    pattern: /admin\.macaroon["']\s*,\s*["'][0-9a-fA-F]{32,}/,
  },
  {
    name: 'PEM private key block',
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  },
  {
    name: 'hardcoded LND macaroon hex assignment',
    pattern: /(?:MACAROON_HEX|macaroonHex)\s*[:=]\s*['"][0-9a-fA-F]{64,}['"]/,
  },
  {
    name: 'hardcoded bitcoin RPC password literal (non-placeholder)',
    pattern:
      /BITCOIN_RPC_PASSWORD\s*[:=]\s*['"](?!CHANGE_ME|bitcoin|test|password)[^'"]{8,}['"]/,
  },
  {
    name: '12+ word mnemonic literal assignment',
    pattern:
      /(?:mnemonic|seedPhrase|seed_phrase)\s*[:=]\s*['"][a-z]+(?:\s+[a-z]+){11,}['"]/i,
  },
];

/** Narrow exceptions: the scanner source itself, plus fixtures that assert rejection. */
const ALLOWLIST_PATHS = new Set([
  'tests/security/secrets-scan.test.ts',
  'packages/validation/src/wallets.test.ts',
  'packages/blockchain/src/bitcoin/descriptor.test.ts',
  'apps/api/src/app.test.ts',
  'apps/dashboard/src/pages/WalletsPage.test.tsx',
  // Production-config fixture uses a non-placeholder RPC password string.
  'packages/config/src/load.test.ts',
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full, out);
      continue;
    }
    const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')) : '';
    if (SOURCE_EXT.has(ext) || name === '.env.example') {
      out.push(full);
    }
  }
  return out;
}

describe('security: zero hardcoded secrets', () => {
  it('scans repo source/config for secret material', () => {
    const files = walk(repoRoot);
    expect(files.length).toBeGreaterThan(50);

    const violations: string[] = [];
    for (const file of files) {
      const rel = relative(repoRoot, file).replace(/\\/g, '/');
      if (ALLOWLIST_PATHS.has(rel)) {
        continue;
      }
      // Skip binary-ish or huge generated OpenAPI snapshots if any
      if (rel.endsWith('package-lock.json') || rel.endsWith('pnpm-lock.yaml')) {
        continue;
      }
      let source: string;
      try {
        source = readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      if (source.length > 2_000_000) continue;

      for (const rule of FORBIDDEN) {
        if (rule.pattern.test(source)) {
          violations.push(`${rel}: ${rule.name}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
