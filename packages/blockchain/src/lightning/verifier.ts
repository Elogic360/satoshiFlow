import type { PaymentStatus } from '@satoshiflow/contracts';
import type { LightningNodeClient } from './orchestrator.js';
import { normalizeLightningFeeMode } from './orchestrator.js';
import type {
  LightningFeeMode,
  LightningInvoice,
  LightningLegStatus,
  LightningNodeProof,
  LightningWatcherOutcomeKind,
} from './types.js';

export interface LightningWatchTarget {
  paymentId: string;
  feeMode: LightningFeeMode;
  merchantPaymentHash: string;
  merchantNodePubkey: string;
  expectedMerchantSats: bigint;
  feePaymentHash: string | null;
  feeNodePubkey: string | null;
  expectedFeeSats: bigint;
  feeObligationId: string | null;
  currentStatus: PaymentStatus;
}

export interface LightningWatcherResult {
  kind: LightningWatcherOutcomeKind;
  nextStatus: PaymentStatus | null;
  merchantLeg: LightningLegStatus;
  feeLeg: LightningLegStatus;
  merchantInvoice: LightningInvoice | null;
  feeInvoice: LightningInvoice | null;
  nodeProof: LightningNodeProof | null;
  message: string;
  evidenceEventId: string;
}

/**
 * Independently query merchant node and SatoshiFlow fee node by r_hash,
 * then map to PAYMENT_STATE_MACHINES.md payment-level states.
 *
 * - Merchant settled + MERCHANT_PAID_PERIODIC → PAID (merchant CONFIRMED, fee BILLED_PERIODIC)
 * - Merchant settled + CUSTOMER_DUAL_INVOICE fee settled → PAID (both CONFIRMED)
 * - Merchant settled + CUSTOMER_DUAL_INVOICE fee unpaid/expired → FEE_PENDING / PARTIALLY_PAID
 * - Invoice cancelled/expired → EXPIRED / FAILED
 */
export async function verifyLightningSettlement(options: {
  merchantNode: LightningNodeClient;
  feeNode?: LightningNodeClient | null;
  target: LightningWatchTarget;
}): Promise<LightningWatcherResult> {
  const { merchantNode, feeNode, target } = options;
  const feeMode = normalizeLightningFeeMode(target.feeMode);

  let merchantInvoice: LightningInvoice;
  try {
    merchantInvoice = await merchantNode.lookupInvoice(target.merchantPaymentHash);
  } catch {
    return {
      kind: 'FAILED',
      nextStatus: null,
      merchantLeg: 'FAILED',
      feeLeg: feeMode === 'MERCHANT_PAID_PERIODIC' ? 'BILLED_PERIODIC' : 'UNPAID',
      merchantInvoice: null,
      feeInvoice: null,
      nodeProof: null,
      message: `Merchant invoice lookup failed for r_hash ${target.merchantPaymentHash}`,
      evidenceEventId: `ln:lookup_failed:${target.merchantPaymentHash}`,
    };
  }

  const merchantLeg = mapInvoiceToLeg(merchantInvoice, target.expectedMerchantSats);

  let feeInvoice: LightningInvoice | null = null;
  let feeLeg: LightningLegStatus;

  if (feeMode === 'MERCHANT_PAID_PERIODIC') {
    feeLeg = target.feeObligationId ? 'BILLED_PERIODIC' : 'UNPAID';
  } else {
    if (!target.feePaymentHash || !feeNode) {
      feeLeg = 'UNPAID';
    } else {
      try {
        feeInvoice = await feeNode.lookupInvoice(target.feePaymentHash);
        feeLeg = mapInvoiceToLeg(feeInvoice, target.expectedFeeSats);
      } catch {
        feeLeg = 'UNPAID';
      }
    }
  }

  return evaluateLightningWatcherState({
    target,
    feeMode,
    merchantLeg,
    feeLeg,
    merchantInvoice,
    feeInvoice,
  });
}

