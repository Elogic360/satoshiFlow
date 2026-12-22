import {
  buildLightningSettlementLedgerLines,
  serializeLightningNodeProof,
  verifyLightningSettlement,
  type LightningNodeClient,
  type LightningWatcherResult,
} from '@satoshiflow/blockchain';
import { QUEUE_NAMES, type PaymentStatus } from '@satoshiflow/contracts';
import {
  PLATFORM_ACCOUNT_CODES,
  merchantDirectContraCode,
  merchantDirectReceiptCode,
  postJournalEntry,
  seedDevLedgerFixtures,
  transitionPayment,
  type MemoryLedger,
  type PostJournalInput,
} from '@satoshiflow/database';
import { Worker, type ConnectionOptions, type Job } from 'bullmq';
import type { PaymentPaidEnqueuer } from '../onchain/confirmation-watcher.js';

export const LIGHTNING_WATCH_QUEUE = QUEUE_NAMES[1]; // sf.lightning.watch

export interface LightningWatchJobData {
  paymentId: string;
  merchantId: string;
  merchantPaymentHash: string;
  feePaymentHash: string | null;
}

export interface LightningWatchPaymentRecord {
  id: string;
  merchantId: string;
  status: PaymentStatus;
  merchantAmountSats: bigint;
  feeAmountSats: bigint;
  lightningFeeStrategy: string;
  feeObligationId: string | null;
  feePaymentStatus: string;
  lightningMerchantNodePubkey: string | null;
  lightningFeeNodePubkey: string | null;
  lightningMerchantPaymentHash: string | null;
  lightningFeePaymentHash: string | null;
}

export interface LightningWatchAttempt {
  paymentIntentId: string;
  paymentHash: string;
  feePaymentHash: string | null;
  merchantNodePubkey: string;
  feeNodePubkey: string | null;
  feeMode: 'MERCHANT_PAID_PERIODIC' | 'CUSTOMER_DUAL_INVOICE';
  merchantAmountSats: bigint;
  feeAmountSats: bigint;
  status: string;
  merchantSettledAt: Date | null;
  feeSettledAt: Date | null;
}

export interface LightningWatchStore {
  getPaymentById(paymentId: string): Promise<LightningWatchPaymentRecord | null>;
  patchPayment(
    merchantId: string,
    paymentId: string,
    patch: Partial<{
      status: PaymentStatus;
      settlementStatus: PaymentStatus;
      merchantPaymentStatus: string;
      feePaymentStatus: string;
    }>,
  ): Promise<LightningWatchPaymentRecord | null>;
  getLightningAttempt(paymentIntentId: string): Promise<LightningWatchAttempt | null>;
  updateLightningAttempt(
    paymentIntentId: string,
    patch: Partial<{
      status: string;
      merchantSettledAt: Date | null;
      feeSettledAt: Date | null;
    }>,
  ): Promise<LightningWatchAttempt | null>;
}

export interface LightningSettlementWatcherDeps {
  /** Resolve merchant node client for a payment (scoped credentials). */
  resolveMerchantNode: (payment: LightningWatchPaymentRecord) => Promise<LightningNodeClient>;
  /** SatoshiFlow fee node (for dual-invoice fee lookups). */
  feeNode: LightningNodeClient | null;
  store: LightningWatchStore;
  ledger?: MemoryLedger;
  seenEventIds?: Set<string>;
  enqueuePaymentPaid?: PaymentPaidEnqueuer;
}

/**
 * Process one Lightning settlement poll: independently LookupInvoice on merchant
 * and fee nodes, transition state, post balanced ledger with r_hash nodeProof,
 * enqueue payment.paid only after verified settlement.
 */
