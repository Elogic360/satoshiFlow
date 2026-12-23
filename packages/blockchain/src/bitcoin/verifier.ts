import type { PaymentStatus } from '@satoshiflow/contracts';
import { BitcoinRpcError, type BitcoinRpcClient } from './rpc-client.js';
import { findOutputByAddress, type MultiOutputPlan } from './multi-output.js';
import type { DecodedRawTransaction, MatchedOutput, NodeProof } from './types.js';

export type OnChainLegStatus =
  | 'PENDING'
  | 'DETECTED'
  | 'CONFIRMING'
  | 'SETTLED'
  | 'UNDERPAID'
  | 'OVERPAID'
  | 'MISSING'
  | 'FEE_OBLIGATION_RECORDED'
  | 'FAILED';

export type WatcherOutcomeKind =
  | 'MEMPOOL_DETECTED'
  | 'CONFIRMING'
  | 'PAID'
  | 'PARTIALLY_PAID'
  | 'UNDERPAID'
  | 'OVERPAID'
  | 'FEE_PENDING'
  | 'REPLACED'
  | 'NOT_FOUND'
  | 'UNCHANGED';

export interface WatchTarget {
  paymentId: string;
  plan: MultiOutputPlan;
  txid: string | null;
  requiredConfirmations: number;
  /** When true, fee leg is satisfied via FeeObligation (no fee output required). */
  feeObligationRecorded?: boolean;
  currentStatus: PaymentStatus;
}

export interface WatcherResult {
  kind: WatcherOutcomeKind;
  nextStatus: PaymentStatus | null;
  confirmations: number;
  rbfPossible: boolean;
  merchantLeg: OnChainLegStatus;
  feeLeg: OnChainLegStatus;
  nodeProof: NodeProof | null;
  merchant: MatchedOutput | null;
  fee: MatchedOutput | null;
  message: string;
  evidenceEventId: string;
}

function btcNumberToSats(value: number): bigint {
  const normalized = value.toFixed(8);
  const [whole, frac = ''] = normalized.split('.');
  return BigInt(whole ?? '0') * 100_000_000n + BigInt((frac + '00000000').slice(0, 8));
}

export function classifyLegAmount(
  received: bigint,
  expected: bigint,
): 'EXACT' | 'UNDERPAID' | 'OVERPAID' {
  if (received < expected) return 'UNDERPAID';
  if (received > expected) return 'OVERPAID';
  return 'EXACT';
}

export function inspectTransactionOutputs(
  tx: DecodedRawTransaction,
  plan: Pick<
    MultiOutputPlan,
    'merchantAddress' | 'merchantAmountSats' | 'feeAddress' | 'feeAmountSats' | 'kind'
  >,
): {
  merchant: MatchedOutput | null;
  fee: MatchedOutput | null;
  merchantLeg: OnChainLegStatus;
  feeLeg: OnChainLegStatus;
} {
  const merchantHit = findOutputByAddress(tx.vout, plan.merchantAddress);
  const merchant: MatchedOutput | null = merchantHit
    ? {
        vout: merchantHit.vout,
        address: plan.merchantAddress,
        valueSats: merchantHit.valueSats,
      }
    : null;

  let merchantLeg: OnChainLegStatus = 'MISSING';
  if (merchant) {
    const cls = classifyLegAmount(merchant.valueSats, plan.merchantAmountSats);
    merchantLeg =
      cls === 'UNDERPAID' ? 'UNDERPAID' : cls === 'OVERPAID' ? 'OVERPAID' : 'DETECTED';
  }

  let fee: MatchedOutput | null = null;
  let feeLeg: OnChainLegStatus = 'MISSING';

  if (plan.kind === 'MERCHANT_PAID_PERIODIC' || plan.feeAddress === null) {
    feeLeg = 'FEE_OBLIGATION_RECORDED';
  } else {
    const feeHit = findOutputByAddress(tx.vout, plan.feeAddress);
    if (feeHit) {
      fee = {
        vout: feeHit.vout,
        address: plan.feeAddress,
        valueSats: feeHit.valueSats,
      };
      const cls = classifyLegAmount(fee.valueSats, plan.feeAmountSats);
      feeLeg = cls === 'UNDERPAID' ? 'UNDERPAID' : cls === 'OVERPAID' ? 'OVERPAID' : 'DETECTED';
    }
  }

  return { merchant, fee, merchantLeg, feeLeg };
}

