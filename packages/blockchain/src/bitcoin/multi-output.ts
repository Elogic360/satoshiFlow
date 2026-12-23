import {
  DUST_THRESHOLDS_SATS,
  isFeeOutputAllowed,
  planOnChainFeeSplit,
  type OnChainFeePlan,
  type OutputScriptType,
} from '@satoshiflow/money';
import type { BitcoinRpcClient } from './rpc-client.js';
import type { DecodedPsbt, DecodedTxOutput, OnChainPlanKind } from './types.js';

export interface MultiOutputPlanInput {
  merchantAddress: string;
  feeAddress: string | null;
  merchantAmountSats: bigint;
  feeAmountSats: bigint;
  feeScriptType?: OutputScriptType;
  minOnchainFeeSats?: bigint;
  walletSupportsMultiOutput?: boolean;
  feeMode?: 'CUSTOMER_PAYS' | 'MERCHANT_PAYS';
  feeBps?: number;
}

export interface MultiOutputPlan {
  kind: OnChainPlanKind;
  /** Output 0 — merchant */
  merchantAddress: string;
  merchantAmountSats: bigint;
  /** Output 1 — SatoshiFlow fee (null when MERCHANT_PAID_PERIODIC) */
  feeAddress: string | null;
  feeAmountSats: bigint;
  totalAmountSats: bigint;
  feeBelowDust: boolean;
  dustThresholdSats: bigint;
  feeScriptType: OutputScriptType;
  reason?: 'FEE_BELOW_DUST' | 'WALLET_NO_MULTI_OUTPUT' | 'MERCHANT_PAYS_POLICY';
  /** Explicit disclosure: BIP 21 QR does NOT split outputs. */
  bip21SplitsOutputs: false;
  usesBip70: false;
}

/**
 * Build an explicit two-output payment plan (merchant + SatoshiFlow fee),
 * or fall back to MERCHANT_PAID_PERIODIC when fee is sub-dust / wallet incompatible.
 *
 * NEVER silently redirects merchant funds to SatoshiFlow.
 */
export function buildMultiOutputPlan(input: MultiOutputPlanInput): MultiOutputPlan {
  const feeScriptType = input.feeScriptType ?? 'P2WPKH';
  const feePlan: OnChainFeePlan = planOnChainFeeSplit({
    merchantSats: input.merchantAmountSats,
    feeMode: input.feeMode ?? 'CUSTOMER_PAYS',
    feeBps: input.feeBps ?? 50,
    feeScriptType,
    minOnchainFeeSats: input.minOnchainFeeSats ?? 0n,
    walletSupportsMultiOutput: input.walletSupportsMultiOutput ?? true,
  });

  // Prefer caller-provided fee amount when already computed consistently
  const feeAmountSats = input.feeAmountSats > 0n ? input.feeAmountSats : feePlan.feeSats;
  const dustThresholdSats = DUST_THRESHOLDS_SATS[feeScriptType];

  if (feePlan.kind === 'MERCHANT_PAID_PERIODIC' || input.feeAddress === null) {
    return {
      kind: 'MERCHANT_PAID_PERIODIC',
      merchantAddress: input.merchantAddress,
      merchantAmountSats: input.merchantAmountSats,
      feeAddress: null,
      feeAmountSats,
      totalAmountSats: input.merchantAmountSats,
      feeBelowDust: feePlan.feeBelowDust,
      dustThresholdSats,
      feeScriptType,
      ...(feePlan.reason !== undefined
        ? { reason: feePlan.reason }
        : input.feeMode === 'MERCHANT_PAYS'
          ? { reason: 'MERCHANT_PAYS_POLICY' as const }
          : {}),
      bip21SplitsOutputs: false,
      usesBip70: false,
    };
  }

  if (!isFeeOutputAllowed(feeAmountSats, feeScriptType, input.minOnchainFeeSats ?? 0n)) {
    return {
      kind: 'MERCHANT_PAID_PERIODIC',
      merchantAddress: input.merchantAddress,
      merchantAmountSats: input.merchantAmountSats,
      feeAddress: null,
      feeAmountSats,
      totalAmountSats: input.merchantAmountSats,
      feeBelowDust: true,
      dustThresholdSats,
      feeScriptType,
      reason: 'FEE_BELOW_DUST',
      bip21SplitsOutputs: false,
      usesBip70: false,
    };
  }

  return {
    kind: 'DUAL_OUTPUT',
    merchantAddress: input.merchantAddress,
    merchantAmountSats: input.merchantAmountSats,
    feeAddress: input.feeAddress,
    feeAmountSats,
    totalAmountSats: input.merchantAmountSats + feeAmountSats,
    feeBelowDust: false,
    dustThresholdSats,
    feeScriptType,
    bip21SplitsOutputs: false,
    usesBip70: false,
  };
}

