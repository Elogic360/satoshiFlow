import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { argon2id, hash as argon2Hash, verify as argon2Verify } from 'argon2';

export async function hashPassword(password: string): Promise<string> {
  return argon2Hash(password, {
    type: argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2Verify(hash, password);
  } catch {
    return false;
  }
}

export function generateApiKeySecret(isLive: boolean): {
  secret: string;
  prefix: string;
  lookupPrefix: string;
} {
  const envMarker = isLive ? 'live' : 'test';
  const random = randomBytes(24).toString('base64url');
  const secret = `sf_${envMarker}_${random}`;
  const lookupPrefix = secret.slice(0, 16);
  return { secret, prefix: `sf_${envMarker}_`, lookupPrefix };
}

export function hashApiKey(secret: string, pepper: string): string {
  return createHmac('sha256', pepper).update(secret).digest('hex');
}

export function apiKeyLookupPrefix(secret: string): string {
  return secret.slice(0, 16);
}

export function constantTimeEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) {
    return false;
  }
  return timingSafeEqual(aBuf, bBuf);
}

export function sha256Hex(input: string): string {
  return createHmac('sha256', 'satoshiflow-request-hash').update(input).digest('hex');
}

/** AES-256-GCM — key must be 32 bytes (64 hex chars). */
export function encryptAesGcm(plaintext: string, keyHex: string): string {
  const key = Buffer.from(keyHex, 'hex');
  if (key.length !== 32) {
    throw new Error('DATA_ENCRYPTION_KEY must be 32 bytes hex');
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${ciphertext.toString('hex')}`;
}

export function decryptAesGcm(payload: string, keyHex: string): string {
  const key = Buffer.from(keyHex, 'hex');
  if (key.length !== 32) {
    throw new Error('DATA_ENCRYPTION_KEY must be 32 bytes hex');
  }
  const parts = payload.split(':');
  if (parts.length !== 5 || parts[0] !== 'enc' || parts[1] !== 'v1') {
    throw new Error('Invalid ciphertext envelope');
  }
  const iv = Buffer.from(parts[2]!, 'hex');
  const tag = Buffer.from(parts[3]!, 'hex');
  const ciphertext = Buffer.from(parts[4]!, 'hex');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(24).toString('base64url')}`;
}

/**
 * HMAC-SHA256 webhook signature per INTEGRATION_CONTRACTS.md:
 * X-SatoshiFlow-Signature: t=<unix>,v1=<hex>
 * base = `${t}.${raw_body}`
 */
export function signWebhookPayload(
  secret: string,
  rawBody: string,
  timestampSeconds: number = Math.floor(Date.now() / 1000),
): string {
  const base = `${timestampSeconds}.${rawBody}`;
  const digest = createHmac('sha256', secret).update(base).digest('hex');
  return `t=${timestampSeconds},v1=${digest}`;
}

export function verifyWebhookSignature(
  secret: string,
  rawBody: string,
  header: string,
  options?: { nowSeconds?: number; replayWindowSeconds?: number },
): { ok: true; timestamp: number } | { ok: false; reason: string } {
  const now = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  const window = options?.replayWindowSeconds ?? 300;
  const match = /^t=(\d+),v1=([0-9a-fA-F]+)$/.exec(header.trim());
  if (!match) {
    return { ok: false, reason: 'Malformed signature header' };
  }
  const timestamp = Number(match[1]);
  const provided = match[2]!;
  if (!Number.isFinite(timestamp) || Math.abs(now - timestamp) > window) {
    return { ok: false, reason: 'Signature timestamp outside replay window' };
  }
  const expectedHeader = signWebhookPayload(secret, rawBody, timestamp);
  const expectedMatch = /^t=\d+,v1=([0-9a-fA-F]+)$/.exec(expectedHeader);
  const expected = expectedMatch?.[1] ?? '';
  if (!constantTimeEqual(provided.toLowerCase(), expected.toLowerCase())) {
    return { ok: false, reason: 'Signature mismatch' };
  }
  return { ok: true, timestamp };
}
