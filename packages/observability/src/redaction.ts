/**
 * Strict Pino redact paths for SatoshiFlow API / worker logs.
 * Never log macaroons, seeds, API keys, passwords, or webhook secrets.
 */
export const PINO_REDACT_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers["authorization"]',
  'req.headers["x-api-key"]',
  'req.headers["idempotency-key"]',
  'req.headers.cookie',
  'body.password',
  'body.refreshToken',
  'body.credentialHex',
  'body.secret',
  'body.apiKey',
  'body.macaroon',
  'body.mnemonic',
  'body.xprv',
  'body.privateKey',
  '*.macaroon',
  '*.password',
  '*.apiKey',
  '*.api_key',
  '*.secret',
  '*.credentialHex',
  '*.mnemonic',
  '*.xprv',
  '*.privateKey',
  '*.adminMacaroon',
  'job.data.secret',
  'job.data.credentialHex',
  'err.config.headers.Authorization',
];

export const PINO_REDACT_CENSOR = '[Redacted]';

export function buildPinoRedactOptions(): {
  paths: string[];
  censor: string;
} {
  return {
    paths: [...PINO_REDACT_PATHS],
    censor: PINO_REDACT_CENSOR,
  };
}

/** Patterns that must never appear in structured log payloads after redaction. */
export const FORBIDDEN_LOG_PATTERNS: readonly RegExp[] = [
  /\bxprv[a-zA-Z0-9]+/i,
  /\b[a-f0-9]{64,}admin\.macaroon/i,
  /BEGIN (EC |RSA |OPENSSH )?PRIVATE KEY/,
  /\bmnemonic\b.+\b(abandon|zoo|seed)\b/i,
];
