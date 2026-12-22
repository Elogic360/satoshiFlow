import type { FeeMode } from '@satoshiflow/contracts';
import {
  DUST_THRESHOLDS_SATS,
  isFeeOutputAllowed,
  type OutputScriptType,
} from './dust.js';

/** Default SatoshiFlow platform fee: 50 bps = 0.5%. */
export const DEFAULT_FEE_BPS = 50;

export type FeeSplitMode = FeeMode;

export interface FeeCalculation {
  merchantSats: bigint;
  feeSats: bigint;
  totalAmountSats: bigint;
  feeBps: number;
  feeMode: FeeSplitMode;
}

export type OnChainFeePlanKind = 'DUAL_OUTPUT' | 'MERCHANT_PAID_PERIODIC';

export interface OnChainFeePlan {
  kind: OnChainFeePlanKind;
  merchantSats: bigint;
  feeSats: bigint;
  totalAmountSats: bigint;
  feeBps: number;
  feeMode: FeeSplitMode;
  feeScriptType: OutputScriptType;
  dustThresholdSats: bigint;
  /** True when fee < dust (or configured floor) and periodic obligation must be used. */
  feeBelowDust: boolean;
  reason?: 'FEE_BELOW_DUST' | 'WALLET_NO_MULTI_OUTPUT';
}

function assertPositiveSats(sats: bigint, label: string): void {
  if (sats <= 0n) {
    throw new RangeError(`${label} must be a positive satoshi amount`);
  }
}

function assertFeeBps(feeBps: number): void {
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps >= 10_000) {
    throw new RangeError('feeBps must be an integer in [0, 10000)');
  }
}

/**
 * Customer-pays: merchant receives `merchantSats`; customer pays
 * ceil(merchantSats * 10000 / (10000 - bps)) so platform fee is exact remainder.
 */
export function calculateCustomerPaysFee(
  merchantSats: bigint,
  feeBps: number = DEFAULT_FEE_BPS,
): FeeCalculation {
  assertPositiveSats(merchantSats, 'merchantSats');
  assertFeeBps(feeBps);

  if (feeBps === 0) {
    return {
      merchantSats,
      feeSats: 0n,
      totalAmountSats: merchantSats,
      feeBps,
      feeMode: 'CUSTOMER_PAYS',
    };
  }

  const denominator = 10_000n - BigInt(feeBps);
  const totalAmountSats = (merchantSats * 10_000n + denominator - 1n) / denominator;
  const feeSats = totalAmountSats - merchantSats;

  return {
    merchantSats,
    feeSats,
    totalAmountSats,
    feeBps,
    feeMode: 'CUSTOMER_PAYS',
  };
}

/**
 * Merchant-pays: customer pays exactly `merchantSats`; fee =
 * ceil(merchantSats * bps / 10000) accrued against the merchant (obligation or net).
 */
export function calculateMerchantPaysFee(
  merchantSats: bigint,
  feeBps: number = DEFAULT_FEE_BPS,
): FeeCalculation {
  assertPositiveSats(merchantSats, 'merchantSats');
  assertFeeBps(feeBps);

  const feeSats =
    feeBps === 0 ? 0n : (merchantSats * BigInt(feeBps) + 9_999n) / 10_000n;

  return {
    merchantSats,
    feeSats,
    totalAmountSats: merchantSats,
    feeBps,
    feeMode: 'MERCHANT_PAYS',
  };
}

export function calculateFee(
  merchantSats: bigint,
  feeMode: FeeSplitMode,
  feeBps: number = DEFAULT_FEE_BPS,
): FeeCalculation {
  return feeMode === 'CUSTOMER_PAYS'
    ? calculateCustomerPaysFee(merchantSats, feeBps)
    : calculateMerchantPaysFee(merchantSats, feeBps);
}

export interface PlanOnChainFeeOptions {
  merchantSats: bigint;
  feeMode?: FeeSplitMode;
  feeBps?: number;
  feeScriptType?: OutputScriptType;
  minOnchainFeeSats?: bigint;
  /** When true, force single merchant output + FeeObligation regardless of dust. */
  walletSupportsMultiOutput?: boolean;
}

/**
 * Decide dual-output vs MERCHANT_PAID_PERIODIC fallback using exact dust guards.
 */
export function planOnChainFeeSplit(options: PlanOnChainFeeOptions): OnChainFeePlan {
  const feeMode = options.feeMode ?? 'CUSTOMER_PAYS';
  const feeBps = options.feeBps ?? DEFAULT_FEE_BPS;
  const feeScriptType = options.feeScriptType ?? 'P2WPKH';
  const minOnchainFeeSats = options.minOnchainFeeSats ?? 0n;
  const walletSupportsMultiOutput = options.walletSupportsMultiOutput ?? true;

  const calc = calculateFee(options.merchantSats, feeMode, feeBps);
  const dustThresholdSats = DUST_THRESHOLDS_SATS[feeScriptType];

  if (feeMode === 'MERCHANT_PAYS') {
    return {
      kind: 'MERCHANT_PAID_PERIODIC',
      merchantSats: calc.merchantSats,
      feeSats: calc.feeSats,
      totalAmountSats: calc.totalAmountSats,
      feeBps: calc.feeBps,
      feeMode,
      feeScriptType,
      dustThresholdSats,
      feeBelowDust: false,
    };
  }

  if (!walletSupportsMultiOutput) {
    return {
      kind: 'MERCHANT_PAID_PERIODIC',
      merchantSats: calc.merchantSats,
      feeSats: calc.feeSats,
      totalAmountSats: calc.merchantSats,
      feeBps: calc.feeBps,
      feeMode,
      feeScriptType,
      dustThresholdSats,
      feeBelowDust: !isFeeOutputAllowed(calc.feeSats, feeScriptType, minOnchainFeeSats),
      reason: 'WALLET_NO_MULTI_OUTPUT',
    };
  }

  if (!isFeeOutputAllowed(calc.feeSats, feeScriptType, minOnchainFeeSats)) {
    return {
      kind: 'MERCHANT_PAID_PERIODIC',
      merchantSats: calc.merchantSats,
      feeSats: calc.feeSats,
      totalAmountSats: calc.merchantSats,
      feeBps: calc.feeBps,
      feeMode,
      feeScriptType,
      dustThresholdSats,
      feeBelowDust: true,
      reason: 'FEE_BELOW_DUST',
    };
  }

  return {
    kind: 'DUAL_OUTPUT',
    merchantSats: calc.merchantSats,
    feeSats: calc.feeSats,
    totalAmountSats: calc.totalAmountSats,
    feeBps: calc.feeBps,
    feeMode,
    feeScriptType,
    dustThresholdSats,
    feeBelowDust: false,
  };
}