export async function processLightningWatchJob(
  job: Job<LightningWatchJobData> | { data: LightningWatchJobData },
  deps: LightningSettlementWatcherDeps,
): Promise<LightningWatcherResult> {
  const { paymentId, merchantId } = job.data;
  const payment = await deps.store.getPaymentById(paymentId);
  if (!payment) {
    throw new Error(`Payment ${paymentId} not found`);
  }

  const attempt = await deps.store.getLightningAttempt(paymentId);
  const merchantPaymentHash =
    job.data.merchantPaymentHash ||
    attempt?.paymentHash ||
    payment.lightningMerchantPaymentHash;
  if (!merchantPaymentHash) {
    throw new Error(`Payment ${paymentId} missing merchant payment hash`);
  }

  const feePaymentHash =
    job.data.feePaymentHash ??
    attempt?.feePaymentHash ??
    payment.lightningFeePaymentHash;

  const merchantNode = await deps.resolveMerchantNode(payment);
  const result = await verifyLightningSettlement({
    merchantNode,
    feeNode: deps.feeNode,
    target: {
      paymentId,
      feeMode:
        attempt?.feeMode ??
        (payment.lightningFeeStrategy === 'MERCHANT_PAID_PERIODIC'
          ? 'MERCHANT_PAID_PERIODIC'
          : 'CUSTOMER_DUAL_INVOICE'),
      merchantPaymentHash,
      merchantNodePubkey:
        attempt?.merchantNodePubkey ?? payment.lightningMerchantNodePubkey ?? '',
      expectedMerchantSats: payment.merchantAmountSats,
      feePaymentHash,
      feeNodePubkey: attempt?.feeNodePubkey ?? payment.lightningFeeNodePubkey,
      expectedFeeSats: payment.feeAmountSats,
      feeObligationId: payment.feeObligationId,
      currentStatus: payment.status,
    },
  });

  const seen = deps.seenEventIds ?? new Set<string>();

  if (!result.nextStatus) {
    return result;
  }

  // Lightning settlements have no on-chain confirmations — omit confirmations:0
  // so transitionPayment evidence rules do not reject PAID.
  const transition = transitionPayment(
    {
      paymentId,
      from: payment.status,
      to: result.nextStatus,
      evidence: {
        eventId: result.evidenceEventId,
        kind:
          result.nextStatus === 'PAID'
            ? 'lightning_merchant_settled'
            : result.nextStatus === 'PARTIALLY_PAID'
              ? 'partial_leg'
              : result.nextStatus === 'EXPIRED'
                ? 'expired'
                : 'failed',
        ...(result.nodeProof
          ? { nodeProof: serializeLightningNodeProof(result.nodeProof) }
          : {}),
        merchantLegSettled: result.merchantLeg === 'CONFIRMED',
        feeLegSettled: result.feeLeg === 'CONFIRMED',
        feeObligationRecorded:
          result.feeLeg === 'BILLED_PERIODIC' || payment.feeObligationId !== null,
      },
    },
    seen,
  );

  if (transition.outcome !== 'applied') {
    return result;
  }

  await deps.store.patchPayment(merchantId, paymentId, {
    status: result.nextStatus,
    settlementStatus: result.nextStatus,
    merchantPaymentStatus: result.merchantLeg,
    feePaymentStatus: result.feeLeg,
  });

  await deps.store.updateLightningAttempt(paymentId, {
    status:
      result.kind === 'PAID'
        ? result.feeLeg === 'BILLED_PERIODIC'
          ? 'MERCHANT_SETTLED_OBLIGATION'
          : 'BOTH_SETTLED'
        : result.kind === 'FEE_PENDING'
          ? 'PARTIAL_SUCCESS'
          : result.kind,
    merchantSettledAt:
      result.merchantLeg === 'CONFIRMED' ? new Date() : attempt?.merchantSettledAt ?? null,
    feeSettledAt: result.feeLeg === 'CONFIRMED' ? new Date() : attempt?.feeSettledAt ?? null,
  });

  if (result.nextStatus === 'PAID' && result.nodeProof) {
    await postLightningSettlementLedger(deps, payment, result);
    if (deps.enqueuePaymentPaid) {
      await deps.enqueuePaymentPaid({
        merchantId,
        paymentId,
        status: 'PAID',
        evidenceId: result.evidenceEventId,
        merchantSettlement: {
          rail: 'LIGHTNING',
          payment_hash: result.nodeProof.merchantPaymentHash,
          node_pubkey: result.nodeProof.merchantNodePubkey,
          sats: result.nodeProof.merchantSettledSats.toString(),
        },
        feeSettlement: {
          rail: 'LIGHTNING',
          payment_hash: result.nodeProof.feePaymentHash ?? null,
          node_pubkey: result.nodeProof.feeNodePubkey ?? null,
          sats: result.nodeProof.feeSettledSats?.toString() ?? '0',
          obligation: payment.feeObligationId !== null,
        },
      });
    }

    const accounted = transitionPayment(
      {
        paymentId,
        from: 'PAID',
        to: 'ACCOUNTED',
        evidence: {
          eventId: `accounted:${result.evidenceEventId}`,
          kind: 'accounted',
          nodeProof: serializeLightningNodeProof(result.nodeProof),
          merchantLegSettled: true,
          feeLegSettled: true,
          feeObligationRecorded: payment.feeObligationId !== null,
        },
      },
      seen,
    );
    if (accounted.outcome === 'applied') {
      await deps.store.patchPayment(merchantId, paymentId, {
        status: 'ACCOUNTED',
        settlementStatus: 'ACCOUNTED',
      });
    }
  }

  return result;
}