/** Format sats as a BTC decimal string without float math. */
export function satsToBtcString(sats: bigint): string {
  if (sats < 0n) {
    throw new RangeError('sats must be non-negative');
  }
  const whole = sats / 100_000_000n;
  const frac = (sats % 100_000_000n).toString().padStart(8, '0');
  return `${whole}.${frac}`;
}

export interface PayToManyExport {
  /** Electrum "Pay to Many" lines: `address, amount_btc` */
  electrumPayToMany: string;
  /** Sparrow-compatible CSV (address,btc) */
  sparrowCsv: string;
  /** Bitcoin Core sendmany / walletcreatefundedpsbt outputs map (BTC amounts as strings) */
  bitcoinCoreOutputs: Record<string, string>;
  /** Human-readable dual-output instructions (never claims BIP21 splits) */
  instructions: string[];
}

/**
 * Export multi-output wallet formats for compatible wallets.
 * Does NOT use BIP 70 and does NOT claim plain BIP 21 QRs split outputs.
 */
export function exportPayToMany(plan: MultiOutputPlan): PayToManyExport {
  if (plan.kind !== 'DUAL_OUTPUT' || plan.feeAddress === null) {
    const uriAmount = satsToBtcString(plan.merchantAmountSats);
    return {
      electrumPayToMany: `${plan.merchantAddress}, ${uriAmount}`,
      sparrowCsv: `${plan.merchantAddress},${uriAmount}`,
      bitcoinCoreOutputs: { [plan.merchantAddress]: uriAmount },
      instructions: [
        'Single-output payment: send the full merchant amount to the merchant address.',
        'A FeeObligation will be billed to the merchant (MERCHANT_PAID_PERIODIC).',
        'A standard BIP 21 / BIP 321 URI cannot split outputs between merchant and SatoshiFlow.',
        'BIP 70 is not used (deprecated/removed).',
      ],
    };
  }

  const merchantBtc = satsToBtcString(plan.merchantAmountSats);
  const feeBtc = satsToBtcString(plan.feeAmountSats);

  const electrumPayToMany = [
    `${plan.merchantAddress}, ${merchantBtc}`,
    `${plan.feeAddress}, ${feeBtc}`,
  ].join('\n');

  const sparrowCsv = [
    `${plan.merchantAddress},${merchantBtc}`,
    `${plan.feeAddress},${feeBtc}`,
  ].join('\n');

  const bitcoinCoreOutputs: Record<string, string> = {
    [plan.merchantAddress]: merchantBtc,
    [plan.feeAddress]: feeBtc,
  };

  return {
    electrumPayToMany,
    sparrowCsv,
    bitcoinCoreOutputs,
    instructions: [
      'Output 0 (Merchant): pay exact merchant sats to the merchant watch-only address.',
      'Output 1 (SatoshiFlow fee): pay exact fee sats to the SatoshiFlow fee address.',
      'Use Electrum Pay-to-Many, Sparrow multi-recipient CSV, Bitcoin Core sendmany/PSBT, or another multi-output wallet.',
      'A standard BIP 21 / BIP 321 QR code cannot instruct a multi-output send — do not treat a single QR as a split.',
      'BIP 70 is not supported (deprecated and removed from Bitcoin Core).',
    ],
  };
}

export interface BuildBip21UriOptions {
  address: string;
  amountSats: bigint;
  label?: string;
  message?: string;
}

/** Single-destination BIP 21 URI — never encodes multi-output splits. */
export function buildBip21Uri(options: BuildBip21UriOptions): string {
  const params = new URLSearchParams();
  params.set('amount', satsToBtcString(options.amountSats));
  if (options.label) params.set('label', options.label);
  if (options.message) params.set('message', options.message);
  return `bitcoin:${options.address}?${params.toString()}`;
}

export type PsbtVerifyStatus =
  | 'VALID'
  | 'MISSING_MERCHANT_OUTPUT'
  | 'MISSING_FEE_OUTPUT'
  | 'UNDERPAID_MERCHANT'
  | 'UNDERPAID_FEE'
  | 'INVALID_PSBT';

export interface PsbtVerifyResult {
  ok: boolean;
  status: PsbtVerifyStatus;
  merchantVout: number | null;
  feeVout: number | null;
  merchantSats: bigint;
  feeSats: bigint;
  message: string;
}

function btcNumberToSats(value: number): bigint {
  // Core returns BTC floats in decodepsbt/getrawtransaction — convert via integer string path.
  const normalized = value.toFixed(8);
  const [whole, frac = ''] = normalized.split('.');
  return BigInt(whole ?? '0') * 100_000_000n + BigInt((frac + '00000000').slice(0, 8));
}

export function findOutputByAddress(
  outputs: DecodedTxOutput[],
  address: string,
): { vout: number; valueSats: bigint } | null {
  for (const out of outputs) {
    const addr =
      out.scriptPubKey.address ??
      (Array.isArray(out.scriptPubKey.addresses) ? out.scriptPubKey.addresses[0] : undefined);
    if (addr === address) {
      return { vout: out.n, valueSats: btcNumberToSats(out.value) };
    }
  }
  return null;
}

