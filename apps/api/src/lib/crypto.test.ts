import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  verifyPassword,
  generateApiKeySecret,
  hashApiKey,
  encryptAesGcm,
  decryptAesGcm,
  signWebhookPayload,
  verifyWebhookSignature,
  constantTimeEqual,
} from './crypto.js';

describe('crypto helpers', () => {
  it('hashes and verifies passwords with argon2id', async () => {
    const hash = await hashPassword('super-secure-password');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'super-secure-password')).toBe(true);
    expect(await verifyPassword(hash, 'wrong-password')).toBe(false);
  });

  it('generates sf_test_ / sf_live_ API keys', () => {
    const testKey = generateApiKeySecret(false);
    const liveKey = generateApiKeySecret(true);
    expect(testKey.secret.startsWith('sf_test_')).toBe(true);
    expect(liveKey.secret.startsWith('sf_live_')).toBe(true);
    const pepper = 'pepper';
    const hashed = hashApiKey(testKey.secret, pepper);
    expect(hashed).toHaveLength(64);
    expect(constantTimeEqual(hashed, hashApiKey(testKey.secret, pepper))).toBe(true);
  });

  it('encrypts and decrypts with AES-256-GCM', () => {
    const key = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const enc = encryptAesGcm('macaroon-hex-material', key);
    expect(enc.startsWith('enc:v1:')).toBe(true);
    expect(decryptAesGcm(enc, key)).toBe('macaroon-hex-material');
  });

  it('signs and verifies webhooks within replay window', () => {
    const secret = 'whsec_test';
    const body = '{"id":"evt_1","type":"payment.paid"}';
    const now = 1_700_000_000;
    const header = signWebhookPayload(secret, body, now);
    expect(header.startsWith(`t=${now},v1=`)).toBe(true);
    expect(
      verifyWebhookSignature(secret, body, header, { nowSeconds: now, replayWindowSeconds: 300 }),
    ).toEqual({ ok: true, timestamp: now });
    expect(
      verifyWebhookSignature(secret, body, header, {
        nowSeconds: now + 301,
        replayWindowSeconds: 300,
      }).ok,
    ).toBe(false);
    expect(
      verifyWebhookSignature(secret, '{"tampered":true}', header, {
        nowSeconds: now,
        replayWindowSeconds: 300,
      }).ok,
    ).toBe(false);
  });
});