export function evaluateLightningWatcherState(input: {
  target: LightningWatchTarget;
  feeMode: 'MERCHANT_PAID_PERIODIC' | 'CUSTOMER_DUAL_INVOICE';
  merchantLeg: LightningLegStatus;
  feeLeg: LightningLegStatus;
  merchantInvoice: LightningInvoice;
  feeInvoice: LightningInvoice | null;
}): LightningWatcherResult {
  const { target, feeMode, merchantInvoice, feeInvoice } = input;
  const { merchantLeg } = input;
  let { feeLeg } = input;

  // Terminal merchant cancel/expiry without settlement
  if (merchantLeg === 'CANCELED') {
    return terminal(
      'CANCELED',
      'FAILED',
      merchantLeg,
      feeLeg,
      merchantInvoice,
      feeInvoice,
      `Merchant invoice canceled`,
      `ln:canceled:${target.merchantPaymentHash}`,
    );
  }
  if (merchantLeg === 'EXPIRED') {
    return terminal(
      'EXPIRED',
      'EXPIRED',
      merchantLeg,
      feeLeg,
      merchantInvoice,
      feeInvoice,
      `Merchant invoice expired without settlement`,
      `ln:expired:${target.merchantPaymentHash}`,
    );
  }

  const merchantConfirmed = merchantLeg === 'CONFIRMED';
  const feeConfirmed = feeLeg === 'CONFIRMED';

  if (!merchantConfirmed) {
    // Still waiting — or fee-only side effects ignored until merchant settles
    if (merchantLeg === 'OPEN' || merchantLeg === 'PENDING' || merchantLeg === 'UNPAID') {
      return unchangedOrOpen(target, merchantLeg, feeLeg, merchantInvoice, feeInvoice);
    }
  }

  // Merchant settled
  if (feeMode === 'MERCHANT_PAID_PERIODIC') {
    feeLeg = 'BILLED_PERIODIC';
    const nodeProof = buildNodeProof({
      target,
      merchantInvoice,
      feeInvoice: null,
      feeMode,
    });
    if (target.currentStatus === 'PAID' || target.currentStatus === 'ACCOUNTED') {
      return {
        kind: 'UNCHANGED',
        nextStatus: null,
        merchantLeg: 'CONFIRMED',
        feeLeg,
        merchantInvoice,
        feeInvoice,
        nodeProof,
        message: 'Already settled',
        evidenceEventId: `ln:unchanged:${target.merchantPaymentHash}`,
      };
    }
    return {
      kind: 'PAID',
      nextStatus: 'PAID',
      merchantLeg: 'CONFIRMED',
      feeLeg,
      merchantInvoice,
      feeInvoice,
      nodeProof,
      message:
        'Merchant invoice settled; fee recorded as FeeObligation (MERCHANT_PAID_PERIODIC)',
      evidenceEventId: `ln:r_hash:${target.merchantPaymentHash}:merchant_settled:obligation`,
    };
  }

  // CUSTOMER_DUAL_INVOICE
  if (merchantConfirmed && feeConfirmed) {
    const nodeProof = buildNodeProof({
      target,
      merchantInvoice,
      feeInvoice,
      feeMode,
    });
    if (target.currentStatus === 'PAID' || target.currentStatus === 'ACCOUNTED') {
      return {
        kind: 'UNCHANGED',
        nextStatus: null,
        merchantLeg: 'CONFIRMED',
        feeLeg: 'CONFIRMED',
        merchantInvoice,
        feeInvoice,
        nodeProof,
        message: 'Already settled (both invoices)',
        evidenceEventId: `ln:unchanged:${target.merchantPaymentHash}:${target.feePaymentHash}`,
      };
    }
    return {
      kind: 'PAID',
      nextStatus: 'PAID',
      merchantLeg: 'CONFIRMED',
      feeLeg: 'CONFIRMED',
      merchantInvoice,
      feeInvoice,
      nodeProof,
      message: 'Merchant and SatoshiFlow fee invoices independently settled',
      evidenceEventId: `ln:r_hash:${target.merchantPaymentHash}+${target.feePaymentHash}:both_settled`,
    };
  }

  if (merchantConfirmed && !feeConfirmed) {
    // Never hide that the merchant was paid — FEE_PENDING / PARTIALLY_PAID
    const nodeProof = buildNodeProof({
      target,
      merchantInvoice,
      feeInvoice,
      feeMode,
      feePending: true,
    });
    const feeExpired = feeLeg === 'EXPIRED' || feeLeg === 'CANCELED';
    return {
      kind: 'FEE_PENDING',
      nextStatus: 'PARTIALLY_PAID',
      merchantLeg: 'CONFIRMED',
      feeLeg: feeExpired ? feeLeg : 'UNPAID',
      merchantInvoice,
      feeInvoice,
      nodeProof,
      message: feeExpired
        ? 'Merchant settled; fee invoice expired/canceled (FEE_PENDING — merchant paid)'
        : 'Merchant settled; SatoshiFlow fee still unpaid (FEE_PENDING)',
      evidenceEventId: `ln:r_hash:${target.merchantPaymentHash}:fee_pending`,
    };
  }

  return unchangedOrOpen(target, merchantLeg, feeLeg, merchantInvoice, feeInvoice);
}

function mapInvoiceToLeg(
  invoice: LightningInvoice,
  expectedSats: bigint,
): LightningLegStatus {
  if (invoice.state === 'SETTLED') {
    const paid = invoice.amountPaidSats ?? invoice.amountSats;
    if (paid < expectedSats) {
      return 'FAILED';
    }
    return 'CONFIRMED';
  }
  if (invoice.state === 'CANCELED') return 'CANCELED';
  if (invoice.state === 'EXPIRED') return 'EXPIRED';
  if (invoice.state === 'OPEN' || invoice.state === 'ACCEPTED') return 'OPEN';
  return 'PENDING';
}