/**
 * Inspect a decoded PSBT (or raw tx vouts) for exact merchant + fee outputs.
 */
export function matchMultiOutputPlan(
  outputs: DecodedTxOutput[],
  plan: Pick<
    MultiOutputPlan,
    'kind' | 'merchantAddress' | 'merchantAmountSats' | 'feeAddress' | 'feeAmountSats'
  >,
): PsbtVerifyResult {
  const merchant = findOutputByAddress(outputs, plan.merchantAddress);
  if (!merchant) {
    return {
      ok: false,
      status: 'MISSING_MERCHANT_OUTPUT',
      merchantVout: null,
      feeVout: null,
      merchantSats: 0n,
      feeSats: 0n,
      message: `Missing merchant output to ${plan.merchantAddress}`,
    };
  }
  if (merchant.valueSats < plan.merchantAmountSats) {
    return {
      ok: false,
      status: 'UNDERPAID_MERCHANT',
      merchantVout: merchant.vout,
      feeVout: null,
      merchantSats: merchant.valueSats,
      feeSats: 0n,
      message: `Merchant output underpaid: got ${merchant.valueSats} sats, need ${plan.merchantAmountSats}`,
    };
  }

  if (plan.kind === 'MERCHANT_PAID_PERIODIC' || plan.feeAddress === null) {
    return {
      ok: true,
      status: 'VALID',
      merchantVout: merchant.vout,
      feeVout: null,
      merchantSats: merchant.valueSats,
      feeSats: 0n,
      message: 'Merchant output verified; fee deferred via FeeObligation',
    };
  }

  const fee = findOutputByAddress(outputs, plan.feeAddress);
  if (!fee) {
    return {
      ok: false,
      status: 'MISSING_FEE_OUTPUT',
      merchantVout: merchant.vout,
      feeVout: null,
      merchantSats: merchant.valueSats,
      feeSats: 0n,
      message: `Missing SatoshiFlow fee output to ${plan.feeAddress}`,
    };
  }
  if (fee.valueSats < plan.feeAmountSats) {
    return {
      ok: false,
      status: 'UNDERPAID_FEE',
      merchantVout: merchant.vout,
      feeVout: fee.vout,
      merchantSats: merchant.valueSats,
      feeSats: fee.valueSats,
      message: `Fee output underpaid: got ${fee.valueSats} sats, need ${plan.feeAmountSats}`,
    };
  }

  return {
    ok: true,
    status: 'VALID',
    merchantVout: merchant.vout,
    feeVout: fee.vout,
    merchantSats: merchant.valueSats,
    feeSats: fee.valueSats,
    message: 'Merchant and SatoshiFlow fee outputs verified',
  };
}

/**
 * BIP 174 PSBT verifier — decode via bitcoind and assert exact dual outputs
 * before broadcast. Does not claim BIP 21 QR multi-output support.
 */
export async function verifyCustomerPsbt(options: {
  rpc: Pick<BitcoinRpcClient, 'decodepsbt' | 'analyzepsbt'>;
  psbtBase64: string;
  plan: MultiOutputPlan;
}): Promise<PsbtVerifyResult & { decoded?: DecodedPsbt }> {
  let decoded: DecodedPsbt;
  try {
    decoded = await options.rpc.decodepsbt(options.psbtBase64);
  } catch (error) {
    return {
      ok: false,
      status: 'INVALID_PSBT',
      merchantVout: null,
      feeVout: null,
      merchantSats: 0n,
      feeSats: 0n,
      message: error instanceof Error ? error.message : 'Failed to decode PSBT',
    };
  }

  const match = matchMultiOutputPlan(decoded.tx.vout, options.plan);
  return { ...match, decoded };
}

export async function verifyAndBroadcastCustomerPsbt(options: {
  rpc: Pick<
    BitcoinRpcClient,
    'decodepsbt' | 'analyzepsbt' | 'finalizepsbt' | 'sendrawtransaction'
  >;
  psbtBase64: string;
  plan: MultiOutputPlan;
  rawTxHex?: string;
}): Promise<PsbtVerifyResult & { txid?: string }> {
  const verified = await verifyCustomerPsbt(options);
  if (!verified.ok) {
    return verified;
  }

  let hex = options.rawTxHex;
  if (hex === undefined) {
    const finalized = await options.rpc.finalizepsbt(options.psbtBase64, true);
    if (!finalized.complete || !finalized.hex) {
      return {
        ok: false,
        status: 'INVALID_PSBT',
        merchantVout: verified.merchantVout,
        feeVout: verified.feeVout,
        merchantSats: verified.merchantSats,
        feeSats: verified.feeSats,
        message: 'PSBT outputs match but transaction is not fully signed/finalized',
      };
    }
    hex = finalized.hex;
  }

  const txid = await options.rpc.sendrawtransaction(hex);
  return { ...verified, txid };
}
