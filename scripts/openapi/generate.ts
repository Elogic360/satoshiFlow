/**
 * Generate docs/api/openapi.json from the Fastify OpenAPI document module.
 * Source of truth: apps/api/src/openapi.ts (also served at GET /v1/openapi.json).
 * Usage: pnpm openapi:generate
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildOpenApiDocument } from '../../apps/api/src/openapi.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_PATH = resolve(__dirname, '../../docs/api/openapi.json');

function main(): void {
  const document = buildOpenApiDocument();
  if (document['openapi'] !== '3.1.0') {
    throw new Error(`Expected openapi 3.1.0, got ${String(document['openapi'])}`);
  }
  mkdirSync(dirname(OUT_PATH), { recursive: true });
  writeFileSync(OUT_PATH, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  process.stdout.write(`Wrote ${OUT_PATH}\n`);
}

try {
  main();
} catch (error: unknown) {
  console.error(error);
  process.exitCode = 1;
}
