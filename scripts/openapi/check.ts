/**
 * Verify committed docs/api/openapi.json matches apps/api/src/openapi.ts output.
 * Usage: pnpm openapi:check
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildOpenApiDocument } from '../../apps/api/src/openapi.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const COMMITTED_PATH = resolve(__dirname, '../../docs/api/openapi.json');

function stableStringify(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function main(): void {
  let committedRaw: string;
  try {
    committedRaw = readFileSync(COMMITTED_PATH, 'utf8');
  } catch {
    throw new Error(
      `Missing ${COMMITTED_PATH}. Run \`pnpm openapi:generate\` and commit the result.`,
    );
  }

  const committed = JSON.parse(committedRaw) as unknown;
  const live = buildOpenApiDocument();
  const committedNormalized = stableStringify(committed);
  const liveNormalized = stableStringify(live);
  if (committedNormalized !== liveNormalized) {
    throw new Error(
      'docs/api/openapi.json is out of date with apps/api/src/openapi.ts. Run `pnpm openapi:generate` and commit.',
    );
  }
  process.stdout.write(
    'openapi:check OK — committed spec matches Fastify OpenAPI document module\n',
  );
}

try {
  main();
} catch (error: unknown) {
  console.error(error);
  process.exitCode = 1;
}
