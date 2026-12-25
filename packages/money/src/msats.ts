import type { PaymentRail } from '@satoshiflow/contracts';
import { DEFAULT_FEE_BPS } from './fees.js';
import { DUST_THRESHOLDS_SATS } from './dust.js';

/** Millisatoshi per satoshi — Lightning-native precision unit. */
export const MSATS_PER_SAT = 1000n;

/** Millisatoshi per bitcoin (100_000_000 sats × 1000). */
export const MSATS_PER_BTC = 100_000_000_000n;

/** Classic non-Wumbo max HTLC (2^24 − 1 sats). */
export const STANDARD_LIGHTNING_MAX_HTLC_SATS = 16_777_215n;

/** Small / micro Lightning preference ceiling (sats). */
export const MICRO_LIGHTNING_PREF_SATS = 50_000n;

/** Confirmation tier boundaries (sats). */
export const CONFIRMATION_TIER_0_1_BTC_SATS = 10_000_000n;
export const CONFIRMATION_TIER_1_BTC_SATS = 100_000_000n;

export function assertNonNegativeMsats(msats: bigint, label = 'amountMsats'): bigint {
  if (msats < 0n) {
    throw new RangeError(`${label} must be a non-negative millisatoshi amount`);
  }
  return msats;
}

export function assertPositiveMsats(msats: bigint, label = 'amountMsats'): bigint {
  if (msats <= 0n) {
    throw new RangeError(`${label} must be a positive millisatoshi amount`);
  }
  return msats;
}

export function satsToMsats(sats: bigint): bigint {
  if (sats < 0n) {
    throw new RangeError('sats must be a non-negative satoshi amount');
  }
  return sats * MSATS_PER_SAT;
}

export function msatsToSatsFloor(msats: bigint): { sats: bigint; remainderMsats: bigint } {
  assertNonNegativeMsats(msats, 'msats');
  return {
    sats: msats / MSATS_PER_SAT,
    remainderMsats: msats % MSATS_PER_SAT,
  };
}

function assertFeeBps(feeBps: number): void {
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps >= 10_000) {
    throw new RangeError('feeBps must be an integer in [0, 10000)');
  }
}

/**
 * Exact millisatoshi fee: floor(amountMsats * bps / 10000).
 * A $0.01 ≈ 10_000 msat payment at 50 bps accrues exactly 50 msat;
 * 20 such fees roll into 1_000 msat = 1 sat with zero rounding inflation.
 */
export function calculateFeeMsats(
  amountMsats: bigint,
  feeBps: number = DEFAULT_FEE_BPS,
): bigint {
  assertNonNegativeMsats(amountMsats);
  assertFeeBps(feeBps);
  if (feeBps === 0 || amountMsats === 0n) {
    return 0n;
  }
  return (amountMsats * BigInt(feeBps)) / 10_000n;
}

/**
 * Convert fiat minor units → millisatoshi using integer round-half-up.
 * Examples (same minor-unit scale for amount and BTC price):
 * - 1 TZS at 260_000_000 TZS/BTC → 385 msat
 * - 1 USD-cent ($0.01) at 10_000_000 cents/BTC ($100_000) → 10_000 msat
 * - 100_000_000 minor units representing 1.00 BTC → 100_000_000_000 msat
 */
export function convertFiatToMsats(
  fiatMinorUnits: bigint,
  btcFiatPriceMinorUnits: bigint,
): bigint {
  if (fiatMinorUnits < 0n) {
    throw new RangeError('fiatMinorUnits must be non-negative');
  }
  if (btcFiatPriceMinorUnits <= 0n) {
    throw new RangeError('btcFiatPriceMinorUnits must be positive');
  }
  // round half up: (n + d/2) / d
  return (fiatMinorUnits * MSATS_PER_BTC + btcFiatPriceMinorUnits / 2n) / btcFiatPriceMinorUnits;
}

/**
 * High-value confirmation policy:
 * - &lt; 0.1 BTC → 1 conf
 * - 0.1–1.0 BTC → 3 confs
 * - ≥ 1.0 BTC → 6 confs
 */
export function recommendedConfirmationsForSats(amountSats: bigint): number {
  if (amountSats < 0n) {
    throw new RangeError('amountSats must be non-negative');
  }
  if (amountSats >= CONFIRMATION_TIER_1_BTC_SATS) {
    return 6;
  }
  if (amountSats >= CONFIRMATION_TIER_0_1_BTC_SATS) {
    return 3;
  }
  return 1;
}

/**
 * Resolve required confirmations: never below the amount-based tier;
 * optional override may only raise the floor (safe within bounds).
 */
export function resolveRequiredConfirmations(
  amountSats: bigint,
  override?: number | null,
  configFloor: number = 1,
): number {
  const recommended = recommendedConfirmationsForSats(amountSats);
  const floor = Math.max(recommended, Math.max(1, Math.floor(configFloor)));
  if (override === undefined || override === null) {
    return floor;
  }
  if (!Number.isInteger(override) || override < 1) {
    throw new RangeError('requiredConfirmations override must be an integer >= 1');
  }
  return Math.max(floor, override);
}

export type RecommendedRail = PaymentRail;

/**
 * Recommend payment rail from amount + fee:
 * - LIGHTNING for micro/small (&lt; 50k sats) or sub-dust fee
 * - ONCHAIN for ≥ standard non-Wumbo HTLC cap (16_777_215 sats)
 * - AUTO for mid-range
 */
export function recommendRailForAmount(amountSats: bigint, feeSats: bigint): RecommendedRail {
  if (amountSats < 0n || feeSats < 0n) {
    throw new RangeError('amountSats and feeSats must be non-negative');
  }
  if (amountSats >= STANDARD_LIGHTNING_MAX_HTLC_SATS) {
    return 'ONCHAIN';
  }
  const dustFloor = DUST_THRESHOLDS_SATS.P2WPKH;
  if (amountSats < MICRO_LIGHTNING_PREF_SATS || (feeSats > 0n && feeSats < dustFloor)) {
    return 'LIGHTNING';
  }
  return 'AUTO';
}
