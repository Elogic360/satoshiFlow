import { readFileSync } from 'node:fs';

/** Load LND TLS CA PEM when configured; fail loudly if the path is unreadable. */
export function readOptionalTlsCertPem(certPath: string | undefined): string | undefined {
  if (!certPath) {
    return undefined;
  }
  try {
    return readFileSync(certPath, 'utf8');
  } catch (error) {
    throw new Error(
      `LND_TLS_CERT_PATH is set but unreadable (${certPath}): ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}
