/** Integer satoshi helpers — no floating-point financial math. */

export const SATS_PER_BTC = 100_000_000n;

export function assertNonNegativeSats(sats: bigint, label = 'amount'): bigint {
  if (sats < 0n) {
    throw new RangeError(`${label} must be a non-negative integer satoshi amount`);
  }
  return sats;
}

export function btcToSats(btc: string): bigint {
  if (!/^\d+(\.\d{1,8})?$/.test(btc)) {
    throw new RangeError(`Invalid BTC amount: ${btc}`);
  }
  const [whole, fraction = ''] = btc.split('.');
  const padded = (fraction + '00000000').slice(0, 8);
  return BigInt(whole ?? '0') * SATS_PER_BTC + BigInt(padded);
}

export function satsToBtc(sats: bigint): string {
  assertNonNegativeSats(sats, 'sats');
  const whole = sats / SATS_PER_BTC;
  const fraction = (sats % SATS_PER_BTC).toString().padStart(8, '0');
  return `${whole}.${fraction}`;
}

/**
 * Customer-pays fee: merchant receives `merchantSats`; customer pays ceil(merchant / (1 - bps/10000)).
 * Uses integer math with ceil division.
 */
export function customerPaysTotalSats(merchantSats: bigint, feeBps: number): {
  merchantSats: bigint;
  feeSats: bigint;
  customerTotalSats: bigint;
} {
  assertNonNegativeSats(merchantSats, 'merchantSats');
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps >= 10_000) {
    throw new RangeError('feeBps must be an integer in [0, 10000)');
  }
  if (feeBps === 0) {
    return { merchantSats, feeSats: 0n, customerTotalSats: merchantSats };
  }
  const denominator = 10_000n - BigInt(feeBps);
  const customerTotalSats = (merchantSats * 10_000n + denominator - 1n) / denominator;
  const feeSats = customerTotalSats - merchantSats;
  return { merchantSats, feeSats, customerTotalSats };
}