/**
 * Map inspected legs + confirmations to payment-level watcher outcome.
 * Hard rule: 0-conf / full-RBF ⇒ PAYMENT_DETECTED only (never PAID).
 */
export function evaluateWatcherState(input: {
  confirmations: number;
  requiredConfirmations: number;
  rbfPossible: boolean;
  merchantLeg: OnChainLegStatus;
  feeLeg: OnChainLegStatus;
  currentStatus: PaymentStatus;
  feeObligationRecorded?: boolean;
}): Pick<
  WatcherResult,
  'kind' | 'nextStatus' | 'merchantLeg' | 'feeLeg' | 'message'
> {
  const {
    confirmations,
    requiredConfirmations,
    rbfPossible,
    feeObligationRecorded = false,
  } = input;
  void input.currentStatus;

  const merchantLeg = input.merchantLeg;
  let feeLeg = input.feeLeg;
  if (feeObligationRecorded && feeLeg === 'MISSING') {
    feeLeg = 'FEE_OBLIGATION_RECORDED';
  }

  const merchantOk =
    merchantLeg === 'DETECTED' ||
    merchantLeg === 'OVERPAID' ||
    merchantLeg === 'CONFIRMING' ||
    merchantLeg === 'SETTLED';
  const feeOk =
    feeLeg === 'DETECTED' ||
    feeLeg === 'OVERPAID' ||
    feeLeg === 'CONFIRMING' ||
    feeLeg === 'SETTLED' ||
    feeLeg === 'FEE_OBLIGATION_RECORDED';

  if (merchantLeg === 'UNDERPAID' || (merchantLeg === 'MISSING' && confirmations >= 0)) {
    if (merchantLeg === 'UNDERPAID') {
      return {
        kind: 'UNDERPAID',
        nextStatus: 'UNDERPAID',
        merchantLeg,
        feeLeg,
        message: 'Merchant output is underpaid',
      };
    }
  }

  if (merchantOk && !feeOk) {
    // Merchant paid, fee missing/unpaid → FEE_PENDING / PARTIALLY_PAID
    if (confirmations <= 0 || rbfPossible) {
      return {
        kind: 'FEE_PENDING',
        nextStatus: 'PARTIALLY_PAID',
        merchantLeg: confirmations <= 0 ? 'DETECTED' : 'CONFIRMING',
        feeLeg: 'MISSING',
        message: 'Merchant output seen; SatoshiFlow fee output missing (FEE_PENDING)',
      };
    }
    if (confirmations >= requiredConfirmations) {
      return {
        kind: 'FEE_PENDING',
        nextStatus: 'PARTIALLY_PAID',
        merchantLeg: 'SETTLED',
        feeLeg: 'MISSING',
        message: 'Merchant confirmed; fee still unpaid (FEE_PENDING)',
      };
    }
    return {
      kind: 'FEE_PENDING',
      nextStatus: 'PARTIALLY_PAID',
      merchantLeg: 'CONFIRMING',
      feeLeg: 'MISSING',
      message: 'Merchant confirming; fee still unpaid (FEE_PENDING)',
    };
  }

  if (!merchantOk) {
    return {
      kind: 'NOT_FOUND',
      nextStatus: null,
      merchantLeg,
      feeLeg,
      message: 'Merchant output not found on transaction',
    };
  }

  // Both legs present (or fee obligation)
  if (confirmations <= 0 || (rbfPossible && confirmations < 1)) {
    return {
      kind: 'MEMPOOL_DETECTED',
      nextStatus: 'PAYMENT_DETECTED',
      merchantLeg: 'DETECTED',
      feeLeg: feeOk ? (feeLeg === 'FEE_OBLIGATION_RECORDED' ? feeLeg : 'DETECTED') : feeLeg,
      message: '0-conf / mempool detection — PAYMENT_DETECTED only (full-RBF aware)',
    };
  }

  if (confirmations < requiredConfirmations) {
    return {
      kind: 'CONFIRMING',
      nextStatus: 'CONFIRMING',
      merchantLeg: 'CONFIRMING',
      feeLeg: feeLeg === 'FEE_OBLIGATION_RECORDED' ? feeLeg : 'CONFIRMING',
      message: `Waiting for confirmations (${confirmations}/${requiredConfirmations})`,
    };
  }

  // Confirmed enough for PAID
  const overpaid = merchantLeg === 'OVERPAID' || feeLeg === 'OVERPAID';
  return {
    kind: overpaid ? 'OVERPAID' : 'PAID',
    nextStatus: 'PAID',
    merchantLeg: 'SETTLED',
    feeLeg: feeLeg === 'FEE_OBLIGATION_RECORDED' ? feeLeg : 'SETTLED',
    message: overpaid
      ? 'Payment confirmed with overpayment; settled at observed amounts'
      : 'Payment confirmed — both merchant and fee policy satisfied',
  };
}

