/**
 * Emit a CommonJS bundle alongside the ESM tsc output so Node `require()`
 * consumers get first-class CJS while ESM / TypeScript keep `dist/index.js` + `.d.ts`.
 */
import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

await build({
  entryPoints: [resolve(root, 'src/index.ts')],
  outfile: resolve(root, 'dist/index.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  sourcemap: true,
  // contracts enums are tiny and safe to bundle for CJS consumers
  packages: 'bundle',
  logLevel: 'info',
});

console.log('Wrote dist/index.cjs (CJS)');
