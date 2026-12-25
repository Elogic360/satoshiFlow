import { describe, expect, it } from 'vitest';
import { checkNwcMandateBudget } from './budget.js';
import { InMemoryNwcSecretVault, NwcWalletClient } from './client.js';
import { parseNwcUri, redactNwcSecrets } from './parse-uri.js';

const SAMPLE_URI =
  'nostr+walletconnect://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa?relay=wss%3A%2F%2Frelay.example&secret=supersecretvalue123456';

describe('NWC parse + budget', () => {
  it('parses nostr+walletconnect URI', () => {
    const parsed = parseNwcUri(SAMPLE_URI);
    expect(parsed.pubkey).toHaveLength(64);
    expect(parsed.relays[0]).toBe('wss://relay.example');
    expect(parsed.secret).toBe('supersecretvalue123456');
  });

  it('redacts secrets from log strings', () => {
    expect(redactNwcSecrets(SAMPLE_URI)).not.toContain('supersecretvalue123456');
    expect(redactNwcSecrets(SAMPLE_URI)).toContain('[REDACTED]');
  });

  it('rejects revoked / budget exceeded mandates', () => {
    expect(
      checkNwcMandateBudget({
        status: 'REVOKED',
        maxAmountMsat: 1000n,
        spentMsatInPeriod: 0n,
        invoiceAmountMsat: 100n,
      }).errorCode,
    ).toBe('MANDATE_REVOKED');

    expect(
      checkNwcMandateBudget({
        status: 'ACTIVE',
        maxAmountMsat: 1000n,
        spentMsatInPeriod: 900n,
        invoiceAmountMsat: 200n,
      }).errorCode,
    ).toBe('BUDGET_EXCEEDED');
  });
});

describe('NwcWalletClient', () => {
  it('never fakes success in production-like environments', async () => {
    const vault = new InMemoryNwcSecretVault();
    const ref = vault.store(SAMPLE_URI);
    const client = new NwcWalletClient({
      resolveSecret: (r) => vault.get(r),
      injectResult: { success: true, preimage: 'deadbeef' },
      allowSimulatedSuccess: true,
      deploymentEnvironment: 'production',
    });
    const result = await client.payInvoiceWithSecretRef(ref, { invoice: 'lnbc1...' });
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe('NOT_ALLOWED_IN_PRODUCTION');
  });

  it('allows injected success only in lab with allowSimulatedSuccess', async () => {
    const vault = new InMemoryNwcSecretVault();
    const ref = vault.store(SAMPLE_URI);
    const client = new NwcWalletClient({
      resolveSecret: (r) => vault.get(r),
      injectResult: { success: true, preimage: 'ok' },
      allowSimulatedSuccess: true,
      deploymentEnvironment: 'lab',
    });
    const result = await client.payInvoiceWithMandate(
      ref,
      {
        status: 'ACTIVE',
        maxAmountMsat: 10_000n,
        spentMsatInPeriod: 0n,
        invoiceAmountMsat: 1000n,
      },
      { invoice: 'lnbc1...' },
    );
    expect(result.success).toBe(true);
  });

  it('falls through to budget failure before transport', async () => {
    const vault = new InMemoryNwcSecretVault();
    const ref = vault.store(SAMPLE_URI);
    const client = new NwcWalletClient({
      resolveSecret: (r) => vault.get(r),
      allowSimulatedSuccess: false,
      deploymentEnvironment: 'lab',
    });
    const result = await client.payInvoiceWithMandate(
      ref,
      {
        status: 'PAUSED',
        maxAmountMsat: 10_000n,
        spentMsatInPeriod: 0n,
        invoiceAmountMsat: 1000n,
      },
      { invoice: 'lnbc1...' },
    );
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe('MANDATE_PAUSED');
  });
});