export async function verifyOnChainPayment(options: {
  rpc: Pick<BitcoinRpcClient, 'getRawTransactionVerbose' | 'getmempoolentry' | 'gettxout'>;
  target: WatchTarget;
}): Promise<WatcherResult> {
  const { rpc, target } = options;
  if (!target.txid) {
    return {
      kind: 'NOT_FOUND',
      nextStatus: null,
      confirmations: 0,
      rbfPossible: true,
      merchantLeg: 'PENDING',
      feeLeg: target.feeObligationRecorded ? 'FEE_OBLIGATION_RECORDED' : 'PENDING',
      nodeProof: null,
      merchant: null,
      fee: null,
      message: 'No txid to watch',
      evidenceEventId: `onchain:pending:${target.paymentId}`,
    };
  }

  let tx: DecodedRawTransaction;
  try {
    tx = await rpc.getRawTransactionVerbose(target.txid);
  } catch (error) {
    // Reorg / RBF: transaction disappeared
    if (error instanceof BitcoinRpcError) {
      return {
        kind: 'REPLACED',
        nextStatus: 'REPLACED',
        confirmations: 0,
        rbfPossible: true,
        merchantLeg: 'FAILED',
        feeLeg: 'FAILED',
        nodeProof: null,
        merchant: null,
        fee: null,
        message: `Transaction ${target.txid} missing from node (reorg/RBF replacement)`,
        evidenceEventId: `onchain:replaced:${target.txid}`,
      };
    }
    throw error;
  }

  const confirmations = tx.confirmations ?? 0;
  let rbfPossible = confirmations === 0;

  if (confirmations === 0) {
    try {
      const entry = await rpc.getmempoolentry(target.txid);
      if (entry['bip125-replaceable'] === true) {
        rbfPossible = true;
      }
      // Full-RBF: treat all 0-conf as replaceable regardless of signal
      rbfPossible = true;
    } catch {
      rbfPossible = true;
    }
  }

  const inspected = inspectTransactionOutputs(tx, target.plan);
  const evaluated = evaluateWatcherState({
    confirmations,
    requiredConfirmations: target.requiredConfirmations,
    rbfPossible,
    merchantLeg: inspected.merchantLeg,
    feeLeg: inspected.feeLeg,
    currentStatus: target.currentStatus,
    feeObligationRecorded: target.feeObligationRecorded ?? false,
  });

  // Negative confirmations from Core indicate conflict / wallet conflict
  if (confirmations < 0) {
    return {
      kind: 'REPLACED',
      nextStatus: 'REPLACED',
      confirmations,
      rbfPossible: true,
      merchantLeg: 'FAILED',
      feeLeg: 'FAILED',
      nodeProof: null,
      merchant: inspected.merchant,
      fee: inspected.fee,
      message: 'Negative confirmations indicate conflict/reorg',
      evidenceEventId: `onchain:conflict:${target.txid}`,
    };
  }

  const nodeProof: NodeProof | null =
    inspected.merchant !== null
      ? {
          txid: target.txid,
          merchantVout: inspected.merchant.vout,
          feeVout: inspected.fee?.vout ?? null,
          blockHash: tx.blockhash ?? null,
          confirmations,
          merchantReceivedSats: inspected.merchant.valueSats,
          feeReceivedSats: inspected.fee?.valueSats ?? 0n,
        }
      : null;

  // Avoid noop transitions
  if (evaluated.nextStatus === target.currentStatus && evaluated.kind !== 'PAID') {
    return {
      kind: 'UNCHANGED',
      nextStatus: null,
      confirmations,
      rbfPossible,
      merchantLeg: evaluated.merchantLeg,
      feeLeg: evaluated.feeLeg,
      nodeProof,
      merchant: inspected.merchant,
      fee: inspected.fee,
      message: evaluated.message,
      evidenceEventId: `onchain:${target.txid}:unchanged:${confirmations}`,
    };
  }

  return {
    kind: evaluated.kind,
    nextStatus: evaluated.nextStatus,
    confirmations,
    rbfPossible,
    merchantLeg: evaluated.merchantLeg,
    feeLeg: evaluated.feeLeg,
    nodeProof,
    merchant: inspected.merchant,
    fee: inspected.fee,
    message: evaluated.message,
    evidenceEventId:
      evaluated.kind === 'MEMPOOL_DETECTED'
        ? `onchain:txid:${target.txid}`
        : evaluated.nextStatus === 'PAID'
          ? `onchain:txid:${target.txid}:confirmed:${confirmations}`
          : `onchain:txid:${target.txid}:${evaluated.kind.toLowerCase()}`,
  };
}

