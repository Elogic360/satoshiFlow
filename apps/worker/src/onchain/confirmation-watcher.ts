import {
  buildMultiOutputPlan,
  buildReversalLedgerLines,
  buildSettlementLedgerLines,
  verifyOnChainPayment,
  type BitcoinRpcClient,
  type MultiOutputPlan,
  type WatcherResult,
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

export const ONCHAIN_WATCH_QUEUE = QUEUE_NAMES[0]; // sf.onchain.watch

export interface OnchainWatchJobData {
  paymentId: string;
  merchantId: string;
  txid: string;
  requiredConfirmations: number;
}

export interface WatchPaymentRecord {
  id: string;
  merchantId: string;
  status: PaymentStatus;
  merchantAmountSats: bigint;
  feeAmountSats: bigint;
  feeMode: 'CUSTOMER_PAYS' | 'MERCHANT_PAYS';
  feeBps: number;
  planKind: 'DUAL_OUTPUT' | 'MERCHANT_PAID_PERIODIC';
  merchantAddress: string | null;
  feeAddress: string | null;
  feeObligationId: string | null;
  feePaymentStatus: string;
}

export interface WatchBitcoinAttempt {
  paymentIntentId: string;
  txid: string | null;
  requiredConfirmations: number;
  expectedMerchantSats: bigint;
  expectedFeeSats: bigint;
  status: string;
}

export interface OnchainWatchStore {
  getPaymentById(paymentId: string): Promise<WatchPaymentRecord | null>;
  patchPayment(
    merchantId: string,
    paymentId: string,
    patch: Partial<{
      status: PaymentStatus;
      settlementStatus: PaymentStatus;
      merchantPaymentStatus: string;
      feePaymentStatus: string;
    }>,
  ): Promise<WatchPaymentRecord | null>;
  getBitcoinAttempt(paymentIntentId: string): Promise<WatchBitcoinAttempt | null>;
  updateBitcoinAttempt(
    paymentIntentId: string,
    patch: Partial<{
      confirmations: number;
      blockHash: string | null;
      merchantVout: number | null;
      feeVout: number | null;
      merchantReceivedSats: bigint | null;
      feeReceivedSats: bigint | null;
      rbfFlag: boolean;
      status: string;
    }>,
  ): Promise<WatchBitcoinAttempt | null>;
}

export type PaymentPaidEnqueuer = (input: {
  merchantId: string;
  paymentId: string;
  status: 'PAID';
  evidenceId: string;
  merchantSettlement?: Record<string, unknown>;
  feeSettlement?: Record<string, unknown>;
}) => Promise<unknown>;

export interface ConfirmationWatcherDeps {
  rpc: BitcoinRpcClient;
  store: OnchainWatchStore;
  ledger?: MemoryLedger;
  seenEventIds?: Set<string>;
  enqueuePaymentPaid?: PaymentPaidEnqueuer;
}

/**
 * Process one confirmation-check job: verify outputs from bitcoind,
 * transition payment state (0-conf → PAYMENT_DETECTED only), post ledger on PAID,
 * enqueue payment.paid webhook only after verified confirmation.
 */
export async function processOnchainWatchJob(
  job: Job<OnchainWatchJobData> | { data: OnchainWatchJobData },
  deps: ConfirmationWatcherDeps,
): Promise<WatcherResult> {
  const { paymentId, merchantId, txid, requiredConfirmations } = job.data;
  const payment = await deps.store.getPaymentById(paymentId);
  if (!payment || !payment.merchantAddress) {
    throw new Error(`Payment ${paymentId} not found or missing merchant address`);
  }

  const plan: MultiOutputPlan = buildMultiOutputPlan({
    merchantAddress: payment.merchantAddress,
    feeAddress: payment.feeAddress,
    merchantAmountSats: payment.merchantAmountSats,
    feeAmountSats: payment.feeAmountSats,
    feeMode: payment.feeMode,
    feeBps: payment.feeBps,
    walletSupportsMultiOutput: payment.planKind === 'DUAL_OUTPUT',
  });

  const result = await verifyOnChainPayment({
    rpc: deps.rpc,
    target: {
      paymentId,
      plan,
      txid,
      requiredConfirmations,
      feeObligationRecorded:
        payment.feeObligationId !== null ||
        payment.feePaymentStatus === 'FEE_OBLIGATION_RECORDED',
      currentStatus: payment.status,
    },
  });

  const seen = deps.seenEventIds ?? new Set<string>();

  if (result.kind === 'REPLACED') {
    await handleReorgOrReplacement(deps, payment, result, seen);
    return result;
  }

  if (result.nextStatus) {
    const transition = transitionPayment(
      {
        paymentId,
        from: payment.status,
        to: result.nextStatus,
        evidence: {
          eventId: result.evidenceEventId,
          kind:
            result.kind === 'MEMPOOL_DETECTED'
              ? 'onchain_mempool'
              : result.nextStatus === 'UNDERPAID'
                ? 'underpaid'
                : result.nextStatus === 'PAID'
                  ? 'onchain_confirmed'
                  : 'partial_leg',
          confirmations: result.confirmations,
          rbfPossible: result.rbfPossible,
          ...(result.nodeProof
            ? {
                nodeProof: {
                  txid: result.nodeProof.txid,
                  merchantVout: result.nodeProof.merchantVout,
                  feeVout: result.nodeProof.feeVout,
                  blockHash: result.nodeProof.blockHash,
                  confirmations: result.nodeProof.confirmations,
                },
              }
            : {}),
          merchantLegSettled: result.merchantLeg === 'SETTLED',
          feeLegSettled: result.feeLeg === 'SETTLED',
          feeObligationRecorded:
            result.feeLeg === 'FEE_OBLIGATION_RECORDED' || payment.feeObligationId !== null,
        },
      },
      seen,
    );

    if (transition.outcome === 'applied') {
      await deps.store.patchPayment(merchantId, paymentId, {
        status: result.nextStatus,
        settlementStatus: result.nextStatus,
        merchantPaymentStatus: result.merchantLeg,
        feePaymentStatus: result.feeLeg,
      });

      await deps.store.updateBitcoinAttempt(paymentId, {
        confirmations: result.confirmations,
        blockHash: result.nodeProof?.blockHash ?? null,
        merchantVout: result.nodeProof?.merchantVout ?? null,
        feeVout: result.nodeProof?.feeVout ?? null,
        merchantReceivedSats: result.nodeProof?.merchantReceivedSats ?? null,
        feeReceivedSats: result.nodeProof?.feeReceivedSats ?? null,
        rbfFlag: result.rbfPossible,
        status:
          result.nextStatus === 'PAID'
            ? 'CONFIRMED_N'
            : result.nextStatus === 'PAYMENT_DETECTED'
              ? 'MEMPOOL_SEEN'
              : result.nextStatus === 'CONFIRMING'
                ? 'CONFIRMED_N'
                : result.nextStatus === 'REPLACED'
                  ? 'RBF_CONFLICT'
                  : result.merchantLeg,
      });

      if (result.nextStatus === 'PAID' && result.nodeProof) {
        await postSettlementLedger(deps, payment, result);
        if (deps.enqueuePaymentPaid) {
          await deps.enqueuePaymentPaid({
            merchantId,
            paymentId,
            status: 'PAID',
            evidenceId: result.evidenceEventId,
            merchantSettlement: {
              txid: result.nodeProof.txid,
              vout: result.nodeProof.merchantVout,
              sats: result.nodeProof.merchantReceivedSats.toString(),
            },
            feeSettlement: {
              txid: result.nodeProof.txid,
              vout: result.nodeProof.feeVout,
              sats: result.nodeProof.feeReceivedSats.toString(),
              obligation: payment.feeObligationId !== null,
            },
          });
        }

        // Move to ACCOUNTED after ledger post
        const accounted = transitionPayment(
          {
            paymentId,
            from: 'PAID',
            to: 'ACCOUNTED',
            evidence: {
              eventId: `accounted:${result.evidenceEventId}`,
              kind: 'accounted',
              nodeProof: result.nodeProof
                ? {
                    txid: result.nodeProof.txid,
                    merchantVout: result.nodeProof.merchantVout,
                    feeVout: result.nodeProof.feeVout,
                  }
                : {},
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
    }
  } else if (result.nodeProof) {
    await deps.store.updateBitcoinAttempt(paymentId, {
      confirmations: result.confirmations,
      blockHash: result.nodeProof.blockHash,
      merchantVout: result.nodeProof.merchantVout,
      feeVout: result.nodeProof.feeVout,
      merchantReceivedSats: result.nodeProof.merchantReceivedSats,
      feeReceivedSats: result.nodeProof.feeReceivedSats,
      rbfFlag: result.rbfPossible,
    });
  }

  return result;
}

async function postSettlementLedger(
  deps: ConfirmationWatcherDeps,
  payment: WatchPaymentRecord,
  result: WatcherResult,
): Promise<void> {
  if (!result.nodeProof) return;

  const ledger =
    deps.ledger ??
    seedDevLedgerFixtures({ merchantId: payment.merchantId }).ledger;

  // Ensure merchant control accounts exist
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
    payment.planKind === 'MERCHANT_PAID_PERIODIC' || result.nodeProof.feeReceivedSats === 0n;

  const lines = buildSettlementLedgerLines({
    merchantId: payment.merchantId,
    merchantReceivedSats: result.nodeProof.merchantReceivedSats,
    feeReceivedSats: result.nodeProof.feeReceivedSats,
    feeObligationOnly,
  });

  const input: PostJournalInput = {
    idempotencyKey: `settle:${payment.id}:SETTLEMENT_DUAL:${result.nodeProof.txid}`,
    journalCode: feeObligationOnly ? 'MERCHANT_SETTLEMENT' : 'SETTLEMENT_DUAL',
    paymentIntentId: payment.id,
    description: 'Node-verified on-chain settlement',
    nodeProof: {
      txid: result.nodeProof.txid,
      merchantVout: result.nodeProof.merchantVout,
      feeVout: result.nodeProof.feeVout,
      blockHash: result.nodeProof.blockHash,
      confirmations: result.nodeProof.confirmations,
    },
    lines,
  };

  postJournalEntry(ledger, input);
}

async function handleReorgOrReplacement(
  deps: ConfirmationWatcherDeps,
  payment: WatchPaymentRecord,
  result: WatcherResult,
  seen: Set<string>,
): Promise<void> {
  const transition = transitionPayment(
    {
      paymentId: payment.id,
      from: payment.status,
      to: 'REPLACED',
      evidence: {
        eventId: result.evidenceEventId,
        kind: 'rbf_replaced',
        confirmations: result.confirmations,
        rbfPossible: true,
      },
    },
    seen,
  );

  if (transition.outcome === 'applied' || transition.outcome === 'duplicate') {
    await deps.store.patchPayment(payment.merchantId, payment.id, {
      status: 'REPLACED',
      settlementStatus: 'REPLACED',
      merchantPaymentStatus: 'FAILED',
      feePaymentStatus: 'FAILED',
    });
    await deps.store.updateBitcoinAttempt(payment.id, {
      status: 'RBF_CONFLICT',
      rbfFlag: true,
      confirmations: result.confirmations,
    });
  }

  // If a prior settlement journal exists, post compensating reversal (never mutate).
  if (deps.ledger) {
    const journals = deps.ledger.listJournals().filter((j) => j.paymentIntentId === payment.id);
    for (const journal of journals) {
      if (journal.journalCode.startsWith('REVERSAL_')) continue;
      const alreadyReversed = deps.ledger
        .listJournals()
        .some((j) => j.reversesEntryId === journal.id);
      if (alreadyReversed) continue;

      const reversalLines = buildReversalLedgerLines(journal.lines);
      postJournalEntry(deps.ledger, {
        idempotencyKey: `reversal:${journal.id}`,
        journalCode: `REVERSAL_${journal.journalCode}`,
        paymentIntentId: payment.id,
        description: `Reorg/RBF reversal of ${journal.id}`,
        reversesEntryId: journal.id,
        nodeProof: { reason: 'reorg_or_rbf', originalJournalId: journal.id },
        lines: reversalLines,
      });
    }
  }
}

export function createOnchainConfirmationWorker(options: {
  connection: ConnectionOptions;
  deps: ConfirmationWatcherDeps;
}): Worker<OnchainWatchJobData> {
  return new Worker<OnchainWatchJobData>(
    ONCHAIN_WATCH_QUEUE,
    async (job) => processOnchainWatchJob(job, options.deps),
    {
      connection: options.connection,
      concurrency: 5,
    },
  );
}
