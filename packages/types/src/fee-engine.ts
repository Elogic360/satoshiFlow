import { customerPaysTotalSats } from '@satoshiflow/shared';

/**
 * Legacy-compatible FeeEngine surface preserved from the prototype.
 * Prefer `@satoshiflow/shared` integer helpers for new code; this wrapper
 * keeps the historical API while refusing floating-point sat math.
 */
export class FeeEngine {
  /**
   * @param merchantPriceMinorUnits Merchant price in fiat minor units (e.g. cents)
   * @param btcToFiatRate Fiat units per 1 BTC (same minor-unit scale as merchantPrice)
   * @param feeBps Platform fee in basis points (default 50 = 0.5%)
   */
  static calculateCustomerTotalSatoshis(
    merchantPriceMinorUnits: number,
    btcToFiatRate: number,
    feeBps = 50,
  ): bigint {
    if (!Number.isFinite(merchantPriceMinorUnits) || merchantPriceMinorUnits <= 0) {
      throw new RangeError('merchantPriceMinorUnits must be a positive finite number');
    }
    if (!Number.isFinite(btcToFiatRate) || btcToFiatRate <= 0) {
      throw new RangeError('btcToFiatRate must be a positive finite number');
    }

    // Convert fiat minor units → sats using rational ceil, then apply customer-pays fee.
    const merchantSats =
      (BigInt(Math.ceil(merchantPriceMinorUnits)) * 100_000_000n +
        BigInt(Math.floor(btcToFiatRate)) -
        1n) /
      BigInt(Math.floor(btcToFiatRate));

    return customerPaysTotalSats(merchantSats, feeBps).customerTotalSats;
  }
}