/** Build dual-settlement ledger lines from a verified node proof (caller posts). */
export function buildSettlementLedgerLines(input: {
  merchantId: string;
  merchantReceivedSats: bigint;
  feeReceivedSats: bigint;
  feeObligationOnly?: boolean;
}): Array<{
  accountCode: string;
  direction: 'DEBIT' | 'CREDIT';
  amountSats: bigint;
  memo: string;
}> {
  const lines: Array<{
    accountCode: string;
    direction: 'DEBIT' | 'CREDIT';
    amountSats: bigint;
    memo: string;
  }> = [];

  if (input.merchantReceivedSats > 0n) {
    lines.push(
      {
        accountCode: `MERCHANT_${input.merchantId}_DIRECT_RECEIPT`,
        direction: 'DEBIT',
        amountSats: input.merchantReceivedSats,
        memo: 'Merchant direct non-custodial receipt',
      },
      {
        accountCode: `MERCHANT_${input.merchantId}_DIRECT_CONTRA`,
        direction: 'CREDIT',
        amountSats: input.merchantReceivedSats,
        memo: 'Merchant direct settlement contra',
      },
    );
  }

  if (!input.feeObligationOnly && input.feeReceivedSats > 0n) {
    lines.push(
      {
        accountCode: 'PLATFORM_FEE_ASSET',
        direction: 'DEBIT',
        amountSats: input.feeReceivedSats,
        memo: 'Platform fee asset (on-chain)',
      },
      {
        accountCode: 'PLATFORM_FEE_REVENUE',
        direction: 'CREDIT',
        amountSats: input.feeReceivedSats,
        memo: 'Platform fee revenue',
      },
    );
  }

  return lines;
}

/** Reversal journal lines — compensating entries, never mutate posted rows. */
export function buildReversalLedgerLines(
  originalLines: Array<{
    accountCode: string;
    direction: 'DEBIT' | 'CREDIT';
    amountSats: bigint;
    memo?: string | null;
  }>,
): Array<{
  accountCode: string;
  direction: 'DEBIT' | 'CREDIT';
  amountSats: bigint;
  memo: string;
}> {
  return originalLines.map((line) => ({
    accountCode: line.accountCode,
    direction: line.direction === 'DEBIT' ? ('CREDIT' as const) : ('DEBIT' as const),
    amountSats: line.amountSats,
    memo: `REVERSAL: ${line.memo ?? ''}`.trim(),
  }));
}

export { btcNumberToSats };
