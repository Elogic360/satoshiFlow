import { describe, expect, it, vi } from 'vitest';
import {
  buildBip21Uri,
  buildMultiOutputPlan,
  exportPayToMany,
  matchMultiOutputPlan,
  satsToBtcString,
  verifyCustomerPsbt,
} from './multi-output.js';
import type { DecodedPsbt } from './types.js';

describe('multi-output plan & dust fallback', () => {
  it('builds dual-output plan when fee clears dust', () => {
    const plan = buildMultiOutputPlan({
      merchantAddress: 'bcrt1qmerchant',
      feeAddress: 'bcrt1qfee',
      merchantAmountSats: 100_000n,
      feeAmountSats: 503n,
      feeScriptType: 'P2WPKH',
      feeMode: 'CUSTOMER_PAYS',
      feeBps: 50,
    });
    expect(plan.kind).toBe('DUAL_OUTPUT');
    expect(plan.feeAddress).toBe('bcrt1qfee');
    expect(plan.bip21SplitsOutputs).toBe(false);
    expect(plan.usesBip70).toBe(false);
  });

  it('falls back to MERCHANT_PAID_PERIODIC on sub-dust fee', () => {
    const plan = buildMultiOutputPlan({
      merchantAddress: 'bcrt1qmerchant',
      feeAddress: 'bcrt1qfee',
      merchantAmountSats: 50_000n,
      feeAmountSats: 252n,
      feeScriptType: 'P2WPKH',
      feeMode: 'CUSTOMER_PAYS',
      feeBps: 50,
    });
    expect(plan.kind).toBe('MERCHANT_PAID_PERIODIC');
    expect(plan.feeAddress).toBeNull();
    expect(plan.feeBelowDust).toBe(true);
    expect(plan.reason).toBe('FEE_BELOW_DUST');
  });

  it('falls back when wallet lacks multi-output support (never redirects to SF)', () => {
    const plan = buildMultiOutputPlan({
      merchantAddress: 'bcrt1qmerchant',
      feeAddress: 'bcrt1qfee',
      merchantAmountSats: 100_000n,
      feeAmountSats: 503n,
      walletSupportsMultiOutput: false,
      feeMode: 'CUSTOMER_PAYS',
    });
    expect(plan.kind).toBe('MERCHANT_PAID_PERIODIC');
    expect(plan.feeAddress).toBeNull();
    expect(plan.merchantAddress).toBe('bcrt1qmerchant');
    expect(plan.reason).toBe('WALLET_NO_MULTI_OUTPUT');
  });
});

describe('Pay-to-Many export', () => {
  it('exports Electrum, Sparrow CSV, and Bitcoin Core outputs JSON', () => {
    const plan = buildMultiOutputPlan({
      merchantAddress: 'bcrt1qmerchant',
      feeAddress: 'bcrt1qfee',
      merchantAmountSats: 100_000n,
      feeAmountSats: 1_000n,
    });
    const exported = exportPayToMany(plan);
    expect(exported.electrumPayToMany).toContain('bcrt1qmerchant, 0.00100000');
    expect(exported.electrumPayToMany).toContain('bcrt1qfee, 0.00001000');
    expect(exported.sparrowCsv.split('\n')).toHaveLength(2);
    expect(exported.bitcoinCoreOutputs['bcrt1qmerchant']).toBe('0.00100000');
    expect(exported.bitcoinCoreOutputs['bcrt1qfee']).toBe('0.00001000');
    expect(exported.instructions.some((i) => i.includes('BIP 21'))).toBe(true);
    expect(exported.instructions.some((i) => i.includes('BIP 70'))).toBe(true);
  });

  it('does not claim BIP21 splits; single URI is merchant-only', () => {
    const uri = buildBip21Uri({
      address: 'bcrt1qmerchant',
      amountSats: 100_000n,
    });
    expect(uri.startsWith('bitcoin:bcrt1qmerchant?')).toBe(true);
    expect(uri).toContain('amount=0.00100000');
    expect(uri).not.toContain('bcrt1qfee');
    expect(satsToBtcString(294n)).toBe('0.00000294');
  });
});

describe('PSBT verification', () => {
  const dualPlan = buildMultiOutputPlan({
    merchantAddress: 'bcrt1qmerchant',
    feeAddress: 'bcrt1qfee',
    merchantAmountSats: 100_000n,
    feeAmountSats: 1_000n,
  });

  function decodedPsbt(outputs: Array<{ address: string; value: number; n: number }>): DecodedPsbt {
    return {
      tx: {
        version: 2,
        locktime: 0,
        vin: [{ txid: 'aa'.repeat(32), vout: 0 }],
        vout: outputs.map((o) => ({
          value: o.value,
          n: o.n,
          scriptPubKey: { address: o.address, type: 'witness_v0_keyhash' },
        })),
      },
      inputs: [],
      outputs: [],
    };
  }

  it('accepts PSBT with exact merchant and fee outputs', async () => {
    const rpc = {
      decodepsbt: vi.fn().mockResolvedValue(
        decodedPsbt([
          { address: 'bcrt1qmerchant', value: 0.001, n: 0 },
          { address: 'bcrt1qfee', value: 0.00001, n: 1 },
        ]),
      ),
      analyzepsbt: vi.fn().mockResolvedValue({ next: 'extractor' }),
    };
    const result = await verifyCustomerPsbt({
      rpc,
      psbtBase64: 'cHNidP8BADUMMY',
      plan: dualPlan,
    });
    expect(result.ok).toBe(true);
    expect(result.status).toBe('VALID');
    expect(result.merchantVout).toBe(0);
    expect(result.feeVout).toBe(1);
  });

  it('rejects missing fee output', async () => {
    const rpc = {
      decodepsbt: vi.fn().mockResolvedValue(
        decodedPsbt([{ address: 'bcrt1qmerchant', value: 0.001, n: 0 }]),
      ),
      analyzepsbt: vi.fn(),
    };
    const result = await verifyCustomerPsbt({
      rpc,
      psbtBase64: 'cHNidP8BADUMMY',
      plan: dualPlan,
    });
    expect(result.ok).toBe(false);
    expect(result.status).toBe('MISSING_FEE_OUTPUT');
  });

  it('rejects underpaid merchant output', () => {
    const result = matchMultiOutputPlan(
      [
        {
          value: 0.0005,
          n: 0,
          scriptPubKey: { address: 'bcrt1qmerchant' },
        },
        {
          value: 0.00001,
          n: 1,
          scriptPubKey: { address: 'bcrt1qfee' },
        },
      ],
      dualPlan,
    );
    expect(result.status).toBe('UNDERPAID_MERCHANT');
  });
});
