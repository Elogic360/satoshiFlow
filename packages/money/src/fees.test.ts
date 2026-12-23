import { describe, expect, it } from 'vitest';
import {
  DUST_THRESHOLDS_SATS,
  calculateCustomerPaysFee,
  calculateMerchantPaysFee,
  isFeeOutputAllowed,
  planOnChainFeeSplit,
} from './index.js';

describe('@satoshiflow/money fee math', () => {
  it('computes 0.5% customer-pays with integer ceil (no float)', () => {
    const result = calculateCustomerPaysFee(100_000n, 50);
    expect(result.merchantSats).toBe(100_000n);
    expect(result.feeSats).toBe(503n);
    expect(result.totalAmountSats).toBe(100_503n);
    expect(result.feeMode).toBe('CUSTOMER_PAYS');
  });

  it('computes merchant-pays fee as ceil(merchant * bps / 10000)', () => {
    const result = calculateMerchantPaysFee(100_000n, 50);
    expect(result.merchantSats).toBe(100_000n);
    expect(result.feeSats).toBe(500n);
    expect(result.totalAmountSats).toBe(100_000n);
    expect(result.feeMode).toBe('MERCHANT_PAYS');
  });

  it('rejects non-positive merchant amounts and invalid bps', () => {
    expect(() => calculateCustomerPaysFee(0n, 50)).toThrow(RangeError);
    expect(() => calculateCustomerPaysFee(100n, 10_000)).toThrow(RangeError);
    expect(() => calculateMerchantPaysFee(-1n, 50)).toThrow(RangeError);
  });
});

describe('@satoshiflow/money dust thresholds', () => {
  it('exposes exact Core dust floors at 3 sat/vB', () => {
    expect(DUST_THRESHOLDS_SATS.P2WPKH).toBe(294n);
    expect(DUST_THRESHOLDS_SATS.P2TR).toBe(330n);
    expect(DUST_THRESHOLDS_SATS.P2WSH).toBe(330n);
    expect(DUST_THRESHOLDS_SATS.P2PKH).toBe(546n);
  });

  it('allows fee outputs only when above dust floor', () => {
    expect(isFeeOutputAllowed(293n, 'P2WPKH')).toBe(false);
    expect(isFeeOutputAllowed(294n, 'P2WPKH')).toBe(true);
    expect(isFeeOutputAllowed(329n, 'P2TR')).toBe(false);
    expect(isFeeOutputAllowed(330n, 'P2TR')).toBe(true);
    expect(isFeeOutputAllowed(545n, 'P2PKH')).toBe(false);
    expect(isFeeOutputAllowed(546n, 'P2PKH')).toBe(true);
  });

  it('falls back to MERCHANT_PAID_PERIODIC when fee is sub-dust', () => {
    // 50_000 * 0.5% customer-pays → fee ≈ 252 sats < 294 P2WPKH dust
    const plan = planOnChainFeeSplit({
      merchantSats: 50_000n,
      feeMode: 'CUSTOMER_PAYS',
      feeBps: 50,
      feeScriptType: 'P2WPKH',
    });
    expect(plan.kind).toBe('MERCHANT_PAID_PERIODIC');
    expect(plan.feeBelowDust).toBe(true);
    expect(plan.reason).toBe('FEE_BELOW_DUST');
    expect(plan.totalAmountSats).toBe(50_000n);
    expect(plan.feeSats).toBeLessThan(294n);
  });

  it('uses dual-output when fee clears dust (e.g. 100k sats @ 50 bps)', () => {
    const plan = planOnChainFeeSplit({
      merchantSats: 100_000n,
      feeMode: 'CUSTOMER_PAYS',
      feeBps: 50,
      feeScriptType: 'P2WPKH',
    });
    expect(plan.kind).toBe('DUAL_OUTPUT');
    expect(plan.feeBelowDust).toBe(false);
    expect(plan.feeSats).toBe(503n);
    expect(plan.totalAmountSats).toBe(100_503n);
  });

  it('forces periodic obligation when wallet lacks multi-output support', () => {
    const plan = planOnChainFeeSplit({
      merchantSats: 200_000n,
      feeMode: 'CUSTOMER_PAYS',
      feeBps: 50,
      walletSupportsMultiOutput: false,
    });
    expect(plan.kind).toBe('MERCHANT_PAID_PERIODIC');
    expect(plan.reason).toBe('WALLET_NO_MULTI_OUTPUT');
  });

  it('always uses periodic path for MERCHANT_PAYS fee mode', () => {
    const plan = planOnChainFeeSplit({
      merchantSats: 200_000n,
      feeMode: 'MERCHANT_PAYS',
      feeBps: 50,
    });
    expect(plan.kind).toBe('MERCHANT_PAID_PERIODIC');
    expect(plan.totalAmountSats).toBe(200_000n);
    expect(plan.feeSats).toBe(1_000n);
  });
});