function buildNodeProof(input: {
  target: LightningWatchTarget;
  merchantInvoice: LightningInvoice;
  feeInvoice: LightningInvoice | null;
  feeMode: 'MERCHANT_PAID_PERIODIC' | 'CUSTOMER_DUAL_INVOICE';
  feePending?: boolean;
}): LightningNodeProof {
  const merchantSettledSats =
    input.merchantInvoice.amountPaidSats ?? input.merchantInvoice.amountSats;

  const proof: LightningNodeProof = {
    rail: 'LIGHTNING',
    merchantPaymentHash: input.target.merchantPaymentHash,
    merchantNodePubkey: input.target.merchantNodePubkey,
    merchantSettledSats,
  };

  if (input.feeMode === 'MERCHANT_PAID_PERIODIC' && input.target.feeObligationId) {
    proof.feeObligationId = input.target.feeObligationId;
  }

  if (
    input.feeMode === 'CUSTOMER_DUAL_INVOICE' &&
    input.target.feePaymentHash &&
    input.target.feeNodePubkey
  ) {
    proof.feePaymentHash = input.target.feePaymentHash;
    proof.feeNodePubkey = input.target.feeNodePubkey;
    if (!input.feePending && input.feeInvoice?.state === 'SETTLED') {
      proof.feeSettledSats =
        input.feeInvoice.amountPaidSats ?? input.feeInvoice.amountSats;
    } else if (input.feeInvoice?.state === 'SETTLED') {
      proof.feeSettledSats =
        input.feeInvoice.amountPaidSats ?? input.feeInvoice.amountSats;
    }
  }

  return proof;
}

function terminal(
  kind: LightningWatcherOutcomeKind,
  nextStatus: PaymentStatus,
  merchantLeg: LightningLegStatus,
  feeLeg: LightningLegStatus,
  merchantInvoice: LightningInvoice | null,
  feeInvoice: LightningInvoice | null,
  message: string,
  evidenceEventId: string,
): LightningWatcherResult {
  return {
    kind,
    nextStatus,
    merchantLeg,
    feeLeg,
    merchantInvoice,
    feeInvoice,
    nodeProof: null,
    message,
    evidenceEventId,
  };
}

function unchangedOrOpen(
  target: LightningWatchTarget,
  merchantLeg: LightningLegStatus,
  feeLeg: LightningLegStatus,
  merchantInvoice: LightningInvoice | null,
  feeInvoice: LightningInvoice | null,
): LightningWatcherResult {
  return {
    kind: 'UNCHANGED',
    nextStatus: null,
    merchantLeg,
    feeLeg,
    merchantInvoice,
    feeInvoice,
    nodeProof: null,
    message: 'Invoices still open / awaiting settlement',
    evidenceEventId: `ln:open:${target.merchantPaymentHash}`,
  };
}

/** Build dual-settlement ledger lines from a verified Lightning node proof. */
export function buildLightningSettlementLedgerLines(input: {
  merchantId: string;
  merchantSettledSats: bigint;
  feeSettledSats: bigint;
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

  if (input.merchantSettledSats > 0n) {
    lines.push(
      {
        accountCode: `MERCHANT_${input.merchantId}_DIRECT_RECEIPT`,
        direction: 'DEBIT',
        amountSats: input.merchantSettledSats,
        memo: 'Merchant direct non-custodial Lightning receipt',
      },
      {
        accountCode: `MERCHANT_${input.merchantId}_DIRECT_CONTRA`,
        direction: 'CREDIT',
        amountSats: input.merchantSettledSats,
        memo: 'Merchant direct Lightning settlement contra',
      },
    );
  }

  if (!input.feeObligationOnly && input.feeSettledSats > 0n) {
    lines.push(
      {
        accountCode: 'PLATFORM_FEE_ASSET',
        direction: 'DEBIT',
        amountSats: input.feeSettledSats,
        memo: 'Platform fee asset (Lightning)',
      },
      {
        accountCode: 'PLATFORM_FEE_REVENUE',
        direction: 'CREDIT',
        amountSats: input.feeSettledSats,
        memo: 'Platform fee revenue (Lightning)',
      },
    );
  }

  return lines;
}

/** Serialize Lightning node proof for JSON / ledger storage (bigint → string). */
export function serializeLightningNodeProof(
  proof: LightningNodeProof,
): Record<string, unknown> {
  return {
    rail: proof.rail,
    merchantPaymentHash: proof.merchantPaymentHash,
    merchantNodePubkey: proof.merchantNodePubkey,
    merchantSettledSats: proof.merchantSettledSats.toString(),
    ...(proof.feePaymentHash !== undefined
      ? { feePaymentHash: proof.feePaymentHash }
      : {}),
    ...(proof.feeNodePubkey !== undefined ? { feeNodePubkey: proof.feeNodePubkey } : {}),
    ...(proof.feeSettledSats !== undefined
      ? { feeSettledSats: proof.feeSettledSats.toString() }
      : {}),
    ...(proof.feeObligationId !== undefined
      ? { feeObligationId: proof.feeObligationId }
      : {}),
  };
}
