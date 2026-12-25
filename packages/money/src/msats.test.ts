import { describe, expect, it } from 'vitest';
import {
  MSATS_PER_BTC,
  MSATS_PER_SAT,
  calculateFeeMsats,
  convertFiatToMsats,
  msatsToSatsFloor,
  recommendRailForAmount,
  recommendedConfirmationsForSats,
  resolveRequiredConfirmations,
  satsToMsats,
} from './msats.js';

describe('@satoshiflow/money millisatoshi helpers', () => {
  it('converts sats ↔ msats with exact floor remainder', () => {
    expect(MSATS_PER_SAT).toBe(1000n);
    expect(satsToMsats(10n)).toBe(10_000n);
    expect(msatsToSatsFloor(10_050n)).toEqual({ sats: 10n, remainderMsats: 50n });
    expect(msatsToSatsFloor(0n)).toEqual({ sats: 0n, remainderMsats: 0n });
  });

  it('accrues exact 50 msat fees on $0.01 (10_000 msat) with zero rounding inflation', () => {
    const paymentMsats = 10_000n; // $0.01 ≈ 10 sats at $100k/BTC
    const fee = calculateFeeMsats(paymentMsats, 50);
    expect(fee).toBe(50n);

    let accrued = 0n;
    for (let i = 0; i < 20; i += 1) {
      accrued += calculateFeeMsats(paymentMsats, 50);
    }
    expect(accrued).toBe(1_000n);
    expect(msatsToSatsFloor(accrued)).toEqual({ sats: 1n, remainderMsats: 0n });
  });

  it('converts fiat minor units to msats (TZS, USD, 1 BTC)', () => {
    // 1 TZS at 260_000_000 TZS/BTC → 385 msat (round half up)
    expect(convertFiatToMsats(1n, 260_000_000n)).toBe(385n);
    // 10 TZS → 3_846 msat
    expect(convertFiatToMsats(10n, 260_000_000n)).toBe(3_846n);
    // $0.01 (1 cent) at $100_000/BTC (10_000_000 cents/BTC) → 10_000 msat
    expect(convertFiatToMsats(1n, 10_000_000n)).toBe(10_000n);
    // 1.00 BTC in 8-decimal minor units at price 1 BTC
    expect(convertFiatToMsats(100_000_000n, 100_000_000n)).toBe(MSATS_PER_BTC);
  });

  it('tiers confirmations by value including 1 BTC+', () => {
    expect(recommendedConfirmationsForSats(9_999_999n)).toBe(1);
    expect(recommendedConfirmationsForSats(10_000_000n)).toBe(3);
    expect(recommendedConfirmationsForSats(99_999_999n)).toBe(3);
    expect(recommendedConfirmationsForSats(100_000_000n)).toBe(6);
    expect(recommendedConfirmationsForSats(100_000_000n + 500_000n)).toBe(6);
  });

  it('never lowers confirmations below the amount tier when overridden', () => {
    expect(resolveRequiredConfirmations(100_000_000n, 3, 1)).toBe(6);
    expect(resolveRequiredConfirmations(100_000_000n, 8, 1)).toBe(8);
    expect(resolveRequiredConfirmations(1_000n, undefined, 2)).toBe(2);
  });

  it('recommends LIGHTNING for micro amounts and ONCHAIN above non-Wumbo cap', () => {
    expect(recommendRailForAmount(1_000n, 5n)).toBe('LIGHTNING'); // $1 ≈ 1k sats
    expect(recommendRailForAmount(40_000n, 100n)).toBe('LIGHTNING');
    expect(recommendRailForAmount(100_000n, 500n)).toBe('AUTO');
    expect(recommendRailForAmount(16_777_215n, 500_000n)).toBe('ONCHAIN');
    expect(recommendRailForAmount(100_000_000n, 500_000n)).toBe('ONCHAIN');
  });

  it('rejects invalid msat / fiat inputs without BigInt overflow on 1 BTC+', () => {
    expect(() => satsToMsats(-1n)).toThrow(RangeError);
    expect(() => calculateFeeMsats(-1n, 50)).toThrow(RangeError);
    expect(() => convertFiatToMsats(1n, 0n)).toThrow(RangeError);
    const huge = satsToMsats(100_000_000n);
    expect(huge).toBe(100_000_000_000n);
    expect(huge + calculateFeeMsats(huge, 50)).toBeGreaterThan(huge);
  });
});