async function postLightningSettlementLedger(
  deps: LightningSettlementWatcherDeps,
  payment: LightningWatchPaymentRecord,
  result: LightningWatcherResult,
): Promise<void> {
  if (!result.nodeProof) return;

  const ledger =
    deps.ledger ??
    seedDevLedgerFixtures({ merchantId: payment.merchantId }).ledger;

  if (!ledger.getAccount(merchantDirectReceiptCode(payment.merchantId))) {
    for (const account of [
      {
        id: `lac_${payment.merchantId}_recv`,
        code: merchantDirectReceiptCode(payment.merchantId),
        name: 'Merchant Direct Settlement',
        type: 'CONTROL' as const,
        custodyScope: 'MERCHANT_NON_CUSTODIAL' as const,
        merchantId: payment.merchantId,
        currency: 'BTC',
        isActive: true,
      },
      {
        id: `lac_${payment.merchantId}_contra`,
        code: merchantDirectContraCode(payment.merchantId),
        name: 'Merchant Direct Contra',
        type: 'CONTROL' as const,
        custodyScope: 'MERCHANT_NON_CUSTODIAL' as const,
        merchantId: payment.merchantId,
        currency: 'BTC',
        isActive: true,
      },
    ]) {
      try {
        ledger.seedAccount(account);
      } catch {
        // already seeded
      }
    }
  }

  for (const code of [
    PLATFORM_ACCOUNT_CODES.FEE_ASSET,
    PLATFORM_ACCOUNT_CODES.FEE_REVENUE,
    PLATFORM_ACCOUNT_CODES.CONTROL_CLEARING,
  ]) {
    if (!ledger.getAccount(code)) {
      const seeded = seedDevLedgerFixtures().platformAccounts.find((a) => a.code === code);
      if (seeded) {
        try {
          ledger.seedAccount(seeded);
        } catch {
          // ignore
        }
      }
    }
  }

  const feeObligationOnly =
    result.feeLeg === 'BILLED_PERIODIC' ||
    result.nodeProof.feeSettledSats === undefined ||
    result.nodeProof.feeSettledSats === 0n;

  const lines = buildLightningSettlementLedgerLines({
    merchantId: payment.merchantId,
    merchantSettledSats: result.nodeProof.merchantSettledSats,
    feeSettledSats: result.nodeProof.feeSettledSats ?? 0n,
    feeObligationOnly,
  });

  const input: PostJournalInput = {
    idempotencyKey: `settle:${payment.id}:LIGHTNING:${result.nodeProof.merchantPaymentHash}`,
    journalCode: feeObligationOnly ? 'MERCHANT_SETTLEMENT_LN' : 'SETTLEMENT_DUAL_LN',
    paymentIntentId: payment.id,
    description: 'Node-verified Lightning settlement',
    nodeProof: serializeLightningNodeProof(result.nodeProof),
    lines,
  };

  postJournalEntry(ledger, input);
}

export function createLightningSettlementWorker(options: {
  connection: ConnectionOptions;
  deps: LightningSettlementWatcherDeps;
}): Worker<LightningWatchJobData> {
  return new Worker<LightningWatchJobData>(
    LIGHTNING_WATCH_QUEUE,
    async (job) => processLightningWatchJob(job, options.deps),
    {
      connection: options.connection,
      concurrency: 5,
    },
  );
}
