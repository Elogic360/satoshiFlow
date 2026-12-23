/**
 * Bitcoin Core default dust thresholds at dustRelayFee = 3 sat/vB.
 * See docs/research/TECHNICAL_RESEARCH.md § Dust Limits.
 */

export const OUTPUT_SCRIPT_TYPES = ['P2PKH', 'P2WPKH', 'P2WSH', 'P2TR'] as const;
export type OutputScriptType = (typeof OUTPUT_SCRIPT_TYPES)[number];

/** Exact dust floors (sats) at 3 sat/vB — never approximate. */
export const DUST_THRESHOLDS_SATS: Readonly<Record<OutputScriptType, bigint>> = {
  P2PKH: 546n,
  P2WPKH: 294n,
  P2WSH: 330n,
  P2TR: 330n,
};

export const DEFAULT_DUST_RELAY_FEE_SAT_PER_VB = 3;

export function dustThresholdSats(scriptType: OutputScriptType): bigint {
  return DUST_THRESHOLDS_SATS[scriptType];
}

export function isAboveDust(amountSats: bigint, scriptType: OutputScriptType): boolean {
  if (amountSats < 0n) {
    throw new RangeError('amountSats must be non-negative');
  }
  return amountSats >= DUST_THRESHOLDS_SATS[scriptType];
}

export function isFeeOutputAllowed(
  feeSats: bigint,
  scriptType: OutputScriptType,
  minOnchainFeeSats: bigint = 0n,
): boolean {
  if (feeSats <= 0n) {
    return false;
  }
  const floor =
    DUST_THRESHOLDS_SATS[scriptType] > minOnchainFeeSats
      ? DUST_THRESHOLDS_SATS[scriptType]
      : minOnchainFeeSats;
  return feeSats >= floor;
}
